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
    UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    },
};

static ORIGIN: LazyLock<i64> = LazyLock::new(|| chrono::Utc::now().timestamp_millis());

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
    fn area(&self, cell: Area) -> Area {
        Area {
            x: self.axis(cell.x, self.x),
            y: self.axis(cell.y, self.y),
            width: cell.width / self.zoom,
            height: cell.height / self.zoom,
        }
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
