use tauri::{App, AppHandle, Manager, WindowEvent};

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn init(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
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
    // Windows versions and accessibility settings can disable both effects.
    if window_vibrancy::apply_mica(&win, None).is_err() {
        let _ = window_vibrancy::apply_acrylic(&win, Some((10, 10, 10, 210)));
    }
    let icon = app.default_window_icon().ok_or("No application icon")?;
    win.set_icon(icon.clone())?;
    crate::tray::install(app, icon.clone())?;
    crate::agent::start(app.handle().clone())?;
    if !std::env::args_os().any(|arg| arg == "--tray" || arg == "--wallitor-update-tray") {
        win.show()?;
    }
    Ok(())
}
