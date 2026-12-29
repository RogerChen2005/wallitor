use crate::setup::show_main;
use serde::Deserialize;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager, State, Wry,
};

// Keep the native items alive and update them in place, even if the context
// menu is already open. Opening and quitting also work without a webview.
pub struct TrayMenu {
    open: MenuItem<Wry>,
    pause: MenuItem<Wry>,
    mute: MenuItem<Wry>,
    next: MenuItem<Wry>,
    refit: MenuItem<Wry>,
    settings: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayState {
    open: String,
    pause: String,
    mute: String,
    next: String,
    refit: String,
    settings: String,
    quit: String,
    can_pause: bool,
    can_mute: bool,
    can_advance: bool,
    can_refit: bool,
}

#[tauri::command]
pub fn restore_main(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
pub async fn sync_tray(menu: State<'_, TrayMenu>, state: TrayState) -> Result<(), String> {
    for (item, label, enabled) in [
        (&menu.open, state.open, true),
        (&menu.pause, state.pause, state.can_pause),
        (&menu.mute, state.mute, state.can_mute),
        (&menu.next, state.next, state.can_advance),
        (&menu.refit, state.refit, state.can_refit),
        (&menu.settings, state.settings, true),
        (&menu.quit, state.quit, true),
    ] {
        item.set_text(label).map_err(|e| e.to_string())?;
        item.set_enabled(enabled).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn install(app: &App, icon: Image<'_>) -> tauri::Result<()> {
    let item =
        |id: &str, label: &str, enabled| MenuItem::with_id(app, id, label, enabled, None::<&str>);
    let items = TrayMenu {
        open: item("open", "显示 Wallitor", true)?,
        pause: item("pause", "暂停全部壁纸", false)?,
        mute: item("mute", "所有视频静音", false)?,
        next: item("next", "下一张", false)?,
        refit: item("refit", "重新适配屏幕", false)?,
        settings: item("settings", "设置", false)?,
        quit: item("quit", "退出", true)?,
    };
    let menu = Menu::with_items(
        app,
        &[
            &items.open,
            &PredefinedMenuItem::separator(app)?,
            &items.pause,
            &items.mute,
            &items.next,
            &items.refit,
            &PredefinedMenuItem::separator(app)?,
            &items.settings,
            &items.quit,
        ],
    )?;
    app.manage(items);
    TrayIconBuilder::new()
        .icon(icon)
        .tooltip("Wallitor")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            action @ ("settings" | "pause" | "mute" | "next" | "refit") => {
                if action == "settings" {
                    show_main(app);
                }
                let _ = app.emit_to("main", "tray-action", action);
            }
            _ => {}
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
