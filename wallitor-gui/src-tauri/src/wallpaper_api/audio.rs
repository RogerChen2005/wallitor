//! All authorized players share one loopback stream. Capture never happens on
//! a webview thread, and the shared cache contains only a quantized spectrum.
mod spectrum;
mod wasapi;

use serde_json::Value;
use spectrum::Spectrum;
use std::{
    sync::Mutex,
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const PERIOD: Duration = Duration::from_millis(50);
const LEASE: Duration = Duration::from_millis(500);
const RETRY: Duration = Duration::from_secs(1);

#[derive(Default)]
struct State {
    worker: Option<JoinHandle<()>>,
    generation: u64,
    requested: Option<Instant>,
    latest: Option<(Instant, Spectrum)>,
}

impl State {
    fn active(&self, now: Instant) -> bool {
        self.requested
            .is_some_and(|t| now.duration_since(t) < LEASE)
    }

    fn refresh(&mut self, now: Instant) -> Option<Spectrum> {
        if !self.active(now) {
            // Discard in-flight reads from a worker delayed across a long
            // suspension even if new demand arrives before that worker wakes.
            self.generation = self.generation.wrapping_add(1);
            self.latest = None;
        }
        self.requested = Some(now);
        self.latest
            .filter(|(t, _)| now.duration_since(*t) < PERIOD * 4)
            .map(|(_, value)| value)
    }
}

static STATE: Mutex<State> = Mutex::new(State {
    worker: None,
    generation: 0,
    requested: None,
    latest: None,
});

/// Called by Rust only for an authorized, playing wallpaper. Never wait for
/// WASAPI to supply a packet or start another thread while one is blocked.
pub(super) fn sample() -> Option<Value> {
    let mut state = STATE.lock().ok()?;
    let latest = state.refresh(Instant::now());
    if state.worker.as_ref().is_none_or(JoinHandle::is_finished) {
        state.latest = None;
        let generation = state.generation;
        state.worker = thread::Builder::new()
            .name("wallitor-spectrum".into())
            .spawn(move || run(generation))
            .ok();
        return None;
    }
    drop(state);
    latest.map(Spectrum::json)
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
        thread::sleep(PERIOD.saturating_sub(start.elapsed()));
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
        assert!(state.refresh(start).is_none());
        assert_eq!(state.generation, 1);
        state.latest = Some((start, Spectrum::default()));
        assert!(state.refresh(start + PERIOD).is_some());
        assert!(state.refresh(start + PERIOD * 5).is_none());
        assert!(!state.active(start + PERIOD * 5 + LEASE));
        assert!(state.refresh(start + PERIOD * 5 + LEASE).is_none());
        assert_eq!(state.generation, 2);
        assert!(state.latest.is_none());
    }
}
