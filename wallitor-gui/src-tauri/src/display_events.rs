use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMECRITICAL, PBT_APMRESUMESUSPEND, WM_DISPLAYCHANGE,
            WM_NCDESTROY, WM_POWERBROADCAST,
        },
    },
};

fn should_refit(message: u32, event: WPARAM) -> bool {
    message == WM_DISPLAYCHANGE
        || (message == WM_POWERBROADCAST
            && matches!(
                event as u32,
                PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMECRITICAL | PBT_APMRESUMESUSPEND
            ))
}

// Windows broadcasts these messages to top-level windows, including the
// hidden main window. The wallpaper windows are children of Explorer.
pub fn watch(window: &WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    let app = Box::into_raw(Box::new(window.app_handle().clone()));
    // SAFETY: setup runs on the owning UI thread. On success the subclass
    // owns this single allocation until WM_NCDESTROY. Polling covers failure.
    unsafe {
        if SetWindowSubclass(hwnd.0, Some(subclass), 1, app as usize) == 0 {
            drop(Box::from_raw(app));
        }
    }
}

unsafe extern "system" fn subclass(
    hwnd: HWND,
    message: u32,
    event: WPARAM,
    data: LPARAM,
    id: usize,
    context: usize,
) -> LRESULT {
    let app = context as *mut AppHandle;
    if message == WM_NCDESTROY {
        // SAFETY: remove the callback before releasing the context from watch().
        unsafe {
            RemoveWindowSubclass(hwnd, Some(subclass), id);
            drop(Box::from_raw(app));
        }
    } else if should_refit(message, event) {
        // Avoid webview calls while Windows is delivering a synchronous broadcast.
        let handle = unsafe { (*app).clone() };
        tauri::async_runtime::spawn(async move {
            let _ = handle.emit_to("main", "wallitor:display-change", ());
        });
    }
    unsafe { DefSubclassProc(hwnd, message, event, data) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn responds_to_resume_and_display_changes_only() {
        assert!(should_refit(WM_DISPLAYCHANGE, 32));
        for event in [
            PBT_APMRESUMEAUTOMATIC,
            PBT_APMRESUMESUSPEND,
            PBT_APMRESUMECRITICAL,
        ] {
            assert!(should_refit(WM_POWERBROADCAST, event as usize));
        }
        assert!(!should_refit(WM_POWERBROADCAST, 4)); // suspend
        assert!(!should_refit(WM_POWERBROADCAST, 10)); // power status
        assert!(!should_refit(WM_NCDESTROY, 0));
    }
}
