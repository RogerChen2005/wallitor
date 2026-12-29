use crate::VERSION;
use serde_json::{json, Value};
use std::path::Path;
use tauri_plugin_dialog::DialogExt;

fn save_report(path: &Path, report: Value) -> Result<(), String> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        return Err("wallitor:exportFailed".into());
    }
    let document = json!({
        "wallitor": VERSION,
        "platform": std::env::consts::OS,
        "architecture": std::env::consts::ARCH,
        "session": report,
    });
    let data = serde_json::to_vec_pretty(&document).map_err(|_| "wallitor:exportFailed")?;
    std::fs::write(path, data).map_err(|_| "wallitor:exportFailed".into())
}

#[tauri::command]
pub async fn export_diagnostics(
    window: tauri::WebviewWindow,
    report: Value,
) -> Result<bool, String> {
    // Only a user choice in the native save dialog can provide a destination.
    let name = format!(
        "Wallitor-{VERSION}-{}.json",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    );
    let file = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(name)
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(file) = file else { return Ok(false) };
    save_report(
        &file.into_path().map_err(|_| "wallitor:exportFailed")?,
        report,
    )?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_versioned_json_and_rejects_other_extensions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("report.JSON");
        save_report(&path, json!({"events": []})).unwrap();
        let saved: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(saved["wallitor"], VERSION);
        assert!(saved["session"]["events"].is_array());
        let invalid = dir.path().join("other.exe");
        assert!(save_report(&invalid, Value::Null).is_err());
        assert!(!invalid.exists());
    }
}
