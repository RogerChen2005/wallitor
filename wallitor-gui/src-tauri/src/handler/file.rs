use super::{get_absolute_path, resource_dir, save_json, wallpaper};
use crate::{reader, VERSION};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::{fs, io, io::Write, path::Path};
use tauri::ipc::Response;
use tauri::State;

#[tauri::command]
pub async fn get_file(path: String) -> Result<Response, String> {
    fs::read(get_absolute_path(&path)?)
        .map(Response::new)
        .map_err(|e| format!("wallitor:readFile|{e}"))
}

#[tauri::command]
pub async fn read_resource_dir() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entries = reader::FileMap::read(&resource_dir()?)
            .map_err(|e| format!("wallitor:readLibrary|{e}"))?;
        serde_json::to_string(&entries).map_err(|e| format!("wallitor:loadList|{e}"))
    })
    .await
    .map_err(|e| format!("wallitor:readLibrary|{e}"))?
}

#[tauri::command]
pub async fn del_folder(id: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || wallpaper::delete(&resource_dir()?, &id))
        .await
        .map_err(|e| format!("wallitor:deleteFile|{e}"))??;
    Ok(true)
}

#[derive(Serialize, Deserialize)]
struct RotationQueue {
    #[serde(default)]
    mode: QueueMode,
    #[serde(default)]
    times: BTreeMap<String, String>,
    ids: Vec<String>,
    interval: u16,
    enabled: bool,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum QueueMode {
    #[default]
    Sequential,
    Shuffle,
    Schedule,
}

#[derive(Copy, Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
enum Language {
    #[serde(rename = "en")]
    English,
    #[default]
    #[serde(rename = "zh-CN", other)]
    Chinese,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum LibraryLayout {
    Compact,
    List,
    #[default]
    #[serde(other)]
    Comfortable,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum LibrarySort {
    Oldest,
    Name,
    #[default]
    #[serde(other)]
    Newest,
}

use super::apply::DesktopBackend;

#[derive(Serialize, Deserialize)]
struct SavedWallpaper {
    id: String,
    mute: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    language: Language,
    title_bar: String,
    #[serde(deserialize_with = "super::fonts::deserialize_family")]
    ui_font: String,
    library_layout: LibraryLayout,
    library_sort: LibrarySort,
    desktop_backend: DesktopBackend,
    auto_start: bool,
    restore_wallpapers: bool,
    last_playback: BTreeMap<String, SavedWallpaper>,
    check_updates: bool,
    silent_update: bool,
    shortcuts: BTreeMap<String, String>,
    auto_pause: bool,
    pause_fullscreen: bool,
    pause_battery: bool,
    pause_exceptions: Vec<String>,
    fps_limit: u8,
    queues: BTreeMap<String, RotationQueue>,
    version: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            language: Language::default(),
            title_bar: String::from("win"),
            ui_font: String::new(),
            library_layout: LibraryLayout::default(),
            library_sort: LibrarySort::default(),
            desktop_backend: DesktopBackend::default(),
            auto_start: false,
            restore_wallpapers: true,
            last_playback: BTreeMap::new(),
            check_updates: true,
            silent_update: false,
            shortcuts: BTreeMap::new(),
            auto_pause: true,
            pause_fullscreen: true,
            pause_battery: false,
            pause_exceptions: Vec::new(),
            fps_limit: 0,
            queues: BTreeMap::new(),
            version: String::from(VERSION),
        }
    }
}

const SETTING_PATH: &str = "settings.json";

// Never replace a missing library with an empty one when existing settings
// still point to its contents. This check must not create or rewrite settings.
pub(super) fn has_library_references(parent: &Path) -> io::Result<bool> {
    match fs::read(parent.join(SETTING_PATH)) {
        Ok(bytes) => {
            let settings = parse_settings(&bytes).map_err(io::Error::other)?;
            Ok(!settings.last_playback.is_empty()
                || settings.queues.values().any(|q| !q.ids.is_empty()))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

impl Settings {
    fn validate(&self) -> Result<(), String> {
        if self.pause_exceptions.iter().any(|name| {
            name.trim() != name
                || name.len() <= 4
                || name.encode_utf16().count() > 255
                || !name.to_ascii_lowercase().ends_with(".exe")
                || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
                || name.chars().any(char::is_control)
        }) {
            return Err("wallitor:invalidProgram".into());
        }
        if !matches!(self.fps_limit, 0 | 15 | 24 | 30 | 60) {
            return Err("wallitor:badFps".into());
        }
        for queue in self
            .queues
            .values()
            .filter(|q| matches!(q.mode, QueueMode::Schedule))
        {
            let mut used = std::collections::HashSet::new();
            for id in &queue.ids {
                let time = queue.times.get(id).ok_or("wallitor:badSchedule")?;
                if time.len() != 5
                    || chrono::NaiveTime::parse_from_str(time, "%H:%M").is_err()
                    || !time.bytes().enumerate().all(|(i, b)| {
                        if i == 2 {
                            b == b':'
                        } else {
                            b.is_ascii_digit()
                        }
                    })
                    || !used.insert(time)
                {
                    return Err("wallitor:badSchedule".into());
                }
            }
        }
        if self
            .queues
            .values()
            .any(|queue| !(1..=1440).contains(&queue.interval))
        {
            return Err("wallitor:intervalRange".into());
        }
        Ok(())
    }
}

fn parse_settings(data: &[u8]) -> Result<Settings, String> {
    let mut fields: serde_json::Map<String, serde_json::Value> =
        serde_json::from_slice(data).map_err(|e| format!("wallitor:invalidSettings|{e}"))?;
    // Respect an existing opt-out when splitting the two pause rules.
    if let Some(legacy) = fields.get("auto_pause").cloned() {
        fields.entry("pause_fullscreen").or_insert(legacy);
    }
    let mut settings: Settings = serde_json::from_value(fields.into())
        .map_err(|e| format!("wallitor:invalidSettings|{e}"))?;
    settings.version = VERSION.into();
    settings.validate()?;
    Ok(settings)
}

fn load_settings(path: &Path) -> Result<Settings, String> {
    match fs::read(path) {
        Ok(data) => parse_settings(&data),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let settings = Settings::default();
            save_json(path, &settings).map_err(|e| format!("wallitor:createSettings|{e}"))?;
            Ok(settings)
        }
        Err(e) => Err(format!("wallitor:readSettings|{e}")),
    }
}

#[tauri::command]
pub async fn get_settings(
    exceptions: State<'_, super::apply::PauseExceptions>,
) -> Result<String, String> {
    let settings = load_settings(&get_absolute_path(SETTING_PATH)?)?;
    exceptions.replace(&settings.pause_exceptions);
    let mut response =
        serde_json::to_value(&settings).map_err(|e| format!("wallitor:loadSettings|{e}"))?;
    response["supports_pause_exceptions"] = super::apply::supports_exceptions().into();
    Ok(response.to_string())
}

fn write_settings(path: &Path, settings: &Settings) -> Result<(), String> {
    settings.validate()?;
    // Refuse to overwrite a file that became corrupt after startup.
    match fs::read(path) {
        Ok(bytes) => {
            parse_settings(&bytes)?;
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("wallitor:readSettings|{e}")),
    }
    save_json(path, settings).map_err(|e| format!("wallitor:writeSettings|{e}"))
}

#[tauri::command]
pub async fn set_settings(
    settings: Settings,
    exceptions: State<'_, super::apply::PauseExceptions>,
) -> Result<bool, String> {
    write_settings(&get_absolute_path(SETTING_PATH)?, &settings)?;
    exceptions.replace(&settings.pause_exceptions);
    Ok(true)
}

fn recover_settings(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("wallitor:originalSettings|{e}"))?;
    if parse_settings(&bytes).is_ok() {
        return Err("wallitor:readable".into());
    }
    let backup = (|| -> io::Result<_> {
        let mut file = tempfile::Builder::new()
            .prefix("settings-")
            .suffix(".json.bak")
            .tempfile_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
        file.write_all(&bytes)?;
        file.as_file().sync_all()?;
        Ok(file.keep()?.1)
    })()
    .map_err(|e| format!("wallitor:backupFailed|{e}"))?;
    save_json(path, &Settings::default()).map_err(|e| format!("wallitor:resetFailed|{e}"))?;
    Ok(backup.display().to_string())
}

#[tauri::command]
pub async fn reset_invalid_settings() -> Result<String, String> {
    recover_settings(&get_absolute_path(SETTING_PATH)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_backend_defaults_and_round_trips() {
        for input in ["{}", r#"{"desktop_backend":"future"}"#] {
            assert!(matches!(
                parse_settings(input.as_bytes()).unwrap().desktop_backend,
                DesktopBackend::Auto
            ));
        }
        for mode in ["auto", "workerw", "progman"] {
            let data = serde_json::json!({"desktop_backend":mode});
            let settings = parse_settings(data.to_string().as_bytes()).unwrap();
            assert_eq!(
                serde_json::to_value(&settings).unwrap()["desktop_backend"],
                mode
            );
        }
    }

    #[test]
    fn ui_font_round_trips_and_invalid_names_do_not_reset_other_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        assert_eq!(parse_settings(b"{}").unwrap().ui_font, "");
        let settings = parse_settings(r#"{"ui_font":"思源黑体 CN"}"#.as_bytes()).unwrap();
        write_settings(&path, &settings).unwrap();
        assert_eq!(load_settings(&path).unwrap().ui_font, "思源黑体 CN");
        for invalid in [
            serde_json::Value::Null,
            123.into(),
            "@SimSun".into(),
            "Bad\nFont".into(),
            "字".repeat(129).into(),
        ] {
            let data = serde_json::json!({"ui_font": invalid, "auto_start": true});
            let fallback = parse_settings(data.to_string().as_bytes()).unwrap();
            assert!(fallback.ui_font.is_empty());
            assert!(fallback.auto_start);
        }
    }

    #[test]
    fn library_preferences_round_trip_and_default_on_legacy_or_unknown_values() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        for (data, layout, sort) in [
            (r#"{}"#, "comfortable", "newest"),
            (
                r#"{"library_layout":"compact","library_sort":"name"}"#,
                "compact",
                "name",
            ),
            (
                r#"{"library_layout":"list","library_sort":"oldest"}"#,
                "list",
                "oldest",
            ),
            (
                r#"{"library_layout":"unknown","library_sort":"other"}"#,
                "comfortable",
                "newest",
            ),
        ] {
            let settings = parse_settings(data.as_bytes()).unwrap();
            write_settings(&path, &settings).unwrap();
            let saved = serde_json::to_value(load_settings(&path).unwrap()).unwrap();
            assert_eq!(saved["library_layout"], layout);
            assert_eq!(saved["library_sort"], sort);
        }
    }

    #[test]
    fn validates_daily_schedule_and_defaults_to_opt_in_updates() {
        let mut settings=parse_settings(br#"{"queues":{"all":{"ids":["a","b"],"enabled":true,"interval":15,"mode":"schedule","times":{"a":"00:00","b":"18:30"}}}}"#).unwrap();
        assert!(!settings.silent_update);
        for invalid in ["00:00", "23:60", "24:01", "3:50", ""] {
            settings
                .queues
                .get_mut("all")
                .unwrap()
                .times
                .insert("b".into(), invalid.into());
            assert_eq!(settings.validate(), Err("wallitor:badSchedule".into()));
        }
    }

    #[test]
    fn upgrades_old_preferences_and_remembers_layout_and_update_opt_out() {
        let mut settings = parse_settings(br#"{"version":"1.2.0","auto_start":false}"#).unwrap();
        assert!(settings.restore_wallpapers && settings.check_updates);
        assert!(!settings.auto_start);
        assert!(settings.last_playback.is_empty());
        settings.check_updates = false;
        settings.last_playback.insert(
            "all".into(),
            SavedWallpaper {
                id: "1700000000".into(),
                mute: true,
            },
        );
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        write_settings(&path, &settings).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.version, VERSION);
        assert!(!loaded.check_updates);
        assert_eq!(loaded.last_playback["all"].id, "1700000000");
        assert!(loaded.last_playback["all"].mute);
    }

    #[test]
    fn exceptions_upgrade_and_round_trip_only_executable_names() {
        let mut prefs = parse_settings(br#"{"version":"1.2.0","pause_battery":true}"#).unwrap();
        assert!(prefs.pause_exceptions.is_empty());
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(SETTING_PATH);
        prefs.pause_exceptions = vec!["Player.EXE".into(), "绘图 工具.exe".into()];
        write_settings(&file, &prefs).unwrap();
        let saved = load_settings(&file).unwrap();
        assert_eq!(saved.pause_exceptions, prefs.pause_exceptions);
        assert!(saved.pause_battery);
        for name in [
            "",
            "x*",
            "*.exe",
            "app.exe\0hidden.exe",
            "a/b.exe",
            r"C:\app.exe",
            ".exe",
            "app.exe.bak",
        ] {
            prefs.pause_exceptions = vec![name.into()];
            assert!(write_settings(&file, &prefs).is_err(), "{name:?}");
        }
        assert_eq!(
            load_settings(&file).unwrap().pause_exceptions,
            saved.pause_exceptions
        );
    }

    #[test]
    fn language_round_trips_and_legacy_or_unknown_values_fall_back_to_chinese() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        for data in [
            r#"{"auto_pause":false}"#,
            r#"{"language":"xx","auto_pause":false}"#,
        ] {
            fs::write(&path, data).unwrap();
            let mut settings = load_settings(&path).unwrap();
            assert_eq!(settings.language, Language::Chinese);
            assert_eq!(
                serde_json::to_value(&settings).unwrap()["language"],
                "zh-CN"
            );
            settings.language = Language::English;
            write_settings(&path, &settings).unwrap();
            let loaded = load_settings(&path).unwrap();
            assert_eq!(loaded.language, Language::English);
            assert!(!loaded.pause_fullscreen);
        }
    }

    #[test]
    fn only_explicit_recovery_can_replace_invalid_settings_and_keeps_original_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        for bytes in [b"{".as_slice(), br#"{"fps_limit":67,"queues":{}}"#] {
            fs::write(&path, bytes).unwrap();
            assert!(write_settings(&path, &Settings::default()).is_err());
            assert_eq!(fs::read(&path).unwrap(), bytes);
            let backup = recover_settings(&path).unwrap();
            assert_eq!(fs::read(backup).unwrap(), bytes);
            assert_eq!(load_settings(&path).unwrap().fps_limit, 0);
            assert!(recover_settings(&path).is_err());
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 3);
    }

    #[test]
    fn performance_and_rotation_round_trip_without_changing_legacy_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, r#"{"auto_pause":true}"#).unwrap();
        let mut settings = load_settings(&path).unwrap();
        assert!(settings.queues.is_empty());
        assert!(!settings.pause_battery);
        assert_eq!(settings.fps_limit, 0);
        settings.pause_battery = true;
        settings.fps_limit = 24;
        let device = r"\\.\DISPLAY2";
        settings.queues.insert(
            device.into(),
            RotationQueue {
                mode: QueueMode::Sequential,
                times: BTreeMap::new(),
                ids: vec!["123".into(), "456".into()],
                interval: 30,
                enabled: true,
            },
        );
        save_json(&path, &settings).unwrap();
        let mut restored = load_settings(&path).unwrap();
        assert!(restored.pause_battery);
        assert_eq!(restored.fps_limit, 24);
        assert_eq!(restored.queues[device].ids, ["123", "456"]);
        assert!(restored.queues[device].enabled);
        restored.queues.get_mut(device).unwrap().interval = 0;
        assert!(restored.validate().is_err());
        restored.queues.clear();
        restored.fps_limit = 255;
        assert!(restored.validate().is_err());
    }

    #[test]
    fn fullscreen_inherits_legacy_pause_until_saved_independently() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert!(load_settings(&path).unwrap().pause_fullscreen);

        fs::write(&path, r#"{"auto_pause":false}"#).unwrap();
        let mut settings = load_settings(&path).unwrap();
        assert!(!settings.auto_pause && !settings.pause_fullscreen);
        settings.pause_fullscreen = true;
        save_json(&path, &settings).unwrap();
        let settings = load_settings(&path).unwrap();
        assert!(!settings.auto_pause && settings.pause_fullscreen);
        fs::write(&path, r#"{"auto_pause":true,"pause_fullscreen":false}"#).unwrap();
        let settings = load_settings(&path).unwrap();
        assert!(settings.auto_pause && !settings.pause_fullscreen);
    }

    #[test]
    fn settings_migrate_missing_fields_and_preserve_invalid_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SETTING_PATH);
        assert!(load_settings(&path).unwrap().auto_pause);
        assert!(path.is_file());
        fs::write(&path, r#"{"auto_start":true,"version":"0.9"}"#).unwrap();
        let settings = load_settings(&path).unwrap();
        assert!(settings.auto_start && settings.auto_pause);
        assert_eq!(settings.version, VERSION);

        fs::write(&path, "{").unwrap();
        assert!(load_settings(&path).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "{");
    }
}
