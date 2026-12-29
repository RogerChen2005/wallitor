use crate::handler::{local_metadata, wallpaper, IMPORT_PREFIX};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::{fs, io};

#[derive(Default, Serialize)]
pub struct FileMap {
    // Keep the existing IPC shape: absolute directory -> file name -> absolute path.
    files: BTreeMap<String, BTreeMap<String, String>>,
    pub(crate) configs: BTreeMap<String, wallpaper::Config>,
    pub(crate) unreadable: usize,
}

impl FileMap {
    pub fn read(root: &Path) -> io::Result<Self> {
        let mut result = Self::default();
        for dir in fs::read_dir(root)? {
            // Losing the root iterator means we cannot describe the library.
            // An inaccessible child, however, must not hide healthy siblings.
            let dir = dir?;
            let path = dir.path();
            let name = dir.file_name();
            let Some(id) = name.to_str() else {
                result.unreadable += 1;
                continue;
            };
            if id.starts_with(IMPORT_PREFIX) {
                continue;
            }
            if wallpaper::deletion::retry(&path, id) {
                continue;
            }
            if result.add(root, &path, id).is_err() {
                result.unreadable += 1;
            }
        }
        Ok(result)
    }

    fn add(&mut self, root: &Path, path: &Path, id: &str) -> io::Result<()> {
        if !local_metadata(path)?.is_dir() {
            return Ok(());
        }
        let mut contents = BTreeMap::new();
        for entry in fs::read_dir(path)? {
            let file = entry?;
            if local_metadata(&file.path())?.is_file() {
                let mut name = file
                    .file_name()
                    .into_string()
                    .map_err(|_| io::ErrorKind::InvalidData)?;
                if name.eq_ignore_ascii_case("config.json") {
                    name = "config.json".into();
                }
                if contents
                    .insert(name, file.path().to_string_lossy().into_owned())
                    .is_some()
                {
                    return Err(io::ErrorKind::InvalidData.into());
                }
            }
        }
        let config = contents.get("config.json").ok_or(io::ErrorKind::NotFound)?;
        let config =
            wallpaper::listing_config(root, id, Path::new(config)).map_err(io::Error::other)?;
        let key = path.to_string_lossy().into_owned();
        self.configs.insert(key.clone(), config);
        self.files.insert(key, contents);
        Ok(())
    }
}
