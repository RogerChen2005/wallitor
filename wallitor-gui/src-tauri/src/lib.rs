mod diagnostics;
mod display_events;
mod handler;
mod reader;
mod setup;
mod tray;
mod updates;

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn run() {
    let commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        handler::apply::list_displays,
        handler::apply::power_status,
        handler::file::get_file,
        handler::wallpaper::get_media,
        handler::file::read_resource_dir,
        handler::file::del_folder,
        handler::wallpaper::new_wallpaper,
        handler::apply::set_wallpaper,
        handler::wallpaper::edit_wallpaper,
        handler::wallpaper::set_favorite,
        handler::apply::wallpaper_coverage,
        handler::file::get_settings,
        handler::file::set_settings,
        handler::file::reset_invalid_settings,
        tray::sync_tray,
        tray::restore_main,
        diagnostics::export_diagnostics,
        updates::check_for_updates,
        updates::open_releases,
    ];
    tauri::Builder::default()
        .manage(handler::apply::PauseExceptions::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            setup::show_main(app)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .setup(setup::init)
        .invoke_handler(move |invoke| {
            let label = invoke.message.webview_ref().label();
            // Tauri capability globs constrain the prefix, but their trailing
            // wildcard cannot restrict every character in the player suffix.
            if label != "main" && handler::apply::player_suffix(label).is_none() {
                invoke.resolver.reject("wallitor:invalidPlayer");
                return true;
            }
            commands(invoke)
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
