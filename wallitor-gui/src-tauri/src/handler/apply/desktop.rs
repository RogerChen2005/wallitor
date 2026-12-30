use super::{displays, player_handle, player_suffix, target_bounds, Core, PhysicalPixels, SPAN};
use std::{ffi::c_void, time::Duration};
use tauri::WebviewWindow;
use windows_sys::Win32::Foundation::RECT;

pub(super) type SetBackend = unsafe extern "C" fn(*mut c_void, *const RECT, u32, u32) -> u32;
pub(super) type ReadStatus = unsafe extern "C" fn(*mut c_void, *const RECT) -> u32;

// Numeric ABI in wallitor-core/desktop.h. Only the symbolic names reach JS.
#[derive(Clone, Copy, Debug, Default, serde::Serialize, serde::Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
#[repr(u32)]
pub enum DesktopBackend {
    WorkerW = 1,
    Progman = 2,
    #[default]
    #[serde(other)]
    Auto = 0,
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    backend: &'static str,
    attached: bool,
    possible_occlusion: bool,
}

impl DesktopStatus {
    fn decode(bits: u32) -> Self {
        let backend = match bits & 3 {
            1 => "workerw",
            2 => "progman",
            _ => "unknown",
        };
        let attached = backend != "unknown" && bits & 4 != 0;
        Self {
            backend,
            attached,
            possible_occlusion: attached && bits & 8 != 0,
        }
    }

    fn matches(&self, request: DesktopBackend) -> bool {
        self.attached
            && match request {
                DesktopBackend::Auto => true,
                DesktopBackend::WorkerW => self.backend == "workerw",
                DesktopBackend::Progman => self.backend == "progman",
            }
    }
}

fn player(window: &WebviewWindow, id: &str) -> Result<*mut c_void, String> {
    let hwnd = player_handle(window)?;
    if (player_suffix(window.label()) == Some(SPAN)) != (id == SPAN) {
        return Err("wallitor:modeMismatch".into());
    }
    Ok(hwnd)
}

fn inspect(window: &WebviewWindow, id: &str) -> Result<Option<DesktopStatus>, String> {
    let hwnd = player(window, id)?;
    let core = Core::load()?;
    let _dpi = PhysicalPixels::enter()?;
    let bounds = target_bounds(&displays()?, id)?;
    // SAFETY: both DLL exports synchronously borrow the physical bounds.
    // The HWND belongs to the calling player and its PID is rechecked in C++.
    if let Some(check) = core.desktop_status {
        return Ok(Some(DesktopStatus::decode(unsafe { check(hwnd, &bounds) })));
    }
    Ok(core.attached.map(|check| {
        let attached = unsafe { check(hwnd, &bounds) != 0 };
        DesktopStatus::decode(if attached { 1 | 4 } else { 0 })
    }))
}

pub(super) fn probe(
    window: &WebviewWindow,
    id: &str,
    backend: DesktopBackend,
) -> Result<bool, String> {
    // Cores predating both read-only APIs must not be repositioned on
    // each heartbeat. A suspected overlap is never a reason to reorder.
    Ok(inspect(window, id)?.is_none_or(|s| s.matches(backend)))
}

pub(super) fn status(window: &WebviewWindow, id: &str) -> Result<DesktopStatus, String> {
    Ok(inspect(window, id)?.unwrap_or_else(|| DesktopStatus::decode(0)))
}

const RETRIES: u32 = 15;
const RETRY_DELAY: Duration = Duration::from_millis(100);

fn retry(
    mut attempt: impl FnMut(u32) -> Result<u32, String>,
    mut sleep: impl FnMut(Duration),
) -> Result<(), String> {
    let mut request = 1;
    for index in 0..=RETRIES {
        let flags = request | if index == RETRIES { 2 } else { 0 };
        match attempt(flags)? {
            1 => return Ok(()),
            2 => {}           // Shell or background surface not ready.
            3 => request = 0, // Only send the Explorer message once.
            _ => break,
        }
        if index < RETRIES {
            sleep(RETRY_DELAY);
        }
    }
    Err("wallitor:desktopFailed".into())
}

// Runs on a blocking worker. No HWND, DPI guard or monitor rectangle from
// an earlier attempt is used for a later call after Explorer may have reset.
pub(super) fn attach(
    window: &WebviewWindow,
    id: &str,
    backend: DesktopBackend,
) -> Result<(), String> {
    let expected = player(window, id)?;
    let core = Core::load()?;
    retry(
        |flags| {
            let hwnd = player(window, id)?;
            if hwnd != expected {
                return Err("wallitor:desktopFailed".into());
            }
            let _dpi = PhysicalPixels::enter()?;
            let bounds = target_bounds(&displays()?, id)?;
            // SAFETY: the native call uses a verified HWND, borrows bounds
            // only for this call, and receives a closed set of option bits.
            if let Some(set) = core.set_backend {
                return Ok(unsafe { set(hwnd, &bounds, backend as u32, flags) });
            }
            if backend == DesktopBackend::Progman {
                return Err("wallitor:incompatible|set_wallpaper_backend".into());
            }
            // SAFETY: same HWND / RECT contract for the legacy BOOL export.
            Ok(u32::from(
                unsafe { (core.set_wallpaper)(hwnd, &bounds) } != 0,
            ))
        },
        std::thread::sleep,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json, to_value};

    #[test]
    fn backend_names_and_anonymous_status_match_the_wire_contract() {
        for (name, mode) in [("auto", 0), ("workerw", 1), ("progman", 2)] {
            assert_eq!(
                from_value::<DesktopBackend>(json!(name)).unwrap() as u32,
                mode
            );
        }
        assert_eq!(
            from_value::<DesktopBackend>(json!("other")).unwrap(),
            DesktopBackend::Auto
        );
        assert_eq!(to_value(DesktopBackend::WorkerW).unwrap(), json!("workerw"));
        let status = DesktopStatus::decode(1 | 4 | 8);
        assert!(status.matches(DesktopBackend::Auto));
        assert!(status.matches(DesktopBackend::WorkerW));
        assert!(!status.matches(DesktopBackend::Progman));
        assert_eq!(
            to_value(status).unwrap(),
            json!({"backend":"workerw","attached":true,"possibleOcclusion":true})
        );
        assert!(DesktopStatus::decode(2 | 4).matches(DesktopBackend::Progman));
        for bits in [0, 1, 2 | 8, 3 | 4 | 8] {
            let broken = DesktopStatus::decode(bits);
            assert!(!broken.matches(DesktopBackend::Auto));
            assert!(!broken.possible_occlusion);
        }
    }

    #[test]
    fn delayed_worker_requests_creation_once_when_the_shell_appears() {
        let mut history = Vec::new();
        let mut replies = [2, 3, 2, 1].into_iter();
        let mut elapsed = Duration::ZERO;
        retry(
            |flags| {
                history.push(flags);
                Ok(replies.next().unwrap())
            },
            |duration| elapsed += duration,
        )
        .unwrap();
        assert_eq!(history, [1, 1, 0, 0]);
        assert_eq!(elapsed, RETRY_DELAY * 3);
    }

    #[test]
    fn retry_is_bounded_and_does_not_hide_permanent_errors() {
        let mut attempts = Vec::new();
        let mut elapsed = Duration::ZERO;
        assert!(retry(
            |flags| {
                attempts.push(flags);
                Ok(if flags & 1 != 0 { 3 } else { 2 })
            },
            |duration| elapsed += duration,
        )
        .is_err());
        assert_eq!(attempts.len(), RETRIES as usize + 1);
        assert_eq!(attempts.last(), Some(&2));
        assert_eq!(elapsed, RETRY_DELAY * RETRIES);
        assert!(retry(|_| Ok(0), |_| panic!("permanent error")).is_err());
        assert_eq!(
            retry(|_| Err("disconnected".into()), |_| panic!("disconnected")),
            Err("disconnected".into())
        );
    }
}
