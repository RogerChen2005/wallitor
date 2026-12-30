use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            RegisterWindowMessageW, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMECRITICAL,
            PBT_APMRESUMESUSPEND, WM_DISPLAYCHANGE, WM_NCDESTROY, WM_POWERBROADCAST,
        },
    },
};

struct Watch {
    app: AppHandle,
    taskbar_created: u32,
}

pub use crate::host_events::track_host;

fn should_refit(message: u32, event: WPARAM, taskbar_created: u32) -> bool {
    // Explorer can replace WorkerW without changing the desktop geometry.
    // A failed registration returns zero, which must not match WM_NULL.
    (taskbar_created != 0 && message == taskbar_created)
        || message == WM_DISPLAYCHANGE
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
    let watch = Box::into_raw(Box::new(Watch {
        app: window.app_handle().clone(),
        // SAFETY: the literal is a static NUL-terminated UTF-16 string.
        taskbar_created: unsafe { RegisterWindowMessageW(windows_sys::w!("TaskbarCreated")) },
    }));
    // SAFETY: setup runs on the owning UI thread. On success the subclass
    // owns this single allocation until WM_NCDESTROY. Polling covers failure.
    unsafe {
        if SetWindowSubclass(hwnd.0, Some(subclass), 1, watch as usize) == 0 {
            drop(Box::from_raw(watch));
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
    let watch = context as *mut Watch;
    if message == WM_NCDESTROY {
        crate::host_events::unwatch();
        // SAFETY: remove the callback before releasing the context from watch().
        unsafe {
            RemoveWindowSubclass(hwnd, Some(subclass), id);
            drop(Box::from_raw(watch));
        }
    } else if should_refit(message, event, unsafe { (*watch).taskbar_created }) {
        // Avoid webview calls while Windows is delivering a synchronous broadcast.
        let handle = unsafe { (*watch).app.clone() };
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
    fn responds_to_explorer_restart_without_matching_an_unregistered_message() {
        assert!(should_refit(0xc127, 0, 0xc127));
        assert!(!should_refit(0xc128, 0, 0xc127));
        assert!(!should_refit(0, 0, 0));
    }

    #[test]
    fn keeps_resume_and_display_changes_when_taskbar_registration_fails() {
        assert!(should_refit(WM_DISPLAYCHANGE, 32, 0));
        for event in [
            PBT_APMRESUMEAUTOMATIC,
            PBT_APMRESUMESUSPEND,
            PBT_APMRESUMECRITICAL,
        ] {
            assert!(should_refit(WM_POWERBROADCAST, event as usize, 0));
        }
        assert!(!should_refit(WM_POWERBROADCAST, 4, 0)); // suspend
        assert!(!should_refit(WM_POWERBROADCAST, 10, 0)); // power status
        assert!(!should_refit(WM_NCDESTROY, 0, 0));
    }
}
