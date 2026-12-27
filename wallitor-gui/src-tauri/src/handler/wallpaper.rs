use super::{local_metadata, resource_dir, save_json, IMPORT_PREFIX};
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
pub struct AddInfo {
    name: String,
    preview: String,
    media: String,
    description: String,
}

#[derive(Serialize, Deserialize)]
struct Info {
    media_type: String,
    description: String,
    created: i64,
    entry_point: String,
}

#[derive(Serialize, Deserialize)]
struct Opt {
    mute: bool,
}

#[derive(Serialize, Deserialize)]
struct Config {
    name: String,
    info: Info,
    option: Opt,
}

// Both edits and deletion must identify one existing entry, never an arbitrary path.
fn open_entry(root: &Path, id: &str) -> Result<(PathBuf, Config), String> {
    if id.is_empty()
        || id.starts_with(IMPORT_PREFIX)
        || id.contains(['/', '\\', ':', '\0'])
        || id.ends_with(['.', ' '])
    {
        return Err("壁纸 ID 必须是单个目录名".into());
    }
    let dir = root.join(id);
    if !local_metadata(&dir).is_ok_and(|m| m.is_dir()) {
        return Err("壁纸目录不存在或不是普通目录".into());
    }
    let path = dir.join("config.json");
    if !local_metadata(&path).is_ok_and(|m| m.is_file()) {
        return Err("该目录缺少有效的壁纸配置".into());
    }
    let data = fs::read(path).map_err(|e| format!("无法读取壁纸配置：{e}"))?;
    let config = serde_json::from_slice(&data).map_err(|e| format!("壁纸配置格式有误：{e}"))?;
    Ok((dir, config))
}

pub(super) fn delete(root: &Path, id: &str) -> Result<(), String> {
    let (dir, _) = open_entry(root, id)?;
    fs::remove_dir_all(dir).map_err(|e| format!("无法删除壁纸：{e}"))
}

fn preview_extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "gif" | "webp").then_some(ext)
}

fn stage_preview(source: &Path, staging: &Path) -> io::Result<String> {
    let ext = preview_extension(source)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "封面格式不受支持"))?;
    let name = format!("preview.{ext}");
    fs::copy(source, staging.join(&name))?;
    Ok(name)
}

fn import(root: &Path, info: AddInfo) -> io::Result<()> {
    let media = Path::new(&info.media);
    let filename = media
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "视频文件名无效"))?;
    let staging = tempfile::Builder::new()
        .prefix(IMPORT_PREFIX)
        .tempdir_in(root)?;
    let folder = staging.path();
    if !info.preview.is_empty() {
        stage_preview(Path::new(&info.preview), folder)?;
    }
    fs::create_dir(folder.join("res"))?;
    fs::copy(media, folder.join("res").join(filename))?;
    let now = Local::now();
    let config = Config {
        name: info.name,
        info: Info {
            media_type: String::from("video"),
            description: info.description,
            created: now.timestamp(),
            entry_point: String::from(filename),
        },
        option: Opt { mute: true },
    };
    save_json(&folder.join("config.json"), &config)?;
    fs::rename(folder, root.join(now.timestamp_millis().to_string()))
}

#[tauri::command]
pub async fn new_wallpaper(info: AddInfo) -> String {
    match resource_dir().and_then(|root| import(&root, info).map_err(|e| e.to_string())) {
        Ok(()) => String::from("Success"),
        Err(error) => error,
    }
}

#[derive(Deserialize)]
pub struct EditInfo {
    path: String,
    name: String,
    preview: String,
    description: String,
    mute: bool,
}

fn save_edit(dir: &Path, config: &Config, preview: &str) -> io::Result<()> {
    let config_path = dir.join("config.json");
    if preview.is_empty() {
        return save_json(&config_path, config);
    }

    // Copy first. The chosen image may be the existing cover or an external file.
    let staging = tempfile::tempdir_in(dir)?;
    let name = stage_preview(Path::new(preview), staging.path())?;
    let destination = dir.join(&name);
    let mut backups = Vec::new();
    let mut installed = false;
    let result = (|| {
        for entry in fs::read_dir(dir)? {
            let old = entry?.path();
            if old
                .file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|s| s.eq_ignore_ascii_case("preview"))
                && preview_extension(&old).is_some()
                && local_metadata(&old)?.is_file()
            {
                let backup = staging.path().join(format!("old-{}", backups.len()));
                fs::rename(&old, &backup)?;
                backups.push((old, backup));
            }
        }
        fs::rename(staging.path().join(name), &destination)?;
        installed = true;
        save_json(&config_path, config)
    })();
    if result.is_err() {
        if installed {
            let _ = fs::remove_file(destination);
        }
        let mut restored = true;
        for (old, backup) in backups {
            restored &= fs::rename(backup, old).is_ok();
        }
        if !restored {
            // Keep the original cover for recovery if another process locked the file.
            let _ = staging.keep();
        }
    }
    result
}

fn edit(root: &Path, info: EditInfo) -> Result<(), String> {
    let path = Path::new(&info.path);
    if path.parent() != Some(root) {
        return Err("壁纸不在资源库中".into());
    }
    let id = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let (dir, mut config) = open_entry(root, id)?;
    config.info.description = info.description;
    config.name = info.name;
    config.option.mute = info.mute;
    save_edit(&dir, &config, &info.preview).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn edit_wallpaper(info: EditInfo) -> bool {
    resource_dir().and_then(|root| edit(&root, info)).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reader::FileMap;
    use serde_json::json;

    fn entry(root: &Path, id: &str) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(dir.join("res")).unwrap();
        fs::write(dir.join("res/a.mp4"), b"video").unwrap();
        fs::write(dir.join("preview.jpg"), b"old").unwrap();
        let config = json!({
            "name": id,
            "info": { "media_type": "video", "description": "", "created": 1, "entry_point": "a.mp4" },
            "option": { "mute": true }
        });
        save_json(&dir.join("config.json"), &config).unwrap();
        dir
    }

    #[test]
    fn delete_by_id_only_removes_the_selected_copy() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let other = entry(&root, "1700000000");
        let original = tmp.path().join("影片.mp4");
        fs::write(&original, b"original").unwrap();
        import(
            &root,
            AddInfo {
                name: "新壁纸".into(),
                preview: String::new(),
                media: original.to_str().unwrap().into(),
                description: String::new(),
            },
        )
        .unwrap();

        let list = serde_json::to_value(FileMap::read(&root).unwrap()).unwrap();
        let files = list["files"].as_object().unwrap();
        assert_eq!(files.len(), 2);
        let key = files.keys().find(|k| Path::new(k) != other).unwrap();
        let selected = Path::new(key);
        assert!(selected.is_absolute());
        assert_eq!(
            files[key]["config.json"],
            json!(selected.join("config.json"))
        );
        let id = selected.file_name().unwrap().to_str().unwrap();
        delete(&root, id).unwrap();
        assert!(delete(&root, id).is_err());
        assert!(!selected.exists());
        assert_eq!(fs::read(original).unwrap(), b"original");
        let list = serde_json::to_value(FileMap::read(&root).unwrap()).unwrap();
        assert_eq!(list["files"].as_object().unwrap().len(), 1);
        assert!(list["files"][other.to_str().unwrap()].is_object());
    }

    #[test]
    fn failed_import_does_not_leave_a_partial_wallpaper() {
        let root = tempfile::tempdir().unwrap();
        let result = import(
            root.path(),
            AddInfo {
                name: "missing".into(),
                preview: String::new(),
                media: root.path().join("missing.mp4").to_str().unwrap().into(),
                description: String::new(),
            },
        );
        assert!(result.is_err());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
    }

    #[test]
    fn refuse_paths_and_non_wallpaper_directories() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let valid = entry(&root, "keep");
        let outside = entry(tmp.path(), "outside");
        fs::create_dir(root.join("other")).unwrap();
        fs::write(root.join("other/config.json"), "{}").unwrap();
        for id in [
            "",
            ".",
            "..",
            "../outside",
            r"..\outside",
            "keep/",
            r".\keep",
            "keep.",
            "keep ",
            "C:keep",
            "other",
            valid.to_str().unwrap(),
            outside.to_str().unwrap(),
        ] {
            assert!(delete(&root, id).is_err(), "Unexpected deletion for {id:?}");
        }
        assert!(valid.exists() && outside.exists() && root.join("other").exists());
    }

    #[cfg(unix)]
    #[test]
    fn skip_linked_entries_and_configs() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let external = entry(tmp.path(), "external");
        fs::create_dir_all(root.join("linked-config")).unwrap();
        symlink(&external, root.join("linked-dir")).unwrap();
        symlink(
            external.join("config.json"),
            root.join("linked-config/config.json"),
        )
        .unwrap();
        assert!(delete(&root, "linked-dir").is_err());
        assert!(delete(&root, "linked-config").is_err());
        assert!(external.join("config.json").exists());
        assert_eq!(
            serde_json::to_value(FileMap::read(&root).unwrap()).unwrap(),
            json!({"files": {}})
        );
    }

    #[test]
    fn edit_allows_external_images_but_only_local_destinations() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let dir = entry(&root, "local");
        let outside = entry(tmp.path(), "outside");
        let image = tmp.path().join("封面.JPEG");
        let changes = |path: &Path| EditInfo {
            path: path.to_str().unwrap().into(),
            preview: image.to_str().unwrap().into(),
            name: "edited".into(),
            description: String::new(),
            mute: false,
        };
        assert!(edit(&root, changes(&dir)).is_err());
        assert_eq!(fs::read(dir.join("preview.jpg")).unwrap(), b"old");
        assert_eq!(open_entry(&root, "local").unwrap().1.name, "local");

        fs::write(&image, b"new").unwrap();
        assert!(edit(&root, changes(&outside)).is_err());
        assert_eq!(open_entry(tmp.path(), "outside").unwrap().1.name, "outside");
        // A conflicting directory prevents installing the new cover after staging.
        let conflict = dir.join("preview.jpeg");
        fs::create_dir(&conflict).unwrap();
        assert!(edit(&root, changes(&dir)).is_err());
        assert_eq!(fs::read(dir.join("preview.jpg")).unwrap(), b"old");
        assert_eq!(open_entry(&root, "local").unwrap().1.name, "local");
        fs::remove_dir(conflict).unwrap();

        edit(&root, changes(&dir)).unwrap();
        assert_eq!(open_entry(&root, "local").unwrap().1.name, "edited");
        assert!(!dir.join("preview.jpg").exists());
        assert_eq!(fs::read(dir.join("preview.jpeg")).unwrap(), b"new");
        assert_eq!(fs::read(image).unwrap(), b"new");
    }
}
