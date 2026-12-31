//! Deletion commits at a single same-volume rename. Reclaiming files is
//! separate and resumable, even if a sharing violation or a restart intervenes.
use super::*;
use std::collections::{BTreeMap, BTreeSet};
use std::time::SystemTime;

const PREFIX: &str = ".wallitor-delete-";
const RECEIPT: &str = "wallitor-delete-v1.json";
const ENTRY: &str = "entry";
const UNEXPECTED: &str = "wallitor:unexpectedFiles";

pub(super) fn is_pending(id: &str) -> bool {
    id.strip_prefix(PREFIX)
        .is_some_and(|s| s.len() == 16 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
}

fn error(e: io::Error) -> String {
    format!("wallitor:deleteFile|{e}")
}

// None denotes a directory. Directory timestamps change as files are reclaimed.
type Inventory = BTreeMap<PathBuf, Option<(u64, SystemTime)>>;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    directory: String,
    contents: Inventory,
}

// Paths in a receipt are only compared with entries enumerated under our
// staging directory. Never pass a path read from the receipt to a file API.
pub(super) struct Tree {
    root: PathBuf,
    contents: Inventory,
}

impl Tree {
    fn inspect(root: &Path, mut accepts: impl FnMut(&Path) -> bool) -> Result<Self, String> {
        let mut contents = Inventory::new();
        let mut pending = vec![PathBuf::new()];
        while let Some(relative) = pending.pop() {
            if !accepts(&relative) {
                return Err(UNEXPECTED.into());
            }
            let path = if relative.as_os_str().is_empty() {
                root.to_owned()
            } else {
                root.join(&relative)
            };
            let meta = local_metadata(&path).map_err(error)?;
            let stamp = if meta.is_dir() {
                for child in fs::read_dir(&path).map_err(error)? {
                    let name = child.map_err(error)?.file_name();
                    if !name.to_str().is_some_and(single_name) {
                        return Err(UNEXPECTED.into());
                    }
                    pending.push(relative.join(name));
                }
                None
            } else if meta.is_file() {
                Some((meta.len(), meta.modified().map_err(error)?))
            } else {
                return Err(UNEXPECTED.into());
            };
            contents.insert(relative, stamp);
        }
        Ok(Self {
            root: root.to_owned(),
            contents,
        })
    }

    pub(super) fn remove(self) -> io::Result<()> {
        // Children sort after parents. remove_dir refuses a directory if
        // anything appeared there after inspection.
        for (name, stamp) in self.contents.into_iter().rev() {
            let path = if name.as_os_str().is_empty() {
                self.root.clone()
            } else {
                self.root.join(&name)
            };
            if let Some((size, modified)) = stamp {
                let meta = local_metadata(&path)?;
                if !meta.is_file() || meta.len() != size || meta.modified()? != modified {
                    return Err(io::ErrorKind::InvalidData.into());
                }
                fs::remove_file(path)?;
            } else {
                fs::remove_dir(path)?;
            }
        }
        Ok(())
    }
}

// Also used for the previous generation of an Agent update. An updated HTML
// project must never recursively remove files outside its imported assets.
pub(super) fn generation(res: &Path, config: &Config) -> Result<Tree, String> {
    let entry = &config.info.entry_point;
    let Some(folder) = project::entry_directory(entry) else {
        if !single_name(entry) || media_type(Path::new(entry)).is_none() {
            return Err(UNEXPECTED.into());
        }
        let file = res.join(entry);
        if !local_metadata(&file).map_err(error)?.is_file() {
            return Err(UNEXPECTED.into());
        }
        return Tree::inspect(&file, |name| name.as_os_str().is_empty());
    };
    let base = res.join(folder);
    let legacy;
    let files = match &config.project_files {
        Some(files) => files,
        None => {
            // 1.3.0 projects have no inventory. Accept only their documented
            // project format, then reject any extra files skipped by inspect.
            legacy = project::inspect(&base)
                .map_err(|_| UNEXPECTED)?
                .into_iter()
                .map(|(name, _)| name)
                .collect();
            &legacy
        }
    };
    if files.len() > project::MAX_FILES || !files.iter().any(|p| p == "index.html") {
        return Err(UNEXPECTED.into());
    }
    let mut allowed = BTreeSet::new();
    for name in files {
        project::validate_path(name).map_err(|_| UNEXPECTED)?;
        allowed.extend(Path::new(name).ancestors().map(Path::to_owned));
    }
    Tree::inspect(&base, |name| allowed.contains(name))
}

fn inventory(dir: &Path, config: &Config) -> Result<Inventory, String> {
    media_path(dir, config)?;
    let media = generation(&dir.join("res"), config)?;
    let base = media.root.strip_prefix(dir).map_err(|_| UNEXPECTED)?;
    let mut allowed = BTreeSet::from([PathBuf::new(), PathBuf::from("res")]);
    allowed.extend(media.contents.keys().map(|name| base.join(name)));
    let mut found_config = false;
    let mut found_cover = false;
    for item in fs::read_dir(dir).map_err(error)? {
        let item = item.map_err(error)?;
        let name = item.file_name();
        if name == "res" {
            continue;
        }
        let valid = if name.eq_ignore_ascii_case("config.json") {
            !std::mem::replace(&mut found_config, true)
        } else if item
            .path()
            .file_stem()
            .is_some_and(|s| s.eq_ignore_ascii_case("preview"))
            && preview_extension(&item.path()).is_some()
        {
            !std::mem::replace(&mut found_cover, true)
        } else {
            name == library::AUTO_COVER && config.info.media_type == "video"
        };
        if !valid || !local_metadata(&item.path()).map_err(error)?.is_file() {
            return Err(UNEXPECTED.into());
        }
        allowed.insert(name.into());
    }
    if !found_config {
        return Err(UNEXPECTED.into());
    }
    Ok(Tree::inspect(dir, |name| allowed.contains(name))?.contents)
}

fn stage(root: &Path, id: &str) -> Result<PathBuf, String> {
    let (dir, config) = open_entry(root, id)?;
    let contents = inventory(&dir, &config)?;
    let staging = tempfile::Builder::new()
        .prefix(PREFIX)
        .rand_bytes(16)
        .tempdir_in(root)
        .map_err(error)?;
    let receipt = Receipt {
        directory: staging
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned(),
        contents,
    };
    let marker = staging.path().join(RECEIPT);
    let mut file = fs::File::create_new(marker).map_err(error)?;
    serde_json::to_writer(&mut file, &receipt)
        .map_err(io::Error::from)
        .map_err(error)?;
    file.sync_all().map_err(error)?;
    drop(file);
    fs::rename(dir, staging.path().join(ENTRY)).map_err(error)?;
    // From now on only the explicit receipt-based cleaner owns this directory.
    Ok(staging.keep())
}

fn clean(staging: &Path) -> Result<(), String> {
    if !local_metadata(staging).map_err(error)?.is_dir() {
        return Err(UNEXPECTED.into());
    }
    let marker = staging.join(RECEIPT);
    if !local_metadata(&marker).map_err(error)?.is_file() {
        return Err(UNEXPECTED.into());
    }
    let receipt: Receipt =
        serde_json::from_slice(&fs::read(&marker).map_err(error)?).map_err(|_| UNEXPECTED)?;
    if staging.file_name() != Some(receipt.directory.as_ref())
        || !receipt.contents.contains_key(Path::new(""))
    {
        return Err(UNEXPECTED.into());
    }
    let entry = staging.join(ENTRY);
    match local_metadata(&entry) {
        Ok(metadata) if metadata.is_dir() => {
            let remaining = Tree::inspect(&entry, |name| receipt.contents.contains_key(name))?;
            if remaining
                .contents
                .iter()
                .any(|(name, stamp)| receipt.contents.get(name) != Some(stamp))
            {
                return Err(UNEXPECTED.into());
            }
            remaining.remove().map_err(error)?;
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        _ => return Err(UNEXPECTED.into()),
    }
    fs::remove_file(marker).map_err(error)?;
    fs::remove_dir(staging).map_err(error)
}

pub(crate) fn retry(path: &Path, id: &str) -> bool {
    if !is_pending(id) {
        return false;
    }
    let _write = writer();
    let _ = clean(path);
    true
}

pub(crate) fn delete(root: &Path, id: &str) -> Result<(), String> {
    let _write = writer();
    let staging = stage(root, id)?;
    crate::wallpaper_api::invalidate(root, id);
    // After the rename the ID is gone. Cleanup failure must not tell the
    // caller to keep the old queue/layout references or delete the ID again.
    let _ = clean(&staging);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::tests::{add_info, entry};
    use super::*;
    use crate::reader::FileMap;

    #[test]
    fn nested_wallpapers_unknown_files_and_empty_directories_block_removal() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let parent = entry(root, "parent");
        let nested = entry(&parent, "nested");
        assert_eq!(delete(root, "parent").unwrap_err(), UNEXPECTED);
        assert_eq!(fs::read(nested.join("res/a.mp4")).unwrap(), b"video");
        fs::rename(&nested, root.join("restored")).unwrap();
        for name in ["notes.md", "res/other.mp4", "res/project/index.html"] {
            let extra = parent.join(name);
            fs::create_dir_all(extra.parent().unwrap()).unwrap();
            fs::write(&extra, "personal").unwrap();
            assert_eq!(delete(root, "parent").unwrap_err(), UNEXPECTED);
            assert_eq!(fs::read(&extra).unwrap(), b"personal");
            fs::remove_file(extra).unwrap();
        }
        assert_eq!(delete(root, "parent").unwrap_err(), UNEXPECTED);
        fs::remove_dir(parent.join("res/project")).unwrap();
        delete(root, "parent").unwrap();
        assert!(!parent.exists());
        assert_eq!(fs::read(root.join("restored/res/a.mp4")).unwrap(), b"video");
    }

    #[test]
    fn only_copied_project_assets_can_be_removed() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("library");
        let source = tmp.path().join("input");
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(source.join("css")).unwrap();
        fs::write(source.join("index.html"), "page").unwrap();
        fs::write(source.join("css/main.css"), "body{}").unwrap();
        let id = import(&root, add_info(&source)).unwrap();
        let dir = root.join(&id);
        let extra = dir.join("res/project/css/personal.css");
        fs::write(&extra, "keep").unwrap();
        assert_eq!(delete(&root, &id).unwrap_err(), UNEXPECTED);
        assert_eq!(fs::read(&extra).unwrap(), b"keep");
        fs::remove_file(&extra).unwrap();
        let (_, mut config) = open_entry(&root, &id).unwrap();
        config.project_files = None;
        save_json(&config_path(&dir), &config).unwrap();
        let note = dir.join("res/project/private.md");
        fs::write(&note, "keep").unwrap();
        assert_eq!(delete(&root, &id).unwrap_err(), UNEXPECTED);
        fs::remove_file(note).unwrap();
        delete(&root, &id).unwrap();
        assert!(!dir.exists());
        assert!(source.join("css/main.css").exists());
    }

    #[test]
    fn scan_resumes_only_recorded_partial_deletions_and_checks_new_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        entry(root, "gone");
        let pending = stage(root, "gone").unwrap();
        assert!(!root.join("gone").exists());
        fs::remove_file(pending.join("entry/config.json")).unwrap();
        let extra = pending.join("entry/res/notes.txt");
        fs::write(&extra, "user data").unwrap();
        let untouched = root.join(format!("{PREFIX}1234567890abcdef"));
        fs::create_dir(&untouched).unwrap();
        fs::copy(pending.join(RECEIPT), untouched.join(RECEIPT)).unwrap();
        let other = entry(&untouched, ENTRY);
        let importing = entry(root, ".wallitor-import-manual");
        let scan = FileMap::read(root).unwrap();
        assert!(scan.configs.is_empty());
        assert_eq!(scan.unreadable, 0);
        assert_eq!(fs::read(&extra).unwrap(), b"user data");
        assert!(pending.join(RECEIPT).exists());
        fs::remove_file(extra).unwrap();
        let replacement = entry(root, "gone");
        assert_eq!(FileMap::read(root).unwrap().configs.len(), 1);
        assert!(!pending.exists());
        for dir in [other, importing, replacement] {
            assert_eq!(fs::read(dir.join("res/a.mp4")).unwrap(), b"video");
        }
    }

    #[cfg(windows)]
    #[test]
    fn windows_sharing_violation_never_leaves_a_half_deleted_library_entry() {
        use std::os::windows::fs::OpenOptionsExt;
        for file in ["res/a.mp4", "preview.jpg", "config.json"] {
            let tmp = tempfile::tempdir().unwrap();
            let root = tmp.path();
            let dir = entry(root, "local");
            let lock = fs::OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(dir.join(file))
                .unwrap();
            let result = delete(root, "local");
            if result.is_err() {
                assert_eq!(fs::read(dir.join("res/a.mp4")).unwrap(), b"video");
                assert_eq!(fs::read(dir.join("preview.jpg")).unwrap(), b"old");
                open_entry(root, "local").unwrap();
            } else {
                assert!(!dir.exists());
                let pending = fs::read_dir(root).unwrap().next().unwrap().unwrap().path();
                assert!(pending.join(RECEIPT).exists());
                assert!(pending.join(ENTRY).join(file).exists());
            }
            drop(lock);
            if result.is_err() {
                delete(root, "local").unwrap();
            }
            FileMap::read(root).unwrap();
            assert_eq!(fs::read_dir(root).unwrap().count(), 0);
        }
    }
}
