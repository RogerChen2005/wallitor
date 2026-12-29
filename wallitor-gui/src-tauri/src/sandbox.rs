//! Native backstop for the HTML preview and desktop iframe policies.
use tauri::{Manager, Resource, Webview};
use webview2_com::{
    take_pwstr, Microsoft::Web::WebView2::Win32::*, NavigationStartingEventHandler,
    NewWindowRequestedEventHandler, PermissionRequestedEventHandler,
};

const FAILED: &str = "wallitor:sandboxFailed";

struct Protected;
impl Resource for Protected {}

fn inline_document(url: &str) -> bool {
    matches!(url, "about:srcdoc" | "about:blank")
}

fn install(web: &ICoreWebView2) -> Result<(), webview2_com::Error> {
    // SAFETY: with_webview runs on the owning thread. WebView2 retains the
    // handlers for this controller's lifetime. None capture a window handle.
    unsafe {
        let mut token = 0;
        web.Settings()?.SetAreHostObjectsAllowed(false)?;
        web.add_FrameNavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let mut uri = Default::default();
                    let allowed = args.Uri(&mut uri).is_ok() && inline_document(&take_pwstr(uri));
                    args.SetCancel(!allowed)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        web.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        web.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

// Gate the HTML bytes themselves. A newly created player can reuse the label
// of a closed player, so keep the marker in this specific WebView's table.
pub async fn ensure(view: &Webview) -> Result<(), String> {
    let (send, mut receive) = tauri::async_runtime::channel(1);
    let owner = view.clone();
    view.with_webview(move |platform| {
        let installed = owner
            .resources_table()
            .names()
            .any(|(_, name)| name == Protected.name());
        let ok = installed || {
            // SAFETY: platform is scoped to this WebView2 controller callback.
            let web = unsafe { platform.controller().CoreWebView2() };
            web.is_ok_and(|web| install(&web).is_ok())
        };
        if ok && !installed {
            owner.resources_table().add(Protected);
        }
        let _ = send.try_send(ok);
    })
    .map_err(|_| FAILED)?;
    match receive.recv().await {
        Some(true) => Ok(()),
        _ => Err(FAILED.into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn allow_only_inline_frame_documents() {
        assert!(super::inline_document("about:srcdoc"));
        assert!(super::inline_document("about:blank"));
        for url in [
            "",
            "https://example.org",
            "file:///sample.html",
            "about:blank?url=1",
        ] {
            assert!(!super::inline_document(url));
        }
    }
}
