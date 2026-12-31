//! Single files use format 1. Format 2 adds a checked HTML project tree.
//! No archive can select a library ID, executable command or destination.
use super::*;
use serde_json::json;
use std::io::{Seek, SeekFrom, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const MAX_MANIFEST: u64 = 256 * 1024;
const MAX_VIDEO: u64 = 2 * 1024 * 1024 * 1024;
const MAX_ARCHIVE: u64 = MAX_VIDEO + library::MAX_COVER + 1024 * 1024;
const PROJECT_INDEX: &str = "project/index.html";
const BAD: &str = "wallitor:badPackage";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    version: u8,
    name: String,
    description: String,
    tags: Vec<String>,
    media: String,
    cover: Option<String>,
    option: Opt,
}

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, BAD)
}

pub(super) fn is_package(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("wallitor"))
}

fn bounded_copy(
    input: impl Read,
    output: &mut impl Write,
    expected: u64,
    sizes: std::ops::RangeInclusive<u64>,
) -> io::Result<()> {
    if !sizes.contains(&expected) || io::copy(&mut input.take(expected + 1), output)? != expected {
        return Err(invalid());
    }
    Ok(())
}

// Bound ZIP metadata before the reader allocates its entry table. The reader
// folds duplicate names, so also compare the original count after opening it.
// Neither format needs ZIP64 or a multi-disk archive.
fn open_archive(path: &Path) -> io::Result<ZipArchive<fs::File>> {
    let mut file = fs::File::open(path)?;
    let size = file.metadata()?.len();
    if !(22..=MAX_ARCHIVE).contains(&size) {
        return Err(invalid());
    }
    let mut tail = vec![0; size.min(u16::MAX as u64 + 22 + 20) as usize];
    file.seek(SeekFrom::End(-(tail.len() as i64)))?;
    file.read_exact(&mut tail)?;
    let end = tail
        .windows(22)
        .rposition(|s| s.starts_with(b"PK\x05\x06"))
        .ok_or_else(invalid)?;
    let footer = &tail[end..];
    let field = |i: usize| u16::from_le_bytes([footer[i], footer[i + 1]]) as usize;
    let count = field(10);
    let table_size = u32::from_le_bytes(footer[12..16].try_into().unwrap());
    if !(2..=project::MAX_FILES + 2).contains(&count)
        || field(4) != 0
        || field(6) != 0
        || field(8) != count
        || field(20) + 22 != footer.len()
        || table_size > 1024 * 1024
        || (end >= 20 && tail[end - 20..].starts_with(b"PK\x06\x07"))
    {
        return Err(invalid());
    }
    let table_start = (size - footer.len() as u64)
        .checked_sub(u64::from(table_size))
        .ok_or_else(invalid)?;
    let archive = ZipArchive::new(file)?;
    if archive.len() != count || archive.central_directory_start() != table_start {
        return Err(invalid());
    }
    Ok(archive)
}

fn unpack_project(
    archive: &mut ZipArchive<fs::File>,
    res: &Path,
    cover: Option<&str>,
) -> io::Result<Vec<String>> {
    // Validate the entire table before inflating any project resource. Also
    // cap compressed input in case several entries refer to the same data.
    let mut remaining = project::MAX_BYTES;
    let mut compressed = project::MAX_BYTES + 1024 * 1024;
    let mut names = std::collections::HashSet::new();
    let mut files = Vec::new();
    for index in 0..archive.len() {
        let member = archive.by_index_raw(index)?;
        let name = member.name();
        if name == "manifest.json" || Some(name) == cover {
            continue;
        }
        let relative = name.strip_prefix("project/").ok_or_else(invalid)?;
        let limit = project::validate_path(relative)?;
        let length = member.size();
        if length > limit
            || !names.insert(relative.to_lowercase())
            || names.len() > project::MAX_FILES
        {
            return Err(invalid());
        }
        remaining = remaining.checked_sub(length).ok_or_else(invalid)?;
        compressed = compressed
            .checked_sub(member.compressed_size())
            .ok_or_else(invalid)?;
        files.push((index, relative.to_owned(), length));
    }
    if !names.contains("index.html") {
        return Err(invalid());
    }
    let base = res.join("project");
    fs::create_dir(&base)?;
    for (index, relative, length) in files {
        let member = archive.by_index(index)?;
        let path = base.join(relative);
        fs::create_dir_all(path.parent().ok_or_else(invalid)?)?;
        bounded_copy(
            member,
            &mut fs::File::create_new(path)?,
            length,
            0..=project::MAX_FILE_BYTES,
        )?;
    }
    // The same checks as a directory import, including index.html and UTF-8.
    Ok(project::inspect(&base)?
        .into_iter()
        .map(|(name, _)| name)
        .collect())
}

pub(super) fn unpack(path: &Path, folder: &Path, project_only: bool) -> io::Result<Config> {
    let meta = local_metadata(path)?;
    if !is_package(path) || !meta.is_file() {
        return Err(invalid());
    }
    let mut archive = open_archive(path)?;
    for i in 0..archive.len() {
        let member = archive.by_index_raw(i)?;
        if !member.is_file() || member.encrypted() || member.name_raw() != member.name().as_bytes()
        {
            return Err(invalid());
        }
    }
    let mut data = vec![];
    let meta = archive.by_name("manifest.json")?;
    let length = meta.size();
    bounded_copy(meta, &mut data, length, 1..=MAX_MANIFEST)?;
    let mut manifest: Manifest = serde_json::from_slice(&data)?;
    if manifest.name.trim().is_empty() || (project_only && manifest.version != 2) {
        return Err(invalid());
    }
    let res = folder.join("res");
    fs::create_dir(&res)?;
    if let Some(name) = &manifest.cover {
        let ext = preview_extension(Path::new(name)).ok_or_else(invalid)?;
        let canonical = format!("preview.{ext}");
        if name != &canonical {
            return Err(invalid());
        }
        let source = archive.by_name(name)?;
        let length = source.size();
        bounded_copy(
            source,
            &mut fs::File::create(folder.join(canonical))?,
            length,
            1..=library::MAX_COVER,
        )?;
    }
    let mut project_files = None;
    let kind = match manifest.version {
        1 if archive.len() == 2 + usize::from(manifest.cover.is_some()) => {
            let media = Path::new(&manifest.media);
            let kind = media_type(media).ok_or_else(invalid)?;
            let ext = media
                .extension()
                .and_then(|s| s.to_str())
                .ok_or_else(invalid)?;
            if manifest.media != format!("wallpaper.{ext}") {
                return Err(invalid());
            }
            let source = archive.by_name(&manifest.media)?;
            let length = source.size();
            let limit = if kind == "html" {
                MAX_HTML_BYTES
            } else {
                MAX_VIDEO
            };
            bounded_copy(
                source,
                &mut fs::File::create_new(res.join(&manifest.media))?,
                length,
                1..=limit,
            )?;
            kind
        }
        2 if manifest.media == PROJECT_INDEX => {
            project_files = Some(unpack_project(
                &mut archive,
                &res,
                manifest.cover.as_deref(),
            )?);
            "html"
        }
        _ => return Err(invalid()),
    };
    let props = if kind == "html" {
        properties::from_html(&read_html(&res.join(&manifest.media))?)?
    } else {
        Properties::new()
    };
    properties::check_options(&manifest.option, &props, kind).map_err(|_| invalid())?;
    manifest.option.reset_script_grants();
    Ok(Config {
        workshop: None,
        favorite: false,
        folder: String::new(),
        tags: manifest.tags,
        name: manifest.name,
        info: Info {
            media_type: kind.to_string(),
            description: manifest.description,
            entry_point: manifest.media,
            created: Local::now().timestamp(),
        },
        properties: props,
        project_files,
        option: manifest.option,
    })
}

pub(super) fn import(root: &Path, path: &Path) -> Result<String, String> {
    let stage = tempfile::Builder::new()
        .prefix(IMPORT_PREFIX)
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    let config = unpack(path, stage.path(), false).map_err(|_| BAD.to_owned())?;
    publish_folder(root, stage.path(), config).map_err(|e| e.to_string())
}

pub(super) fn validate(path: &Path) -> Result<Value, String> {
    let stage = tempfile::tempdir().map_err(|e| e.to_string())?;
    let c = unpack(path, stage.path(), false).map_err(|_| BAD.to_owned())?;
    Ok(json!({
        "type": c.info.media_type, "name": c.name, "properties": c.properties,
        "package": true, "project": c.info.entry_point == PROJECT_INDEX
    }))
}

pub(super) fn export(root: &Path, id: &str, path: &Path) -> Result<(), String> {
    if !path.is_absolute() || !is_package(path) {
        return Err(BAD.into());
    }
    if path.try_exists().map_err(|e| e.to_string())? {
        return Err("wallitor:packageExists".into());
    }
    let (dir, config) = open_entry(root, id)?;
    let (media, kind) = media_path(&dir, &config)?;
    let preview = library::cover(&dir).map_err(|e| e.to_string())?;
    if kind == "html" {
        let html = read_html(&media).map_err(|e| e.to_string())?;
        let props = properties::from_html(&html).map_err(|e| e.to_string())?;
        properties::check_options(&config.option, &props, kind)?;
    } else {
        properties::check_options(&config.option, &Properties::new(), kind)?;
    }
    let ext = media
        .extension()
        .and_then(|s| s.to_str())
        .ok_or(BAD)?
        .to_ascii_lowercase();
    // media_path validates the current, possibly versioned, project directory.
    // Never export its local name or older versions sitting next to it.
    let project_dir =
        project::entry_directory(&config.info.entry_point).and_then(|_| media.parent());
    let mut option = config.option;
    option.reset_script_grants();
    let manifest = Manifest {
        version: if project_dir.is_some() { 2 } else { 1 },
        name: config.name,
        description: config.info.description,
        tags: config.tags,
        media: if project_dir.is_some() {
            PROJECT_INDEX.to_owned()
        } else {
            format!("wallpaper.{ext}")
        },
        cover: preview
            .as_deref()
            .and_then(preview_extension)
            .map(|e| format!("preview.{e}")),
        option,
    };
    let pack = || -> io::Result<()> {
        let mut output = tempfile::NamedTempFile::new_in(path.parent().ok_or_else(invalid)?)?;
        let mut archive = ZipWriter::new(output.as_file_mut());
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        let metadata = serde_json::to_vec(&manifest)?;
        if metadata.len() as u64 > MAX_MANIFEST {
            return Err(invalid());
        }
        archive.start_file("manifest.json", opts)?;
        archive.write_all(&metadata)?;
        if let Some(base) = project_dir {
            for (relative, length) in project::inspect(base)? {
                let (_, file, _) = project::checked_file(base, &relative)?;
                archive.start_file(format!("project/{relative}"), opts)?;
                bounded_copy(file, &mut archive, length, 0..=project::MAX_FILE_BYTES)?;
            }
        } else {
            archive.start_file(&manifest.media, opts)?;
            let file = fs::File::open(&media)?;
            let length = file.metadata()?.len();
            let limit = if kind == "html" {
                MAX_HTML_BYTES
            } else {
                MAX_VIDEO
            };
            bounded_copy(file, &mut archive, length, 1..=limit)?;
        }
        if let (Some(name), Some(file)) = (manifest.cover, preview) {
            archive.start_file(name, opts)?;
            let image = fs::File::open(file)?;
            let length = image.metadata()?.len();
            bounded_copy(image, &mut archive, length, 1..=library::MAX_COVER)?;
        }
        archive.finish()?;
        output.persist_noclobber(path)?;
        Ok(())
    };
    pack().map_err(|e| format!("{BAD}|{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn package(path: &Path, version: u8, media: &str, option: Value, files: &[(&str, &[u8])]) {
        let mut zip = ZipWriter::new(fs::File::create(path).unwrap());
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file("manifest.json", opts).unwrap();
        serde_json::to_writer(
            &mut zip,
            &json!({"version":version, "name":"Moon", "description":"", "tags":["Night"], "media":media, "option":option}),
        ).unwrap();
        for &(name, bytes) in files {
            zip.start_file(name, opts).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn project_round_trip_preserves_assets_and_keeps_desktop_grants_local() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        fs::create_dir(&root).unwrap();
        let input = dir.path().join("input.wallitor");
        let index = br#"<link href="css/main.css" rel="stylesheet"><script src="js/main.js"></script>
            <script id="wallitor-properties" type="application/json">{"stars":{"label":"Stars","type":"toggle","default":false}}</script>"#;
        let options = json!({"mute":true,"params":{"stars":true},"trail":{"kind":"custom","color":"#82ceee"},
            "icon_mode":"custom","sync_displays":true,"pointer":true});
        package(
            &input,
            2,
            PROJECT_INDEX,
            options.clone(),
            &[
                (PROJECT_INDEX, index),
                ("project/css/main.css", b"body{color:white}"),
                ("project/js/main.js", b"window.draw = () => {}"),
                ("project/js/empty.js", b""),
                ("project/img/星.png", b"\x89PNG"),
            ],
        );
        let inspection = validate(&input).unwrap();
        assert_eq!(inspection["project"], true);
        assert_eq!(inspection["properties"]["stars"]["default"], false);
        let id = import(&root, &input).unwrap();
        let (folder, mut config) = open_entry(&root, &id).unwrap();
        assert_eq!(config.info.entry_point, PROJECT_INDEX);
        assert_eq!(config.option.extra["trail"]["kind"], "off");
        assert_eq!(config.option.extra["icon_mode"], "custom");
        assert_eq!(config.option.extra["sync_displays"], true);
        assert_eq!(config.option.extra["pointer"], true);
        assert_eq!(config.option.extra["trail"]["color"], "#82ceee");
        // An Agent update may have switched the entry point. Export just that tree.
        let project = folder.join("res/project-42");
        fs::rename(folder.join("res/project"), &project).unwrap();
        fs::write(folder.join("res/old.js"), b"unrelated").unwrap();
        fs::write(folder.join("preview.jpg"), b"cover").unwrap();
        config.info.entry_point = "project-42/index.html".into();
        config.option = serde_json::from_value(options).unwrap();
        save_json(&folder.join("config.json"), &config).unwrap();
        let output = dir.path().join("out.wallitor");
        export(&root, &id, &output).unwrap();
        let mut zip = open_archive(&output).unwrap();
        let manifest: Manifest =
            serde_json::from_reader(zip.by_name("manifest.json").unwrap()).unwrap();
        assert!(!manifest.option.extra.contains_key("icon_mode"));
        assert!(!manifest.option.extra.contains_key("sync_displays"));
        assert!(!manifest.option.extra.contains_key("pointer"));
        assert_eq!(manifest.option.extra["trail"]["kind"], "off");
        // Export must leave the local user's authorization in place.
        let (_, original) = open_entry(&root, &id).unwrap();
        assert_eq!(original.option.extra["icon_mode"], "custom");
        assert_eq!(original.option.extra["sync_displays"], true);
        assert_eq!(original.option.extra["pointer"], true);
        assert_eq!(zip.len(), 7);
        assert!(zip.file_names().any(|name| name == "project/css/main.css"));
        let new_id = import(&root, &output).unwrap();
        let (copy, config) = open_entry(&root, &new_id).unwrap();
        assert_ne!(id, new_id);
        assert_eq!(read_media(&root, &new_id).unwrap(), index);
        assert_eq!(library::thumbnail(&copy).unwrap(), b"cover");
        assert_eq!(config.info.entry_point, PROJECT_INDEX);
        assert_eq!(config.option.extra["params"]["stars"], true);
        assert_eq!(config.option.extra["trail"]["kind"], "off");
        assert_eq!(config.tags, ["Night"]);
        for name in ["js/empty.js", "js/main.js", "css/main.css", "img/星.png"] {
            assert_eq!(
                fs::read(copy.join("res/project").join(name)).unwrap(),
                fs::read(project.join(name)).unwrap()
            );
        }
    }

    #[test]
    fn format_one_stays_single_file_and_disables_html_custom_trails() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("page.wallitor");
        // Package choices cannot override the host's fresh import policy.
        let options = json!({"mute":true,"trail":{"kind":"custom"},"icon_mode":"off","sync_displays":false,"pointer":false});
        package(
            &path,
            1,
            "wallpaper.html",
            options.clone(),
            &[("wallpaper.html", b"<html>")],
        );
        let id = import(dir.path(), &path).unwrap();
        let (_, config) = open_entry(dir.path(), &id).unwrap();
        assert_eq!(config.option.extra["trail"]["kind"], "off");
        assert_eq!(config.option.extra["icon_mode"], "custom");
        assert_eq!(config.option.extra["sync_displays"], true);
        assert_eq!(config.option.extra["pointer"], true);
        let output = dir.path().join("out.wallitor");
        export(dir.path(), &id, &output).unwrap();
        assert!(open_archive(&output)
            .unwrap()
            .by_name("wallpaper.html")
            .is_ok());
        package(
            &path,
            1,
            "wallpaper.mp4",
            options,
            &[("wallpaper.mp4", b"video")],
        );
        assert!(validate(&path).is_err());
        package(
            &path,
            1,
            PROJECT_INDEX,
            json!({"mute":true}),
            &[(PROJECT_INDEX, b"<html>")],
        );
        assert!(validate(&path).is_err());
    }

    #[test]
    fn invalid_projects_never_publish_partial_entries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        fs::create_dir(&root).unwrap();
        let path = dir.path().join("bad.wallitor");
        let index = (PROJECT_INDEX, b"<html>" as &[u8]);
        let attempt = |files: &[(&str, &[u8])]| {
            package(&path, 2, PROJECT_INDEX, json!({"mute":true}), files);
            assert!(import(&root, &path).is_err());
            assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        };
        for name in [
            "project/../evil.js",
            "project/../../../evil.js",
            "project//evil.js",
            r"project/..\evil.js",
            "project/C:/evil.js",
            "project/x:evil.js",
            "project/aux.js",
            "project/assets/wallpaper.exe",
            "project/other.html",
            "config.json",
            "evil.js",
        ] {
            attempt(&[index, (name, b"bad")]);
        }
        assert!(!dir.path().join("evil.js").exists());
        attempt(&[("project/missing.js", b"no index")]);
        attempt(&[index, ("project/a.css", b"\xff")]);
        attempt(&[index, ("project/A.js", b"a"), ("project/a.js", b"b")]);
        let names = (0..project::MAX_FILES)
            .map(|i| format!("project/{i}.css"))
            .collect::<Vec<_>>();
        let mut files = vec![index];
        files.extend(names.iter().map(|s| (s.as_str(), b"" as &[u8])));
        attempt(&files);
    }

    #[test]
    fn project_size_limits_are_checked_before_decompression() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("oversized.wallitor");
        for (length, count) in [
            (project::MAX_FILE_BYTES + 1, 1),
            (project::MAX_FILE_BYTES, 3),
        ] {
            package(
                &path,
                2,
                PROJECT_INDEX,
                json!({"mute":true}),
                &[
                    (PROJECT_INDEX, b"<html>"),
                    ("project/1.js", b"x"),
                    ("project/2.js", b"y"),
                    ("project/3.js", b"z"),
                ],
            );
            // Change only the uncompressed lengths in the central directory.
            // The test never needs to allocate 50 MiB or create a large ZIP.
            let mut zip = open_archive(&path).unwrap();
            let mut file = fs::OpenOptions::new().write(true).open(&path).unwrap();
            for i in 0..count {
                let offset = zip.by_index_raw(2 + i).unwrap().central_header_start();
                file.seek(SeekFrom::Start(offset + 24)).unwrap();
                file.write_all(&(length as u32).to_le_bytes()).unwrap();
            }
            drop(file);
            let mut zip = open_archive(&path).unwrap();
            assert!(unpack_project(&mut zip, dir.path(), None).is_err());
            assert!(!dir.path().join("project").exists());
        }
    }

    #[test]
    fn reject_symlinks_and_duplicate_archive_names() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bad.wallitor");
        let mut zip = ZipWriter::new(fs::File::create(&path).unwrap());
        let opts = SimpleFileOptions::default();
        zip.start_file("manifest.json", opts).unwrap();
        serde_json::to_writer(&mut zip, &json!({
            "version":2, "name":"Moon", "description":"", "tags":[], "media":PROJECT_INDEX, "option":{"mute":true}
        })).unwrap();
        zip.start_file(PROJECT_INDEX, opts).unwrap();
        zip.write_all(b"<html>").unwrap();
        zip.add_symlink("project/a.js", "../outside", opts).unwrap();
        zip.finish().unwrap();
        assert!(validate(&path).is_err());
        package(
            &path,
            2,
            PROJECT_INDEX,
            json!({"mute":true}),
            &[
                (PROJECT_INDEX, b"<html>"),
                ("project/a.js", b"a"),
                ("project/b.js", b"b"),
            ],
        );
        // ZipWriter rejects duplicate names. Simulate a producer that doesn't.
        let mut bytes = fs::read(&path).unwrap();
        let name = b"project/b.js";
        while let Some(pos) = bytes.windows(name.len()).position(|window| window == name) {
            bytes[pos + "project/".len()] = b'a';
        }
        fs::write(&path, bytes).unwrap();
        assert!(open_archive(&path).is_err());
    }

    #[test]
    fn export_and_reimport_preserve_personalization_without_local_state() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        super::super::tests::entry(&root, "old");
        favorite(&root, "old", true).unwrap();
        library::move_entries(&root, &["old".to_string()], "Local only").unwrap();
        let options = serde_json::from_value(
            json!({"mute":false,"speed":1.5,"fit":"cover","icon_mode":"dim"}),
        )
        .unwrap();
        library::set_options(&root, "old", "a.mp4", options).unwrap();
        let path = dir.path().join("星空.wallitor");
        export(&root, "old", &path).unwrap();
        assert!(export(&root, "old", &path).is_err());
        assert_eq!(validate(&path).unwrap()["type"], "video");
        let id = import(&root, &path).unwrap();
        assert_ne!(id, "old");
        let (folder, config) = open_entry(&root, &id).unwrap();
        assert!(!config.favorite && config.folder.is_empty());
        assert_eq!(config.option.extra["speed"], 1.5);
        assert_eq!(config.option.extra["icon_mode"], "dim");
        assert!(!config.option.extra.contains_key("sync_displays"));
        assert!(!config.option.extra.contains_key("pointer"));
        assert_eq!(library::thumbnail(&folder).unwrap(), b"old");
        assert_eq!(read_media(&root, &id).unwrap(), b"video");
    }

    #[test]
    fn malicious_archives_leave_no_entries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        fs::create_dir(&root).unwrap();
        let path = dir.path().join("bad.wallitor");
        for name in [
            "../bad.html",
            r"..\bad.html",
            r"C:\bad.html",
            "wallpaper.exe",
            "config.json",
        ] {
            let mut zip = ZipWriter::new(fs::File::create(&path).unwrap());
            zip.start_file("manifest.json", SimpleFileOptions::default())
                .unwrap();
            serde_json::to_writer(&mut zip,&json!({"version":1,"name":"Bad","description":"","tags":[],"media":name,"option":{"mute":true}})).unwrap();
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(b"bad").unwrap();
            zip.finish().unwrap();
            assert!(import(&root, &path).is_err());
            assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
            assert!(!dir.path().join("bad.html").exists());
        }
        assert!(bounded_copy(&b"xx"[..], &mut vec![], 1, 1..=2).is_err());
        assert!(bounded_copy(&b"xx"[..], &mut vec![], 2, 1..=1).is_err());
    }
}
