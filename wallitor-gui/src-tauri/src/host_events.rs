//! Keep a single out-of-context hook on the Explorer process hosting the players.
//! WinEvent delivers callbacks on the installing thread, which must pump messages.
use std::{cell::RefCell, ptr::null_mut};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows_sys::Win32::{
    Foundation::HWND,
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        WindowsAndMessaging::{
            FindWindowExW, FindWindowW, GetAncestor, GetWindowThreadProcessId,
            EVENT_OBJECT_DESTROY, GA_PARENT, OBJID_WINDOW, WINEVENT_OUTOFCONTEXT,
            WINEVENT_SKIPOWNPROCESS,
        },
    },
};

thread_local! {
    static WATCH: RefCell<Option<HostWatch>> = const { RefCell::new(None) };
}

struct HostWatch {
    hook: HWINEVENTHOOK,
    pid: u32,
    handles: [HWND; 4],
    app: AppHandle,
}

impl Drop for HostWatch {
    fn drop(&mut self) {
        // SAFETY: WATCH is owned and replaced exclusively by the UI thread.
        unsafe { UnhookWinEvent(self.hook) };
    }
}

pub fn unwatch() {
    WATCH.with(|slot| drop(slot.take()));
}

pub fn track_host(window: &WebviewWindow) {
    let player = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = player.hwnd() else { return };
        let mut pid = 0;
        // SAFETY: no borrowed buffers except pid. Explorer can disappear at any time.
        let handles = unsafe {
            let parent = GetAncestor(hwnd.0, GA_PARENT);
            if parent.is_null() || GetWindowThreadProcessId(parent, &mut pid) == 0 || pid == 0 {
                return;
            }
            let progman = FindWindowW(windows_sys::w!("Progman"), null_mut());
            if progman.is_null() {
                return;
            }
            let child = |name| FindWindowExW(progman, null_mut(), name, null_mut());
            [
                parent,
                progman,
                child(windows_sys::w!("SHELLDLL_DefView")),
                child(windows_sys::w!("WorkerW")),
            ]
        };
        WATCH.with(|slot| {
            if let Some(watch) = slot.borrow_mut().as_mut().filter(|watch| watch.pid == pid) {
                watch.handles = handles;
                return;
            }
            // SAFETY: no DLL injection. We only receive destruction events for
            // the host process. A denied hook leaves the ordinary probe intact.
            let hook = unsafe {
                SetWinEventHook(
                    EVENT_OBJECT_DESTROY,
                    EVENT_OBJECT_DESTROY,
                    null_mut(),
                    Some(destroyed),
                    pid,
                    0,
                    WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                )
            };
            slot.replace((!hook.is_null()).then(|| HostWatch {
                hook,
                pid,
                handles,
                app: player.app_handle().clone(),
            }));
        });
    });
}

fn host_lost(handles: &[HWND], hwnd: HWND, event: u32, object: i32, child: i32) -> bool {
    event == EVENT_OBJECT_DESTROY
        && object == OBJID_WINDOW
        && child == 0
        && !hwnd.is_null()
        && handles.contains(&hwnd)
}

unsafe extern "system" fn destroyed(
    hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    // Never block or manipulate HWNDs in a WinEvent callback. Reuse the
    // existing display-change debounce, retry and driver-settling logic.
    let app = WATCH.try_with(|slot| {
        let watch = slot.try_borrow().ok()?;
        let watch = watch.as_ref()?;
        (hook == watch.hook && host_lost(&watch.handles, hwnd, event, object, child))
            .then(|| watch.app.clone())
    });
    if let Ok(Some(app)) = app {
        tauri::async_runtime::spawn(async move {
            let _ = app.emit_to("main", "wallitor:display-change", ());
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filters_non_window_events_missing_views_and_other_shell_windows() {
        let host = 7usize as HWND;
        let handles = [null_mut(), host];
        let matches = |h, id, child| host_lost(&handles, h, EVENT_OBJECT_DESTROY, id, child);
        assert!(matches(host, OBJID_WINDOW, 0));
        assert!(!matches(null_mut(), OBJID_WINDOW, 0));
        assert!(!matches(8usize as HWND, OBJID_WINDOW, 0));
        assert!(!matches(host, -4, 0));
        assert!(!matches(host, OBJID_WINDOW, 1));
        assert!(!host_lost(&handles, host, 0, OBJID_WINDOW, 0));
    }
}
