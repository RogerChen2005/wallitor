//! Optional, read-only desktop geometry for trusted wallpaper players.
mod geometry;
mod shell;

use crate::handler::apply::{player_suffix, PhysicalPixels};
use geometry::occupied_areas;
pub(crate) use geometry::Area;
use std::{
    sync::{Arc, Condvar, Mutex},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::GetWindowThreadProcessId,
};

const MIN_INTERVAL: Duration = Duration::from_millis(1500);
const MAX_WAIT: Duration = Duration::from_millis(900);
const UNAVAILABLE: &str = "wallitor:desktopLayoutUnavailable";

#[derive(Default)]
struct Snapshot {
    started: Option<Instant>,
    reading: bool,
    cells: Option<Arc<[RECT]>>,
}

impl Snapshot {
    fn begin(&mut self, now: Instant) -> bool {
        if self.reading
            || self
                .started
                .is_some_and(|at| now.duration_since(at) < MIN_INTERVAL)
        {
            return false;
        }
        self.started = Some(now);
        self.reading = true;
        self.cells = None;
        true
    }

    fn finish(&mut self, now: Instant, cells: Option<Vec<RECT>>) {
        self.reading = false;
        if self
            .started
            .is_some_and(|at| now.duration_since(at) <= MAX_WAIT)
        {
            self.cells = cells.map(Arc::from);
        }
    }
}

// All screens share a read, including a failed one. Never hold the cache lock
// across Explorer RPC. A hung Explorer can strand at most one reader thread.
static SNAPSHOT: Mutex<Snapshot> = Mutex::new(Snapshot {
    started: None,
    reading: false,
    cells: None,
});
static READY: Condvar = Condvar::new();

fn sample() -> Result<Arc<[RECT]>, &'static str> {
    read_snapshot(true)
}

fn read_snapshot(wait: bool) -> Result<Arc<[RECT]>, &'static str> {
    let mut snapshot = SNAPSHOT.lock().map_err(|_| UNAVAILABLE)?;
    if snapshot.begin(Instant::now()) {
        let deadline = Instant::now() + MAX_WAIT;
        let reader = std::thread::Builder::new()
            .name("wallitor-icon-layout".into())
            .spawn(move || {
                let cells = shell::read_cells(deadline);
                if let Ok(mut current) = SNAPSHOT.lock() {
                    current.finish(Instant::now(), cells);
                }
                READY.notify_all();
            });
        if reader.is_err() {
            snapshot.finish(Instant::now(), None);
            return Err(UNAVAILABLE);
        }
    }
    if snapshot.reading {
        let elapsed = snapshot.started.ok_or(UNAVAILABLE)?.elapsed();
        let remaining = MAX_WAIT.checked_sub(elapsed).ok_or(UNAVAILABLE)?;
        if !wait {
            return Err("pending");
        }
        (snapshot, _) = READY
            .wait_timeout_while(snapshot, remaining, |s| s.reading)
            .map_err(|_| UNAVAILABLE)?;
    }
    snapshot.cells.clone().ok_or(UNAVAILABLE)
}

// API sampling must not hold up the clock or spectrum while Explorer responds.
pub(crate) fn areas(viewport: RECT, merge: bool) -> Result<Vec<Area>, &'static str> {
    read_snapshot(false).map(|cells| geometry::project(&cells, viewport, merge))
}

pub(crate) fn viewport(handle: usize) -> Option<RECT> {
    let _dpi = PhysicalPixels::enter().ok()?;
    let mut owner = 0;
    let hwnd = handle as HWND;
    // SAFETY: validate ownership before reading coordinates from the player.
    unsafe { GetWindowThreadProcessId(hwnd, &mut owner) };
    if owner != std::process::id() {
        return None;
    }
    shell::client_bounds(hwnd)
}

#[tauri::command]
pub async fn desktop_layout(window: tauri::WebviewWindow) -> Result<Vec<Area>, String> {
    if player_suffix(window.label()).is_none() {
        return Err("wallitor:playerOnly".into());
    }
    // The caller supplies no window handle, monitor ID or coordinates.
    let handle = window.hwnd().map_err(|_| "wallitor:invalidPlayer")?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || {
        let cells = sample()?;
        let _dpi = PhysicalPixels::enter()?;
        let hwnd = handle as HWND;
        let mut owner = 0;
        // SAFETY: reject a destroyed or recycled foreign handle after the wait.
        unsafe { GetWindowThreadProcessId(hwnd, &mut owner) };
        if owner != std::process::id() {
            return Err("wallitor:invalidPlayer".to_string());
        }
        let viewport = shell::client_bounds(hwnd).ok_or("wallitor:invalidPlayer")?;
        Ok(occupied_areas(&cells, viewport))
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_scan_is_allowed_even_if_explorer_hangs() {
        let mut state = Snapshot::default();
        let now = Instant::now();
        assert!(state.begin(now));
        assert!(!state.begin(now + MIN_INTERVAL));
        state.finish(now + MIN_INTERVAL, Some(vec![RECT::default()]));
        assert!(state.cells.is_none());
        assert!(state.begin(now + MIN_INTERVAL));
    }

    #[test]
    fn cache_clears_between_successful_and_failed_reads() {
        let mut state = Snapshot::default();
        let now = Instant::now();
        assert!(state.begin(now));
        state.finish(now, Some(vec![]));
        assert!(!state.begin(now + MAX_WAIT));
        assert!(state.cells.as_deref().unwrap().is_empty());
        let later = now + MIN_INTERVAL;
        assert!(state.begin(later));
        state.finish(later, None);
        assert!(state.cells.is_none());
        assert!(!state.begin(later + MAX_WAIT));
    }
}
