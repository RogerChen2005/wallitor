use super::{get_absolute_path, resource_dir, save_json, wallpaper};
use crate::{reader, VERSION};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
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
struct RotationQueue {
    ids: Vec<String>,
    interval: u16,
    enabled: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    title_bar: String,
    auto_start: bool,
    auto_pause: bool,
    pause_fullscreen: bool,
    pause_battery: bool,
    fps_limit: u8,
    queues: BTreeMap<String, RotationQueue>,
    version: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            title_bar: String::from("win"),
            auto_start: false,
            auto_pause: true,
            pause_fullscreen: true,
            pause_battery: false,
            fps_limit: 0,
            queues: BTreeMap::new(),
            version: String::from(VERSION),
        }
    }
}

const SETTING_PATH: &str = "settings.json";

impl Settings {
    fn validate(&self) -> Result<(), String> {
        if !matches!(self.fps_limit, 0 | 15 | 24 | 30 | 60) {
            return Err("帧率上限无效".into());
        }
        if self
            .queues
            .values()
            .any(|queue| !(1..=1440).contains(&queue.interval))
        {
            return Err("轮换间隔须在 1 到 1440 分钟之间".into());
        }
        Ok(())
    }
}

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
            settings.validate()?;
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
    settings.validate().is_ok()
        && get_absolute_path(SETTING_PATH).is_ok_and(|path| save_json(&path, &settings).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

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
