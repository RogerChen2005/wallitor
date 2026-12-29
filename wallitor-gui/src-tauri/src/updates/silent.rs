//! Only the installer edition can opt in. Keep bytes, trust anchors and paths
//! entirely on the Rust side of the IPC boundary.
use super::{newer_tag, FAILED};
use std::{
    fs,
    path::Path,
    ptr,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{
    ipc::Channel,
    utils::{config::BundleType, platform::bundle_type},
    WebviewWindow,
};
use tauri_plugin_updater::{Updater, UpdaterExt};
use windows_sys::{
    core::w,
    Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY,
    },
};

const MANIFEST: &str = "https://github.com/r3turNO/wallitor/releases/latest/download/latest.json";
const PUBLIC_KEY: Option<&str> = option_env!("TAURI_UPDATER_PUBLIC_KEY");

struct Pending {
    version: String,
    manual: bool,
    metadata: serde_json::Value,
    bytes: Vec<u8>,
}

enum Work {
    Downloading(Box<dyn Fn() + Send>),
    Ready(Pending),
}

// Only one active transfer or verified package. A delayed reply/cancellation
// from a previous attempt must never affect the newer one.
static ACTIVE: Mutex<Option<(String, Work)>> = Mutex::new(None);

#[derive(Default, Clone, Copy, serde::Serialize)]
pub(crate) struct Progress {
    received: u64,
    total: Option<u64>,
    verifying: bool,
}

impl Progress {
    fn record(&mut self, bytes: usize, length: Option<u64>) {
        self.received += bytes as u64;
        self.total = length.filter(|size| *size >= self.received && *size > 0);
    }
}

fn registered_path() -> Option<String> {
    let mut value = vec![0u16; 32768];
    let mut size = (value.len() * 2) as u32;
    // SAFETY: the strings are static and terminated, and size starts as the
    // buffer capacity in bytes. The current-user x64 NSIS key stores REG_SZ.
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Wallitor"),
            w!("InstallLocation"),
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
            ptr::null_mut(),
            value.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if result != 0 || size < 4 || size % 2 != 0 {
        return None;
    }
    String::from_utf16(value.get(..(size as usize / 2 - 1))?).ok()
}

fn matches_install(exe: &Path, location: &str) -> bool {
    // NSIS wraps InstallLocation in quotes. A portable copy must not update a
    // separate installation on this machine, even if both have the same name.
    let dir = Path::new(location.trim_matches('"'));
    dir.is_absolute()
        && dir.join("uninstall.exe").is_file()
        && exe.canonicalize().is_ok_and(|current| {
            dir.join("wallitor-gui.exe")
                .canonicalize()
                .is_ok_and(|installed| current == installed)
        })
}

pub(super) fn installed() -> bool {
    cfg!(target_arch = "x86_64")
        && PUBLIC_KEY.is_some_and(|key| !key.trim().is_empty())
        && matches!(bundle_type(), Some(BundleType::Nsis))
        && std::env::current_exe().is_ok_and(|exe| {
            registered_path().is_some_and(|location| matches_install(&exe, &location))
        })
}

fn opted_in(data: &[u8]) -> bool {
    serde_json::from_slice::<serde_json::Value>(data).is_ok_and(|settings| {
        settings["check_updates"] == true && settings["silent_update"] == true
    })
}

fn authorize(window: &WebviewWindow, version: &str, manual: bool) -> Result<(), &'static str> {
    if window.label() != "main"
        || !installed()
        || newer_tag(version, crate::VERSION)?.as_deref() != Some(version)
    {
        return Err(FAILED);
    }
    if !manual {
        let path = crate::handler::get_absolute_path("settings.json").map_err(|_| FAILED)?;
        if !fs::read(path).is_ok_and(|data| opted_in(&data)) {
            return Err(FAILED);
        }
    }
    Ok(())
}

fn updater(window: &WebviewWindow, tray: bool) -> Result<Updater, &'static str> {
    let mut builder = window
        .updater_builder()
        .pubkey(PUBLIC_KEY.ok_or(FAILED)?.trim())
        .endpoints(vec![MANIFEST.parse().map_err(|_| FAILED)?])
        .map_err(|_| FAILED)?
        .timeout(Duration::from_secs(20))
        .configure_client(|client| client.https_only(true))
        // The default hook tears down every webview *before* ShellExecuteW.
        // Keep the app usable if Windows rejects the launch. Tauri exits the
        // process itself only once the installer actually starts.
        .on_before_exit(|| {})
        // Do not forward the original invocation (e.g. Agent import commands)
        // to a freshly installed app. Only restore the previous visibility.
        .restart_after_install(false)
        .clear_installer_args()
        .installer_arg("/R");
    if tray {
        builder = builder.installer_args(["/ARGS", "--wallitor-update-tray"]);
    }
    builder.build().map_err(|_| FAILED)
}

fn valid_asset(version: &str, announced: &str, url: &str) -> bool {
    version == announced
        && url == format!(
            "https://github.com/r3turNO/wallitor/releases/download/{version}/Wallitor_{version}_amd64-setup.exe"
        )
}

async fn download(
    window: WebviewWindow,
    version: String,
    manual: bool,
    progress: Channel<Progress>,
) -> Result<(Pending, Progress), &'static str> {
    let mut update = updater(&window, false)?
        .check()
        .await
        .map_err(|_| FAILED)?
        .ok_or(FAILED)?;
    if !valid_asset(&version, &update.version, update.download_url.as_str()) {
        return Err(FAILED);
    }
    update.timeout = Some(Duration::from_secs(120));
    // Tauri verifies the signature and its signed version before returning.
    let stats = Mutex::new(Progress::default());
    let mut reported: Option<Instant> = None;
    let bytes = update
        .download(
            |bytes, total| {
                if let Ok(mut state) = stats.lock() {
                    state.record(bytes, total);
                    if reported.is_none_or(|last| last.elapsed() >= Duration::from_millis(120)) {
                        reported = Some(Instant::now());
                        let _ = progress.send(*state);
                    }
                }
            },
            || {
                // Tauri calls this after the last chunk and before signature verification.
                if let Ok(mut state) = stats.lock() {
                    state.verifying = true;
                    let _ = progress.send(*state);
                }
            },
        )
        .await
        .map_err(|_| FAILED)?;
    if !bytes.starts_with(b"MZ") {
        return Err(FAILED);
    }
    authorize(&window, &version, manual)?;
    let final_progress = stats.into_inner().map_err(|_| FAILED)?;
    Ok((
        Pending {
            version,
            manual,
            bytes,
            metadata: update.raw_json,
        },
        final_progress,
    ))
}

pub(super) async fn prepare(
    window: WebviewWindow,
    version: String,
    request: String,
    manual: bool,
    progress: Channel<Progress>,
) -> Result<Progress, &'static str> {
    authorize(&window, &version, manual)?;
    let task = {
        let mut active = ACTIVE.lock().map_err(|_| FAILED)?;
        if active.is_some() || request.is_empty() || request.len() > 64 {
            return Err(FAILED);
        }
        let task = tauri::async_runtime::spawn(download(window, version, manual, progress));
        let abort = task.inner().abort_handle();
        *active = Some((
            request.clone(),
            Work::Downloading(Box::new(move || abort.abort())),
        ));
        task
    };
    let result = task.await.map_err(|_| FAILED).and_then(|pending| pending);
    let mut active = ACTIVE.lock().map_err(|_| FAILED)?;
    if !active.as_ref().is_some_and(|(id, _)| id == &request) {
        return Err(FAILED);
    }
    *active = None;
    let (pending, final_progress) = result?;
    *active = Some((request, Work::Ready(pending)));
    Ok(final_progress)
}

pub(super) fn cancel(request: &str) {
    if let Ok(mut active) = ACTIVE.lock() {
        if active.as_ref().is_some_and(|(id, _)| id == request) {
            if let Some((_, Work::Downloading(abort))) = active.take() {
                abort();
            }
        }
    }
}

pub(super) fn install(
    window: WebviewWindow,
    version: String,
    request: String,
) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err(FAILED);
    }
    let pending = {
        let mut active = ACTIVE.lock().map_err(|_| FAILED)?;
        if !matches!(&*active, Some((id, Work::Ready(_))) if id == &request) {
            return Err(FAILED);
        }
        let Some((_, Work::Ready(pending))) = active.take() else {
            return Err(FAILED);
        };
        pending
    };
    authorize(&window, &version, pending.manual)?;
    if pending.version != version {
        return Err(FAILED);
    }
    let tray =
        !window.is_visible().map_err(|_| FAILED)? || window.is_minimized().map_err(|_| FAILED)?;
    // restore_update rebuilds the trusted local config, requiring a signed
    // version even for cached data. install re-verifies the exact bytes.
    let update = updater(&window, tray)?
        .restore_update(pending.metadata)
        .map_err(|_| FAILED)?
        .ok_or(FAILED)?;
    update.install(pending.bytes).map_err(|_| FAILED)
}

#[cfg(test)]
mod tests;
