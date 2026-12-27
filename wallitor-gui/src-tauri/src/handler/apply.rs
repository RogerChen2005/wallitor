use super::get_absolute_path;
use libloading::Library;
use std::{ffi::c_void, path::Path, sync::OnceLock};

type SetWallpaper = unsafe extern "C" fn(*mut c_void) -> i32;
type AnyMaximized = unsafe extern "C" fn() -> i32;

struct Core {
    _library: Library,
    set_wallpaper: SetWallpaper,
    any_maximized: AnyMaximized,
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
        // Win32 HWND (pointer) and BOOL (32-bit int). CORE keeps the DLL loaded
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
                any_maximized: *library
                    .get::<AnyMaximized>("any_maximized")
                    .map_err(incompatible)?,
                _library: library,
            }
        };
        Ok(core)
    }
}

#[tauri::command]
pub async fn set_wallpaper(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "wallitor_video_playback" {
        return Err("仅允许将播放器窗口设为壁纸".into());
    }
    let core = Core::load()?;
    let hwnd = window
        .hwnd()
        .map_err(|err| format!("无法获取播放器窗口：{err}"))?;
    // SAFETY: Tauri supplies the calling window handle. The DLL validates it
    // again before use and never stores it after the call returns.
    if unsafe { (core.set_wallpaper)(hwnd.0) } == 0 {
        return Err("无法将播放器挂载到 Windows 桌面，请确认资源管理器运行正常后重试".into());
    }
    Ok(true)
}

#[tauri::command]
pub async fn any_zoomed() -> bool {
    // SAFETY: the function takes no arguments and remains valid while CORE is alive.
    CORE.get()
        .is_some_and(|core| unsafe { (core.any_maximized)() != 0 })
}

#[cfg(test)]
mod tests {
    use super::Core;

    #[test]
    fn missing_dll_reports_its_path() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("wallitor-core.dll");
        let error = Core::open(&missing).err().expect("a missing DLL must fail");
        assert!(error.contains(&missing.display().to_string()));
    }
}
