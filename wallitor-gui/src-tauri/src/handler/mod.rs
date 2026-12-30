pub mod apply;
pub mod file;
pub mod fonts;
pub mod wallpaper;

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(crate) const IMPORT_PREFIX: &str = ".wallitor-import-";

pub fn get_absolute_path(path: &str) -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("wallitor:locateApp|{e}"))?;
    let dir = exe.parent().ok_or("wallitor:locateFolder")?;
    Ok(dir.join(path))
}

// A Windows junction can look like an ordinary directory, even to is_symlink().
pub(crate) fn local_metadata(path: &Path) -> io::Result<fs::Metadata> {
    let metadata = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    let is_link = {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    };
    #[cfg(not(windows))]
    let is_link = metadata.is_symlink();

    if is_link {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "wallitor:links",
        ));
    }
    Ok(metadata)
}

pub(crate) fn resource_dir() -> Result<PathBuf, String> {
    static OPENED: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    let root = get_absolute_path("resource")?;
    open_library(&root, &OPENED).map_err(|e| format!("wallitor:readLibrary|{e}"))?;
    Ok(root)
}

fn open_library(root: &Path, opened: &std::sync::OnceLock<()>) -> io::Result<()> {
    let metadata = match local_metadata(root) {
        Err(e) if e.kind() == io::ErrorKind::NotFound && opened.get().is_none() => {
            let parent = root.parent().ok_or(io::ErrorKind::InvalidInput)?;
            if file::has_library_references(parent)? {
                return Err(e);
            }
            match fs::create_dir(root) {
                Ok(()) => {}
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
                Err(err) => return Err(err),
            }
            local_metadata(root)?
        }
        result => result?,
    };
    if !metadata.is_dir() {
        return Err(io::ErrorKind::NotADirectory.into());
    }
    let _ = opened.set(());
    Ok(())
}

pub(crate) fn save_json(path: &Path, data: &impl serde::Serialize) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(&serde_json::to_vec(data)?)?;
    temp.persist(path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::OnceLock;

    #[test]
    fn fresh_install_can_create_a_library_but_missing_data_is_not_recreated() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("resource");
        let observed = OnceLock::new();
        open_library(&root, &observed).unwrap();
        assert!(root.is_dir());
        fs::rename(&root, tmp.path().join("backup")).unwrap();
        assert!(open_library(&root, &observed).is_err());
        let settings = tmp.path().join("settings.json");
        for value in [
            serde_json::json!({"last_playback":{"screen":{"id":"1","mute":true}}}),
            serde_json::json!({"queues":{"screen":{"ids":["1"],"interval":5,"enabled":false}}}),
        ] {
            save_json(&settings, &value).unwrap();
            assert!(open_library(&root, &OnceLock::new()).is_err());
            assert!(!root.exists());
        }
        fs::rename(tmp.path().join("backup"), &root).unwrap();
        open_library(&root, &observed).unwrap();
    }
}
