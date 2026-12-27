use super::get_absolute_path;
use libloading::Library;
use std::{ffi::c_void, path::Path, sync::OnceLock};

type SetWallpaper = unsafe extern "C" fn(*mut c_void) -> i32;
type WallpaperCoverage = unsafe extern "C" fn(*mut c_void) -> u32;

#[derive(serde::Serialize)]
pub struct WindowCoverage {
    maximized: bool,
    fullscreen: bool,
}

impl From<u32> for WindowCoverage {
    fn from(flags: u32) -> Self {
        // DWORD bits from wallitor-core. Separate windows may set both.
        Self {
            maximized: flags & 1 != 0,
            fullscreen: flags & 2 != 0,
        }
    }
}

struct Core {
    _library: Library,
    set_wallpaper: SetWallpaper,
    wallpaper_coverage: WallpaperCoverage,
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
        let incompatible =
            |err| format!("请使用随程序发布的 wallitor-core.dll，当前版本不兼容：{err}");
        // SAFETY: use the DLL beside the executable. Its exported C functions use
        // Win32 HWND (pointer), BOOL (i32) and DWORD (u32). CORE keeps the DLL loaded
        // for the lifetime of both function pointers. A failed load can be retried.
        let core = unsafe {
            let library = Library::new(path).map_err(|err| {
                format!(
                    "无法加载 {}，请检查 DLL 是否存在且架构匹配：{err}",
                    path.display()
                )
            })?;
            Self {
                set_wallpaper: *library
                    .get::<SetWallpaper>("set_wallpaper_hwnd")
                    .map_err(incompatible)?,
                wallpaper_coverage: *library
                    .get::<WallpaperCoverage>("wallpaper_coverage")
                    .map_err(incompatible)?,
                _library: library,
            }
        };
        Ok(core)
    }
}

fn player_handle(window: &tauri::WebviewWindow) -> Result<*mut c_void, String> {
    if window.label() != "wallitor_video_playback" {
        return Err("仅允许播放器调用桌面接口".into());
    }
    window
        .hwnd()
        .map(|handle| handle.0)
        .map_err(|err| format!("无法获取播放器窗口：{err}"))
}

#[tauri::command]
pub async fn set_wallpaper(window: tauri::WebviewWindow) -> Result<bool, String> {
    let hwnd = player_handle(&window)?;
    let core = Core::load()?;
    // SAFETY: Tauri supplies the calling window handle. The DLL validates it
    // again before use and never stores it after the call returns.
    if unsafe { (core.set_wallpaper)(hwnd) } == 0 {
        return Err("无法将播放器挂载到 Windows 桌面，请确认资源管理器运行正常后重试".into());
    }
    Ok(true)
}

#[tauri::command]
pub async fn wallpaper_coverage(window: tauri::WebviewWindow) -> Result<WindowCoverage, String> {
    let hwnd = player_handle(&window)?;
    let core = Core::load()?;
    // SAFETY: the DLL checks this Tauri HWND and uses it only during the call.
    let flags = unsafe { (core.wallpaper_coverage)(hwnd) };
    Ok(flags.into())
}

#[cfg(test)]
mod tests {
    use super::{Core, WindowCoverage};

    #[test]
    fn coverage_bits_are_independent() {
        for (flags, maximized, fullscreen) in [
            (0, false, false),
            (1, true, false),
            (2, false, true),
            (3, true, true),
        ] {
            let coverage = WindowCoverage::from(flags);
            assert_eq!(
                (coverage.maximized, coverage.fullscreen),
                (maximized, fullscreen)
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
