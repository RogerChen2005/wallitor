//! Static files shared by directory import, package I/O and the in-memory player bundle.
use super::{local_metadata, properties, read_html, Properties, MAX_HTML_BYTES};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

pub(crate) const MAX_FILES: usize = 256;
pub(crate) const MAX_BYTES: u64 = 50 * 1024 * 1024;
pub(crate) const MAX_FILE_BYTES: u64 = MAX_HTML_BYTES;
const MAX_DEPTH: usize = 8;
const MAX_VISITED: usize = 4096;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "wallitor:badProject")
}

fn too_large() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "wallitor:projectSize")
}

// Only directories allocated by Wallitor may be referenced or removed as a unit.
pub(super) fn entry_directory(entry: &str) -> Option<&str> {
    let dir = entry.strip_suffix("/index.html")?;
    (dir == "project"
        || dir.strip_prefix("project-").is_some_and(|suffix| {
            !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
        }))
    .then_some(dir)
}

fn excluded(name: &str) -> bool {
    name.starts_with('.') || name.eq_ignore_ascii_case("node_modules")
}

fn component(name: &str) -> bool {
    if name.is_empty()
        || excluded(name)
        || name.ends_with([' ', '.'])
        || name.contains(['\\', ':', '?', '#', '%', '<', '>', '|', '"', '*'])
        || name.chars().any(char::is_control)
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    if matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) {
        return false;
    }
    !["COM", "LPT"].iter().any(|device| {
        stem.strip_prefix(device).is_some_and(|n| {
            matches!(
                n,
                "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

fn extension(path: &str) -> String {
    path.rsplit_once('.')
        .map(|(_, suffix)| suffix.to_ascii_lowercase())
        .unwrap_or_default()
}

fn supported(relative: &str) -> bool {
    relative == "index.html"
        || matches!(
            extension(relative).as_str(),
            "css"
                | "js"
                | "mjs"
                | "png"
                | "jpg"
                | "jpeg"
                | "webp"
                | "gif"
                | "avif"
                | "svg"
                | "woff"
                | "woff2"
                | "ttf"
                | "otf"
        )
}

pub(crate) fn validate_path(relative: &str) -> io::Result<u64> {
    if !supported(relative) || !relative.split('/').all(component) {
        return Err(invalid());
    }
    if relative.matches('/').count() > MAX_DEPTH {
        return Err(too_large());
    }
    Ok(MAX_FILE_BYTES)
}

fn text_asset(relative: &str) -> bool {
    matches!(
        extension(relative).as_str(),
        "html" | "css" | "js" | "mjs" | "svg"
    )
}

pub(crate) fn check_text(relative: &str, bytes: &[u8]) -> io::Result<()> {
    if text_asset(relative) {
        let text = std::str::from_utf8(bytes)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "wallitor:assetEncoding"))?;
        if relative == "index.html" && text.trim_start_matches('\u{feff}').trim().is_empty() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "wallitor:emptyHtml",
            ));
        }
    }
    Ok(())
}

// symlink_metadata catches symlinks and Windows reparse points. Hard links
// have ordinary file attributes and need a separate link-count check.
fn open_single(path: &Path) -> io::Result<fs::File> {
    let file = fs::File::open(path)?;
    #[cfg(windows)]
    let linked = {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: file owns this handle and the output struct lives through the call.
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        info.nNumberOfLinks > 1
    };
    #[cfg(unix)]
    let linked = {
        use std::os::unix::fs::MetadataExt;
        file.metadata()?.nlink() > 1
    };
    #[cfg(any(windows, unix))]
    if linked {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "wallitor:links",
        ));
    }
    Ok(file)
}

pub(super) fn checked_file(base: &Path, relative: &str) -> io::Result<(PathBuf, fs::File, u64)> {
    let max = validate_path(relative)?;
    let mut path = base.to_owned();
    for part in relative.split('/') {
        if !local_metadata(&path)?.is_dir() {
            return Err(invalid());
        }
        path.push(part);
    }
    if !local_metadata(&path)?.is_file() {
        return Err(invalid());
    }
    let file = open_single(&path)?;
    let len = file.metadata()?.len();
    if len > max {
        return Err(too_large());
    }
    Ok((path, file, len))
}

pub(crate) fn asset(base: &Path, relative: &str) -> io::Result<PathBuf> {
    checked_file(base, relative).map(|(path, _, _)| path)
}

pub(crate) fn inspect(base: &Path) -> io::Result<Vec<(String, u64)>> {
    scan(base, None)
}

pub(super) fn copy(
    root: &Path,
    base: &Path,
    target: &Path,
) -> io::Result<(Properties, Vec<String>)> {
    let library = root.canonicalize()?;
    let source = base.canonicalize()?;
    if source.starts_with(&library) || library.starts_with(&source) {
        return Err(invalid());
    }
    let files = scan(base, Some(target))?;
    let props = properties::from_html(&read_html(&target.join("index.html"))?)?;
    Ok((props, files.into_iter().map(|(name, _)| name).collect()))
}

fn check_and_copy(
    file: fs::File,
    len: u64,
    relative: &str,
    target: Option<&Path>,
) -> io::Result<()> {
    let mut input = file.take(len + 1);
    let mut output = if let Some(target) = target {
        let dest = target.join(relative);
        fs::create_dir_all(dest.parent().ok_or_else(invalid)?)?;
        Some(fs::File::create_new(dest)?)
    } else {
        None
    };
    if text_asset(relative) {
        let mut bytes = Vec::new();
        input.read_to_end(&mut bytes)?;
        if bytes.len() as u64 != len {
            return Err(invalid());
        }
        check_text(relative, &bytes)?;
        if let Some(out) = &mut output {
            out.write_all(&bytes)?;
        }
    } else if let Some(out) = &mut output {
        // Stream images and fonts. Inspection needs only their checked sizes.
        if io::copy(&mut input, out)? != len {
            return Err(invalid());
        }
    }
    Ok(())
}

fn scan(base: &Path, target: Option<&Path>) -> io::Result<Vec<(String, u64)>> {
    // Don't traverse arbitrary directories just to discover a missing entry.
    if !local_metadata(base)?.is_dir()
        || !base.is_absolute()
        || base.parent().is_none()
        || !local_metadata(&base.join("index.html")).is_ok_and(|m| m.is_file())
    {
        return Err(invalid());
    }
    let mut pending = vec![String::new()];
    let mut visited = 0;
    let mut files = Vec::new();
    let mut remaining = MAX_BYTES;
    let mut names = HashSet::new();
    while let Some(prefix) = pending.pop() {
        let dir = base.join(&prefix);
        if !local_metadata(&dir)?.is_dir() {
            return Err(invalid());
        }
        for entry in fs::read_dir(dir)? {
            visited += 1;
            if visited > MAX_VISITED {
                return Err(too_large());
            }
            let entry = entry?;
            let meta = local_metadata(&entry.path())?;
            let name = entry.file_name().into_string().map_err(|_| invalid())?;
            if excluded(&name) {
                continue;
            }
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_HIDDEN;
                if meta.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0 {
                    continue;
                }
            }
            let relative = format!("{prefix}{name}");
            if meta.is_dir() {
                if !component(&name) {
                    return Err(invalid());
                }
                if relative.matches('/').count() >= MAX_DEPTH {
                    return Err(too_large());
                }
                pending.push(format!("{relative}/"));
                continue;
            }
            if !meta.is_file() {
                return Err(invalid());
            }
            if !supported(&relative) {
                continue;
            }
            if files.len() == MAX_FILES {
                return Err(too_large());
            }
            if !names.insert(relative.to_lowercase()) {
                return Err(invalid());
            }
            let (_, file, len) = checked_file(base, &relative)?;
            remaining = remaining.checked_sub(len).ok_or_else(too_large)?;
            check_and_copy(file, len, &relative, target)?;
            files.push((relative, len));
        }
    }
    if !names.contains("index.html") {
        return Err(invalid());
    }
    files.sort_unstable();
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_index_and_local_static_assets_have_valid_paths() {
        for path in [
            "index.html",
            "app.js",
            "style.css",
            "a/b/夜 空.mjs",
            "img/A.PNG",
            "font/a.woff2",
        ] {
            assert_eq!(validate_path(path).unwrap(), MAX_FILE_BYTES);
        }
        for path in [
            "",
            "other.html",
            "a/index.html",
            "config.json",
            ".env.js",
            "node_modules/a.js",
            ".git/b.js",
            "/a.js",
            "./a.js",
            "x//a.js",
            "a/../b.css",
            "%2e%2e/a.js",
            "x:/a.js",
            "a.js:zone.js",
            "bad./x.js",
            "bad /a.js",
            "a.js?x=.js",
            r"dir\file.js",
            "COM1.js",
            "LPT¹.woff",
            "prn/ok.js",
            "NUL .js",
            "x/CON.bak.css",
            "a/b/c/d/e/f/g/h/i/a.js",
        ] {
            assert!(validate_path(path).is_err(), "{path}");
        }
        for entry in ["project/index.html", "project-Ab2/index.html"] {
            assert!(entry_directory(entry).is_some());
        }
        for entry in [
            "other/index.html",
            "project-/index.html",
            "project-x/z/index.html",
            "project/../index.html",
            r"project\index.html",
            "project-x/file.html",
        ] {
            assert!(entry_directory(entry).is_none(), "{entry}");
        }
    }

    #[test]
    fn enforce_text_encoding_and_limits_across_files() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        fs::write(dir.join("index.html"), "\u{feff} ").unwrap();
        let error = || inspect(dir).unwrap_err().to_string();
        assert_eq!(error(), "wallitor:emptyHtml");
        fs::write(dir.join("index.html"), "<main></main>").unwrap();
        fs::write(dir.join("a.js"), [0xff]).unwrap();
        assert_eq!(error(), "wallitor:assetEncoding");
        fs::write(dir.join("a.js"), "").unwrap();
        let large = fs::File::create(dir.join("large.png")).unwrap();
        large.set_len(MAX_FILE_BYTES + 1).unwrap();
        assert_eq!(error(), "wallitor:projectSize");
        large.set_len(MAX_FILE_BYTES).unwrap();
        for name in ["b.png", "c.png"] {
            fs::File::create(dir.join(name))
                .unwrap()
                .set_len(MAX_FILE_BYTES)
                .unwrap();
        }
        assert_eq!(error(), "wallitor:projectSize");

        let other = tempfile::tempdir().unwrap();
        let dir = other.path();
        fs::write(dir.join("index.html"), "<main></main>").unwrap();
        for n in 0..MAX_FILES {
            fs::write(dir.join(format!("{n}.css")), "").unwrap();
        }
        assert_eq!(
            inspect(dir).unwrap_err().to_string(),
            "wallitor:projectSize"
        );
    }

    #[test]
    fn reject_linked_files_during_import_and_access() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("project");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("index.html"), "page").unwrap();
        let outside = tmp.path().join("external.js");
        fs::write(&outside, "secret").unwrap();
        fs::hard_link(&outside, dir.join("linked.js")).unwrap();
        assert_eq!(inspect(&dir).unwrap_err().to_string(), "wallitor:links");
        assert!(asset(&dir, "linked.js").is_err());
        #[cfg(unix)]
        {
            fs::remove_file(dir.join("linked.js")).unwrap();
            std::os::unix::fs::symlink(tmp.path(), dir.join("escape")).unwrap();
            assert!(inspect(&dir).is_err());
            assert!(asset(&dir, "escape/external.js").is_err());
        }
    }
}
