use super::*;
use serde_json::json;
use std::io::Write;

pub(super) const MAX_COVER: u64 = 20 * 1024 * 1024;
// preview.* belongs to the user and travels with an exported package. A frame
// from the video is a disposable local cache, never a replacement for artwork.
pub(super) const AUTO_COVER: &str = ".wallitor-video-cover.jpg";

pub(super) fn valid_folder(folder: &str) -> bool {
    folder.chars().count() <= 100 && !folder.chars().any(char::is_control)
}

pub(super) fn set_options(
    root: &Path,
    id: &str,
    expected_entry: &str,
    mut option: Opt,
) -> Result<(), String> {
    let _write = writer();
    let (dir, mut config) = open_generation(root, id, expected_entry)?;
    properties::check_options(&option, &config.properties, &config.info.media_type)?;
    option.omit_defaults();
    let before = std::mem::replace(&mut config.option, option);
    let commit = || save_json(&config_path(&dir), &config).map_err(|e| e.to_string());
    if config.info.media_type == "html" {
        crate::wallpaper_api::save_legacy(
            root,
            id,
            expected_entry,
            &before.extra,
            &config.option.extra,
            commit,
        )
    } else {
        commit()
    }
}

pub(super) fn move_entries(root: &Path, ids: &[String], folder: &str) -> Result<(), String> {
    let _write = writer();
    let folder = folder.trim();
    if !valid_folder(folder) {
        return Err("wallitor:badFolder".into());
    }
    // A folder is a logical label. Its name never becomes a filesystem path.
    let mut entries = ids
        .iter()
        .map(|id| open_entry(root, id))
        .collect::<Result<Vec<_>, _>>()?;
    let mut previous = Vec::new();
    for index in 0..entries.len() {
        let (dir, config) = &mut entries[index];
        previous.push(std::mem::replace(&mut config.folder, folder.to_owned()));
        if let Err(err) = save_json(&config_path(dir), config) {
            for ((path, item), old) in entries[..index].iter_mut().zip(previous) {
                item.folder = old;
                let _ = save_json(&config_path(path), item);
            }
            return Err(err.to_string());
        }
    }
    Ok(())
}

pub(super) fn cover(dir: &Path) -> io::Result<Option<PathBuf>> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path
            .file_stem()
            .is_some_and(|s| s.eq_ignore_ascii_case("preview"))
            && preview_extension(&path).is_some()
        {
            let meta = local_metadata(&path)?;
            if !meta.is_file() || meta.len() > MAX_COVER {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "wallitor:badCover",
                ));
            }
            return Ok(Some(path));
        }
    }
    Ok(None)
}

pub(super) fn thumbnail(dir: &Path) -> Result<Vec<u8>, String> {
    if let Some(file) = cover(dir).map_err(|e| e.to_string())? {
        return fs::read(file).map_err(|e| e.to_string());
    }
    let cache = dir.join(AUTO_COVER);
    if !local_metadata(&cache).is_ok_and(|m| m.is_file() && m.len() <= MAX_COVER) {
        return Ok(vec![]);
    }
    // A concurrent update can invalidate this optional file at any time.
    Ok(fs::read(cache).unwrap_or_default())
}

pub(super) fn has_jpeg_markers(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xff, 0xd8, 0xff]) && bytes.ends_with(&[0xff, 0xd9])
}

pub(super) fn save_cover(
    root: &Path,
    id: &str,
    entry_point: &str,
    bytes: &[u8],
) -> Result<(), String> {
    if bytes.len() > MAX_COVER as usize || !has_jpeg_markers(bytes) {
        return Err("wallitor:badCover".into());
    }
    let _write = writer();
    let (dir, config) = open_entry(root, id)?;
    if !config.info.media_type.eq_ignore_ascii_case("video") {
        return Err("wallitor:mismatch".into());
    }
    // An Agent update may have replaced the source while WebView2 decoded
    // the frame. Compare under the same lock as the entry-point commit.
    let cache = dir.join(AUTO_COVER);
    if entry_point != config.info.entry_point
        || cache.exists()
        || cover(&dir).map_err(|e| e.to_string())?.is_some()
    {
        return Ok(());
    }
    let mut temp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    temp.write_all(bytes).map_err(|e| e.to_string())?;
    temp.persist_noclobber(cache).map_err(|e| e.to_string())?;
    Ok(())
}

fn check_source(path: &Path) -> Result<fs::Metadata, String> {
    if path.is_absolute() {
        if let Ok(meta) = local_metadata(path) {
            if meta.is_dir() || (meta.is_file() && meta.len() > 0) {
                return Ok(meta);
            }
        }
    }
    Err("wallitor:missingFile".into())
}

pub(crate) fn validate(path: &Path) -> Result<Value, String> {
    if check_source(path)?.is_dir() {
        let files = project::inspect(path).map_err(|e| e.to_string())?;
        let page = read_html(&path.join("index.html")).map_err(|e| e.to_string())?;
        let props = properties::from_html(&page).map_err(|e| e.to_string())?;
        let bytes = files.iter().map(|(_, len)| len).sum::<u64>();
        return Ok(
            json!({"type":"html", "project":true, "properties":props, "files":files.len(), "bytes":bytes}),
        );
    }
    if package::is_package(path) {
        return package::validate(path);
    }
    let kind = media_type(path).ok_or("wallitor:badType")?;
    let props = if kind == "html" {
        let bytes = read_html(path).map_err(|e| e.to_string())?;
        properties::from_html(&bytes).map_err(|e| e.to_string())?
    } else {
        Properties::new()
    };
    Ok(json!({"type":kind, "properties":props}))
}

// The offline preview consumes the exact payload the player would receive.
// Parse controls from that same snapshot, even if the author is still editing.
pub(crate) fn preview_snapshot(path: &Path, destination: &Path) -> Result<Value, String> {
    let (bytes, mut report) = if check_source(path)?.is_dir() {
        let data = project_bundle::snapshot(path).map_err(|e| e.to_string())?;
        let props = properties::from_html(&data.bytes[data.entry]).map_err(|e| e.to_string())?;
        (
            data.bytes,
            json!({"type":"html","project":true,"properties":props,
            "files":data.files,"bytes":data.source_bytes}),
        )
    } else if media_type(path) == Some("html") {
        let bytes = read_html(path).map_err(|e| e.to_string())?;
        let props = properties::from_html(&bytes).map_err(|e| e.to_string())?;
        (bytes, json!({"type":"html","properties":props}))
    } else {
        return Err("Snapshot requires a single HTML file or an HTML project directory".into());
    };
    let folder = destination.parent().ok_or("Missing snapshot directory")?;
    let mut tmp = tempfile::NamedTempFile::new_in(folder).map_err(|e| e.to_string())?;
    tmp.write_all(&bytes).map_err(|e| e.to_string())?;
    tmp.persist_noclobber(destination)
        .map_err(|e| e.to_string())?;
    report["snapshot"] = json!(destination);
    Ok(report)
}

pub(crate) fn add(
    path: &Path,
    name: Option<String>,
    description: String,
    tags: Vec<String>,
    preview: Option<String>,
) -> Result<String, String> {
    let directory = check_source(path)?.is_dir();
    let root = resource_dir()?;
    if !directory && package::is_package(path) {
        if name.is_some() || !description.is_empty() || !tags.is_empty() || preview.is_some() {
            return Err("A .wallitor file supplies its own metadata".into());
        }
        return package::import(&root, path);
    }
    let name = name.unwrap_or_else(|| {
        let title = if directory {
            path.file_name()
        } else {
            path.file_stem()
        };
        title.unwrap_or_default().to_string_lossy().into_owned()
    });
    if name.trim().is_empty() {
        return Err("wallitor:badName".into());
    }
    if let Some(cover) = &preview {
        if !check_source(Path::new(cover))?.is_file() {
            return Err("wallitor:badCover".into());
        }
    }
    import(
        &root,
        AddInfo {
            media: path.to_string_lossy().into_owned(),
            name,
            description,
            tags,
            preview: preview.unwrap_or_default(),
        },
    )
    .map_err(|e| e.to_string())
}

pub(crate) fn update(id: &str, path: &Path) -> Result<(), String> {
    update_in(&resource_dir()?, id, path)
}

enum Replacement {
    File(tempfile::NamedTempFile),
    Project(tempfile::TempDir),
}

impl Replacement {
    fn persist(self) -> Result<String, String> {
        match self {
            Self::Project(dir) => Ok(format!(
                "{}/index.html",
                dir.keep().file_name().unwrap().to_string_lossy()
            )),
            Self::File(file) => {
                let (_, path) = file.keep().map_err(|e| e.to_string())?;
                Ok(path.file_name().unwrap().to_string_lossy().into_owned())
            }
        }
    }
}

fn stage_file(res: &Path, path: &Path, kind: &str) -> Result<(Replacement, Properties), String> {
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .ok_or("wallitor:badType")?;
    let mut staged = tempfile::Builder::new()
        .prefix("wallpaper-")
        .rand_bytes(16)
        .suffix(&format!(".{extension}"))
        .tempfile_in(res)
        .map_err(|e| e.to_string())?;
    let props = if kind == "html" {
        let bytes = read_html(path).map_err(|e| e.to_string())?;
        let props = properties::from_html(&bytes).map_err(|e| e.to_string())?;
        staged.write_all(&bytes).map_err(|e| e.to_string())?;
        props
    } else {
        copy_media(path, &mut staged, u64::MAX).map_err(|e| e.to_string())?;
        Properties::new()
    };
    Ok((Replacement::File(staged), props))
}

// Switch the entry point with a single config replacement. The old files remain
// readable until validation, copying, and the metadata commit have all succeeded.
fn update_in(root: &Path, id: &str, path: &Path) -> Result<(), String> {
    replace(root, id, path, None)
}

pub(super) fn replace(
    root: &Path,
    id: &str,
    path: &Path,
    remote: Option<workshop::Source>,
) -> Result<(), String> {
    let directory = check_source(path)?.is_dir();
    let kind = if directory {
        "html"
    } else {
        media_type(path).ok_or("wallitor:badType")?
    };
    let (dir, original) = open_entry(root, id)?;
    let (_, old_kind) = media_path(&dir, &original)?;
    if kind != old_kind {
        return Err("wallitor:mismatch".into());
    }
    let res = dir.join("res");
    let mut project_files = None;
    let (staged, props) = if directory {
        let project = tempfile::Builder::new()
            .prefix("project-")
            .rand_bytes(16)
            .tempdir_in(&res)
            .map_err(|e| e.to_string())?;
        let (props, paths) =
            project::copy(root, path, project.path()).map_err(|e| e.to_string())?;
        project_files = Some(paths);
        (Replacement::Project(project), props)
    } else {
        stage_file(&res, path, kind)?
    };
    if let Some(source) = &remote {
        let bytes = match &staged {
            Replacement::File(file) => read_html(file.path()),
            Replacement::Project(dir) => project_bundle::snapshot(dir.path()).map(|s| s.bytes),
        }
        .map_err(|e| e.to_string())?;
        source.verify(&bytes)?;
    }
    let _write = writer();
    let (dir, mut config) = open_generation(root, id, &original.info.entry_point)?;
    let previous = deletion::generation(&res, &config)?;
    if let Some(source) = &remote {
        source.check_previous(&dir, &config)?;
    }
    // An explicit local/agent replacement detaches the workshop origin.
    config.workshop = remote;
    // Invalidate before publishing the new entry point. On a failed metadata
    // commit the old video is still intact and can regenerate its thumbnail.
    if kind == "video" {
        match fs::remove_file(dir.join(AUTO_COVER)) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => return Err(err.to_string()),
        }
    }
    // Both replacements are created exclusively inside res while the current
    // file or directory still exists. The old generation cannot be reused.
    config.info.entry_point = staged.persist()?;
    config.option.reset_script_grants();
    config.project_files = project_files;
    if let Some(Value::Object(overrides)) = config.option.extra.get_mut("params") {
        overrides.retain(|key, v| props.get(key).is_some_and(|p| p.accepts(v)));
    }
    config.properties = props;
    if let Err(err) = save_json(&config_path(&dir), &config) {
        if let Ok(staged) = deletion::generation(&res, &config) {
            let _ = staged.remove();
        }
        return Err(err.to_string());
    }
    crate::wallpaper_api::invalidate(root, id);
    let _ = previous.remove();
    Ok(())
}

pub(crate) fn export(id: &str, path: &Path) -> Result<(), String> {
    package::export(&resource_dir()?, id, path)
}

pub(crate) fn list() -> Result<Value, String> {
    list_in(&resource_dir()?)
}

fn list_in(root: &Path) -> Result<Value, String> {
    let scan =
        crate::reader::FileMap::read(root).map_err(|e| format!("wallitor:readLibrary|{e}"))?;
    let items = scan.configs.into_iter().map(|(path, c)| {
        let id = Path::new(&path).file_name().unwrap_or_default().to_string_lossy();
        json!({"id":id, "name":c.name, "type":c.info.media_type, "tags":c.tags, "folder":c.folder, "favorite":c.favorite})
    }).collect::<Vec<_>>();
    Ok(json!({"items":items,"unreadable":scan.unreadable}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_defaults_bind_on_first_import_without_a_manifest_and_stay_revoked() {
        use crate::wallpaper_api::Permissions;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        let project = tmp.path().join("project");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&project).unwrap();
        let page = project.join("index.html");
        fs::write(&page, "<script src='main.js'></script>").unwrap();
        fs::write(project.join("main.js"), "void 0").unwrap();
        for media in [&page, &project] {
            let id = import(&root, super::super::tests::add_info(media)).unwrap();
            let (dir, config) = open_entry(&root, &id).unwrap();
            let entry = config.info.entry_point;
            let review = || {
                let _guard = writer();
                let doc = html_document(&root, &id, &entry).unwrap();
                let permissions = Permissions::inspect(&root, &id, &entry, &doc).unwrap();
                (doc, permissions)
            };
            let (doc, initial) = review();
            assert!(initial.requested.is_empty() && initial.granted.is_empty());
            assert_eq!(doc.options["icon_mode"], "custom");
            assert_eq!(doc.options["sync_displays"], true);
            assert_eq!(doc.options["pointer"], true);
            assert_eq!(initial, Permissions::for_import(&entry, &doc).unwrap());
            assert_ne!(initial, Permissions::for_document(&entry, &doc).unwrap());

            if media.is_dir() {
                let asset = dir.join("res/project/main.js");
                fs::write(&asset, "void 1").unwrap();
                let (changed, revoked) = review();
                assert_ne!(revoked.digest, initial.digest);
                assert_eq!(
                    revoked,
                    Permissions::for_document(&entry, &changed).unwrap()
                );
                fs::write(asset, "void 0").unwrap();
                assert_eq!(review().1, Permissions::for_document(&entry, &doc).unwrap());
            } else {
                let disabled = serde_json::from_value(json!({
                    "mute":true, "icon_mode":"off", "sync_displays":false, "pointer":false
                }))
                .unwrap();
                set_options(&root, &id, &entry, disabled).unwrap();
                favorite(&root, &id, true).unwrap();
                let (saved, revoked) = review();
                assert_eq!(Value::Object(saved.options), json!({"params":{}}));
                assert_eq!(revoked, Permissions::for_document(&entry, &doc).unwrap());
            }
        }
    }

    #[test]
    fn only_new_imports_enable_declared_data_and_never_restore_revocations() {
        use crate::wallpaper_api::Permissions;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        fs::create_dir(&root).unwrap();
        let source = tmp.path().join("clock.html");
        fs::write(
            &source,
            include_bytes!("../../../../../skills/wallitor/templates/clock.html"),
        )
        .unwrap();
        let id = import(&root, super::super::tests::add_info(&source)).unwrap();
        let review = |id: &str| {
            let _guard = writer();
            let (_, config) = open_entry(&root, id).unwrap();
            let entry = config.info.entry_point;
            let doc = html_document(&root, id, &entry).unwrap();
            Permissions::inspect(&root, id, &entry, &doc).unwrap()
        };
        let mut initial = review(&id);
        assert_eq!(initial.granted.len(), 1);
        assert_eq!(initial.granted, initial.requested);
        {
            let _guard = writer();
            let digest = initial.digest.clone();
            initial
                .persist(&root, &id, &digest, Default::default())
                .unwrap();
        }
        assert!(review(&id).granted.is_empty());
        let path = tmp.path().join("clock.wallitor");
        package::export(&root, &id, &path).unwrap();
        let copy = package::import(&root, &path).unwrap();
        assert_eq!(review(&copy).granted, initial.requested);
        assert!(review(&id).granted.is_empty());
        update_in(&root, &id, &source).unwrap();
        assert!(review(&id).granted.is_empty());
        update_in(&root, &copy, &source).unwrap();
        assert!(review(&copy).granted.is_empty());
    }

    #[test]
    fn project_defaults_bind_to_assets_and_respect_partial_revocation() {
        use crate::wallpaper_api::Permissions;
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        let source = tmp.path().join("project");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&source).unwrap();
        fs::write(
            source.join("index.html"),
            r#"<script type="application/json" id="wallitor-api">{"apiVersion":1,"uses":["desktop.icons","audio.spectrum"]}</script>
            <script src="main.js"></script>"#,
        ).unwrap();
        fs::write(source.join("main.js"), "v1").unwrap();
        let id = import(&root, super::super::tests::add_info(&source)).unwrap();
        let _guard = writer();
        let entry = "project/index.html";
        let review = || {
            let doc = html_document(&root, &id, entry).unwrap();
            Permissions::inspect(&root, &id, entry, &doc).unwrap()
        };
        let mut initial = review();
        assert_eq!(initial.granted.len(), 2);
        let one = initial.granted.iter().take(1).copied().collect();
        let digest = initial.digest.clone();
        initial.persist(&root, &id, &digest, one).unwrap();
        assert_eq!(review().granted, initial.granted);
        assert_eq!(review().granted.len(), 1);
        let script = root.join(&id).join("res/project/main.js");
        fs::write(&script, "v2").unwrap();
        assert!(review().granted.is_empty());
        fs::write(&script, "v1").unwrap();
        assert!(review().granted.is_empty());
    }

    #[test]
    fn scans_validate_metadata_and_entry_points_without_decoding_media() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let entry = |id| super::super::tests::entry(root, id);
        let healthy = entry("中文");
        fs::rename(healthy.join("config.json"), healthy.join("Config.json")).unwrap();
        let missing = entry("missing-media");
        fs::remove_file(missing.join("res/a.mp4")).unwrap();
        fs::remove_file(entry("missing-config").join("config.json")).unwrap();
        fs::write(entry("broken-json").join("config.json"), "{").unwrap();
        fs::write(entry("empty-media").join("res/a.mp4"), "").unwrap();
        let cases = [
            ("folder", "folder", json!(42)),
            ("null-property", "properties", json!({"pace":null})),
            ("bad-title", "name", json!(" ")),
            ("bad-options", "option", json!({"mute":true,"zoom":-1})),
            (
                "missing-index",
                "info",
                json!({"created":1,"description":"","media_type":"html","entry_point":"project/index.html"}),
            ),
        ];
        let expected = 4 + cases.len();
        for (id, field, value) in cases {
            let path = entry(id).join("config.json");
            let mut data: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            data[field] = value;
            save_json(&path, &data).unwrap();
        }
        let key = healthy.to_str().unwrap();
        let gui = serde_json::to_value(crate::reader::FileMap::read(root).unwrap()).unwrap();
        let cli = list_in(root).unwrap();
        assert_eq!(gui["unreadable"], expected);
        assert_eq!(cli["unreadable"], expected);
        assert_eq!(gui["files"].as_object().unwrap().len(), 1);
        assert_eq!(
            gui["files"][key]["config.json"],
            json!(healthy.join("Config.json"))
        );
        assert_eq!(gui["configs"][key]["name"], "中文");
        assert_eq!(cli["items"].as_array().unwrap().len(), 1);
        assert_eq!(cli["items"][0]["id"], "中文");
        favorite(root, "中文", true).unwrap();
        fs::write(missing.join("res/a.mp4"), b"restored").unwrap();
        let cli = list_in(root).unwrap();
        assert_eq!(cli["unreadable"], expected - 1);
        assert_eq!(cli["items"].as_array().unwrap().len(), 2);
        assert_eq!(cli["items"][1]["favorite"], true);
        assert!(list_in(&root.join("absent-root")).is_err());
    }

    #[test]
    fn an_update_cannot_discard_unmanaged_project_assets() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        let source = tmp.path().join("source");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&source).unwrap();
        fs::write(source.join("index.html"), "old").unwrap();
        let id = import(&root, super::super::tests::add_info(&source)).unwrap();
        let extra = root.join(&id).join("res/project/private.js");
        fs::write(&extra, "keep").unwrap();
        fs::write(source.join("index.html"), "new").unwrap();
        assert_eq!(
            update_in(&root, &id, &source).unwrap_err(),
            "wallitor:unexpectedFiles"
        );
        assert_eq!(fs::read(&extra).unwrap(), b"keep");
        assert_eq!(read_media(&root, &id).unwrap(), b"old");
        fs::remove_file(extra).unwrap();
        update_in(&root, &id, &source).unwrap();
        assert_eq!(read_media(&root, &id).unwrap(), b"new");
    }

    #[test]
    fn import_a_project_replace_its_assets_then_switch_to_one_file() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        let source = tmp.path().join("project");
        fs::create_dir(&root).unwrap();
        for dir in ["js", "styles", ".git", "node_modules"] {
            fs::create_dir_all(source.join(dir)).unwrap();
        }
        let page = r#"<link href="./styles/A.css" rel="stylesheet">
           <script type="application/json" id="wallitor-properties">{"mode":{"type":"toggle","label":"Mode","default":true}}</script>
           <script src="js/光 色.js"></script>"#;
        let index = source.join("index.html");
        let script = source.join("js/光 色.js");
        fs::write(&index, page).unwrap();
        fs::write(&script, "version1").unwrap();
        fs::write(source.join("image.png"), [0xf0, 0x9d, 0xff]).unwrap();
        fs::write(source.join("styles/A.css"), "html{}").unwrap();
        for ignored in [
            ".git/secret.js",
            "node_modules/vendor.js",
            "other.html",
            ".token.js",
            "settings.json",
            "app.exe",
        ] {
            fs::write(source.join(ignored), "not for distribution").unwrap();
        }
        let receipt = validate(&source).unwrap();
        assert_eq!(receipt["files"], 4);
        assert_eq!(receipt["properties"]["mode"]["default"], true);
        let id = import(&root, super::super::tests::add_info(&source)).unwrap();
        let (dir, original) = open_entry(&root, &id).unwrap();
        let res = dir.join("res");
        assert_eq!(original.info.entry_point, "project/index.html");
        assert_eq!(read_media(&root, &id).unwrap(), page.as_bytes());
        assert_eq!(fs::read_dir(res.join("project")).unwrap().count(), 4);
        assert_eq!(
            fs::read(res.join("project/image.png")).unwrap(),
            [0xf0, 0x9d, 0xff]
        );
        let option: Opt = serde_json::from_value(json!({
            "mute":true,"params":{"mode":false},"icon_mode":"custom","sync_displays":true,
            "trail":{"kind":"custom","opacity":50},"pointer":true
        }))
        .unwrap();
        set_options(&root, &id, &original.info.entry_point, option.clone()).unwrap();

        fs::write(&script, [0xff]).unwrap();
        assert!(update_in(&root, &id, &source).is_err());
        assert_eq!(open_entry(&root, &id).unwrap().1.option.extra, option.extra);
        assert_eq!(fs::read_dir(&res).unwrap().count(), 1);
        assert_eq!(
            fs::read(res.join("project/js/光 色.js")).unwrap(),
            b"version1"
        );
        fs::write(&script, "version2").unwrap();
        update_in(&root, &id, &source).unwrap();
        let (_, current) = open_entry(&root, &id).unwrap();
        assert_eq!(current.option.extra["params"]["mode"], false);
        assert_eq!(
            current.option.extra["trail"],
            json!({"kind":"off","opacity":50})
        );
        assert!(!current.option.extra.contains_key("icon_mode"));
        assert!(!current.option.extra.contains_key("sync_displays"));
        assert!(!current.option.extra.contains_key("pointer"));
        assert_ne!(current.info.entry_point, original.info.entry_point);
        assert_eq!(
            html_payload(&root, &id, &original.info.entry_point).unwrap_err(),
            "wallitor:busy"
        );
        assert_eq!(
            set_options(&root, &id, &original.info.entry_point, option.clone()).unwrap_err(),
            "wallitor:busy"
        );
        assert!(html_payload(&root, &id, &current.info.entry_point).is_ok());
        set_options(&root, &id, &current.info.entry_point, option).unwrap();
        let generation = project::entry_directory(&current.info.entry_point).unwrap();
        assert!(generation.starts_with("project-"));
        assert!(!res.join("project").exists());
        assert_eq!(
            fs::read(res.join(generation).join("js/光 色.js")).unwrap(),
            b"version2"
        );

        // An explicit file path never imports its siblings, even for index.html.
        fs::write(&index, "standalone").unwrap();
        update_in(&root, &id, &index).unwrap();
        let (_, standalone) = open_entry(&root, &id).unwrap();
        assert_ne!(standalone.info.entry_point, current.info.entry_point);
        assert!(!standalone.option.extra.contains_key("icon_mode"));
        assert!(!standalone.option.extra.contains_key("sync_displays"));
        assert!(!standalone.option.extra.contains_key("pointer"));
        assert!(!res.join(generation).exists());
        assert_eq!(fs::read_dir(&res).unwrap().count(), 1);
        assert_eq!(read_media(&root, &id).unwrap(), b"standalone");
        update_in(&root, &id, &source).unwrap();
        assert_eq!(fs::read_dir(&res).unwrap().count(), 1);
        assert_ne!(
            open_entry(&root, &id).unwrap().1.info.entry_point,
            standalone.info.entry_point
        );
        assert_eq!(fs::read(&script).unwrap(), b"version2");
    }

    #[test]
    fn refuse_project_overlap_with_the_library_and_clean_failed_imports() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        fs::create_dir(&root).unwrap();
        let add = |path: &Path| import(&root, super::super::tests::add_info(path));
        fs::write(tmp.path().join("index.html"), "outside").unwrap();
        assert!(add(tmp.path()).is_err());
        let other = tempfile::tempdir().unwrap();
        assert!(add(other.path()).is_err());
        fs::write(other.path().join("index.html"), "page").unwrap();
        fs::write(other.path().join("style.css"), [0xff]).unwrap();
        assert!(add(other.path()).is_err());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        fs::write(root.join("index.html"), "inside").unwrap();
        assert!(add(&root).is_err());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    }

    #[test]
    fn update_preserves_id_and_valid_values_and_does_not_touch_original() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("library");
        fs::create_dir(&root).unwrap();
        let file = dir.path().join("test.html");
        let page = r#"<script type="application/json" id="wallitor-properties">{"mode":{"label":"Mode","type":"toggle","default":false}}</script>"#;
        fs::write(&file, page).unwrap();
        let id = import(&root, super::super::tests::add_info(&file)).unwrap();
        let option = serde_json::from_value(json!({
            "mute":true,"zoom":1.5,"params":{"mode":true},"icon_mode":"dim","sync_displays":true
        }))
        .unwrap();
        set_options(&root, &id, "test.html", option).unwrap();
        favorite(&root, &id, true).unwrap();
        move_entries(&root, std::slice::from_ref(&id), "Sky").unwrap();
        fs::write(&file, "").unwrap();
        assert!(update_in(&root, &id, &file).is_err());
        assert_eq!(read_media(&root, &id).unwrap(), page.as_bytes());
        fs::write(&file, format!("{page}<p>new</p>")).unwrap();
        update_in(&root, &id, &file).unwrap();
        let (_, c) = open_entry(&root, &id).unwrap();
        assert!(c.favorite);
        assert_eq!(c.folder, "Sky");
        assert_eq!(c.option.extra["params"]["mode"], true);
        assert_eq!(c.option.extra["zoom"], 1.5);
        assert_eq!(c.option.extra["icon_mode"], "dim");
        assert!(!c.option.extra.contains_key("sync_displays"));
        assert_ne!(c.info.entry_point, "test.html");
        assert_eq!(
            html_payload(&root, &id, "test.html").unwrap_err(),
            "wallitor:busy"
        );
        fs::write(&file, "plain").unwrap();
        update_in(&root, &id, &file).unwrap();
        assert_ne!(
            open_entry(&root, &id).unwrap().1.info.entry_point,
            c.info.entry_point
        );
        assert_eq!(
            open_entry(&root, &id).unwrap().1.option.extra["params"],
            json!({})
        );
        assert_eq!(fs::read(&file).unwrap(), b"plain");
    }

    #[test]
    fn disabled_desktop_options_do_not_add_unknown_keys_for_older_readers() {
        let root = tempfile::tempdir().unwrap();
        super::super::tests::entry(root.path(), "video");
        let opts = serde_json::from_value(json!({
            "mute":true,"icon_mode":"off","sync_displays":false,"pointer":false
        }))
        .unwrap();
        set_options(root.path(), "video", "a.mp4", opts).unwrap();
        assert!(open_entry(root.path(), "video")
            .unwrap()
            .1
            .option
            .extra
            .is_empty());
    }

    #[test]
    fn only_the_current_video_can_populate_its_local_cover_cache() {
        let root = tempfile::tempdir().unwrap();
        let dir = super::super::tests::entry(root.path(), "local");
        fs::remove_file(dir.join("preview.jpg")).unwrap();
        let old = [255, 216, 255, 10, 255, 217];
        let new = [255, 216, 255, 20, 255, 217];
        save_cover(root.path(), "local", "a.mp4", &old).unwrap();
        assert_eq!(thumbnail(&dir).unwrap(), old);
        assert!(cover(&dir).unwrap().is_none());
        let bundle = root.path().join("export.wallitor");
        package::export(root.path(), "local", &bundle).unwrap();
        let copy = package::import(root.path(), &bundle).unwrap();
        assert!(thumbnail(&root.path().join(copy)).unwrap().is_empty());

        let next = root.path().join("next.webm");
        fs::write(&next, b"new media").unwrap();
        update_in(root.path(), "local", &next).unwrap();
        assert!(!dir.join(AUTO_COVER).exists());
        save_cover(root.path(), "local", "a.mp4", &old).unwrap();
        assert!(thumbnail(&dir).unwrap().is_empty());
        let current = open_entry(root.path(), "local").unwrap().1.info.entry_point;
        save_cover(root.path(), "local", &current, &new).unwrap();
        save_cover(root.path(), "local", "a.mp4", &old).unwrap();
        assert_eq!(thumbnail(&dir).unwrap(), new);

        fs::write(dir.join("preview.png"), b"custom").unwrap();
        assert_eq!(thumbnail(&dir).unwrap(), b"custom");
        update_in(root.path(), "local", &next).unwrap();
        assert_eq!(thumbnail(&dir).unwrap(), b"custom");
        assert!(!dir.join(AUTO_COVER).exists());
    }

    #[test]
    fn never_replace_custom_cover_or_partially_move_incomplete_groups() {
        let root = tempfile::tempdir().unwrap();
        let dir = super::super::tests::entry(root.path(), "local");
        save_cover(root.path(), "local", "a.mp4", &[255, 216, 255, 217]).unwrap();
        assert_eq!(thumbnail(&dir).unwrap(), b"old");
        assert!(move_entries(root.path(), &["local".into(), "missing".into()], "Sky").is_err());
        assert_eq!(open_entry(root.path(), "local").unwrap().1.folder, "");
    }
}
