use serde::{Deserialize, Deserializer};
use std::{collections::BTreeMap, ptr};
use windows_sys::Win32::{
    Foundation::LPARAM,
    Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, EnumFontFamiliesExW, DEFAULT_CHARSET, LOGFONTW,
        RASTER_FONTTYPE, SYMBOL_CHARSET, TEXTMETRICW,
    },
};

fn family_name(value: &str) -> Option<&str> {
    let name = value.trim();
    (!name.is_empty()
        && !name.starts_with('@')
        && !value.chars().any(char::is_control)
        && name.encode_utf16().count() <= 128)
        .then_some(name)
}

// A portable library may be opened on another machine. Keep a valid preference
// even when the font isn't currently installed and let the UI fall back.
pub(super) fn deserialize_family<'de, D: Deserializer<'de>>(input: D) -> Result<String, D::Error> {
    let value = serde_json::Value::deserialize(input)?;
    Ok(value
        .as_str()
        .and_then(family_name)
        .unwrap_or_default()
        .into())
}

type Families = BTreeMap<String, String>;

unsafe extern "system" fn collect_family(
    font: *const LOGFONTW,
    _: *const TEXTMETRICW,
    kind: u32,
    data: LPARAM,
) -> i32 {
    // SAFETY: GDI supplies the LOGFONTW for this callback. EnumFontFamiliesExW
    // calls synchronously with the exclusive map pointer from installed_families.
    let (font, families) = unsafe { (&*font, &mut *(data as *mut Families)) };
    if kind & RASTER_FONTTYPE != 0 || font.lfCharSet == SYMBOL_CHARSET {
        return 1;
    }
    let units = font
        .lfFaceName
        .split(|&unit| unit == 0)
        .next()
        .unwrap_or_default();
    if let Ok(face) = String::from_utf16(units) {
        if let Some(name) = family_name(&face) {
            families
                .entry(name.to_lowercase())
                .or_insert_with(|| name.into());
        }
    }
    1
}

fn installed_families() -> Vec<String> {
    let mut families = Families::new();
    let query = LOGFONTW {
        lfCharSet: DEFAULT_CHARSET,
        ..Default::default()
    };
    // SAFETY: the screen-compatible DC is created, used and deleted on this
    // thread. The callback does not retain the pointer beyond enumeration.
    unsafe {
        let dc = CreateCompatibleDC(ptr::null_mut());
        if !dc.is_null() {
            EnumFontFamiliesExW(
                dc,
                &query,
                Some(collect_family),
                ptr::from_mut(&mut families) as LPARAM,
                0,
            );
            DeleteDC(dc);
        }
    }
    families.into_values().collect()
}

#[tauri::command]
pub async fn list_font_families(view: tauri::Webview) -> Vec<String> {
    if view.label() != "main" {
        return Vec::new();
    }
    tauri::async_runtime::spawn_blocking(installed_families)
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_font_list_contains_distinct_horizontal_families() {
        let names = installed_families();
        assert!(!names.is_empty());
        assert!(names
            .iter()
            .all(|name| family_name(name) == Some(name.as_str())));
        assert!(names
            .windows(2)
            .all(|w| w[0].to_lowercase() < w[1].to_lowercase()));
    }
}
