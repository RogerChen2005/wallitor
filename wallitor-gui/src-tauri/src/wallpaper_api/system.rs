//! Host-owned, read-only snapshots. No locale list, hardware identifiers,
//! absolute memory sizes or per-process measurements cross into a wallpaper.
use serde_json::{json, Value};
use std::{
    ptr,
    sync::Mutex,
    time::{Duration, Instant},
};
use windows::UI::{
    Color,
    ViewManagement::{AccessibilitySettings, UIColorType, UISettings},
};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, FILETIME},
        Globalization::{
            GetLocaleInfoEx, GetUserDefaultUILanguage, LCIDToLocaleName,
            LOCALE_ALLOW_NEUTRAL_NAMES, LOCALE_ITIME,
        },
        System::{
            Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD},
            SystemInformation::{GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX},
            Threading::GetSystemTimes,
        },
    },
};

fn rgb(color: Color) -> Value {
    Value::String(format!("#{:02X}{:02X}{:02X}", color.R, color.G, color.B))
}

pub(super) fn accent_color() -> Option<Value> {
    let color = UISettings::new()
        .ok()?
        .GetColorValue(UIColorType::Accent)
        .ok()?;
    Some(rgb(color))
}

pub(super) fn time_format() -> Option<Value> {
    // A null locale selects the current user's regional preferences, including
    // overrides. LOCALE_ITIME is a single digit followed by a UTF-16 NUL.
    let mut value = [0u16; 2];
    // SAFETY: the writable length is in UTF-16 code units.
    let count = unsafe {
        GetLocaleInfoEx(
            ptr::null(),
            LOCALE_ITIME,
            value.as_mut_ptr(),
            value.len() as i32,
        )
    };
    if count != 2 {
        return None;
    }
    hour_cycle(value)
}

fn hour_cycle(value: [u16; 2]) -> Option<Value> {
    match value {
        [0x30, 0] => Some(json!("12h")),
        [0x31, 0] => Some(json!("24h")),
        _ => None,
    }
}

pub(super) fn accessibility() -> Option<Value> {
    let high_contrast = AccessibilitySettings::new().ok()?.HighContrast().ok()?;
    let animations = UISettings::new().ok()?.AnimationsEnabled().ok()?;
    Some(accessibility_flags(high_contrast, animations))
}

fn accessibility_flags(high_contrast: bool, animations: bool) -> Value {
    json!({"highContrast":high_contrast,"reducedMotion":!animations})
}

pub(super) fn uptime() -> Option<Value> {
    // SAFETY: read-only boot-relative counter, no pointer arguments.
    let millis = unsafe { GetTickCount64() };
    Some(json!({"seconds":millis / 1000}))
}

pub(super) fn theme() -> Option<Value> {
    let mut value = 0u32;
    let mut bytes = size_of::<u32>() as u32;
    // SAFETY: the key and field are static, and Windows can only write a
    // DWORD into this buffer. AppsUseLightTheme is separate from taskbar mode.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            ptr::null_mut(),
            ptr::from_mut(&mut value).cast(),
            &mut bytes,
        )
    };
    match status {
        ERROR_SUCCESS if bytes == 4 && value == 0 => Some(json!("dark")),
        ERROR_SUCCESS if bytes == 4 && value == 1 => Some(json!("light")),
        ERROR_FILE_NOT_FOUND => Some(json!("light")),
        _ => None,
    }
}

pub(super) fn language() -> Option<Value> {
    // LOCALE_NAME_MAX_LENGTH includes the trailing NUL.
    let mut name = [0u16; 85];
    // SAFETY: a LANGID with the default sort order has the same numeric LCID.
    // The buffer size is in UTF-16 code units and the result includes its NUL.
    let count = unsafe {
        LCIDToLocaleName(
            u32::from(GetUserDefaultUILanguage()),
            name.as_mut_ptr(),
            name.len() as i32,
            LOCALE_ALLOW_NEUTRAL_NAMES,
        )
    };
    if count <= 1 {
        return None;
    }
    let tag = String::from_utf16(name.get(..count as usize - 1)?).ok()?;
    tag.bytes()
        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        .then_some(Value::String(tag))
}

pub(super) fn power() -> Option<Value> {
    let raw = serde_json::to_value(crate::handler::apply::power_status()).ok()?;
    Some(power_snapshot(&raw))
}

fn power_snapshot(raw: &Value) -> Value {
    let source = match raw["onBattery"].as_bool() {
        Some(true) => "battery",
        Some(false) => "ac",
        None => "unknown",
    };
    let battery = raw["percent"]
        .as_u64()
        .filter(|&p| p <= 100)
        .map(|p| p as f64 / 100.0);
    json!({"source": source, "battery": battery})
}

#[derive(Clone, Copy)]
struct Counters {
    idle: u64,
    kernel: u64,
    user: u64,
}

impl Counters {
    fn read() -> Option<Self> {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        // SAFETY: three independent writable counters valid for this call.
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return None;
        }
        let ticks = |v: FILETIME| (u64::from(v.dwHighDateTime) << 32) | u64::from(v.dwLowDateTime);
        Some(Self {
            idle: ticks(idle),
            kernel: ticks(kernel),
            user: ticks(user),
        })
    }

    fn usage(self, before: Self) -> Option<f64> {
        // GetSystemTimes includes idle time in kernel time.
        let total = self
            .kernel
            .checked_sub(before.kernel)?
            .checked_add(self.user.checked_sub(before.user)?)?;
        let active = total.checked_sub(self.idle.checked_sub(before.idle)?)?;
        (total > 0).then(|| ((active as f64 / total as f64) * 100.0).round() / 100.0)
    }
}

struct LoadCache {
    last: Option<(Instant, Counters)>,
    value: Option<Value>,
}

static LOAD: Mutex<LoadCache> = Mutex::new(LoadCache {
    last: None,
    value: None,
});

pub(super) fn load() -> Option<Value> {
    let mut cache = LOAD.lock().ok()?;
    let now = Instant::now();
    if cache
        .last
        .is_some_and(|(time, _)| now.duration_since(time) < Duration::from_secs(2))
    {
        return cache.value.clone();
    }
    let current = Counters::read()?;
    let previous = cache.last.replace((now, current));
    cache.value = None;
    let (time, before) = previous?;
    // Re-prime after a long suspension. A historical average would look live.
    if now.duration_since(time) > Duration::from_secs(10) {
        return None;
    }
    let cpu = current.usage(before)?;
    let mut memory = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: the output structure and dwLength match the Win32 ABI.
    if unsafe { GlobalMemoryStatusEx(&mut memory) } == 0 || memory.dwMemoryLoad > 100 {
        return None;
    }
    cache.value = Some(json!({"cpu": cpu, "memory": f64::from(memory.dwMemoryLoad) / 100.0}));
    cache.value.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appearance_exposes_rgb_and_flags_only() {
        assert_eq!(
            rgb(Color {
                A: 37,
                R: 1,
                G: 167,
                B: 255
            }),
            "#01A7FF"
        );
        assert_eq!(
            accessibility_flags(true, false),
            json!({"highContrast":true,"reducedMotion":true})
        );
        assert_eq!(
            accessibility_flags(false, true),
            json!({"highContrast":false,"reducedMotion":false})
        );
    }

    #[test]
    fn regional_clock_rejects_invalid_and_unterminated_values() {
        assert_eq!(hour_cycle([0x30, 0]), Some(json!("12h")));
        assert_eq!(hour_cycle([0x31, 0]), Some(json!("24h")));
        assert_eq!(hour_cycle([0x32, 0]), None);
        assert_eq!(hour_cycle([0x31, 0x30]), None);
    }

    #[test]
    fn uptime_is_whole_seconds_only() {
        let first = uptime().unwrap();
        assert_eq!(first.as_object().unwrap().len(), 1);
        let seconds = first["seconds"].as_u64().unwrap();
        assert!(uptime().unwrap()["seconds"].as_u64().unwrap() >= seconds);
    }

    #[test]
    fn cpu_subtracts_idle_and_rejects_counter_resets() {
        let before = Counters {
            idle: 1,
            kernel: 2,
            user: 4,
        };
        let after = Counters {
            idle: 81,
            kernel: 87,
            user: 19,
        };
        assert_eq!(after.usage(before), Some(0.2));
        assert_eq!(before.usage(after), None);
        assert_eq!(before.usage(before), None);
        assert_eq!(
            Counters {
                idle: 4,
                kernel: 5,
                user: 4
            }
            .usage(before),
            Some(0.0)
        );
        assert_eq!(
            Counters {
                idle: 1,
                kernel: 2,
                user: 6
            }
            .usage(before),
            Some(1.0)
        );
    }

    #[test]
    fn power_has_two_fields_and_preserves_unknown_and_zero() {
        assert_eq!(
            power_snapshot(&json!({"onBattery": false, "percent": null, "other": 7})),
            json!({"source": "ac", "battery": null})
        );
        assert_eq!(
            power_snapshot(&json!({"onBattery": true, "percent": 0})),
            json!({"source": "battery", "battery": 0.0})
        );
        assert_eq!(
            power_snapshot(&json!({"onBattery": null, "percent": 255})),
            json!({"source": "unknown", "battery": null})
        );
    }
}
