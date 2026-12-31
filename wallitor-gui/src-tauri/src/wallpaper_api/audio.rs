//! All authorized players share one loopback stream. Capture never happens on
//! a webview thread, and the shared cache contains only a quantized spectrum.
mod spectrum;
mod wasapi;

use serde_json::{json, Value};
use spectrum::Spectrum;
use std::{
    cell::Cell,
    collections::BTreeMap,
    sync::Mutex,
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const PERIOD: Duration = Duration::from_millis(50);
const FRESH: Duration = PERIOD.saturating_mul(4);
const LEASE: Duration = Duration::from_millis(500);
const RETRY: Duration = Duration::from_secs(1);

#[derive(Clone, Copy)]
struct Beat {
    time: Instant,
    bass: u8,
    strength: u8,
}

impl Beat {
    fn next(previous: Option<Self>, time: Instant, bass: u8) -> Self {
        // Re-reading a cached packet must not consume its transient. Avoid
        // treating a new subscription or a long sampling gap as a downbeat.
        let mut strength = 0;
        if let Some(last) = previous {
            if time == last.time {
                return last;
            }
            if time.duration_since(last.time) < FRESH {
                strength = bass.saturating_sub(last.bass);
            }
        }
        Self {
            time,
            bass,
            strength,
        }
    }

    fn json(self) -> Value {
        json!({"strength": f64::from(self.strength) / 100., "bass": f64::from(self.bass) / 100.})
    }
}

#[derive(Default)]
struct State {
    worker: Option<JoinHandle<()>>,
    generation: u64,
    next_id: u64,
    leases: BTreeMap<u64, Instant>,
    latest: Option<(Instant, Spectrum)>,
}

impl State {
    fn active(&mut self, now: Instant) -> bool {
        self.leases.retain(|_, t| now.duration_since(*t) < LEASE);
        !self.leases.is_empty()
    }

    fn refresh(&mut self, id: u64, now: Instant) -> Option<(Instant, Spectrum)> {
        if !self.active(now) {
            // Discard in-flight reads from a worker delayed across a long
            // suspension even if new demand arrives before that worker wakes.
            self.generation = self.generation.wrapping_add(1);
            self.latest = None;
        }
        self.leases.insert(id, now);
        self.latest.filter(|(t, _)| now.duration_since(*t) < FRESH)
    }

    fn release(&mut self, id: u64, now: Instant) {
        if self.leases.remove(&id).is_some() && !self.active(now) {
            self.latest = None;
            if let Some(worker) = &self.worker {
                worker.thread().unpark();
            }
        }
    }
}

static STATE: Mutex<State> = Mutex::new(State {
    worker: None,
    generation: 0,
    next_id: 0,
    leases: BTreeMap::new(),
    latest: None,
});

/// One lease per player schedule, shared by its two audio channels. Creating
/// the schedule does not start the stream. Only authorized reads renew it.
#[derive(Default)]
pub(super) struct Demand {
    id: Cell<Option<u64>>,
    last_beat: Cell<Option<Beat>>,
}

impl Demand {
    // Never wait for WASAPI or start a second worker while one is blocked.
    fn current(&self) -> Option<(Instant, Spectrum)> {
        let mut state = STATE.lock().ok()?;
        let id = self.id.get().unwrap_or_else(|| {
            state.next_id = state.next_id.wrapping_add(1);
            self.id.set(Some(state.next_id));
            state.next_id
        });
        let latest = state.refresh(id, Instant::now());
        if state.worker.as_ref().is_none_or(JoinHandle::is_finished) {
            state.latest = None;
            let generation = state.generation;
            state.worker = thread::Builder::new()
                .name("wallitor-spectrum".into())
                .spawn(move || run(generation))
                .ok();
            return None;
        }
        latest
    }

    pub(super) fn sample(&self) -> Option<Value> {
        self.current().map(|(_, frame)| frame.json())
    }

    pub(super) fn beat(&self) -> Option<Value> {
        let beat = self
            .current()
            .map(|(time, frame)| Beat::next(self.last_beat.get(), time, frame.bass()));
        self.last_beat.set(beat);
        beat.map(Beat::json)
    }

    pub(super) fn release(&self) {
        let Some(id) = self.id.take() else { return };
        self.last_beat.set(None);
        if let Ok(mut state) = STATE.lock() {
            state.release(id, Instant::now());
        }
    }
}

impl Drop for Demand {
    fn drop(&mut self) {
        self.release();
    }
}

fn run(generation: u64) {
    // Keep all COM interfaces on the thread that created them. The apartment
    // guard outlives the stream and its capture client.
    let Some(_apartment) = wasapi::Apartment::enter() else {
        return;
    };
    let mut stream = None;
    let mut retry_at = Instant::now();
    loop {
        let start = Instant::now();
        let Ok(mut state) = STATE.lock() else { return };
        if state.generation != generation || !state.active(start) {
            state.latest = None;
            return;
        }
        drop(state);
        if stream.is_none() && start >= retry_at {
            stream = wasapi::Stream::open();
            retry_at = Instant::now() + RETRY;
        }
        let reading = stream.as_mut().and_then(wasapi::Stream::read);
        if reading.is_none() {
            // A disconnected endpoint, changed default, or a failed read
            // releases the old stream. Retrying is limited by the lease.
            stream = None;
        }
        let Ok(mut state) = STATE.lock() else { return };
        let now = Instant::now();
        if state.generation != generation || !state.active(now) {
            state.latest = None;
            return;
        }
        state.latest = reading.map(|value| (now, value));
        drop(state);
        thread::park_timeout(PERIOD.saturating_sub(start.elapsed()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lease_expires_and_never_replays_old_samples() {
        let mut state = State::default();
        let start = Instant::now();
        assert!(!state.active(start));
        assert!(state.refresh(1, start).is_none());
        assert_eq!(state.generation, 1);
        state.latest = Some((start, Spectrum::default()));
        assert!(state.refresh(1, start + PERIOD).is_some());
        assert!(state.refresh(1, start + PERIOD * 5).is_none());
        assert!(!state.active(start + PERIOD * 5 + LEASE));
        assert!(state.refresh(1, start + PERIOD * 5 + LEASE).is_none());
        assert_eq!(state.generation, 2);
        assert!(state.latest.is_none());
    }

    #[test]
    fn players_share_one_capture_until_the_last_reader_releases_it() {
        let mut state = State::default();
        let now = Instant::now();
        state.refresh(7, now);
        state.latest = Some((now, Spectrum::default()));
        assert!(state.refresh(8, now).is_some());
        assert!(state.refresh(8, now).is_some());
        assert_eq!(state.leases.len(), 2);
        state.release(7, now);
        state.release(7, now);
        assert!(state.active(now));
        assert!(state.latest.is_some());
        state.release(8, now);
        assert!(!state.active(now));
        assert!(state.latest.is_none());
        assert!(state.refresh(9, now).is_none());
        assert_eq!(state.generation, 2);
    }

    #[test]
    fn beat_tracks_only_fresh_positive_changes_and_is_stable_per_packet() {
        let now = Instant::now();
        let quiet = Beat::next(None, now, 20);
        assert_eq!(quiet.json(), json!({"strength":0.0,"bass":0.2}));
        let hit = Beat::next(Some(quiet), now + PERIOD, 100);
        assert_eq!(hit.json(), json!({"strength":0.8,"bass":1.0}));
        assert_eq!(Beat::next(Some(hit), now + PERIOD, 100).json(), hit.json());
        let silence = Beat::next(Some(hit), now + PERIOD * 2, 0);
        assert_eq!(silence.json(), json!({"strength":0.0,"bass":0.0}));
        let resumed = Beat::next(Some(silence), silence.time + FRESH, 100);
        assert_eq!(resumed.strength, 0);
    }
}
