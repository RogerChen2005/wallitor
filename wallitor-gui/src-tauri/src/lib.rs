mod agent;
mod browser;
mod cursor;
mod desktop_layout;
mod diagnostics;
mod display_events;
mod handler;
mod host_events;
mod reader;
mod sandbox;
mod setup;
mod shortcuts;
mod tray;
mod updates;
mod video_stream;
mod wallpaper_api;
mod workshop_link;

use std::{ffi::OsString, process::ExitCode};

const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, PartialEq)]
enum Launch {
    Window,
    Tray,
    Workshop(workshop_link::Link),
    InvalidLink,
    Command,
}

// Only desktop launches enter Tauri. Commands (including typos and help)
// must never trigger its single-instance foreground callback.
fn launch_mode(args: &[OsString]) -> Launch {
    match args {
        [] => Launch::Window,
        [arg] if arg == "--tray" || arg == "--wallitor-update-tray" => Launch::Tray,
        // NSIS registers a single quoted URL argument. Reject malformed
        // activations (including any extra arguments) before entering clap.
        [first, ..] if workshop_link::is_protocol(&first.to_string_lossy()) => match args {
            [url] => url
                .to_str()
                .and_then(workshop_link::parse)
                .map_or(Launch::InvalidLink, Launch::Workshop),
            _ => Launch::InvalidLink,
        },
        _ => Launch::Command,
    }
}

pub fn run() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let (tray, link) = match launch_mode(&args) {
        Launch::Window => (false, None),
        Launch::Tray => (true, None),
        Launch::Workshop(link) => (false, Some(link)),
        Launch::InvalidLink => return ExitCode::FAILURE,
        Launch::Command => return agent::run_cli(args),
    };
    let commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        handler::apply::list_displays,
        handler::apply::power_status,
        handler::fonts::list_font_families,
        handler::file::get_file,
        handler::wallpaper::get_media,
        wallpaper_api::wallpaper_permissions,
        wallpaper_api::set_wallpaper_permissions,
        wallpaper_api::wallpaper_api_snapshot,
        wallpaper_api::wallpaper_api_close,
        handler::wallpaper::get_thumbnail,
        handler::wallpaper::set_wallpaper_options,
        handler::wallpaper::move_wallpapers,
        handler::wallpaper::save_video_cover,
        handler::wallpaper::import_package,
        workshop_link::take_workshop_link,
        handler::wallpaper::workshop::workshop_source,
        handler::wallpaper::workshop::set_workshop_source,
        handler::wallpaper::workshop::open_workshop_publish,
        handler::wallpaper::workshop::workshop_home,
        handler::wallpaper::workshop::workshop_catalog,
        handler::wallpaper::workshop::workshop_tags,
        handler::wallpaper::workshop::workshop_detail,
        handler::wallpaper::workshop::workshop_release,
        handler::wallpaper::workshop::install_workshop,
        handler::wallpaper::export_package,
        cursor::set_cursor_trail,
        desktop_layout::desktop_layout,
        agent::agent_next,
        agent::agent_execute,
        agent::agent_reply,
        shortcuts::bind_shortcuts,
        handler::file::read_resource_dir,
        handler::file::del_folder,
        handler::wallpaper::new_wallpaper,
        handler::apply::set_wallpaper,
        handler::apply::desktop_status,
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
        updates::open_github,
        updates::prepare_silent_update,
        updates::defer_update,
        updates::install_silent_update,
        updates::silent_update_available,
    ];
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                wallpaper_api::close_window(window.label());
            }
        })
        .manage(handler::apply::PauseExceptions::default())
        .manage(workshop_link::Pending::new(link))
        .manage(cursor::CursorSampler::default())
        .register_asynchronous_uri_scheme_protocol("wallitor-video", video_stream::serve)
        // Disable the default menu in every WebView2, including dynamically
        // created players and embedded documents. DOM events remain available.
        .on_page_load(|view, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                setup::apply_backdrop(view);
            }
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
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // argv includes the executable. A concurrent --tray launch
            // while the first pipe is starting must keep the window hidden.
            if args.len() <= 1 {
                setup::show_main(app);
            } else if let [_, url] = args.as_slice() {
                workshop_link::forward(app, url);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().arg("--tray").build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(move |app| {
            // A link can reach the instance while --tray is still starting.
            let hidden = tray && !workshop_link::waiting(app.handle());
            setup::init(app, hidden)
        })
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
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wallpaper_api_acl_matches_window_roles() {
        use tauri::ipc::Origin;

        // Exercise the generated capabilities that Tauri checks before dispatch.
        // A registered Rust handler alone does not make the command callable.
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let acl = context.runtime_authority_mut();
        let remote = Origin::Remote {
            url: "https://example.invalid/".parse().unwrap(),
        };
        for (command, player_allowed) in [
            ("take_workshop_link", false),
            ("workshop_source", false),
            ("set_workshop_source", false),
            ("open_workshop_publish", false),
            ("workshop_home", false),
            ("workshop_catalog", false),
            ("workshop_tags", false),
            ("workshop_detail", false),
            ("workshop_release", false),
            ("install_workshop", false),
            ("wallpaper_permissions", false),
            ("set_wallpaper_permissions", false),
            ("get_media", true),
            ("wallpaper_api_snapshot", true),
            ("wallpaper_api_close", true),
        ] {
            // The main window also hosts the live preview.
            for (label, allowed) in [
                ("main", true),
                ("wallitor_video_playback-1", player_allowed),
                ("wallitor_video_playback-span", player_allowed),
                ("unrelated", false),
            ] {
                assert_eq!(
                    acl.resolve_access(command, label, label, &Origin::Local)
                        .is_some(),
                    allowed,
                    "{command} for local {label}"
                );
                assert!(
                    acl.resolve_access(command, label, label, &remote).is_none(),
                    "{command} for remote {label}"
                );
            }
        }
    }

    #[test]
    fn only_desktop_launches_start_tauri() {
        assert_eq!(launch_mode(&[]), Launch::Window);
        let uri = "wallitor://workshop/00000000-0000-4000-8000-000000000001";
        assert!(matches!(launch_mode(&[uri.into()]), Launch::Workshop(_)));
        assert_eq!(
            launch_mode(&["wallitor://apply".into()]),
            Launch::InvalidLink
        );
        assert_eq!(
            launch_mode(&[uri.into(), "list".into()]),
            Launch::InvalidLink
        );
        assert_eq!(
            launch_mode(&["validate".into(), uri.into()]),
            Launch::Command
        );
        for arg in ["--tray", "--wallitor-update-tray"] {
            assert_eq!(launch_mode(&[arg.into()]), Launch::Tray);
        }
        for arg in ["--help", "validate", "future-command", "--unknown"] {
            assert_eq!(launch_mode(&[arg.into()]), Launch::Command);
        }
        assert_eq!(
            launch_mode(&["--tray".into(), "list".into()]),
            Launch::Command
        );
    }
}
