use std::collections::BTreeMap;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

type Bindings = BTreeMap<String, String>;
const ERROR: &str = "wallitor:shortcutConflict";

fn parse(values: &Bindings) -> Result<Vec<(Shortcut, String)>, String> {
    let mut parsed = Vec::new();
    for (action, value) in values {
        if !matches!(action.as_str(), "pause" | "mute" | "next" | "open") {
            return Err(ERROR.into());
        }
        let key = value.parse::<Shortcut>().map_err(|_| ERROR)?;
        if !key.mods.intersects(Modifiers::CONTROL | Modifiers::ALT)
            || parsed.iter().any(|(prev, _)| *prev == key)
        {
            return Err(ERROR.into());
        }
        parsed.push((key, action.clone()));
    }
    Ok(parsed)
}

// Keep the working shortcuts at startup even if Windows reserves one key.
// A failed settings edit still rebinds the previous set in the main window.
fn bind_all(
    keys: Vec<(Shortcut, String)>,
    mut register: impl FnMut(Shortcut, String) -> bool,
) -> Result<(), String> {
    let mut complete = true;
    for (key, action) in keys {
        if !register(key, action) {
            complete = false;
        }
    }
    complete.then_some(()).ok_or_else(|| ERROR.into())
}

#[tauri::command]
pub async fn bind_shortcuts(app: AppHandle, shortcuts: Bindings) -> Result<(), String> {
    let keys = parse(&shortcuts)?;
    let registry = app.global_shortcut();
    registry.unregister_all().map_err(|_| ERROR)?;
    bind_all(keys, |key, action| {
        registry
            .on_shortcut(key, move |app, _, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                if action == "open" {
                    crate::setup::show_main(app);
                } else {
                    let _ = app.emit_to("main", "tray-action", &action);
                }
            })
            .is_ok()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reserved_key_does_not_cancel_the_other_bindings() {
        let shortcuts = Bindings::from([
            ("mute".into(), "Ctrl+KeyM".into()),
            ("next".into(), "Ctrl+KeyN".into()),
            ("pause".into(), "Ctrl+KeyP".into()),
        ]);
        let mut working = Vec::new();
        let result = bind_all(parse(&shortcuts).unwrap(), |_, action| {
            if action == "next" {
                return false;
            }
            working.push(action);
            true
        });
        assert!(result.is_err());
        assert_eq!(working, ["mute", "pause"]);
    }

    #[test]
    fn reject_unmodified_unknown_and_duplicate_bindings() {
        let key = "Ctrl+Alt+KeyW";
        let mut values = Bindings::from([("open".into(), key.into())]);
        assert!(parse(&values).is_ok());
        values.insert("next".into(), "Alt+Ctrl+KeyW".into());
        assert!(parse(&values).is_err());
        assert!(parse(&Bindings::from([("open".into(), "Space".into())])).is_err());
        assert!(parse(&Bindings::from([("other".into(), key.into())])).is_err());
    }
}
