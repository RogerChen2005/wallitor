use super::get_absolute_path;
mod desktop;
pub(crate) use desktop::DesktopBackend;
use desktop::DesktopStatus;
use libloading::Library;
use std::{
    ffi::c_void,
    mem::size_of,
    path::Path,
    ptr,
    sync::{OnceLock, RwLock},
};
use windows_sys::Win32::{
    Foundation::{LPARAM, RECT},
    Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW},
    System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS},
    UI::{
        HiDpi::{
            SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT,
            DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
        },
        WindowsAndMessaging::MONITORINFOF_PRIMARY,
    },
};

type SetWallpaper = unsafe extern "C" fn(*mut c_void, *const RECT) -> i32;
type WallpaperCoverage = unsafe extern "C" fn(*mut c_void) -> u32;
type CoverageDetails = unsafe extern "C" fn(*mut c_void, i32, *mut RawSource, u32, u32) -> u32;
type FilteredCoverage =
    unsafe extern "C" fn(*mut c_void, i32, *mut RawSource, u32, u32, *const *const u16, u32) -> u32;

// Keep names in the native host. Player URLs and status messages do not need
// a copy of the user's exception list.
#[derive(Default)]
pub struct PauseExceptions(RwLock<Vec<Vec<u16>>>);

impl PauseExceptions {
    pub fn replace(&self, names: &[String]) {
        let values = names
            .iter()
            .map(|name| name.encode_utf16().chain([0]).collect())
            .collect();
        *self.0.write().unwrap_or_else(|e| e.into_inner()) = values;
    }
}

pub fn supports_exceptions() -> bool {
    Core::load().is_ok_and(|core| core.filtered.is_some())
}

#[repr(C)]
#[derive(Clone, Copy)]
struct RawSource {
    kind: u32,
    pid: u32,
    display: [u16; 32],
    title: [u16; 256],
    program: [u16; 260],
    class: [u16; 128],
}
const _: () = assert!(size_of::<RawSource>() == 1360);

#[derive(serde::Serialize)]
struct CoverageSource {
    kind: &'static str,
    pid: u32,
    display: String,
    title: String,
    program: String,
    class: String,
}

fn wide(value: &[u16]) -> String {
    String::from_utf16_lossy(value.split(|c| *c == 0).next().unwrap_or_default())
}

impl RawSource {
    fn decode(&self) -> Option<CoverageSource> {
        Some(CoverageSource {
            kind: match self.kind {
                1 => "maximized",
                2 => "fullscreen",
                _ => return None,
            },
            pid: self.pid,
            display: wide(&self.display),
            title: wide(&self.title),
            program: wide(&self.program),
            class: wide(&self.class),
        })
    }
}

const PLAYER_PREFIX: &str = "wallitor_video_playback-";
const SPAN: &str = "span";

pub(crate) fn player_suffix(label: &str) -> Option<&str> {
    label.strip_prefix(PLAYER_PREFIX).filter(|suffix| {
        !suffix.is_empty()
            && suffix
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    })
}

#[derive(serde::Serialize)]
pub struct Display {
    id: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    primary: bool,
}

impl Display {
    fn from_monitor(info: &MONITORINFOEXW) -> Option<Self> {
        let name = info.szDevice.split(|c| *c == 0).next()?;
        let bounds = info.monitorInfo.rcMonitor;
        let width = bounds.right.checked_sub(bounds.left)?;
        let height = bounds.bottom.checked_sub(bounds.top)?;
        if name.is_empty() || width <= 0 || height <= 0 {
            return None;
        }
        Some(Self {
            id: String::from_utf16(name).ok()?,
            x: bounds.left,
            y: bounds.top,
            width,
            height,
            primary: info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0,
        })
    }

    fn bounds(&self) -> RECT {
        RECT {
            left: self.x,
            top: self.y,
            right: self.x + self.width,
            bottom: self.y + self.height,
        }
    }
}

fn target_bounds(displays: &[Display], id: &str) -> Result<RECT, String> {
    let mut targets = displays.iter().filter(|d| id == SPAN || d.id == id);
    let first = targets.next().ok_or("wallitor:disconnected")?;
    let mut rect = first.bounds();
    for screen in targets {
        let next = screen.bounds();
        rect.left = rect.left.min(next.left);
        rect.top = rect.top.min(next.top);
        rect.right = rect.right.max(next.right);
        rect.bottom = rect.bottom.max(next.bottom);
    }
    if rect.right.checked_sub(rect.left).is_none() || rect.bottom.checked_sub(rect.top).is_none() {
        return Err("wallitor:layoutRange".into());
    }
    Ok(rect)
}

// Keep monitor enumeration, desktop coordinate mapping and coverage checks
// in physical pixels, even on a Tokio worker thread with a different DPI mode.
pub(crate) struct PhysicalPixels(DPI_AWARENESS_CONTEXT);

impl PhysicalPixels {
    pub(crate) fn enter() -> Result<Self, String> {
        // SAFETY: Windows supplies a thread-local handle for restoring the old mode.
        for mode in [
            DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
            DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE,
        ] {
            let old = unsafe { SetThreadDpiAwarenessContext(mode) };
            if !old.is_null() {
                return Ok(Self(old));
            }
        }
        Err("wallitor:displayPixels".into())
    }
}

impl Drop for PhysicalPixels {
    fn drop(&mut self) {
        // SAFETY: this guard is never moved to another thread.
        unsafe {
            SetThreadDpiAwarenessContext(self.0);
        }
    }
}

unsafe extern "system" fn collect_display(
    monitor: HMONITOR,
    _: HDC,
    _: *mut RECT,
    context: LPARAM,
) -> i32 {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    // SAFETY: the Win32 function accepts MONITORINFOEXW when cbSize identifies it.
    if unsafe { GetMonitorInfoW(monitor, ptr::from_mut(&mut info).cast()) } == 0 {
        return 0;
    }
    let Some(display) = Display::from_monitor(&info) else {
        return 0;
    };
    // SAFETY: EnumDisplayMonitors calls this synchronously with the supplied vector.
    unsafe { &mut *(context as *mut Vec<Display>) }.push(display);
    1
}

fn displays() -> Result<Vec<Display>, String> {
    let mut displays = Vec::<Display>::new();
    // SAFETY: the vector lives for this entire synchronous enumeration.
    let ok = unsafe {
        EnumDisplayMonitors(
            ptr::null_mut(),
            ptr::null(),
            Some(collect_display),
            ptr::from_mut(&mut displays) as LPARAM,
        )
    };
    finish_displays(ok, displays)
}

fn finish_displays(ok: i32, mut displays: Vec<Display>) -> Result<Vec<Display>, String> {
    // A successful enumeration can legitimately contain no screens while
    // docking or changing drivers. Discard partial results on an API error.
    if ok == 0 {
        return Err("wallitor:layoutFailed".into());
    }
    displays.sort_by(|a, b| (!a.primary, a.x, a.y, &a.id).cmp(&(!b.primary, b.x, b.y, &b.id)));
    Ok(displays)
}

#[tauri::command]
pub async fn list_displays() -> Result<Vec<Display>, String> {
    let _dpi = PhysicalPixels::enter()?;
    displays()
}

#[derive(serde::Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatus {
    on_battery: Option<bool>,
    percent: Option<u8>,
}

impl From<SYSTEM_POWER_STATUS> for PowerStatus {
    fn from(raw: SYSTEM_POWER_STATUS) -> Self {
        // 255 means unknown, even though it also contains the no-battery bit.
        if raw.BatteryFlag != 255 && raw.BatteryFlag & 128 != 0 {
            return Self {
                on_battery: Some(false),
                percent: None,
            };
        }
        Self {
            on_battery: match raw.ACLineStatus {
                0 => Some(true),
                1 => Some(false),
                _ => None,
            },
            percent: (raw.BatteryLifePercent <= 100).then_some(raw.BatteryLifePercent),
        }
    }
}

#[tauri::command]
pub fn power_status() -> PowerStatus {
    let mut raw = SYSTEM_POWER_STATUS::default();
    // SAFETY: Windows writes one SYSTEM_POWER_STATUS synchronously.
    if unsafe { GetSystemPowerStatus(&mut raw) } == 0 {
        PowerStatus::default()
    } else {
        raw.into()
    }
}

#[derive(serde::Serialize)]
pub struct WindowCoverage {
    maximized: bool,
    fullscreen: bool,
    mixed: bool,
    sources: Vec<CoverageSource>,
}

impl From<u32> for WindowCoverage {
    fn from(flags: u32) -> Self {
        // DWORD bits from wallitor-core. Separate windows may set both.
        Self {
            maximized: flags & 1 != 0,
            fullscreen: flags & 2 != 0,
            mixed: flags & 4 != 0,
            sources: Vec::new(),
        }
    }
}

struct Core {
    _library: Library,
    set_wallpaper: SetWallpaper,
    attached: Option<SetWallpaper>,
    set_backend: Option<desktop::SetBackend>,
    desktop_status: Option<desktop::ReadStatus>,
    wallpaper_coverage: WallpaperCoverage,
    wallpaper_span_coverage: WallpaperCoverage,
    details: Option<CoverageDetails>,
    filtered: Option<FilteredCoverage>,
}

static CORE: OnceLock<Core> = OnceLock::new();

impl Core {
    fn load() -> Result<&'static Self, String> {
        if let Some(core) = CORE.get() {
            return Ok(core);
        }
        let core = Self::open(&get_absolute_path("wallitor-core.dll")?)?;
        Ok(CORE.get_or_init(|| core))
    }

    fn open(path: &Path) -> Result<Self, String> {
        let incompatible = |err| format!("wallitor:incompatible|{err}");
        // SAFETY: use the DLL beside the executable. Its exported C functions use
        // Win32 HWND (pointer), BOOL (i32) and DWORD (u32). CORE keeps the DLL loaded
        // for the lifetime of the function pointers. A failed load can be retried.
        let core = unsafe {
            let library = Library::new(path)
                .map_err(|err| format!("wallitor:missingDll|{} ({err})", path.display()))?;
            Self {
                set_backend: library
                    .get::<desktop::SetBackend>("set_wallpaper_backend")
                    .ok()
                    .map(|f| *f),
                desktop_status: library
                    .get::<desktop::ReadStatus>("wallpaper_desktop_status")
                    .ok()
                    .map(|f| *f),
                attached: library
                    .get::<SetWallpaper>("wallpaper_attached")
                    .ok()
                    .map(|f| *f),
                filtered: library
                    .get::<FilteredCoverage>("wallpaper_coverage_filtered")
                    .ok()
                    .map(|f| *f),
                // Older cores still provide the pause flags without window details.
                details: library
                    .get::<CoverageDetails>("wallpaper_coverage_details")
                    .ok()
                    .map(|f| *f),
                set_wallpaper: *library
                    .get::<SetWallpaper>("set_wallpaper_rect")
                    .map_err(incompatible)?,
                wallpaper_coverage: *library
                    .get::<WallpaperCoverage>("wallpaper_coverage")
                    .map_err(incompatible)?,
                wallpaper_span_coverage: *library
                    .get::<WallpaperCoverage>("wallpaper_span_coverage")
                    .map_err(incompatible)?,
                _library: library,
            }
        };
        Ok(core)
    }
}

fn player_handle(window: &tauri::WebviewWindow) -> Result<*mut c_void, String> {
    if player_suffix(window.label()).is_none() {
        return Err("wallitor:playerOnly".into());
    }
    window
        .hwnd()
        .map(|handle| handle.0)
        .map_err(|err| format!("wallitor:playerHandle|{err}"))
}

#[tauri::command]
pub async fn set_wallpaper(
    window: tauri::WebviewWindow,
    display_id: String,
    probe: Option<bool>,
    backend: Option<DesktopBackend>,
) -> Result<bool, String> {
    let backend = backend.unwrap_or_default();
    if probe.unwrap_or(false) {
        return desktop::probe(&window, &display_id, backend);
    }
    // SetParent, Explorer messaging and delayed worker creation stay off
    // both Tauri's UI thread and the asynchronous command executor.
    let player = window.clone();
    tauri::async_runtime::spawn_blocking(move || desktop::attach(&player, &display_id, backend))
        .await
        .map_err(|_| "wallitor:desktopFailed".to_owned())??;
    crate::display_events::track_host(&window);
    Ok(true)
}

#[tauri::command]
pub async fn desktop_status(
    window: tauri::WebviewWindow,
    display_id: String,
) -> Result<DesktopStatus, String> {
    desktop::status(&window, &display_id)
}

#[tauri::command]
pub async fn wallpaper_coverage(
    window: tauri::WebviewWindow,
    maximized: bool,
    fullscreen: bool,
    exceptions: tauri::State<'_, PauseExceptions>,
) -> Result<WindowCoverage, String> {
    let hwnd = player_handle(&window)?;
    let core = Core::load()?;
    let _dpi = PhysicalPixels::enter()?;
    let span = player_suffix(window.label()) == Some(SPAN);
    if let Some(details) = core.details {
        let enabled = u32::from(maximized) | (u32::from(fullscreen) << 1);
        // SAFETY: RawSource consists entirely of integers, zero is a valid sentinel.
        let mut sources =
            vec![unsafe { std::mem::zeroed::<RawSource>() }; if span { 64 } else { 2 }];
        let capacity = sources.len() as u32;
        let flags = if let Some(filtered) = core.filtered {
            let names = exceptions.0.read().unwrap_or_else(|e| e.into_inner());
            let pointers: Vec<_> = names.iter().map(|s| s.as_ptr()).collect();
            // SAFETY: guard holds the NUL-terminated UTF-16 names for the full
            // synchronous call. The DLL borrows both slices up to their lengths.
            unsafe {
                filtered(
                    hwnd,
                    i32::from(span),
                    sources.as_mut_ptr(),
                    capacity,
                    enabled,
                    pointers.as_ptr(),
                    pointers.len() as u32,
                )
            }
        } else {
            // SAFETY: the legacy export writes at most capacity entries and retains no pointers.
            unsafe {
                details(
                    hwnd,
                    i32::from(span),
                    sources.as_mut_ptr(),
                    capacity,
                    enabled,
                )
            }
        };
        let mut result = WindowCoverage::from(flags);
        if flags & enabled != 0 || (result.mixed && enabled == 3) {
            result.sources = sources.iter().map_while(RawSource::decode).collect();
        }
        return Ok(result);
    }
    let check = if span {
        core.wallpaper_span_coverage
    } else {
        core.wallpaper_coverage
    };
    // SAFETY: the DLL checks this Tauri HWND and uses it only during the call.
    let flags = unsafe { check(hwnd) };
    Ok(flags.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_details_decode_utf16_and_stop_at_the_sentinel() {
        // SAFETY: all fields are unsigned integers.
        let mut record = unsafe { std::mem::zeroed::<RawSource>() };
        assert!(record.decode().is_none());
        record.kind = 2;
        record.title[..4].copy_from_slice(&[0x58c1, 0x7eb8, 0, 65]);
        let source = record.decode().unwrap();
        assert_eq!(source.title, "壁纸");
        assert_eq!(source.kind, "fullscreen");
    }

    #[test]
    fn labels_require_a_player_prefix_and_lowercase_or_numeric_suffix() {
        for suffix in ["1", "2", "span", "panel3"] {
            assert_eq!(
                player_suffix(&format!("{PLAYER_PREFIX}{suffix}")),
                Some(suffix)
            );
        }
        for invalid in [
            "main",
            "wallitor_video_playback",
            PLAYER_PREFIX,
            "wallitor_video_playback-1-x",
            "wallitor_video_playback-A",
        ] {
            assert!(player_suffix(invalid).is_none());
        }
    }

    #[test]
    fn zero_displays_is_distinct_from_failed_enumeration() {
        assert!(finish_displays(1, vec![]).unwrap().is_empty());
        assert_eq!(
            finish_displays(0, vec![]).err().as_deref(),
            Some("wallitor:layoutFailed")
        );
        assert_eq!(
            target_bounds(&[], SPAN).err().as_deref(),
            Some("wallitor:disconnected")
        );
    }

    #[test]
    fn targets_use_device_names_and_full_physical_bounds() {
        let mut info = MONITORINFOEXW::default();
        let id = r"\\.\DISPLAY9";
        for (slot, unit) in info.szDevice.iter_mut().zip(id.encode_utf16()) {
            *slot = unit;
        }
        info.monitorInfo.rcMonitor = RECT {
            left: -2560,
            top: -360,
            right: 0,
            bottom: 1080,
        };
        let left = Display::from_monitor(&info).unwrap();
        assert_eq!(left.id, id);
        assert_eq!((left.width, left.height, left.primary), (2560, 1440, false));
        let main = Display {
            id: r"\\.\DISPLAY1".into(),
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            primary: true,
        };
        let mut screens = [main, left];
        for _ in 0..2 {
            let target = target_bounds(&screens, id).unwrap();
            assert_eq!(
                (target.left, target.top, target.right, target.bottom),
                (-2560, -360, 0, 1080)
            );
            let span = target_bounds(&screens, SPAN).unwrap();
            assert_eq!(
                (span.left, span.top, span.right, span.bottom),
                (-2560, -360, 1920, 1080)
            );
            screens.reverse();
        }
        assert!(target_bounds(&screens[..1], id).is_err());
        assert!(target_bounds(&[], SPAN).is_err());
    }

    #[test]
    fn power_distinguishes_unplugged_unknown_and_no_battery() {
        for (ac, flag, charge, battery, percent) in [
            (0, 1, 73, Some(true), Some(73)),
            (1, 8, 73, Some(false), Some(73)),
            (0, 4, 0, Some(true), Some(0)),
            (1, 1, 100, Some(false), Some(100)),
            (1, 128, 100, Some(false), None),
            (255, 255, 255, None, None),
            (0, 255, 255, Some(true), None),
            (255, 1, 52, None, Some(52)),
        ] {
            let state = PowerStatus::from(SYSTEM_POWER_STATUS {
                ACLineStatus: ac,
                BatteryFlag: flag,
                BatteryLifePercent: charge,
                ..Default::default()
            });
            assert_eq!(state.on_battery, battery);
            assert_eq!(state.percent, percent);
        }
        assert_eq!(
            serde_json::to_value(PowerStatus::default()).unwrap(),
            serde_json::json!({ "onBattery": null, "percent": null })
        );
    }

    #[test]
    fn coverage_bits_are_independent() {
        for (flags, maximized, fullscreen, mixed) in [
            (0, false, false, false),
            (1, true, false, false),
            (2, false, true, false),
            (3, true, true, false),
            (4, false, false, true),
        ] {
            let coverage = WindowCoverage::from(flags);
            assert_eq!(
                (coverage.maximized, coverage.fullscreen, coverage.mixed),
                (maximized, fullscreen, mixed)
            );
        }
    }

    #[test]
    fn missing_dll_reports_its_path() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("wallitor-core.dll");
        let error = Core::open(&missing).err().expect("a missing DLL must fail");
        assert!(error.contains(&missing.display().to_string()));
    }
}
