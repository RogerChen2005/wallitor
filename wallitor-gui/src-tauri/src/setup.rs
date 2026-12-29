use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager, WindowEvent,
};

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
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quit])?;
    app.manage(quit);
    let icon = app.default_window_icon().ok_or("No application icon")?;
    win.set_icon(icon.clone())?;
    TrayIconBuilder::new()
        .icon(icon.clone())
        .tooltip("Wallitor")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "quit" {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => show_main(tray.app_handle()),
            _ => {}
        })
        .build(app)?;
    Ok(())
}
