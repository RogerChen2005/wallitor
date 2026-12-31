//! One sampler for all enabled, playing wallpapers. Only coordinates over
//! Explorer's desktop reach a player, never clicks, other apps or the library.
use crate::handler::apply::{player_suffix, PhysicalPixels};
use std::{
    collections::BTreeMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    UI::WindowsAndMessaging::{
        GetAncestor, GetClassNameW, GetPhysicalCursorPos, GetShellWindow, GetWindowRect,
        GetWindowThreadProcessId, WindowFromPhysicalPoint, GA_ROOT,
    },
};

#[derive(Default)]
pub struct CursorSampler(Mutex<Subscriptions>);

#[derive(Default)]
struct Subscriptions {
    active: BTreeMap<String, Player>,
    running: bool,
}

struct Player {
    // Keep the numeric handle, not a strong reference to a destroyed webview.
    hwnd: usize,
    fps: u8,
}

#[tauri::command]
pub fn set_cursor_trail(
    window: WebviewWindow,
    sampler: State<'_, CursorSampler>,
    fps: u8,
) -> Result<(), String> {
    let label = window.label();
    if player_suffix(label).is_none() {
        return Err("wallitor:playerOnly".into());
    }
    if fps == 0 {
        sampler
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .active
            .remove(label);
        return Ok(());
    }

    let hwnd = window.hwnd().map_err(|_| "wallitor:invalidPlayer")?.0 as usize;
    let mut state = sampler.0.lock().unwrap_or_else(|e| e.into_inner());
    state.active.insert(
        label.into(),
        Player {
            hwnd,
            fps: fps.clamp(15, 30),
        },
    );
    if !state.running {
        let app = window.app_handle().clone();
        std::thread::Builder::new()
            .name("wallitor-cursor".into())
            .spawn(move || sample(app))
            .map_err(|_| "wallitor:invalidPlayer")?;
        state.running = true;
    }
    Ok(())
}

fn process(hwnd: HWND) -> u32 {
    let mut id = 0;
    // SAFETY: handles may go stale between ticks. Win32 validates the handle
    // and fills our local process ID only if the window still exists.
    unsafe { GetWindowThreadProcessId(hwnd, &mut id) };
    id
}

fn over_desktop(point: POINT) -> bool {
    // SAFETY: all handles come from Win32, and the class buffer is sized in UTF-16 units.
    unsafe {
        let root = GetAncestor(WindowFromPhysicalPoint(point), GA_ROOT);
        let shell = GetShellWindow();
        if root.is_null() || shell.is_null() || process(root) != process(shell) {
            return false;
        }
        let mut class = [0u16; 32];
        let count = GetClassNameW(root, class.as_mut_ptr(), class.len() as i32);
        count > 0
            && matches!(
                String::from_utf16_lossy(&class[..count as usize]).as_str(),
                "Progman" | "WorkerW"
            )
    }
}

fn normalize(point: POINT, rect: RECT) -> Option<[f64; 2]> {
    if point.x < rect.left || point.x >= rect.right || point.y < rect.top || point.y >= rect.bottom
    {
        return None;
    }
    let fraction = |n: i32, start: i32, end: i32| {
        (f64::from(n) - f64::from(start)) / (f64::from(end) - f64::from(start))
    };
    Some([
        fraction(point.x, rect.left, rect.right),
        fraction(point.y, rect.top, rect.bottom),
    ])
}

// A player can draw a native trail while its HTML reads the same position.
// Coalesce requests from both paths and other displays within one 30 Hz frame.
// No background thread is started for API reads. Store only desktop positions,
// including a null sample when a window covers the pointer or Windows locks.
struct Sample {
    time: Instant,
    point: Option<POINT>,
}

fn sample_at(
    cache: &mut Option<Sample>,
    now: Instant,
    read: impl FnOnce() -> Option<POINT>,
) -> Option<POINT> {
    if let Some(previous) = cache {
        if now.duration_since(previous.time) < Duration::from_secs(1) / 30 {
            return previous.point;
        }
    }
    let point = read();
    *cache = Some(Sample { time: now, point });
    point
}

fn desktop_sample() -> Option<POINT> {
    static CACHE: Mutex<Option<Sample>> = Mutex::new(None);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    sample_at(&mut cache, Instant::now(), || {
        let mut point = POINT::default();
        // SAFETY: synchronous output into a stack POINT. Always check the
        // covering window, even if the cursor itself has not moved.
        (unsafe { GetPhysicalCursorPos(&mut point) } != 0 && over_desktop(point)).then_some(point)
    })
}

pub(crate) fn desktop_point(rect: RECT) -> Option<[f64; 2]> {
    let _dpi = PhysicalPixels::enter().ok()?;
    normalize(desktop_sample()?, rect)
}

fn target(active: &BTreeMap<String, Player>, point: POINT) -> Option<(String, [f64; 2])> {
    active.iter().find_map(|(label, player)| {
        let mut rect = RECT::default();
        // SAFETY: a borderless player's window rectangle is its viewport.
        // Re-read it after any display change, including a mixed-DPI refit.
        if unsafe { GetWindowRect(player.hwnd as HWND, &mut rect) } == 0 {
            return None;
        }
        normalize(point, rect).map(|pos| (label.clone(), pos))
    })
}

fn sample(app: AppHandle) {
    let sampler = app.state::<CursorSampler>();
    let dpi = PhysicalPixels::enter();
    let mut previous = None;
    let mut last_motion = Instant::now();
    let mut last_target: Option<String> = None;
    loop {
        let mut state = sampler.0.lock().unwrap_or_else(|e| e.into_inner());
        state
            .active
            .retain(|_, p| process(p.hwnd as HWND) == std::process::id());
        if state.active.is_empty() || dpi.is_err() {
            state.running = false;
            return;
        }
        let fps = state.active.values().map(|p| p.fps).max().unwrap_or(30);
        let point = desktop_sample();
        let pos = point.map(|p| (p.x, p.y));
        let moved = pos != previous;
        previous = pos;
        let at = if moved {
            point.and_then(|p| target(&state.active, p))
        } else {
            None
        };
        drop(state);

        if moved {
            if last_target.as_ref() != at.as_ref().map(|(label, _)| label) {
                if let Some(old) = last_target.take() {
                    let _ = app.emit_to(old.as_str(), "wallitor-cursor", Option::<[f64; 2]>::None);
                }
            }
            if let Some((label, xy)) = at {
                last_motion = Instant::now();
                let _ = app.emit_to(label.as_str(), "wallitor-cursor", xy);
                last_target = Some(label);
            }
        }
        std::thread::sleep(if last_motion.elapsed() > Duration::from_millis(300) {
            Duration::from_millis(100)
        } else {
            Duration::from_secs_f64(1.0 / f64::from(fps))
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readers_share_one_sample_and_coverage_is_rechecked_without_motion() {
        let start = Instant::now();
        let mut cache = None;
        let point = POINT { x: 10, y: 20 };
        let first = sample_at(&mut cache, start, || Some(point)).unwrap();
        let at = |ms| start + Duration::from_millis(ms);
        let other = sample_at(&mut cache, at(32), || panic!("duplicate read")).unwrap();
        assert_eq!((first.x, first.y), (other.x, other.y));
        assert!(sample_at(&mut cache, at(34), || None).is_none());
        assert!(sample_at(&mut cache, at(35), || panic!("duplicate read")).is_none());
        assert!(sample_at(&mut cache, at(68), || Some(point)).is_some());
    }

    #[test]
    fn maps_negative_and_spanned_desktops_without_double_counting_edges() {
        let left = RECT {
            left: -1920,
            top: -360,
            right: 0,
            bottom: 720,
        };
        let span = RECT {
            right: 3840,
            bottom: 2160,
            ..left
        };
        assert_eq!(normalize(POINT { x: -960, y: 180 }, left), Some([0.5, 0.5]));
        assert_eq!(normalize(POINT { x: 0, y: 0 }, left), None);
        assert_eq!(normalize(POINT { x: -2, y: 720 }, left), None);
        assert_eq!(normalize(POINT { x: -1920, y: -360 }, left), Some([0., 0.]));
        assert_eq!(normalize(POINT { x: 960, y: 900 }, span), Some([0.5, 0.5]));
        assert_eq!(normalize(POINT::default(), RECT::default()), None);
    }
}
