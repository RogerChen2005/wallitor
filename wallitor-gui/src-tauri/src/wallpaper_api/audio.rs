//! All authorized players share one loopback stream. Capture never happens on
//! a webview thread. Beat-only demand needs only the lowest three bands.
mod spectrum;
mod wasapi;

use serde_json::{json, Value};
use spectrum::{Frame, Mode};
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
    leases: BTreeMap<u64, (Instant, Mode)>,
    latest: Option<(Instant, Frame)>,
}

impl State {
    fn active(&mut self, now: Instant) -> Option<Mode> {
        self.leases
            .retain(|_, (t, _)| now.duration_since(*t) < LEASE);
        // A full transform already includes the bass needed for beat readers.
        self.leases.values().map(|&(_, mode)| mode).max()
    }

    fn refresh(&mut self, id: u64, now: Instant, mode: Mode) -> Option<(Instant, Frame)> {
        if self.active(now).is_none() {
            // Discard in-flight reads from a worker delayed across a long
            // suspension even if new demand arrives before that worker wakes.
            self.generation = self.generation.wrapping_add(1);
            self.latest = None;
        }
        self.leases.insert(id, (now, mode));
        self.latest.filter(|(t, frame)| {
            now.duration_since(*t) < FRESH
                && (mode == Mode::Beat || matches!(frame, Frame::Spectrum(_)))
        })
    }

    fn release(&mut self, id: u64, now: Instant) {
        if self.leases.remove(&id).is_some() && self.active(now).is_none() {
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

/// One lease per player and audio channel. Creating
/// the schedule does not start the stream. Only authorized reads renew it.
#[derive(Default)]
pub(super) struct Demand {
    spectrum: Cell<Option<u64>>,
    beat: Cell<Option<u64>>,
    last_beat: Cell<Option<Beat>>,
}

impl Demand {
    // Never wait for WASAPI or start a second worker while one is blocked.
    fn current(&self, mode: Mode) -> Option<(Instant, Frame)> {
        let mut state = STATE.lock().ok()?;
        let lease = match mode {
            Mode::Spectrum => &self.spectrum,
            Mode::Beat => &self.beat,
        };
        let id = lease.get().unwrap_or_else(|| {
            state.next_id = state.next_id.wrapping_add(1);
            lease.set(Some(state.next_id));
            state.next_id
        });
        let latest = state.refresh(id, Instant::now(), mode);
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
        match self.current(Mode::Spectrum)? {
            (_, Frame::Spectrum(frame)) => Some(frame.json()),
            (_, Frame::Beat(_)) => None,
        }
    }

    pub(super) fn beat(&self) -> Option<Value> {
        let beat = self
            .current(Mode::Beat)
            .map(|(time, frame)| Beat::next(self.last_beat.get(), time, frame.bass()));
        self.last_beat.set(beat);
        beat.map(Beat::json)
    }

    pub(super) fn retain(&self, spectrum: bool, beat: bool) {
        let release = |lease: &Cell<Option<u64>>| {
            let Some(id) = lease.take() else { return };
            if let Ok(mut state) = STATE.lock() {
                state.release(id, Instant::now());
            }
        };
        if !spectrum {
            release(&self.spectrum);
        }
        if !beat {
            release(&self.beat);
            self.last_beat.set(None);
        }
    }
}

impl Drop for Demand {
    fn drop(&mut self) {
        self.retain(false, false);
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
        let Some(mode) = state
            .active(start)
            .filter(|_| state.generation == generation)
        else {
            state.latest = None;
            return;
        };
        drop(state);
        if stream.is_none() && start >= retry_at {
            stream = wasapi::Stream::open();
            retry_at = Instant::now() + RETRY;
        }
        let reading = stream.as_mut().and_then(|s| s.read(mode));
        if reading.is_none() {
            // A disconnected endpoint, changed default, or a failed read
            // releases the old stream. Retrying is limited by the lease.
            stream = None;
        }
        let Ok(mut state) = STATE.lock() else { return };
        let now = Instant::now();
        if state.generation != generation || state.active(now).is_none() {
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
        assert_eq!(state.active(start), None);
        assert!(state.refresh(1, start, Mode::Spectrum).is_none());
        assert_eq!(state.generation, 1);
        state.latest = Some((start, Frame::silent(Mode::Spectrum)));
        assert!(state.refresh(1, start + PERIOD, Mode::Spectrum).is_some());
        assert!(state
            .refresh(1, start + PERIOD * 5, Mode::Spectrum)
            .is_none());
        assert_eq!(state.active(start + PERIOD * 5 + LEASE), None);
        assert!(state
            .refresh(1, start + PERIOD * 5 + LEASE, Mode::Spectrum)
            .is_none());
        assert_eq!(state.generation, 2);
        assert!(state.latest.is_none());
    }

    #[test]
    fn players_share_one_capture_until_the_last_reader_releases_it() {
        let mut state = State::default();
        let now = Instant::now();
        state.refresh(7, now, Mode::Spectrum);
        state.latest = Some((now, Frame::silent(Mode::Spectrum)));
        assert!(state.refresh(8, now, Mode::Beat).is_some());
        assert!(state.refresh(8, now, Mode::Beat).is_some());
        assert_eq!(state.active(now), Some(Mode::Spectrum));
        assert_eq!(state.leases.len(), 2);
        state.release(7, now);
        state.release(7, now);
        assert_eq!(state.active(now), Some(Mode::Beat));
        assert!(state.latest.is_some());
        state.release(8, now);
        assert_eq!(state.active(now), None);
        assert!(state.latest.is_none());
        assert!(state.refresh(9, now, Mode::Beat).is_none());
        assert_eq!(state.generation, 2);
    }

    #[test]
    fn spectrum_starts_pending_after_beat_only_and_expires_independently() {
        let mut state = State::default();
        let now = Instant::now();
        state.refresh(1, now, Mode::Beat);
        state.latest = Some((now, Frame::Beat(56)));
        assert_eq!(state.active(now), Some(Mode::Beat));
        assert!(state.refresh(2, now, Mode::Spectrum).is_none());
        assert_eq!(state.active(now), Some(Mode::Spectrum));
        state.refresh(1, now + PERIOD, Mode::Beat);
        assert_eq!(state.active(now + LEASE), Some(Mode::Beat));
        assert_eq!(state.active(now + LEASE + PERIOD), None);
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
