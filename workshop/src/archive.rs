//! Rebuild an uploaded ZIP as a v2 Wallitor project. No uploaded filenames,
//! metadata or archive entries are ever written to the server filesystem.
use std::{
    collections::HashMap,
    io::{self, Cursor, Read, Seek, SeekFrom, Write},
};

use serde_json::json;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

use crate::error::ApiError;

const MIB: usize = 1024 * 1024;
const INPUT: usize = 20 * MIB;
const OUTPUT: usize = 24 * MIB;
const SINGLE: u64 = 20 * MIB as u64;
const TOTAL: u64 = 50 * MIB as u64;
const FILES: usize = 256;
const INDEX: &str = "project/index.html";
type Archive<'a> = ZipArchive<Cursor<&'a [u8]>>;

// ZipWriter seeks back to fill in lengths and uses the stream's logical EOF
// for its final directory. A fixed-size slice would pad every ZIP to 24 MiB.
#[derive(Default)]
struct Output(Cursor<Vec<u8>>);

impl Write for Output {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if self.0.position().saturating_add(buf.len() as u64) > OUTPUT as u64 {
            return Err(invalid());
        }
        self.0.write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}

impl Seek for Output {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        self.0.seek(pos)
    }
}

fn invalid() -> io::Error {
    io::ErrorKind::InvalidData.into()
}

// As in the desktop importer, bound the central directory *before* zip
// allocates its table. Its reader coalesces exact duplicates by filename.
fn open(input: &[u8]) -> io::Result<Archive<'_>> {
    if !(22..=INPUT).contains(&input.len()) {
        return Err(invalid());
    }
    let tail = &input[input.len().saturating_sub(u16::MAX as usize + 22 + 20)..];
    let end = tail
        .windows(22)
        .rposition(|w| w.starts_with(b"PK\x05\x06"))
        .ok_or_else(invalid)?;
    let footer = &tail[end..];
    let field = |i| u16::from_le_bytes([footer[i], footer[i + 1]]) as usize;
    let count = field(10);
    let bytes = u32::from_le_bytes(footer[12..16].try_into().unwrap()) as usize;
    if !(1..=4096).contains(&count) // Includes explicit directory markers.
        || field(4) != 0 || field(6) != 0 || field(8) != count
        || field(20) + 22 != footer.len() || bytes > MIB
        || (end >= 20 && tail[end-20..].starts_with(b"PK\x06\x07"))
    {
        return Err(invalid());
    }
    let start = input
        .len()
        .checked_sub(footer.len() + bytes)
        .ok_or_else(invalid)?;
    let zip = ZipArchive::new(Cursor::new(input))?;
    if zip.len() != count || zip.offset() != 0 || zip.central_directory_start() != start as u64 {
        return Err(invalid());
    }
    Ok(zip)
}

// Check Windows filename rules even when the workshop runs on Linux.
fn component(part: &str) -> bool {
    if part.is_empty()
        || part.ends_with([' ', '.'])
        || part.encode_utf16().count() > 255
        || part.contains(['\\', ':', '?', '#', '%', '<', '>', '|', '"', '*'])
        || part.chars().any(char::is_control)
    {
        return false;
    }
    let stem = part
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
    !["COM", "LPT"].iter().any(|p| {
        stem.strip_prefix(p).is_some_and(|n| {
            matches!(
                n,
                "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

fn extension(path: &str) -> String {
    path.rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default()
}

struct Member {
    index: usize,
    target: String,
    text: bool,
}

// Inspect the whole table, including files outside the chosen project. Apply
// the per-file and total budgets before inflating even the first entry.
fn select(zip: &mut Archive<'_>, input: &[u8], entry: &str) -> io::Result<Vec<Member>> {
    if !matches!(extension(entry).as_str(), "htm" | "html") {
        return Err(invalid());
    }
    let prefix = entry.rfind('/').map_or("", |i| &entry[..=i]);
    let mut paths = HashMap::new();
    let mut ranges = Vec::new();
    let mut members = Vec::new();
    let mut files = 0;
    let mut remaining = TOTAL;
    let central = zip.central_directory_start();
    for index in 0..zip.len() {
        let file = zip.by_index_raw(index)?;
        let name = file.name();
        let dir = name.ends_with('/');
        let path = name.strip_suffix('/').unwrap_or(name);
        let kind = file.unix_mode().unwrap_or_default() & 0o170000;
        let end = file
            .data_start()
            .checked_add(file.compressed_size())
            .ok_or_else(invalid)?;
        // zip's is_file() excludes symlinks, but not Unix devices or FIFOs.
        // DOS special attributes are also rejected (volume label/reparse point).
        let attrs = file.central_header_start() as usize + 38;
        let flags = file.header_start() as usize + 6;
        if file.encrypted()
            || input.get(flags).is_none_or(|b| b & 1 != 0)
            || input.get(attrs).is_none_or(|b| b & 0x08 != 0)
            || input.get(attrs + 1).is_none_or(|b| b & 0x04 != 0)
            || !matches!(
                file.compression(),
                CompressionMethod::Stored | CompressionMethod::Deflated
            )
            || (kind != 0 && kind != if dir { 0o040000 } else { 0o100000 })
            || (dir && file.size() != 0)
            || end > central
            || file.size() > SINGLE
            || name.len() > 4096
            || file.name_raw() != name.as_bytes()
            || !path.split('/').all(component)
            || paths.insert(path.to_lowercase(), dir).is_some()
        {
            return Err(invalid());
        }
        ranges.push((file.header_start(), end));
        if dir {
            continue;
        }
        files += 1;
        if files > FILES {
            return Err(invalid());
        }
        remaining = remaining.checked_sub(file.size()).ok_or_else(invalid)?;
        let Some(relative) = name.strip_prefix(prefix) else {
            continue;
        };
        if name
            .split('/')
            .any(|part| part.starts_with('.') || part.eq_ignore_ascii_case("node_modules"))
        {
            continue;
        }
        let (target, text) = if name == entry {
            (INDEX.to_owned(), true)
        } else {
            let text = match extension(relative).as_str() {
                "css" | "js" | "mjs" | "svg" => true,
                "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif" | "woff" | "woff2" | "ttf"
                | "otf" => false,
                _ => continue,
            };
            if relative.matches('/').count() > 8
                || relative
                    .split('/')
                    .next()
                    .is_some_and(|p| p.eq_ignore_ascii_case("index.html"))
            {
                return Err(invalid());
            }
            (format!("project/{relative}"), text)
        };
        members.push(Member {
            index,
            target,
            text,
        });
    }
    ranges.sort_unstable();
    if ranges.windows(2).any(|w| w[0].1 > w[1].0)
        || !members.iter().any(|m| m.target == INDEX)
        || paths.keys().any(|p| {
            p.match_indices('/')
                .any(|(i, _)| paths.get(&p[..i]) == Some(&false))
        })
    {
        return Err(invalid());
    }
    Ok(members)
}

fn rebuild(
    input: &[u8],
    entry: &str,
    title: &str,
    description: &str,
) -> io::Result<(Vec<u8>, String)> {
    let mut zip = open(input)?;
    let members = select(&mut zip, input, entry)?;
    if title.trim().is_empty() || title.len() + description.len() > 256 * 1024 {
        return Err(invalid());
    }
    let manifest = serde_json::to_vec(&json!({
        "version": 2, "name": title, "description": description,
        "tags": [], "media": INDEX, "option": {"mute": true}
    }))?;
    if manifest.len() > 256 * 1024 {
        return Err(invalid());
    }
    let mut writer = ZipWriter::new(Output::default());
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    writer.start_file("manifest.json", options)?;
    writer.write_all(&manifest)?;
    let mut html = None;
    for member in members {
        let file = zip.by_index(member.index)?;
        let expected = file.size();
        let mut reader = file.take(expected + 1);
        writer.start_file(&member.target, options)?;
        if member.text {
            let mut text = String::new();
            if reader.read_to_string(&mut text)? as u64 != expected {
                return Err(invalid());
            }
            writer.write_all(text.as_bytes())?;
            if member.target == INDEX {
                if text.trim_start_matches('\u{feff}').trim().is_empty() {
                    return Err(invalid());
                }
                html = Some(text);
            }
        } else if io::copy(&mut reader, &mut writer)? != expected {
            return Err(invalid());
        }
    }
    Ok((writer.finish()?.0.into_inner(), html.ok_or_else(invalid)?))
}

pub fn package(
    input: &[u8],
    entry: &str,
    title: &str,
    description: &str,
) -> Result<(Vec<u8>, String), ApiError> {
    rebuild(input, entry, title, description).map_err(|_| ApiError::InvalidPublication)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        for &(name, bytes) in entries {
            if name.ends_with('/') {
                writer.add_directory(name, options).unwrap();
            } else {
                writer.start_file(name, options).unwrap();
                writer.write_all(bytes).unwrap();
            }
        }
        writer.finish().unwrap().into_inner()
    }

    fn rejected(input: &[u8]) {
        assert!(matches!(
            package(input, "main.html", "Moon", ""),
            Err(ApiError::InvalidPublication)
        ));
    }

    #[test]
    fn nested_project_is_rebased_and_only_supported_assets_travel() {
        let html = r#"<script type="module" src="js/main.mjs"></script>"#;
        let input = archive(&[
            ("src/scene/", b""),
            ("src/scene/星光.htm", html.as_bytes()),
            ("src/scene/js/main.mjs", b"import './empty.js'"),
            ("src/scene/js/empty.js", b""),
            ("src/scene/style.css", b"body {}"),
            ("src/scene/img/星.PNG", b"\x89PNG"),
            ("src/scene/.git/info.js", b"hidden"),
            ("src/scene/node_modules/tmp.js", b"excluded"),
            ("src/scene/other.html", b"not chosen"),
            ("src/scene/notes.md", b"private"),
            ("src/scene-other/test.js", b"outside"),
            ("outside.js", b"outside"),
        ]);
        let (output, source) = package(&input, "src/scene/星光.htm", "星光", "Night").unwrap();
        assert_eq!(source, html);
        let mut result = open(&output).unwrap();
        assert_eq!(result.len(), 6);
        let manifest: serde_json::Value =
            serde_json::from_reader(result.by_name("manifest.json").unwrap()).unwrap();
        assert_eq!(
            manifest,
            json!({
                "version":2, "media":"project/index.html", "name":"星光",
                "description":"Night", "tags":[], "option":{"mute":true}
            })
        );
        for (relative, expected) in [
            ("index.html", html.as_bytes()),
            ("js/main.mjs", b"import './empty.js'"),
            ("js/empty.js", b""),
            ("style.css", b"body {}"),
            ("img/星.PNG", b"\x89PNG"),
        ] {
            let mut bytes = Vec::new();
            let mut file = result.by_name(&format!("project/{relative}")).unwrap();
            file.read_to_end(&mut bytes).unwrap();
            assert_eq!(bytes, expected);
        }
    }

    #[test]
    fn unsafe_names_collisions_links_and_invalid_text_are_rejected() {
        for bad in [
            "/a.js",
            "../bad.css",
            "a/../bad.css",
            "a//b.js",
            "./a.js",
            "a\\b.css",
            "D:/a.css",
            "%2e%2e/code.js",
            "NUL.js",
            "LPT³.js",
            "a./b.js",
            "MAIN.HTML",
            "index.html/x.js",
            "a/b/c/d/e/f/g/h/i/deep.css",
        ] {
            rejected(&archive(&[("main.html", b"<html>"), (bad, b"")]));
        }
        rejected(&archive(&[
            ("main.html", b"<html>"),
            ("a.js", b""),
            ("a.JS/b.js", b""),
        ]));
        rejected(&archive(&[
            ("main.html", b"<html>"),
            ("A.js", b""),
            ("a.js", b""),
        ]));
        rejected(&archive(&[("main.html", b"\xef\xbb\xbf  ")]));
        rejected(&archive(&[("main.html", b"<html>"), ("bad.svg", b"\xff")]));
        rejected(&archive(&[("other.html", b"<html>")]));
        let mut links = ZipWriter::new(Cursor::new(Vec::new()));
        links
            .add_symlink("main.html", "other.html", SimpleFileOptions::default())
            .unwrap();
        rejected(&links.finish().unwrap().into_inner());
    }

    #[test]
    fn encrypted_duplicate_and_misreported_entries_are_rejected() {
        let mut input = archive(&[("main.html", b"<html>")]);
        let central = open(&input).unwrap().central_directory_start() as usize;
        input[central + 8] |= 1;
        rejected(&input);
        input[central + 8] &= !1;
        input[central + 24..central + 28].copy_from_slice(&1u32.to_le_bytes());
        rejected(&input);
        input[central + 24..central + 28].copy_from_slice(&((SINGLE + 1) as u32).to_le_bytes());
        rejected(&input);
        let mut duplicate = archive(&[("main.html", b"<html>"), ("twin.html", b"<html>")]);
        for i in 0..=duplicate.len() - 9 {
            if &duplicate[i..i + 9] == b"twin.html" {
                duplicate[i..i + 9].copy_from_slice(b"main.html");
            }
        }
        rejected(&duplicate);
    }

    #[test]
    fn file_and_combined_expansion_budgets_include_ignored_files() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for i in 0..=FILES {
            let name = if i == 0 {
                "main.html".to_owned()
            } else {
                format!("{i}.txt")
            };
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(b"test").unwrap();
        }
        rejected(&zip.finish().unwrap().into_inner());
        let mut input = archive(&[
            ("main.html", b"<html>"),
            ("a.txt", b""),
            ("b.txt", b""),
            ("c.txt", b""),
        ]);
        let mut zip = open(&input).unwrap();
        let offsets: Vec<_> = (1..4)
            .map(|i| zip.by_index_raw(i).unwrap().central_header_start() as usize + 24)
            .collect();
        for offset in offsets {
            input[offset..offset + 4].copy_from_slice(&(SINGLE as u32).to_le_bytes());
        }
        rejected(&input);
    }
}
