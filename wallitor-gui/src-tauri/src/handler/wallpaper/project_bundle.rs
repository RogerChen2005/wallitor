//! One binary IPC response for a local HTML project. The sandboxed iframe
//! never has to fetch a custom URI or receive access to the filesystem.
use super::project;
use std::io::{self, Read};
use std::path::Path;

const MAGIC: &[u8; 4] = b"WLP1";
const MAX_NAME_BYTES: usize = 8192;

pub(super) struct Snapshot {
    pub bytes: Vec<u8>,
    pub entry: std::ops::Range<usize>,
    pub files: usize,
    pub source_bytes: u64,
}

pub(super) fn encode(base: &Path) -> io::Result<Vec<u8>> {
    snapshot(base).map(|data| data.bytes)
}

/// WLP1, then repeated (name length u32 LE, content length u32 LE,
/// UTF-8 relative name, content). All lengths are in bytes.
pub(super) fn snapshot(base: &Path) -> io::Result<Snapshot> {
    // inspect bounds file count, file sizes and the aggregate content size.
    let files = project::inspect(base)?;
    let mut size = MAGIC.len();
    for (name, length) in &files {
        if name.len() > MAX_NAME_BYTES {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "wallitor:projectSize",
            ));
        }
        size += 8 + name.len() + *length as usize;
    }
    let mut output = Vec::with_capacity(size);
    output.extend_from_slice(MAGIC);
    let count = files.len();
    let mut entry = None;
    let mut source_bytes = 0;
    for (name, length) in files {
        // Use the checked handle and revalidate the actual bytes in case the
        // library changed between inspection and this read.
        let (_, mut file, current) = project::checked_file(base, &name)?;
        if current != length {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "wallitor:badProject",
            ));
        }
        output.extend_from_slice(&(name.len() as u32).to_le_bytes());
        output.extend_from_slice(&(length as u32).to_le_bytes());
        output.extend_from_slice(name.as_bytes());
        let start = output.len();
        output.resize(start + length as usize, 0);
        file.read_exact(&mut output[start..])?;
        if file.read(&mut [0])? != 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "wallitor:badProject",
            ));
        }
        project::check_text(&name, &output[start..])?;
        source_bytes += length;
        if name == "index.html" {
            entry = Some(start..output.len());
        }
    }
    Ok(Snapshot {
        bytes: output,
        entry: entry
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "wallitor:badProject"))?,
        files: count,
        source_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::super::html_payload;
    use serde_json::json;
    use std::fs;
    use std::path::Path;

    fn entry(root: &Path, point: &str) {
        let dir = root.join("123");
        fs::create_dir_all(dir.join("res")).unwrap();
        fs::write(
            dir.join("config.json"),
            json!({
                "info":{"entry_point":point,"media_type":"html","description":"","created":1},
                "option":{"mute":true}, "name":"Test"
            })
            .to_string(),
        )
        .unwrap();
    }

    #[test]
    fn only_the_active_project_is_encoded_with_utf8_names_and_binary_data() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        entry(root, "project-A/index.html");
        let res = root.join("123/res");
        let base = res.join("project-A");
        fs::create_dir_all(base.join("js")).unwrap();
        fs::create_dir_all(res.join("project-B")).unwrap();
        fs::write(res.join("project-B/other.js"), b"unrelated").unwrap();
        fs::write(res.join("private.js"), b"private").unwrap();
        fs::write(base.join("settings.json"), b"omitted").unwrap();
        let items: [(&str, &[u8]); 4] = [
            ("a.css", b""),
            ("index.html", b"<main></main>"),
            ("js/光 色.mjs", b"export default 42"),
            ("moon.png", b"\x89PNG\0\xff"),
        ];
        let mut expected = b"WLP1".to_vec();
        for (name, data) in items {
            fs::write(base.join(name), data).unwrap();
            expected.extend_from_slice(&(name.len() as u32).to_le_bytes());
            expected.extend_from_slice(&(data.len() as u32).to_le_bytes());
            expected.extend_from_slice(name.as_bytes());
            expected.extend_from_slice(data);
        }
        let current = "project-A/index.html";
        assert_eq!(html_payload(root, "123", current).unwrap(), expected);
        fs::write(base.join("a.css"), b"\xff").unwrap();
        assert!(html_payload(root, "123", current).is_err());
        assert!(html_payload(root, "../123", current).is_err());
        entry(root, "project-A/../private.js");
        assert!(html_payload(root, "123", "project-A/../private.js").is_err());
    }

    #[test]
    fn single_file_html_remains_raw_and_ignores_adjacent_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        entry(root, "index.html");
        let res = root.join("123/res");
        let page = "<!doctype html><title>月光</title>";
        fs::write(res.join("index.html"), page).unwrap();
        fs::write(res.join("ignored.js"), b"\xff").unwrap();
        assert_eq!(
            html_payload(root, "123", "index.html").unwrap(),
            page.as_bytes()
        );
    }
}
