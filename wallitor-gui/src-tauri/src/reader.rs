use crate::handler::{local_metadata, IMPORT_PREFIX};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Serialize)]
pub struct FileMap {
    // Keep the existing IPC shape: absolute directory -> file name -> absolute path.
    files: BTreeMap<String, BTreeMap<String, String>>,
}

impl FileMap {
    pub fn read(root: &Path) -> std::io::Result<Self> {
        let mut files = BTreeMap::new();
        for dir in fs::read_dir(root)? {
            let dir = dir?;
            if dir.file_name().to_string_lossy().starts_with(IMPORT_PREFIX) {
                continue;
            }
            let path = dir.path();
            if !local_metadata(&path).is_ok_and(|m| m.is_dir()) {
                continue;
            }
            let mut contents = BTreeMap::new();
            for entry in fs::read_dir(&path)? {
                let file = entry?;
                if local_metadata(&file.path()).is_ok_and(|m| m.is_file()) {
                    contents.insert(
                        file.file_name().to_string_lossy().into_owned(),
                        file.path().to_string_lossy().into_owned(),
                    );
                }
            }
            if contents.contains_key("config.json") {
                files.insert(path.to_string_lossy().into_owned(), contents);
            }
        }
        Ok(Self { files })
    }
}
