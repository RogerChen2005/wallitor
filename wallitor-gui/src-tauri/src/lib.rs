pub mod agent;
mod cursor;
mod diagnostics;
mod display_events;
mod handler;
mod reader;
mod setup;
mod shortcuts;
mod tray;
mod updates;
mod video_stream;

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn run() {
    let commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        handler::apply::list_displays,
        handler::apply::power_status,
        handler::file::get_file,
        handler::wallpaper::get_media,
        handler::wallpaper::get_thumbnail,
        handler::wallpaper::set_wallpaper_options,
        handler::wallpaper::move_wallpapers,
        handler::wallpaper::save_video_cover,
        handler::wallpaper::import_package,
        handler::wallpaper::export_package,
        cursor::set_cursor_trail,
        agent::agent_next,
        agent::agent_execute,
        agent::agent_reply,
        shortcuts::bind_shortcuts,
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
        updates::prepare_silent_update,
        updates::defer_update,
        updates::install_silent_update,
        updates::silent_update_available,
    ];
    tauri::Builder::default()
        .manage(handler::apply::PauseExceptions::default())
        .manage(cursor::CursorSampler::default())
        .register_asynchronous_uri_scheme_protocol("wallitor-video", video_stream::serve)
        // Disable the default menu in every WebView2, including dynamically
        // created players and embedded documents. DOM events remain available.
        .on_page_load(|view, _| {
            let _ = view.with_webview(|platform| {
                // SAFETY: the controller is accessed on its owning UI thread.
                unsafe {
                    let _ = platform
                        .controller()
                        .CoreWebView2()
                        .and_then(|web| web.Settings())
                        .and_then(|settings| settings.SetAreDefaultContextMenusEnabled(false));
                }
            });
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            setup::show_main(app)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().arg("--tray").build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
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
