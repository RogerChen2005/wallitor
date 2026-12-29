use semver::Version;
use serde::Deserialize;
use std::{
    ffi::c_void,
    mem::size_of,
    ptr,
    time::{Duration, Instant},
};
use windows_sys::{
    core::w,
    Win32::{
        Networking::WinHttp::*,
        UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    },
};

mod silent;

const FAILED: &str = "wallitor:updateFailed";
const MAX_RESPONSE: usize = 512 * 1024;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
}

fn newer_release(data: &[u8], current: &str) -> Result<Option<String>, &'static str> {
    let release: Release = serde_json::from_slice(data).map_err(|_| FAILED)?;
    if release.draft || release.prerelease {
        return Ok(None);
    }
    newer_tag(&release.tag_name, current)
}

fn newer_tag(tag: &str, current: &str) -> Result<Option<String>, &'static str> {
    let tag = tag.strip_prefix(['v', 'V']).unwrap_or(tag);
    let version = Version::parse(tag).map_err(|_| FAILED)?;
    let installed = Version::parse(current).map_err(|_| FAILED)?;
    if !version.pre.is_empty() || !version.cmp_precedence(&installed).is_gt() {
        return Ok(None);
    }
    // Build metadata is not part of the version comparison or the UI label.
    Ok(Some(format!(
        "{}.{}.{}",
        version.major, version.minor, version.patch
    )))
}

fn newer_redirect(location: &str, current: &str) -> Result<Option<String>, &'static str> {
    let tag = location
        .strip_prefix("https://github.com/r3turNO/wallitor/releases/tag/")
        .ok_or(FAILED)?;
    newer_tag(tag, current)
}

struct HttpHandle(*mut c_void);

impl HttpHandle {
    fn new(handle: *mut c_void) -> Result<Self, &'static str> {
        if handle.is_null() {
            return Err(FAILED);
        }
        Ok(Self(handle))
    }
}

impl Drop for HttpHandle {
    fn drop(&mut self) {
        // SAFETY: each successful WinHttpOpen/Connect/OpenRequest is owned once.
        unsafe { WinHttpCloseHandle(self.0) };
    }
}

fn fetch_latest() -> Result<Option<String>, &'static str> {
    fetch(Source::Api, Instant::now() + Duration::from_secs(20))
}

enum Source {
    Api,
    ReleasePage,
}

fn fetch(source: Source, deadline: Instant) -> Result<Option<String>, &'static str> {
    let (host, method, path, accept) = match source {
        Source::Api => (
            w!("api.github.com"),
            w!("GET"),
            w!("/repos/r3turNO/wallitor/releases/latest"),
            w!("Accept: application/vnd.github+json\r\n"),
        ),
        Source::ReleasePage => (
            w!("github.com"),
            w!("HEAD"),
            w!("/r3turNO/wallitor/releases/latest"),
            w!("Accept: text/html\r\n"),
        ),
    };
    let mut data = Vec::new();
    // SAFETY: WinHTTP is synchronous here. All string arguments are static
    // UTF-16 literals, and handles and buffers outlive their respective calls.
    unsafe {
        let session = HttpHandle::new(WinHttpOpen(
            w!("Wallitor"),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            ptr::null(),
            ptr::null(),
            0,
        ))?;
        let timeout = (deadline
            .saturating_duration_since(Instant::now())
            .as_millis()
            / 4) as i32;
        if timeout == 0 || WinHttpSetTimeouts(session.0, timeout, timeout, timeout, timeout) == 0 {
            return Err(FAILED);
        }
        let connection = HttpHandle::new(WinHttpConnect(
            session.0,
            host,
            INTERNET_DEFAULT_HTTPS_PORT,
            0,
        ))?;
        let request = HttpHandle::new(WinHttpOpenRequest(
            connection.0,
            method,
            path,
            ptr::null(),
            ptr::null(),
            ptr::null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        let disabled =
            WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;
        if WinHttpSetOption(
            request.0,
            WINHTTP_OPTION_DISABLE_FEATURE,
            ptr::from_ref(&disabled).cast(),
            size_of::<u32>() as u32,
        ) == 0
            || WinHttpSendRequest(request.0, accept, u32::MAX, ptr::null(), 0, 0, 0) == 0
            || WinHttpReceiveResponse(request.0, ptr::null_mut()) == 0
        {
            return Err(FAILED);
        }
        let mut status = 0u32;
        let mut len = size_of::<u32>() as u32;
        if WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            ptr::null(),
            ptr::from_mut(&mut status).cast(),
            &mut len,
            ptr::null_mut(),
        ) == 0
            || Instant::now() >= deadline
        {
            return Err(FAILED);
        }
        match (source, status) {
            (Source::Api, 200) => {}
            (Source::Api, 403 | 429) => {
                // Shared public IPs can exhaust GitHub's anonymous API quota.
                // Inspect the official latest-release redirect, never follow it.
                return fetch(Source::ReleasePage, deadline);
            }
            (Source::ReleasePage, 301 | 302 | 303 | 307 | 308) => {
                let mut location = [0u16; 512];
                let mut bytes = size_of_val(&location) as u32;
                if WinHttpQueryHeaders(
                    request.0,
                    WINHTTP_QUERY_LOCATION,
                    ptr::null(),
                    location.as_mut_ptr().cast(),
                    &mut bytes,
                    ptr::null_mut(),
                ) == 0
                {
                    return Err(FAILED);
                }
                let url =
                    String::from_utf16(&location[..bytes as usize / 2]).map_err(|_| FAILED)?;
                return newer_redirect(&url, crate::VERSION);
            }
            _ => return Err(FAILED),
        }
        let mut buf = [0u8; 8192];
        loop {
            let mut read = 0u32;
            if Instant::now() >= deadline
                || WinHttpReadData(
                    request.0,
                    buf.as_mut_ptr().cast(),
                    buf.len() as u32,
                    &mut read,
                ) == 0
                || data.len() + read as usize > MAX_RESPONSE
            {
                return Err(FAILED);
            }
            if read == 0 {
                break;
            }
            data.extend_from_slice(&buf[..read as usize]);
        }
    }
    newer_release(&data, crate::VERSION)
}

#[tauri::command]
pub async fn check_for_updates() -> Result<Option<String>, &'static str> {
    tauri::async_runtime::spawn_blocking(fetch_latest)
        .await
        .map_err(|_| FAILED)?
}

#[tauri::command]
pub fn silent_update_available(window: tauri::WebviewWindow) -> bool {
    window.label() == "main" && silent::installed()
}

#[tauri::command]
pub async fn prepare_silent_update(
    window: tauri::WebviewWindow,
    version: String,
    request: String,
    manual: bool,
    progress: tauri::ipc::Channel<silent::Progress>,
) -> Result<silent::Progress, &'static str> {
    silent::prepare(window, version, request, manual, progress).await
}

#[tauri::command]
pub fn defer_update(window: tauri::WebviewWindow, request: String) {
    if window.label() == "main" {
        silent::cancel(&request);
    }
}

#[tauri::command]
pub async fn install_silent_update(
    window: tauri::WebviewWindow,
    version: String,
    request: String,
) -> Result<(), &'static str> {
    silent::install(window, version, request)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GitHubPage {
    Repository,
    Releases,
}

#[tauri::command]
pub fn open_github(page: GitHubPage) -> Result<(), &'static str> {
    let (url, error) = match page {
        GitHubPage::Repository => (
            w!("https://github.com/r3turNO/wallitor"),
            "wallitor:openRepositoryFailed",
        ),
        GitHubPage::Releases => (
            w!("https://github.com/r3turNO/wallitor/releases/latest"),
            "wallitor:openReleaseFailed",
        ),
    };
    // SAFETY: both destinations are static, NUL-terminated HTTPS URLs.
    // Never pass a URL supplied by the webview or release metadata to the shell.
    let result = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            w!("open"),
            url,
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_page_only_accepts_known_destinations() {
        assert!(matches!(
            serde_json::from_str::<GitHubPage>(r#""repository""#),
            Ok(GitHubPage::Repository)
        ));
        assert!(matches!(
            serde_json::from_str::<GitHubPage>(r#""releases""#),
            Ok(GitHubPage::Releases)
        ));
        assert!(serde_json::from_str::<GitHubPage>(r#""https://example.org""#).is_err());
    }

    fn check(tag: &str, draft: bool, prerelease: bool) -> Result<Option<String>, &'static str> {
        let release = serde_json::json!({
            "tag_name": tag, "draft": draft, "prerelease": prerelease,
            "html_url": "https://example.invalid/"
        });
        newer_release(release.to_string().as_bytes(), "1.2.2")
    }

    #[test]
    fn compares_release_numbers_and_ignores_build_metadata() {
        assert_eq!(
            check("v1.2.10", false, false).unwrap().as_deref(),
            Some("1.2.10")
        );
        assert_eq!(
            check("2.0.0+win64", false, false).unwrap().as_deref(),
            Some("2.0.0")
        );
        for tag in ["1.2.0", "1.2.2", "1.2.2+newbuild"] {
            assert_eq!(check(tag, false, false), Ok(None));
        }
    }

    #[test]
    fn ignores_drafts_and_prereleases_and_rejects_invalid_responses() {
        assert_eq!(check("2.0.0", true, false), Ok(None));
        assert_eq!(check("2.0.0", false, true), Ok(None));
        assert_eq!(check("2.0.0-rc.1", false, false), Ok(None));
        assert!(check("not-a-version", false, false).is_err());
        assert!(check("vv2.0.0", false, false).is_err());
        assert!(newer_release(br#"{"message":"Rate limit exceeded"}"#, "1.2.2").is_err());
    }

    #[test]
    fn accepts_only_the_official_release_tag_location() {
        let prefix = "https://github.com/r3turNO/wallitor/releases/tag/";
        assert_eq!(
            newer_redirect(&format!("{prefix}v1.3.0"), "1.2.2")
                .unwrap()
                .as_deref(),
            Some("1.3.0")
        );
        assert_eq!(newer_redirect(&format!("{prefix}1.2.0"), "1.2.2"), Ok(None));
        assert_eq!(
            newer_redirect(&format!("{prefix}2.0.0-rc.1"), "1.2.2"),
            Ok(None)
        );
        for location in [
            "http://github.com/r3turNO/wallitor/releases/tag/1.3.0",
            "https://github.com.example.invalid/r3turNO/wallitor/releases/tag/1.3.0",
            "https://github.com/other/wallitor/releases/tag/1.3.0",
            "https://github.com/r3turNO/wallitor/releases/tag/1.3.0/download",
            "https://github.com/r3turNO/wallitor/releases/tag/1.3.0?url=other",
        ] {
            assert!(newer_redirect(location, "1.2.2").is_err());
        }
    }

    #[test]
    #[ignore = "explicit network smoke test against the public GitHub release endpoint"]
    fn checks_live_github_release() {
        let update = fetch_latest().expect("GitHub should return a valid stable release");
        println!("Installed {}, available update: {update:?}", crate::VERSION);
    }
}
