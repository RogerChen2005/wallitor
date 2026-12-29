use super::{local_metadata, resource_dir, save_json, IMPORT_PREFIX};
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::ipc::Response;

pub(crate) mod library;
mod package;
mod project;
mod project_bundle;
mod properties;
use properties::Properties;

// The GUI and local agent share a single writer for config changes and ID allocation.
static WRITER: Mutex<()> = Mutex::new(());

fn writer() -> std::sync::MutexGuard<'static, ()> {
    WRITER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Deserialize)]
pub struct AddInfo {
    #[serde(default)]
    tags: Vec<String>,
    name: String,
    preview: String,
    media: String,
    #[serde(default)]
    sample: bool,
    description: String,
}

#[derive(Serialize, Deserialize)]
struct Info {
    media_type: String,
    description: String,
    created: i64,
    entry_point: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Opt {
    mute: bool,
    #[serde(flatten)]
    extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize)]
struct Config {
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    folder: String,
    #[serde(default, skip_serializing_if = "Properties::is_empty")]
    properties: Properties,
    name: String,
    info: Info,
    option: Opt,
}

fn single_name(name: &str) -> bool {
    !name.is_empty() && !name.contains(['/', '\\', ':', '\0']) && !name.ends_with(['.', ' '])
}

// Always resolve the requested entry from the library, never an arbitrary path.
fn open_entry(root: &Path, id: &str) -> Result<(PathBuf, Config), String> {
    if !single_name(id) || id.starts_with(IMPORT_PREFIX) {
        return Err("wallitor:badId".into());
    }
    let dir = root.join(id);
    if !local_metadata(&dir).is_ok_and(|m| m.is_dir()) {
        return Err("wallitor:missingFolder".into());
    }
    let path = dir.join("config.json");
    if !local_metadata(&path).is_ok_and(|m| m.is_file()) {
        return Err("wallitor:missingConfig".into());
    }
    let data = fs::read(path).map_err(|e| format!("wallitor:readConfig|{e}"))?;
    let config = serde_json::from_slice(&data).map_err(|e| format!("wallitor:parseConfig|{e}"))?;
    Ok((dir, config))
}

pub(super) fn delete(root: &Path, id: &str) -> Result<(), String> {
    let _write = writer();
    let (dir, _) = open_entry(root, id)?;
    fs::remove_dir_all(dir).map_err(|e| format!("wallitor:deleteFile|{e}"))
}

fn preview_extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "gif" | "webp").then_some(ext)
}

fn stage_preview(source: &Path, staging: &Path) -> io::Result<String> {
    if !local_metadata(source).is_ok_and(|m| m.is_file() && m.len() <= library::MAX_COVER) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "wallitor:badCover",
        ));
    }
    let ext = preview_extension(source)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "wallitor:badCover"))?;
    let name = format!("preview.{ext}");
    fs::copy(source, staging.join(&name))?;
    Ok(name)
}

const MAX_HTML_BYTES: u64 = 20 * 1024 * 1024;

fn media_type(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "html" | "htm" => Some("html"),
        "mp4" | "webm" | "mkv" | "ts" | "flv" => Some("video"),
        _ => None,
    }
}

// Apply the same checks when opening an imported page that may have changed on disk.
fn read_html(path: &Path) -> io::Result<Vec<u8>> {
    let file = fs::File::open(path)?;
    let too_large = || io::Error::new(io::ErrorKind::InvalidData, "wallitor:htmlSize");
    if file.metadata()?.len() > MAX_HTML_BYTES {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    file.take(MAX_HTML_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_HTML_BYTES {
        return Err(too_large());
    }
    let text = std::str::from_utf8(&bytes)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "wallitor:htmlEncoding"))?;
    if text.trim_start_matches('\u{feff}').trim().is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "wallitor:emptyHtml",
        ));
    }
    Ok(bytes)
}

fn media_path(dir: &Path, config: &Config) -> Result<(PathBuf, &'static str), String> {
    let filename = &config.info.entry_point;
    let project_name = project::entry_directory(filename);
    if project_name.is_none() && !single_name(filename) {
        return Err("wallitor:badEntry".into());
    }
    let kind = media_type(Path::new(filename))
        .filter(|kind| kind.eq_ignore_ascii_case(&config.info.media_type))
        .ok_or("wallitor:mismatch")?;
    let res = dir.join("res");
    if !local_metadata(&res).is_ok_and(|m| m.is_dir()) {
        return Err("wallitor:missingFile".into());
    }
    if let Some(name) = project_name {
        let index = project::asset(&res.join(name), "index.html").map_err(|e| e.to_string())?;
        return Ok((index, kind));
    }
    let media = res.join(filename);
    if !local_metadata(&media).is_ok_and(|m| m.is_file()) {
        return Err("wallitor:missingFile".into());
    }
    Ok((media, kind))
}

fn typed_path(id: &str, expected: &str) -> Result<PathBuf, String> {
    let (dir, config) = open_entry(&resource_dir()?, id)?;
    let (path, kind) = media_path(&dir, &config)?;
    if kind != expected {
        return Err("wallitor:mismatch".into());
    }
    Ok(path)
}

pub(crate) fn video_path(id: &str) -> Result<PathBuf, String> {
    typed_path(id, "video")
}

#[cfg(test)]
fn read_media(root: &Path, id: &str) -> Result<Vec<u8>, String> {
    let (dir, config) = open_entry(root, id)?;
    let (media, kind) = media_path(&dir, &config)?;
    if kind == "html" {
        read_html(&media)
    } else {
        fs::read(media)
    }
    .map_err(|e| format!("wallitor:readWallpaper|{e}"))
}

fn html_payload(root: &Path, id: &str) -> Result<Vec<u8>, String> {
    let (dir, config) = open_entry(root, id)?;
    let (media, kind) = media_path(&dir, &config)?;
    if kind != "html" {
        return Err("wallitor:mismatch".into());
    }
    if project::entry_directory(&config.info.entry_point).is_some() {
        project_bundle::encode(media.parent().ok_or("wallitor:badEntry")?)
    } else {
        read_html(&media)
    }
    .map_err(|e| format!("wallitor:readWallpaper|{e}"))
}

#[tauri::command]
pub async fn get_media(id: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || html_payload(&resource_dir()?, &id))
        .await
        .map_err(|e| format!("wallitor:readWallpaper|{e}"))?
        .map(Response::new)
}

// Keep the portable executable self-contained. Only these built-in names
// can resolve to embedded bytes, never to arbitrary paths supplied by the UI.
fn sample_files(filename: &str) -> io::Result<(&'static [u8], &'static [u8])> {
    macro_rules! sample {
        ($name:literal) => {
            Ok((
                include_bytes!(concat!("../../../../examples/", $name, ".html")),
                include_bytes!(concat!("../../../src/assets/examples/", $name, ".jpg")),
            ))
        };
    }
    match filename {
        "gargantua.html" => sample!("gargantua"),
        "fishing-village.html" => sample!("fishing-village"),
        "spring-creek.html" => sample!("spring-creek"),
        "aurora.html" => sample!("aurora"),
        "autumn-canal.html" => sample!("autumn-canal"),
        _ => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "wallitor:unknownSample",
        )),
    }
}

fn import(root: &Path, info: AddInfo) -> io::Result<String> {
    let sample = info.sample.then(|| sample_files(&info.media)).transpose()?;
    let media = Path::new(&info.media);
    let directory = sample.is_none() && local_metadata(media)?.is_dir();
    let (kind, filename) = if directory {
        ("html", "project/index.html")
    } else {
        let kind = media_type(media)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "wallitor:badType"))?;
        let filename = media
            .file_name()
            .and_then(|name| name.to_str())
            .filter(|name| single_name(name))
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "wallitor:badName"))?;
        (kind, filename)
    };
    let staging = tempfile::Builder::new()
        .prefix(IMPORT_PREFIX)
        .tempdir_in(root)?;
    let folder = staging.path();
    if !info.preview.is_empty() {
        stage_preview(Path::new(&info.preview), folder)?;
    } else if let Some((_, cover)) = sample {
        fs::write(folder.join("preview.jpg"), cover)?;
    }
    fs::create_dir(folder.join("res"))?;
    let destination = folder.join("res").join(filename);
    let properties = if directory {
        let project_dir = folder.join("res/project");
        fs::create_dir(&project_dir)?;
        project::copy(root, media, &project_dir)?
    } else if kind == "html" {
        let page = match sample {
            Some((page, _)) => page.to_vec(),
            None => read_html(media)?,
        };
        let props = properties::from_html(&page)?;
        fs::write(destination, page)?;
        props
    } else {
        fs::copy(media, destination)?;
        Properties::new()
    };
    let now = Local::now();
    let config = Config {
        favorite: false,
        folder: String::new(),
        properties,
        tags: info.tags,
        name: info.name,
        info: Info {
            media_type: kind.into(),
            description: info.description,
            created: now.timestamp(),
            entry_point: String::from(filename),
        },
        option: Opt {
            mute: true,
            extra: Map::new(),
        },
    };
    save_json(&folder.join("config.json"), &config)?;
    publish_folder(root, folder)
}

fn publish_folder(root: &Path, folder: &Path) -> io::Result<String> {
    let _write = writer();
    // Small files in one drop may finish within the same millisecond.
    let mut id = Local::now().timestamp_millis();
    while root.join(id.to_string()).try_exists()? {
        id += 1;
    }
    fs::rename(folder, root.join(id.to_string()))?;
    Ok(id.to_string())
}

#[tauri::command]
pub async fn new_wallpaper(info: AddInfo) -> String {
    match tauri::async_runtime::spawn_blocking(move || {
        resource_dir().and_then(|root| import(&root, info).map_err(|e| e.to_string()))
    })
    .await
    {
        Ok(Ok(_)) => String::from("Success"),
        Ok(Err(error)) => error,
        Err(error) => error.to_string(),
    }
}

#[derive(Deserialize)]
pub struct EditInfo {
    tags: Option<Vec<String>>,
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
    let _write = writer();
    let path = Path::new(&info.path);
    if path.parent() != Some(root) {
        return Err("wallitor:missingWallpaper".into());
    }
    let id = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let (dir, mut config) = open_entry(root, id)?;
    if let Some(tags) = info.tags {
        config.tags = tags;
    }
    config.info.description = info.description;
    config.name = info.name;
    config.option.mute = info.mute;
    save_edit(&dir, &config, &info.preview).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn edit_wallpaper(info: EditInfo) -> bool {
    resource_dir().and_then(|root| edit(&root, info)).is_ok()
}

fn favorite(root: &Path, id: &str, value: bool) -> Result<(), String> {
    let _write = writer();
    let (dir, mut config) = open_entry(root, id)?;
    config.favorite = value;
    save_edit(&dir, &config, "").map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_favorite(id: String, value: bool) -> Result<(), String> {
    favorite(&resource_dir()?, &id, value)
}

#[tauri::command]
pub async fn set_wallpaper_options(id: String, option: Opt) -> Result<(), String> {
    library::set_options(&resource_dir()?, &id, option)
}

#[tauri::command]
pub async fn move_wallpapers(ids: Vec<String>, folder: String) -> Result<(), String> {
    library::move_entries(&resource_dir()?, &ids, &folder)
}

#[tauri::command]
pub async fn get_thumbnail(id: String) -> Result<Response, String> {
    let (dir, _) = open_entry(&resource_dir()?, &id)?;
    library::thumbnail(&dir).map(Response::new)
}

#[tauri::command]
pub async fn save_video_cover(
    id: String,
    entry_point: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    library::save_cover(&resource_dir()?, &id, &entry_point, &bytes)
}

#[tauri::command]
pub async fn import_package(path: String) -> Result<String, String> {
    let root = resource_dir()?;
    tauri::async_runtime::spawn_blocking(move || package::import(&root, Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_package(id: String, path: String) -> Result<(), String> {
    let root = resource_dir()?;
    tauri::async_runtime::spawn_blocking(move || package::export(&root, &id, Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reader::FileMap;
    use serde_json::json;

    pub(super) fn entry(root: &Path, id: &str) -> PathBuf {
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

    pub(super) fn add_info(media: &Path) -> AddInfo {
        AddInfo {
            tags: Vec::new(),
            name: "新壁纸".into(),
            preview: String::new(),
            sample: false,
            media: media.to_str().unwrap().into(),
            description: String::new(),
        }
    }

    #[test]
    fn legacy_metadata_survives_favorite_and_tag_changes() {
        let root = tempfile::tempdir().unwrap();
        let dir = entry(root.path(), "local");
        let (_, config) = open_entry(root.path(), "local").unwrap();
        assert!(!config.favorite && config.tags.is_empty());
        favorite(root.path(), "local", true).unwrap();
        edit(
            root.path(),
            EditInfo {
                path: dir.to_str().unwrap().into(),
                tags: Some(vec!["风景".into(), "Night".into()]),
                name: "edited".into(),
                description: String::new(),
                preview: String::new(),
                mute: false,
            },
        )
        .unwrap();
        let (_, config) = open_entry(root.path(), "local").unwrap();
        assert!(config.favorite && !config.option.mute);
        assert_eq!(config.tags, ["风景", "Night"]);
        assert!(favorite(root.path(), "../outside", true).is_err());
    }

    #[test]
    fn samples_import_as_independent_local_copies() {
        for slug in [
            "gargantua",
            "fishing-village",
            "spring-creek",
            "aurora",
            "autumn-canal",
        ] {
            let root = tempfile::tempdir().unwrap();
            let name = format!("{slug}.html");
            let mut info = add_info(Path::new(&name));
            info.sample = true;
            import(root.path(), info).unwrap();
            let entry = fs::read_dir(root.path()).unwrap().next().unwrap().unwrap();
            let id = entry.file_name();
            let id = id.to_str().unwrap();
            let (page, cover) = sample_files(&name).unwrap();
            assert_eq!(read_media(root.path(), id).unwrap(), page);
            assert_eq!(fs::read(entry.path().join("preview.jpg")).unwrap(), cover);
            delete(root.path(), id).unwrap();
        }
        assert!(sample_files("unknown.html").is_err());
    }

    #[test]
    fn import_and_edit_single_file_html_without_copying_siblings() {
        for name in ["星空.HtMl", "clock.HTM"] {
            let root = tempfile::tempdir().unwrap();
            let source = tempfile::tempdir().unwrap();
            let page = source.path().join(name);
            let html = "\u{feff}<!doctype html><p>星空</p>";
            fs::write(&page, html).unwrap();
            fs::write(source.path().join("other.txt"), "other").unwrap();
            import(root.path(), add_info(&page)).unwrap();

            let folder = fs::read_dir(root.path())
                .unwrap()
                .next()
                .unwrap()
                .unwrap()
                .path();
            let id = folder.file_name().unwrap().to_str().unwrap();
            assert_eq!(fs::read_dir(folder.join("res")).unwrap().count(), 1);
            edit(
                root.path(),
                EditInfo {
                    tags: None,
                    path: folder.to_str().unwrap().into(),
                    name: "更新".into(),
                    description: String::new(),
                    preview: String::new(),
                    mute: true,
                },
            )
            .unwrap();
            let (_, config) = open_entry(root.path(), id).unwrap();
            assert_eq!(config.info.media_type, "html");
            assert_eq!(config.info.entry_point, name);
            assert_eq!(read_media(root.path(), id).unwrap(), html.as_bytes());

            fs::File::create(folder.join("res").join(name))
                .unwrap()
                .set_len(MAX_HTML_BYTES + 1)
                .unwrap();
            assert!(read_media(root.path(), id)
                .unwrap_err()
                .contains("wallitor:htmlSize"));
        }
    }

    #[test]
    fn reject_empty_invalid_or_oversized_html_and_unsupported_media() {
        let root = tempfile::tempdir().unwrap();
        let source = tempfile::tempdir().unwrap();
        let page = source.path().join("index.html");
        for bytes in [b"".as_slice(), "\u{feff} \n\t".as_bytes(), b"\xff"] {
            fs::write(&page, bytes).unwrap();
            assert!(import(root.path(), add_info(&page)).is_err());
        }
        fs::File::create(&page)
            .unwrap()
            .set_len(MAX_HTML_BYTES + 1)
            .unwrap();
        assert!(import(root.path(), add_info(&page))
            .unwrap_err()
            .to_string()
            .contains("wallitor:htmlSize"));
        let unsupported = source.path().join("index.html.txt");
        fs::write(&unsupported, "text").unwrap();
        assert!(import(root.path(), add_info(&unsupported)).is_err());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
    }

    #[test]
    fn read_media_requires_a_matching_local_entry_point() {
        let root = tempfile::tempdir().unwrap();
        let dir = entry(root.path(), "video");
        for name in ["a.MP4", "a.WebM", "a.mkv", "a.ts", "a.FLV"] {
            assert_eq!(media_type(Path::new(name)), Some("video"));
        }
        assert_eq!(read_media(root.path(), "video").unwrap(), b"video");
        assert!(read_media(root.path(), "../video").is_err());
        fs::write(dir.join("a.mp4"), "outside res").unwrap();
        fs::write(dir.join("res/a.html"), "<p>HTML</p>").unwrap();
        fs::write(dir.join("res/a.txt"), "unsupported").unwrap();
        let (_, mut config) = open_entry(root.path(), "video").unwrap();
        for name in ["../a.mp4", r"..\a.mp4", r"C:\a.mp4", "a.txt", "a.html"] {
            config.info.entry_point = name.into();
            save_json(&dir.join("config.json"), &config).unwrap();
            assert!(read_media(root.path(), "video").is_err(), "{name}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn refuse_links_in_media_paths() {
        use std::os::unix::fs::symlink;
        let root = tempfile::tempdir().unwrap();
        let source = tempfile::tempdir().unwrap();
        let outside = source.path().join("a.mp4");
        fs::write(&outside, "outside").unwrap();
        let res = entry(root.path(), "video").join("res");
        fs::remove_file(res.join("a.mp4")).unwrap();
        symlink(outside, res.join("a.mp4")).unwrap();
        assert!(read_media(root.path(), "video").is_err());
        fs::remove_file(res.join("a.mp4")).unwrap();
        fs::remove_dir(&res).unwrap();
        symlink(source.path(), &res).unwrap();
        assert!(read_media(root.path(), "video").is_err());
    }

    #[test]
    fn delete_by_id_only_removes_the_selected_copy() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let other = entry(&root, "1700000000");
        let original = tmp.path().join("影片.mp4");
        fs::write(&original, b"original").unwrap();
        import(&root, add_info(&original)).unwrap();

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
                tags: Vec::new(),
                name: "missing".into(),
                preview: String::new(),
                sample: false,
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
            tags: None,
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
