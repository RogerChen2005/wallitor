mod handler;
mod reader;
mod setup;

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            setup::show_main(app)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .setup(setup::init)
        .invoke_handler(tauri::generate_handler![
            handler::file::get_file,
            handler::wallpaper::get_media,
            handler::file::read_resource_dir,
            handler::file::del_folder,
            handler::wallpaper::new_wallpaper,
            handler::apply::set_wallpaper,
            handler::wallpaper::edit_wallpaper,
            handler::apply::wallpaper_coverage,
            handler::file::get_settings,
            handler::file::set_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
