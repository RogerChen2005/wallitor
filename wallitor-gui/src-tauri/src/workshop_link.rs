//! The browser can select a workshop work, never an API host, file or CLI action.
use semver::Version;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Link {
    id: Uuid,
    version: Option<Version>,
}

pub(crate) fn is_protocol(input: &str) -> bool {
    input
        .split_once(':')
        .is_some_and(|(scheme, _)| scheme.eq_ignore_ascii_case("wallitor"))
}

pub(crate) fn parse(input: &str) -> Option<Link> {
    // Accept the website's exact wire format before any path normalization
    // or percent decoding. A stable SemVer has at most three u64 components.
    if input.len() > 128 {
        return None;
    }
    let path = input.strip_prefix("wallitor://workshop/")?;
    let (raw, version) = match path.split_once("?version=") {
        Some((id, value)) => {
            let version = Version::parse(value).ok()?;
            if !version.pre.is_empty() || !version.build.is_empty() {
                return None;
            }
            (id, Some(version))
        }
        None => (path, None),
    };
    let id = Uuid::parse_str(raw).ok()?;
    (raw == id.to_string()).then_some(Link { id, version })
}

// Keep only the latest navigation intent. A cold-start listener drains it
// after subscribing; a running listener also drains it on each wake-up.
pub(crate) struct Pending(Mutex<Option<Link>>);

impl Pending {
    pub(crate) fn new(link: Option<Link>) -> Self {
        Self(Mutex::new(link))
    }

    fn replace(&self, link: Option<Link>) -> Option<Link> {
        std::mem::replace(&mut *self.0.lock().ok()?, link)
    }
}

pub(crate) fn waiting(app: &AppHandle) -> bool {
    app.state::<Pending>()
        .0
        .lock()
        .is_ok_and(|link| link.is_some())
}

pub(crate) fn forward(app: &AppHandle, input: &str) {
    let Some(link) = parse(input) else { return };
    app.state::<Pending>().replace(Some(link));
    crate::setup::show_main(app);
    let _ = app.emit_to("main", "wallitor:workshop-link", ());
}

#[tauri::command]
pub(crate) fn take_workshop_link(state: State<'_, Pending>) -> Option<Link> {
    state.replace(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "d34fb6c9-1234-4567-8765-f45476547110";

    #[test]
    fn links_are_typed_and_consumed_once_even_if_notifications_overlap() {
        let uri = format!("wallitor://workshop/{ID}");
        let pending = Pending::new(parse(&uri));
        let first = pending.replace(None).unwrap();
        assert_eq!(
            serde_json::to_value(first).unwrap(),
            serde_json::json!({"id":ID, "version":null})
        );
        assert!(pending.replace(None).is_none());
        pending.replace(parse(&uri));
        pending.replace(parse(&format!("{uri}?version=1.10.3")));
        let latest = pending.replace(None).unwrap();
        assert_eq!(
            serde_json::to_value(latest).unwrap(),
            serde_json::json!({"id":ID, "version":"1.10.3"})
        );
        assert!(pending.replace(None).is_none());
    }

    #[test]
    fn only_canonical_workshop_targets_and_stable_versions_are_allowed() {
        for path in [
            format!("https://workshop/{ID}"),
            format!("wallitor://user@workshop/{ID}"),
            format!("wallitor://workshop:80/{ID}"),
            format!("wallitor://workshop/../workshop/{ID}"),
            format!("wallitor://workshop/{}", ID.replace('-', "")),
            format!("wallitor://workshop/{}", ID.to_uppercase()),
        ] {
            assert!(parse(&path).is_none(), "{path}");
        }
        for suffix in [
            "/",
            "?",
            "#",
            "%2f",
            " --tray",
            "?src=https://example.org",
            "?version=",
            "?version=1.0",
            "?version=1.2.3-beta",
            "?version=1.2.3+dev",
            "?version=1.2.3&version=1.2.4",
            "?version=1.2.3#part",
        ] {
            assert!(
                parse(&format!("wallitor://workshop/{ID}{suffix}")).is_none(),
                "{suffix}"
            );
        }
    }
}
