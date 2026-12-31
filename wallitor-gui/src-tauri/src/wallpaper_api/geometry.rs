//! Player-relative geometry only. HWNDs and global coordinates stop here.
use super::registry::{ready, status};
use crate::{
    cursor,
    desktop_layout::{self, Area},
    handler::apply::PhysicalPixels,
};
use serde_json::{json, Value};
use std::sync::LazyLock;
use windows_sys::Win32::{
    Foundation::RECT,
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL},
    UI::HiDpi::GetDpiForWindow,
    UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    },
};

static ORIGIN: LazyLock<i64> = LazyLock::new(|| chrono::Utc::now().timestamp_millis());

// A preview has no dedicated HWND. Its trusted parent measures the iframe
// before the CSS transform. Never use these inputs for desktop playback.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreviewBox {
    width: u32,
    height: u32,
    scale_factor: f64,
    zoom: f64,
    x: f64,
    y: f64,
}
impl PreviewBox {
    pub fn snapshot(&self) -> Value {
        if !(1..=32768).contains(&self.width)
            || !(1..=32768).contains(&self.height)
            || !(0.25..=10.).contains(&self.scale_factor)
            || !(1.0..=3.0).contains(&self.zoom)
            || !(0.0..=1.0).contains(&self.x)
            || !(0.0..=1.0).contains(&self.y)
        {
            return status("unavailable");
        }
        Plane {
            x: self.x,
            y: self.y,
            zoom: self.zoom,
        }
        .viewport(self.width, self.height, self.scale_factor)
    }
}

pub(super) struct Plane {
    x: f64,
    y: f64,
    zoom: f64,
}

impl Plane {
    pub fn new(options: &Value) -> Self {
        Self {
            x: options["x"].as_f64().unwrap_or(50.) / 100.,
            y: options["y"].as_f64().unwrap_or(50.) / 100.,
            zoom: options["zoom"].as_f64().unwrap_or(1.).clamp(1., 3.),
        }
    }
    fn axis(&self, v: f64, a: f64) -> f64 {
        a + (v - a) / self.zoom
    }
    fn viewport(&self, width: u32, height: u32, scale: f64) -> Value {
        let visible = self.area(Area {
            x: 0.,
            y: 0.,
            width: 1.,
            height: 1.,
        });
        ready(json!({"width":width,"height":height,"scaleFactor":scale,
                     "zoom":self.zoom,"visibleRect":visible}))
    }
    pub fn player_viewport(&self, hwnd: usize) -> Value {
        let Some(view) = desktop_layout::viewport(hwnd) else {
            return status("unavailable");
        };
        // SAFETY: viewport checks the owner and physical client bounds. A
        // stale window reports zero DPI. No desktop origin leaves Rust.
        let dpi = unsafe { GetDpiForWindow(hwnd as _) };
        if dpi == 0 {
            return status("unavailable");
        }
        self.viewport(
            view.right.abs_diff(view.left),
            view.bottom.abs_diff(view.top),
            f64::from(dpi) / 96.,
        )
    }
    fn area(&self, cell: Area) -> Area {
        Area {
            x: self.axis(cell.x, self.x),
            y: self.axis(cell.y, self.y),
            width: cell.width / self.zoom,
            height: cell.height / self.zoom,
        }
    }
    fn clipped_work_area(&self, view: RECT, work: RECT) -> Option<Area> {
        let width = f64::from(view.right) - f64::from(view.left);
        let height = f64::from(view.bottom) - f64::from(view.top);
        if width <= 0. || height <= 0. {
            return None;
        }
        // Clip in screen space before undoing zoom. Otherwise the region
        // outside a small player could leak into the visible zoomed canvas.
        let horizontal = |x: i32| (f64::from(x) - f64::from(view.left)) / width;
        let vertical = |y: i32| (f64::from(y) - f64::from(view.top)) / height;
        let x = horizontal(work.left.max(view.left));
        let y = vertical(work.top.max(view.top));
        let width = horizontal(work.right.min(view.right)) - x;
        let height = vertical(work.bottom.min(view.bottom)) - y;
        (width > 0. && height > 0.).then(|| {
            self.area(Area {
                x,
                y,
                width,
                height,
            })
        })
    }
    pub fn work_area(&self, hwnd: usize) -> Option<Value> {
        let view = desktop_layout::viewport(hwnd)?;
        let _dpi = PhysicalPixels::enter().ok()?;
        // SAFETY: use only the validated player's physical client bounds.
        // If its display disappeared, do not substitute the primary display.
        let monitor = unsafe { MonitorFromRect(&view, MONITOR_DEFAULTTONULL) };
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: cbSize matches the writable MONITORINFO buffer.
        if monitor.is_null() || unsafe { GetMonitorInfoW(monitor, &mut info) } == 0 {
            return None;
        }
        serde_json::to_value(self.clipped_work_area(view, info.rcWork)?).ok()
    }
    fn scene(&self, player: RECT, desktop: RECT) -> Option<Area> {
        let w = desktop.right as f64 - desktop.left as f64;
        let h = desktop.bottom as f64 - desktop.top as f64;
        if w <= 0. || h <= 0. {
            return None;
        }
        let width = (player.right as f64 - player.left as f64) / w;
        let height = (player.bottom as f64 - player.top as f64) / h;
        let x = (player.left as f64 - desktop.left as f64) / w;
        let y = (player.top as f64 - desktop.top as f64) / h;
        Some(Area {
            x: self.axis(x, self.x * (1. - width)),
            y: self.axis(y, self.y * (1. - height)),
            width,
            height,
        })
    }
    pub fn point(&self, hwnd: usize) -> Value {
        let Some(view) = desktop_layout::viewport(hwnd) else {
            return status("unavailable");
        };
        ready(
            cursor::desktop_point(view)
                .map(|[x, y]| json!({"x":self.axis(x,self.x),"y":self.axis(y,self.y)})),
        )
    }
    pub fn regions(&self, hwnd: usize, individual: bool, options: &Value) -> Value {
        let Some(view) = desktop_layout::viewport(hwnd) else {
            return status("unavailable");
        };
        let cells = if individual || options["icon_mode"] == "custom" {
            match desktop_layout::areas(view, !individual) {
                Ok(cells) => cells.into_iter().map(|r| self.area(r)).collect::<Vec<_>>(),
                Err("pending") => return status("pending"),
                Err(_) => return status("unavailable"),
            }
        } else {
            vec![]
        };
        if individual {
            return ready(cells);
        }
        let (viewport, time) = if options["sync_displays"] == true {
            let Some(rect) = virtual_screen().and_then(|bounds| self.scene(view, bounds)) else {
                return status("unavailable");
            };
            (rect, *ORIGIN)
        } else {
            (
                Area {
                    x: 0.,
                    y: 0.,
                    width: 1.,
                    height: 1.,
                },
                0,
            )
        };
        ready(json!({"viewport":viewport,"timeOrigin":time,"occupiedAreas":cells}))
    }
}
fn virtual_screen() -> Option<RECT> {
    let _dpi = PhysicalPixels::enter().ok()?;
    // SAFETY: four read-only system metrics, no pointer arguments.
    unsafe {
        let left = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let top = GetSystemMetrics(SM_YVIRTUALSCREEN);
        Some(RECT {
            left,
            top,
            right: left.checked_add(GetSystemMetrics(SM_CXVIRTUALSCREEN))?,
            bottom: top.checked_add(GetSystemMetrics(SM_CYVIRTUALSCREEN))?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn viewport_uses_local_pixels_and_clips_zoom_around_the_anchor() {
        let plane = Plane::new(&json!({"zoom":2,"x":25,"y":100}));
        assert_eq!(
            plane.viewport(3840, 2160, 1.5),
            ready(json!({
                "width":3840,"height":2160,"scaleFactor":1.5,"zoom":2.0,
                "visibleRect":{"x":0.125,"y":0.5,"width":0.5,"height":0.5}
            }))
        );
        let mut preview = PreviewBox {
            width: 640,
            height: 360,
            scale_factor: 1.25,
            zoom: 1.,
            x: 0.5,
            y: 0.5,
        };
        assert_eq!(preview.snapshot()["value"]["visibleRect"]["width"], 1.);
        preview.width = 0;
        assert_eq!(preview.snapshot(), status("unavailable"));
        assert_eq!(plane.player_viewport(0), status("unavailable"));
    }
    #[test]
    fn work_area_clips_to_the_local_player_before_zoom() {
        let view = RECT {
            left: -300,
            top: -50,
            right: -100,
            bottom: 150,
        };
        let work = RECT {
            left: -400,
            top: 0,
            right: 0,
            bottom: 125,
        };
        let plane = Plane::new(&json!({"zoom":2,"x":25,"y":100,"sync_displays":true}));
        let area = plane.clipped_work_area(view, work).unwrap();
        assert_eq!(
            serde_json::to_value(area).unwrap(),
            json!({"x":0.125,"y":0.625,"width":0.5,"height":0.3125})
        );
        assert!(plane
            .clipped_work_area(view, RECT { left: -100, ..work })
            .is_none());
        assert!(plane.clipped_work_area(RECT::default(), work).is_none());
    }
    #[test]
    fn zoom_is_local_for_icons_and_global_for_scenes() {
        let p = Plane::new(&json!({"zoom":2.0,"x":50,"y":50}));
        let left = RECT {
            left: -100,
            top: 0,
            right: 0,
            bottom: 100,
        };
        let v = p.scene(left, RECT { right: 100, ..left }).unwrap();
        assert_eq!((v.x, v.width), (0.125, 0.5));
        let r = p.area(Area {
            x: 0.,
            y: 0.,
            width: 0.2,
            height: 0.4,
        });
        assert_eq!((r.x, r.y, r.width, r.height), (0.25, 0.25, 0.1, 0.2));
    }
}
