//! Trusted-side session gate. The host picks an opaque document token before
//! get_media. The sandbox never sees that token or any Tauri command.
mod audio;
mod catalog;
mod geometry;
mod permissions;
mod preview;
mod registry;
mod system;

use crate::handler::{
    apply::player_suffix,
    resource_dir,
    wallpaper::{self, HtmlDocument},
};
use catalog::Channel;
pub(crate) use catalog::Permission;
pub(crate) use permissions::declaration;
pub(crate) use permissions::Permissions;
use permissions::{Legacy, FAILED};
use registry::{Batch, Input, Metrics, Schedule};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
    time::Instant,
};
use tauri::{AppHandle, Emitter, Manager, Webview, WebviewWindow};

const SESSION_ERROR: &str = "wallitor:invalidPlayer";
const PREVIEW: &str = "main";

struct Session {
    label: String,
    token: String,
    root: PathBuf,
    id: String,
    entry: String,
    app: AppHandle,
    created: Instant,
    state: Mutex<State>,
}
struct State {
    permissions: Permissions,
    options: Value,
    schedule: Schedule,
    access: Access,
    dirty: bool,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Access {
    Active,
    WriteFailed,
    Retired,
}
#[derive(Clone, Copy)]
enum Change<'a> {
    Reviewed(&'a Permissions),
    Saved(&'a Permissions),
    WriteFailed,
    Retire,
}
impl State {
    fn update(&mut self, change: Change<'_>) {
        if self.access == Access::Retired {
            return;
        }
        match change {
            Change::Reviewed(p) | Change::Saved(p) if p.digest == self.permissions.digest => {
                // Reading an old disk record cannot undo an unsuccessful
                // revocation. Require a successful retry on the same bytes.
                if self.access == Access::WriteFailed && matches!(change, Change::Reviewed(_)) {
                    return;
                }
                self.permissions.clone_from(p);
                self.access = Access::Active;
            }
            _ => {
                self.permissions.granted.clear();
                self.permissions.requested.clear();
                self.options = json!({"params":{}});
                self.access = if matches!(change, Change::WriteFailed) {
                    Access::WriteFailed
                } else {
                    Access::Retired
                };
            }
        }
        self.dirty = true;
        self.schedule = Schedule::default();
    }
}
static SESSIONS: Mutex<Vec<Arc<Session>>> = Mutex::new(Vec::new());
fn sessions() -> MutexGuard<'static, Vec<Arc<Session>>> {
    SESSIONS.lock().unwrap_or_else(|e| e.into_inner())
}

fn for_wallpaper(root: &Path, id: &str) -> Vec<Arc<Session>> {
    sessions()
        .iter()
        .filter(|s| s.root == root && s.id == id)
        .cloned()
        .collect()
}

fn changed(root: &Path, id: &str, change: Change<'_>) {
    for s in for_wallpaper(root, id) {
        if let Ok(mut state) = s.state.lock() {
            state.update(change);
        }
        // Only the owning webview receives its document's invalidation.
        let _ = s
            .app
            .emit_to(s.label.as_str(), "wallitor-permissions", &s.token);
    }
}

// Called with the single library writer lock, including Agent replacements.
pub(crate) fn invalidate(root: &Path, id: &str) {
    permissions::remove(root, id);
    changed(root, id, Change::Retire);
}

fn valid_token(token: &str) -> bool {
    token.len() == 36 && uuid::Uuid::try_parse(token).is_ok()
}

pub(crate) fn validate_manifest(bytes: &[u8]) -> std::io::Result<()> {
    permissions::declaration(bytes)
        .map(|_| ())
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
}

// Reconcile an already running document even when the user edited files
// without going through the GUI. Never deliver another document's permissions.
fn inspect(root: &Path, id: &str, entry: &str, doc: &HtmlDocument) -> Result<Permissions, String> {
    let result = Permissions::inspect(root, id, entry, doc)
        .inspect_err(|_| changed(root, id, Change::Retire))?;
    if for_wallpaper(root, id).iter().any(|s| {
        s.state.lock().is_ok_and(|v| {
            v.access != Access::Retired
                && (v.permissions.digest != result.digest
                    || (v.access == Access::Active && v.permissions != result))
        })
    }) {
        changed(root, id, Change::Reviewed(&result));
    }
    Ok(result)
}

pub(crate) fn checked_document(root: &Path, id: &str, entry: &str) -> Result<HtmlDocument, String> {
    wallpaper::html_document(root, id, entry).inspect_err(|_| changed(root, id, Change::Retire))
}

pub(crate) fn save_legacy(
    root: &Path,
    id: &str,
    entry: &str,
    before: &serde_json::Map<String, Value>,
    after: &serde_json::Map<String, Value>,
    commit: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let old = Legacy::for_options(before);
    let next = Legacy::for_options(after);
    if old == next {
        return commit();
    }
    let doc = checked_document(root, id, entry)?;
    let mut result = inspect(root, id, entry, &doc)?;
    let previous = result.legacy;
    result.legacy = result.legacy.update(old, next);
    let digest = result.digest.clone();
    result
        .persist(root, id, &digest, result.granted.clone())
        .inspect_err(|_| changed(root, id, Change::WriteFailed))?;
    // Publish only after the new options are readable by the player. On a
    // failed config write restore the old decision, or stop delivery if the
    // permissions file also became unwritable.
    if let Err(error) = commit() {
        result.legacy = previous;
        if result
            .persist(root, id, &digest, result.granted.clone())
            .is_err()
        {
            changed(root, id, Change::WriteFailed);
        }
        return Err(error);
    }
    changed(root, id, Change::Reviewed(&result));
    Ok(())
}

pub(crate) fn attach(
    view: &Webview,
    token: String,
    root: PathBuf,
    id: String,
    entry: String,
    doc: &HtmlDocument,
) -> Result<(), String> {
    let label = view.label();
    if (label != PREVIEW && player_suffix(label).is_none()) || !valid_token(&token) {
        return Err(SESSION_ERROR.into());
    }
    let permissions = inspect(&root, &id, &entry, doc)?;
    let mut list = sessions();
    if list.iter().any(|s| s.token == token) {
        return Err(SESSION_ERROR.into());
    }
    // A failed/cancelled load can complete after its reader has closed. Bound
    // orphaned documents, retaining the live one during a candidate switch.
    if list.iter().filter(|s| s.label == label).count() >= 8 {
        if let Some(index) = list.iter().position(|s| {
            s.label == label
                && s.state
                    .lock()
                    .is_ok_and(|v| v.dirty || v.access == Access::Retired)
        }) {
            list.remove(index);
        } else {
            return Err(SESSION_ERROR.into());
        }
    }
    list.push(Arc::new(Session {
        label: label.into(),
        token,
        root,
        id,
        entry,
        created: Instant::now(),
        app: view.app_handle().clone(),
        state: Mutex::new(State {
            permissions,
            options: Value::Object(doc.options.clone()),
            schedule: Schedule::default(),
            access: Access::Active,
            dirty: true,
        }),
    }));
    Ok(())
}

pub(crate) fn close_window(label: &str) {
    sessions().retain(|s| s.label != label);
}

#[tauri::command]
pub fn wallpaper_api_close(window: WebviewWindow, session: String) {
    sessions().retain(|s| s.label != window.label() || s.token != session);
}

fn main_only(label: &str) -> Result<(), String> {
    if label == PREVIEW {
        Ok(())
    } else {
        Err(FAILED.into())
    }
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|_| FAILED)?
}

#[tauri::command]
pub async fn wallpaper_permissions(
    window: WebviewWindow,
    id: String,
    entry: String,
) -> Result<Permissions, String> {
    main_only(window.label())?;
    blocking(move || {
        let _guard = wallpaper::writer();
        let root = resource_dir()?;
        let doc = checked_document(&root, &id, &entry)?;
        inspect(&root, &id, &entry, &doc)
    })
    .await
}

#[tauri::command]
pub async fn set_wallpaper_permissions(
    window: WebviewWindow,
    id: String,
    entry: String,
    digest: String,
    granted: BTreeSet<Permission>,
) -> Result<(), String> {
    main_only(window.label())?;
    blocking(move || {
        let _guard = wallpaper::writer();
        let root = resource_dir()?;
        let doc = checked_document(&root, &id, &entry)?;
        let mut p = inspect(&root, &id, &entry, &doc)?;
        if let Err(e) = p.persist(&root, &id, &digest, granted) {
            // Fail closed even if the user's disk can no longer save a revocation.
            changed(&root, &id, Change::WriteFailed);
            return Err(e.into());
        }
        changed(&root, &id, Change::Saved(&p));
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn wallpaper_api_snapshot(
    window: WebviewWindow,
    session: String,
    paused: bool,
    refresh: Option<bool>,
    watch: BTreeSet<Channel>,
    once: BTreeSet<Channel>,
    metrics: Option<Metrics>,
) -> Result<Batch, String> {
    let entry = sessions()
        .iter()
        .find(|s| s.label == window.label() && s.token == session)
        .cloned()
        .ok_or(SESSION_ERROR)?;
    let hwnd = if window.label() == PREVIEW {
        None
    } else {
        Some(window.hwnd().map_err(|_| SESSION_ERROR)?.0 as usize)
    };
    blocking(move || {
        let mut state = entry.state.lock().map_err(|_| SESSION_ERROR)?;
        let force = state.dirty || refresh == Some(true);
        if force && state.access == Access::Active {
            // Do not accept caller-provided options, display data or paths.
            if let Ok(mut options) = wallpaper::read_options(&entry.root, &entry.id, &entry.entry) {
                if hwnd.is_some() {
                    state.permissions.legacy.filter(&mut options);
                }
                state.options = Value::Object(options);
            } else {
                state.update(Change::Retire)
            }
        }
        state.dirty = false;
        let State {
            permissions,
            schedule,
            options,
            ..
        } = &mut *state;
        // The main UI gets illustrative data for declared channels only.
        let grants = if hwnd.is_some() {
            &permissions.granted
        } else {
            &permissions.requested
        };
        let metrics = metrics.unwrap_or_default();
        let input = Input {
            grants,
            metrics: &metrics,
            options,
            paused,
            hwnd,
            frame: (entry.created.elapsed().as_millis() / 50) as u64,
        };
        Ok(schedule.tick(input, force, watch, once))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_successful_retry_can_resume_the_same_document_after_a_failed_write() {
        let bytes = include_bytes!("../../../../skills/wallitor/templates/clock.html");
        let doc = HtmlDocument {
            bytes: bytes.to_vec(),
            entry: 0..bytes.len(),
            options: Default::default(),
        };
        let mut p = Permissions::for_document("clock.html", &doc).unwrap();
        p.granted = p.requested.clone();
        let mut state = State {
            permissions: p.clone(),
            options: Value::Null,
            schedule: Schedule::default(),
            access: Access::Active,
            dirty: false,
        };
        state.update(Change::WriteFailed);
        state.update(Change::Reviewed(&p));
        assert!(state.permissions.granted.is_empty());
        state.update(Change::Saved(&p));
        assert_eq!(state.permissions.granted, p.granted);
        state.update(Change::WriteFailed);
        let other = Permissions::for_document("other.html", &doc).unwrap();
        state.update(Change::Saved(&other));
        state.update(Change::Saved(&p));
        assert!(state.access == Access::Retired && state.permissions.granted.is_empty());
    }
    #[test]
    fn failed_settings_write_does_not_authorize_pointer_or_custom_trails() {
        let _guard = wallpaper::writer();
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("123");
        std::fs::create_dir_all(dir.join("res")).unwrap();
        std::fs::write(dir.join("res/index.html"), "<html></html>").unwrap();
        std::fs::write(dir.join("config.json"),json!({
            "info":{"entry_point":"index.html","media_type":"html","description":"","created":1},
            "option":{"mute":true}, "name":"Test"
        }).to_string()).unwrap();
        let before = wallpaper::read_options(root.path(), "123", "index.html").unwrap();
        let mut after = before.clone();
        after.insert("trail".into(), json!({"kind":"custom"}));
        after.insert("pointer".into(), json!(true));
        let save =
            |result| save_legacy(root.path(), "123", "index.html", &before, &after, || result);
        let current = || {
            let doc = checked_document(root.path(), "123", "index.html").unwrap();
            inspect(root.path(), "123", "index.html", &doc)
                .unwrap()
                .legacy
        };
        assert_eq!(save(Err("disk full".into())), Err("disk full".into()));
        assert_eq!(current(), Legacy::default());
        save(Ok(())).unwrap();
        assert_eq!(current(), Legacy::for_options(&after));
    }

    #[test]
    fn only_main_can_change_grants() {
        assert!(main_only("main").is_ok());
        for bad in ["", "main-1", "wallitor_video_playback-1"] {
            assert!(main_only(bad).is_err())
        }
        assert!(valid_token("81078122-cd8a-4ef3-94d7-23b01e4da010"));
        assert!(!valid_token(""));
        assert!(!valid_token("81078122/cd8a-4ef3-94d7-23b01e4da010"));
    }
}
