//! Read the active desktop folder view on a dedicated COM apartment. No item
//! names, data objects or file paths are requested. Only rectangles leave it.
use crate::handler::apply::PhysicalPixels;
use std::{ptr, time::Instant};
use windows::{
    core::Interface,
    Win32::{
        Foundation::POINT as ShellPoint,
        System::{
            Com::{
                CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IServiceProvider,
                CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED,
            },
            Variant::VARIANT,
        },
        UI::Shell::{
            IFolderView2, IShellBrowser, IShellWindows, SID_STopLevelBrowser, ShellWindows,
            CSIDL_DESKTOP, FWF_NOICONS, SVGIO_ALLVIEW, SWC_DESKTOP, SWFO_NEEDDISPATCH,
        },
    },
};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::ClientToScreen,
    UI::WindowsAndMessaging::{FindWindowExW, GetClientRect, GetShellWindow, IsWindowVisible},
};

// Bound the cost of the two cross-process COM calls per item. A partial scan
// could make an occupied area look empty, so reject oversized views as a unit.
const MAX_ITEMS: i32 = 512;

struct Apartment;

impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: created only after successful initialization on this thread.
        unsafe { CoUninitialize() };
    }
}

pub(super) fn read_cells(deadline: Instant) -> Option<Vec<RECT>> {
    let _dpi = PhysicalPixels::enter().ok()?;
    // SAFETY: the caller provides a fresh thread. All COM objects below are
    // released on it, before the apartment guard is dropped. No Explorer
    // instance is requested if the user has no active shell.
    unsafe {
        if GetShellWindow().is_null() {
            return None;
        }
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return None;
        }
        let _apartment = Apartment;
        let windows: IShellWindows =
            CoCreateInstance(&ShellWindows, None, CLSCTX_LOCAL_SERVER).ok()?;
        let desktop = VARIANT::from(CSIDL_DESKTOP as i32);
        let mut unused = 0;
        let dispatch = windows
            .FindWindowSW(
                &desktop,
                &VARIANT::default(),
                SWC_DESKTOP,
                &mut unused,
                SWFO_NEEDDISPATCH,
            )
            .ok()?;
        let provider: IServiceProvider = dispatch.cast().ok()?;
        let browser: IShellBrowser = provider.QueryService(&SID_STopLevelBrowser).ok()?;
        let view = browser.QueryActiveShellView().ok()?;
        let folder: IFolderView2 = view.cast().ok()?;
        let hwnd = view.GetWindow().ok()?.0;
        if hwnd.is_null() {
            return None;
        }
        let list = FindWindowExW(
            hwnd,
            ptr::null_mut(),
            windows_sys::w!("SysListView32"),
            ptr::null(),
        );
        let icons = if list.is_null() { hwnd } else { list };
        if IsWindowVisible(icons) == 0
            || folder.GetCurrentFolderFlags().ok()? & FWF_NOICONS.0 as u32 != 0
        {
            return Some(Vec::new());
        }
        let count = folder.ItemCount(SVGIO_ALLVIEW).ok()?;
        if !(0..=MAX_ITEMS).contains(&count) {
            return None;
        }
        if count == 0 {
            return Some(Vec::new());
        }
        let origin = client_bounds(icons)?;
        let mut spacing = ShellPoint::default();
        folder.GetSpacing(&mut spacing).ok()?;
        if spacing.x <= 0 || spacing.y <= 0 {
            return None;
        }
        let mut cells = Vec::with_capacity(count as usize);
        for index in 0..count {
            if Instant::now() >= deadline {
                return None;
            }
            let pidl = folder.Item(index).ok()?;
            if pidl.is_null() {
                return None;
            }
            // IFolderView::Item transfers the PIDL. Free it even if the item
            // has been removed between Item and GetItemPosition.
            let position = folder.GetItemPosition(pidl);
            CoTaskMemFree(Some(pidl.cast()));
            let position = position.ok()?;
            let left = origin.left.checked_add(position.x)?;
            let top = origin.top.checked_add(position.y)?;
            cells.push(RECT {
                left,
                top,
                right: left.checked_add(spacing.x)?,
                bottom: top.checked_add(spacing.y)?,
            });
        }
        Some(cells)
    }
}

// PhysicalPixels::enter() must cover both the player and Explorer calls.
pub(super) fn client_bounds(hwnd: HWND) -> Option<RECT> {
    let mut bounds = RECT::default();
    let mut origin = POINT::default();
    // SAFETY: only a borrowed window handle and two valid output buffers.
    if unsafe { GetClientRect(hwnd, &mut bounds) } == 0
        || unsafe { ClientToScreen(hwnd, &mut origin) } == 0
        || bounds.right <= 0
        || bounds.bottom <= 0
    {
        return None;
    }
    Some(RECT {
        left: origin.x,
        top: origin.y,
        right: origin.x.checked_add(bounds.right)?,
        bottom: origin.y.checked_add(bounds.bottom)?,
    })
}
