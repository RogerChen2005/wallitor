pub mod apply;
pub mod file;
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

fn resource_dir() -> Result<PathBuf, String> {
    let root = get_absolute_path("resource")?;
    fs::create_dir_all(&root).map_err(|e| format!("wallitor:createLibrary|{e}"))?;
    local_metadata(&root).map_err(|e| format!("wallitor:accessLibrary|{e}"))?;
    Ok(root)
}

fn save_json(path: &Path, data: &impl serde::Serialize) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(&serde_json::to_vec(data)?)?;
    temp.persist(path)?;
    Ok(())
}
