use super::{get_absolute_path, resource_dir, save_json, wallpaper};
use crate::{reader, VERSION};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};
use tauri::ipc::Response;

#[tauri::command]
pub async fn get_file(path: String) -> Result<Response, String> {
    fs::read(get_absolute_path(&path)?)
        .map(Response::new)
        .map_err(|e| format!("无法读取文件：{e}"))
}

#[tauri::command]
pub async fn read_resource_dir() -> Result<String, String> {
    let entries =
        reader::FileMap::read(&resource_dir()?).map_err(|e| format!("无法读取资源库：{e}"))?;
    serde_json::to_string(&entries).map_err(|e| format!("无法加载壁纸列表：{e}"))
}

#[tauri::command]
pub async fn del_folder(id: String) -> Result<bool, String> {
    wallpaper::delete(&resource_dir()?, &id)?;
    Ok(true)
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    title_bar: String,
    auto_start: bool,
    auto_pause: bool,
    pause_fullscreen: bool,
    version: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            title_bar: String::from("win"),
            auto_start: false,
            auto_pause: true,
            pause_fullscreen: true,
            version: String::from(VERSION),
        }
    }
}

const SETTING_PATH: &str = "settings.json";

fn load_settings(path: &Path) -> Result<Settings, String> {
    match fs::read(path) {
        Ok(data) => {
            let mut fields: serde_json::Map<String, serde_json::Value> =
                serde_json::from_slice(&data)
                    .map_err(|e| format!("设置文件格式有误，已保留原文件：{e}"))?;
            // Respect an existing opt-out when splitting the two pause rules.
            if let Some(legacy) = fields.get("auto_pause").cloned() {
                fields.entry("pause_fullscreen").or_insert(legacy);
            }
            let mut settings: Settings = serde_json::from_value(fields.into())
                .map_err(|e| format!("设置文件格式有误，已保留原文件：{e}"))?;
            settings.version = VERSION.into();
            Ok(settings)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let settings = Settings::default();
            save_json(path, &settings).map_err(|e| format!("无法创建设置文件：{e}"))?;
            Ok(settings)
        }
        Err(e) => Err(format!("无法读取设置文件：{e}")),
    }
}

#[tauri::command]
pub async fn get_settings() -> Result<String, String> {
    let settings = load_settings(&get_absolute_path(SETTING_PATH)?)?;
    serde_json::to_string(&settings).map_err(|e| format!("无法加载设置：{e}"))
}

#[tauri::command]
pub async fn set_settings(settings: Settings) -> bool {
    get_absolute_path(SETTING_PATH).is_ok_and(|path| save_json(&path, &settings).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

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
