//! The host enables the declared scope once at import. Bind decisions to the
//! exact loaded bytes (including every CSS/JS/resource in a WLP1 document).
use super::catalog::Permission;
use crate::handler::{save_json, wallpaper::HtmlDocument};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
};

pub(super) const FAILED: &str = "wallitor:permissionsFailed";
pub(super) const CHANGED: &str = "wallitor:permissionsChanged";
const INVALID: &str = "wallitor:invalidApi";

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    api_version: u32,
    uses: Vec<Permission>,
}

pub(crate) fn declaration(input: &[u8]) -> Result<Option<BTreeSet<Permission>>, &'static str> {
    let html = std::str::from_utf8(input).map_err(|_| INVALID)?;
    if !html.contains("wallitor-api") {
        return Ok(None);
    }
    let document = dom_query::Document::from(html);
    let scripts = document.select("script[id='wallitor-api']");
    if scripts.length() == 0 {
        return Ok(None);
    }
    if scripts.length() != 1
        || scripts.attr("src").is_some()
        || !scripts
            .attr("type")
            .is_some_and(|s| s.eq_ignore_ascii_case("application/json"))
    {
        return Err(INVALID);
    }
    let text = scripts.text();
    if text.len() > 4096 {
        return Err(INVALID);
    }
    let m: Manifest = serde_json::from_str(&text).map_err(|_| INVALID)?;
    let len = m.uses.len();
    let uses: BTreeSet<_> = m.uses.into_iter().collect();
    if m.api_version != 1 || uses.len() != len {
        return Err(INVALID);
    }
    Ok(Some(uses))
}

// Desktop properties are independent of the manifest's optional channels.
// Keep the old "cursor" field bound exclusively to the custom trail setting.
#[derive(Serialize, Deserialize, Default, Clone, Copy, PartialEq, Eq, Debug)]
pub(super) struct Legacy {
    cursor: bool,
    #[serde(default)]
    pointer: bool,
    areas: bool,
    sync: bool,
}

impl Legacy {
    pub fn for_options(options: &Map<String, Value>) -> Self {
        Self {
            cursor: options.get("trail").is_some_and(|t| t["kind"] == "custom"),
            pointer: options.get("pointer").is_some_and(|v| v == true),
            areas: options.get("icon_mode").is_some_and(|v| v == "custom"),
            sync: options.get("sync_displays").is_some_and(|v| v == true),
        }
    }
    pub fn filter(self, options: &mut Map<String, Value>) {
        if !self.cursor {
            options.remove("trail");
        }
        if !self.pointer {
            options.remove("pointer");
        }
        if !self.areas {
            options.remove("icon_mode");
        }
        if !self.sync {
            options.remove("sync_displays");
        }
    }
    pub fn update(self, old: Self, next: Self) -> Self {
        // Changing a color or slider must never reauthorize replaced code.
        Self {
            cursor: next.cursor && (self.cursor || !old.cursor),
            pointer: next.pointer && (self.pointer || !old.pointer),
            areas: next.areas && (self.areas || !old.areas),
            sync: next.sync && (self.sync || !old.sync),
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Permissions {
    #[serde(skip)]
    pub(super) legacy: Legacy,
    pub requested: BTreeSet<Permission>,
    pub granted: BTreeSet<Permission>,
    pub digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Grant {
    digest: String,
    granted: BTreeSet<Permission>,
    #[serde(default)]
    legacy: Legacy,
}
type Grants = BTreeMap<String, Grant>;

#[cfg(test)]
fn path() -> Option<PathBuf> {
    static STORE: std::sync::OnceLock<tempfile::TempDir> = std::sync::OnceLock::new();
    Some(
        STORE
            .get_or_init(|| tempfile::tempdir().unwrap())
            .path()
            .join("test-grants.json"),
    )
}

#[cfg(not(test))]
fn path() -> Option<PathBuf> {
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Wallitor");
    dir.is_absolute().then(|| dir.join("permissions-v1.json"))
}

fn key(root: &Path, id: &str) -> String {
    let mut hash = Sha256::new();
    hash.update(root.as_os_str().as_encoded_bytes());
    hash.update([0]);
    hash.update(id.as_bytes());
    hex::encode(hash.finalize())
}

fn load(file: &Path) -> Result<Grants, &'static str> {
    match fs::read(file) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| FAILED),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Grants::new()),
        Err(_) => Err(FAILED),
    }
}

fn write(file: &Path, entries: &Grants) -> Result<(), &'static str> {
    fs::create_dir_all(file.parent().ok_or(FAILED)?).map_err(|_| FAILED)?;
    save_json(file, entries).map_err(|_| FAILED)
}

// The library's writer lock serializes all reads, replacements and revocations.
pub(super) fn remove(root: &Path, id: &str) {
    if let Some(file) = path() {
        forget(&file, &key(root, id));
    }
}
fn forget(file: &Path, index: &str) {
    if let Ok(mut entries) = load(file) {
        if entries.remove(index).is_some() {
            let _ = write(file, &entries);
        }
    }
}

impl Permissions {
    pub fn inspect(
        root: &Path,
        id: &str,
        entry: &str,
        doc: &HtmlDocument,
    ) -> Result<Self, &'static str> {
        Self::from_file(path().as_deref(), &key(root, id), entry, doc)
    }

    pub(crate) fn for_document(entry: &str, doc: &HtmlDocument) -> Result<Self, &'static str> {
        let requested = declaration(&doc.bytes[doc.entry.clone()])?.unwrap_or_default();
        let mut hash = Sha256::new();
        hash.update(b"wallitor-api-v1\0");
        hash.update(entry.as_bytes());
        hash.update([0]);
        hash.update(&doc.bytes);
        Ok(Self {
            requested,
            granted: BTreeSet::new(),
            legacy: Legacy::default(),
            digest: hex::encode(hash.finalize()),
        })
    }

    // Bind the host's staged defaults to the exact payload, even for pages
    // without a wallitor-api declaration. Never import a custom trail grant.
    pub(crate) fn for_import(entry: &str, doc: &HtmlDocument) -> Result<Self, &'static str> {
        let mut permissions = Self::for_document(entry, doc)?;
        permissions.legacy = Legacy {
            cursor: false,
            ..Legacy::for_options(&doc.options)
        };
        Ok(permissions)
    }

    // Only the publication of a new library item may set defaults. A missing
    // record at read time can also mean a replacement or a lost grant store.
    pub(crate) fn enable_import_defaults(
        mut self,
        root: &Path,
        id: &str,
    ) -> Result<(), &'static str> {
        let digest = self.digest.clone();
        self.persist(root, id, &digest, self.requested.clone())
    }

    fn from_file(
        file: Option<&Path>,
        index: &str,
        entry: &str,
        doc: &HtmlDocument,
    ) -> Result<Self, &'static str> {
        let Self {
            mut granted,
            mut legacy,
            requested,
            digest,
        } = Self::for_document(entry, doc)?;
        if let Some((file, mut all)) = file.and_then(|f| load(f).ok().map(|entries| (f, entries))) {
            // A pointer setting identifies a post-1.3.x config. Losing its
            // grant store must not cause a legacy migration of the defaults.
            let configured = if doc.options.contains_key("pointer") {
                Legacy::default()
            } else {
                Legacy::for_options(&doc.options)
            };
            match all.remove(index) {
                Some(old) if old.digest == digest => {
                    granted = old.granted;
                    legacy = old.legacy;
                }
                prior if prior.is_some() || configured != Legacy::default() => {
                    // Migrate existing 1.3.x controls on first use. After
                    // a payload change keep an explicit *empty* binding.
                    let initial = if prior.is_none() {
                        configured
                    } else {
                        Legacy::default()
                    };
                    all.insert(
                        index.into(),
                        Grant {
                            digest: digest.clone(),
                            granted: BTreeSet::new(),
                            legacy: initial,
                        },
                    );
                    if write(file, &all).is_ok() {
                        legacy = initial;
                    }
                }
                _ => {}
            }
        }
        granted.retain(|p| requested.contains(p));
        Ok(Self {
            legacy,
            requested,
            granted,
            digest,
        })
    }

    pub fn persist(
        &mut self,
        root: &Path,
        id: &str,
        digest: &str,
        selected: BTreeSet<Permission>,
    ) -> Result<(), &'static str> {
        self.save(&path().ok_or(FAILED)?, &key(root, id), digest, selected)
    }

    fn save(
        &mut self,
        file: &Path,
        index: &str,
        digest: &str,
        selected: BTreeSet<Permission>,
    ) -> Result<(), &'static str> {
        if digest != self.digest || !selected.is_subset(&self.requested) {
            return Err(CHANGED);
        }
        let mut all = load(file)?;
        all.insert(
            index.into(),
            Grant {
                digest: self.digest.clone(),
                granted: selected.clone(),
                legacy: self.legacy,
            },
        );
        write(file, &all)?;
        self.granted = selected;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Permission::*;
    const DECL: &str = r#"<script id="wallitor-api" type="application/json">{"apiVersion":1,"uses":["desktop.icons","audio.spectrum"]}</script>"#;

    #[test]
    fn declarations_are_inert_unique_and_strict() {
        assert_eq!(declaration(format!("<!-- {DECL} -->").as_bytes()), Ok(None));
        assert_eq!(
            declaration(DECL.as_bytes()),
            Ok(Some(BTreeSet::from([Icons, Audio])))
        );
        for bad in [
            DECL.repeat(2),
            DECL.replace("desktop.icons", "apps.list"),
            DECL.replace("desktop.icons", "audio.spectrum"),
            DECL.replace(":1", ":2"),
            DECL.replace("application/json", "text/javascript"),
            DECL.replace("uses", "granted"),
            DECL.replace("<script", "<script src='x'"),
        ] {
            assert_eq!(declaration(bad.as_bytes()), Err(INVALID))
        }
    }

    #[test]
    fn migrate_legacy_once_and_require_explicit_opt_in_for_replaced_code() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("grants.json");
        let root = tmp.path().join("library");
        let dir = root.join("123");
        let project = dir.join("res/project-A");
        fs::create_dir_all(&project).unwrap();
        let current = "project-A/index.html";
        let config = serde_json::json!({
            "info":{"entry_point":current,"media_type":"html","description":"","created":1},
            "name":"Test",
            "option":{"mute":true,"icon_mode":"custom","sync_displays":true,"trail":{"kind":"custom"}}
        });
        fs::write(dir.join("config.json"), config.to_string()).unwrap();
        fs::write(project.join("index.html"), DECL).unwrap();
        fs::write(project.join("script.js"), b"void 1").unwrap();
        let read = || {
            let doc = crate::handler::wallpaper::html_document(&root, "123", current).unwrap();
            Permissions::from_file(Some(&path), "id", current, &doc).unwrap()
        };
        let mut old = read();
        let configured = Legacy {
            cursor: true,
            pointer: false,
            areas: true,
            sync: true,
        };
        assert_eq!(old.legacy, configured);
        assert!(old.granted.is_empty());
        old.save(&path, "id", &old.digest.clone(), BTreeSet::from([Audio]))
            .unwrap();
        assert!(read().granted.contains(&Audio));
        fs::write(project.join("script.js"), b"void 2").unwrap();
        let replaced = read();
        assert_ne!(old.digest, replaced.digest);
        assert!(replaced.granted.is_empty());
        assert_eq!(replaced, read());
        let mut options = config["option"].as_object().unwrap().clone();
        replaced.legacy.filter(&mut options);
        assert_eq!(options.len(), 1);
        let empty = Legacy::default();
        assert_eq!(replaced.legacy.update(configured, configured), empty);
        assert_eq!(replaced.legacy.update(empty, configured), configured);
    }

    #[test]
    fn independent_pointer_grant_is_never_migrated_or_restored_by_unrelated_edits() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("grants.json");
        let mut doc = HtmlDocument {
            bytes: b"<canvas>".to_vec(),
            entry: 0..8,
            options: serde_json::from_value(serde_json::json!({
                "pointer":true,"trail":{"kind":"stars"},"sync_displays":true,"icon_mode":"custom"
            }))
            .unwrap(),
        };
        let read =
            |d: &HtmlDocument| Permissions::from_file(Some(&path), "id", "index.html", d).unwrap();
        let mut p = read(&doc);
        let off = Legacy::default();
        let on = Legacy::for_options(&doc.options);
        assert_eq!(p.legacy, off);
        assert!(on.pointer && !on.cursor);
        let old: Legacy =
            serde_json::from_str(r#"{"cursor":true,"areas":false,"sync":false}"#).unwrap();
        assert!(old.cursor && !old.pointer);
        p.legacy = p.legacy.update(off, on);
        p.save(&path, "id", &p.digest.clone(), BTreeSet::new())
            .unwrap();
        assert_eq!(read(&doc).legacy, on);
        assert_eq!(on.update(on, off), off);
        doc.bytes[1] = b'C';
        let replaced = read(&doc).legacy;
        assert_eq!(replaced, off);
        assert_eq!(replaced.update(on, on), off);
        replaced.filter(&mut doc.options);
        assert!(!doc.options.contains_key("pointer"));
        assert!(!doc.options.contains_key("sync_displays"));
        assert!(!doc.options.contains_key("icon_mode"));
    }

    #[test]
    fn page_without_api_declaration_returns_an_empty_review() {
        let page = b"<!doctype html><canvas></canvas>";
        let doc = HtmlDocument {
            bytes: page.to_vec(),
            entry: 0..page.len(),
            options: Default::default(),
        };
        let review = Permissions::from_file(None, "sample", "index.html", &doc).unwrap();
        let response = serde_json::to_value(review).unwrap();
        assert_eq!(response["requested"], serde_json::json!([]));
        assert_eq!(response["granted"], serde_json::json!([]));
    }

    #[test]
    fn bundled_scenes_only_request_their_own_optional_channels() {
        macro_rules! check {
            ($name:literal $(, $key:ident)*) => {
                assert_eq!(
                    declaration(include_bytes!(concat!("../../../../examples/", $name, ".html")))
                        .unwrap().unwrap_or_default(),
                    BTreeSet::from([$($key),*]),
                    $name
                )
            };
        }
        check!("tide-clock", Theme, Language, Load, Power, Audio, Icons);
        check!("bloom", Accent, Beat);
        check!("gargantua", Beat);
        check!("spring-creek", Icons);
        check!("autumn-canal", Theme);
        check!("aurora");
        check!("fishing-village");
    }

    #[test]
    fn full_payload_is_bound_and_failed_or_stale_edits_do_not_grant() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("grants.json");
        let mut doc = HtmlDocument {
            bytes: format!("{DECL}script-a").into_bytes(),
            entry: 0..DECL.len(),
            options: Default::default(),
        };
        let read =
            |d: &HtmlDocument| Permissions::from_file(Some(&path), "id", "index.html", d).unwrap();
        let mut perms = read(&doc);
        let allowed = BTreeSet::from([Audio]);
        assert!(perms.granted.is_empty());
        let digest = perms.digest.clone();
        assert_eq!(
            perms.save(&path, "id", &digest, BTreeSet::from([Theme])),
            Err(CHANGED)
        );
        perms.save(&path, "id", &digest, allowed.clone()).unwrap();
        assert_eq!(read(&doc).granted, allowed);
        *doc.bytes.last_mut().unwrap() = b'b';
        assert!(read(&doc).granted.is_empty());
        assert_eq!(read(&doc).save(&path, "id", &digest, allowed), Err(CHANGED));
        *doc.bytes.last_mut().unwrap() = b'a';
        assert!(read(&doc).granted.is_empty());
        fs::write(&path, b"{bad").unwrap();
        assert!(read(&doc).granted.is_empty());
    }
}
