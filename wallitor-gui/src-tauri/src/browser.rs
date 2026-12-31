use std::ptr;
use windows_sys::{
    core::w,
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

// Only call from commands that build the destination on the host. Never
// expose a general-purpose shell or URL opener to a webview.
pub(crate) fn open_https(url: &str, error: &'static str) -> Result<(), &'static str> {
    if !url.starts_with("https://") || url.contains('\0') {
        return Err(error);
    }
    let wide: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // SAFETY: the terminated buffer outlives the call and no arguments are passed.
    let result = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            w!("open"),
            wide.as_ptr(),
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
