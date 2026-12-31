use tauri::{App, AppHandle, Manager, Webview, WindowEvent};

// WebView2 is transparent. Expose the native backdrop only after DWM accepts
// it, and only on the library window. A reload creates a new document.
pub fn apply_backdrop(view: &Webview) {
    if view.label() != "main" {
        return;
    }
    let window = view.window();
    if window_vibrancy::apply_mica(&window, None).is_ok() {
        let _ = view.eval("document.documentElement.dataset.backdrop = 'mica'");
    } else if window_vibrancy::apply_acrylic(&window, Some((10, 10, 10, 210))).is_ok() {
        let _ = view.eval("document.documentElement.dataset.backdrop = 'acrylic'");
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn init(app: &mut App, tray: bool) -> Result<(), Box<dyn std::error::Error>> {
    let win = app.get_webview_window("main").ok_or("No main window")?;
    crate::display_events::watch(&win);
    // Alt+F4 and taskbar Close must preserve the webview that owns the queues.
    // Player destruction and the tray's explicit app.exit() remain unaffected.
    let handle = app.handle().clone();
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            if let Some(main) = handle.get_webview_window("main") {
                let _ = main.hide();
            }
        }
    });
    let icon = app.default_window_icon().ok_or("No application icon")?;
    win.set_icon(icon.clone())?;
    crate::tray::install(app, icon.clone())?;
    crate::agent::start(app.handle().clone())?;
    if !tray {
        win.show()?;
    }
    Ok(())
}
