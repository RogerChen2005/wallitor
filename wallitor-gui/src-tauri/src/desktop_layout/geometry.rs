use windows_sys::Win32::Foundation::RECT;

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Area {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

// Coalesce adjoining cells without filling holes in sparse icon layouts.
// Sorting by geometry also removes the Shell's item enumeration order.
fn merge_rows(mut cells: Vec<RECT>) -> Vec<RECT> {
    cells.sort_unstable_by_key(|r| (r.top, r.bottom, r.left));
    let mut rows: Vec<RECT> = Vec::with_capacity(cells.len());
    for cell in cells {
        if let Some(last) = rows.last_mut() {
            if last.top == cell.top && last.bottom == cell.bottom && cell.left <= last.right {
                last.right = last.right.max(cell.right);
                continue;
            }
        }
        rows.push(cell);
    }
    rows
}

fn transpose(rect: &mut RECT) {
    std::mem::swap(&mut rect.left, &mut rect.top);
    std::mem::swap(&mut rect.right, &mut rect.bottom);
}

pub(super) fn occupied_areas(cells: &[RECT], player: RECT) -> Vec<Area> {
    project(cells, player, true)
}

pub(super) fn project(cells: &[RECT], player: RECT, merge: bool) -> Vec<Area> {
    let width = f64::from(player.right) - f64::from(player.left);
    let height = f64::from(player.bottom) - f64::from(player.top);
    if width <= 0.0 || height <= 0.0 {
        return Vec::new();
    }
    let mut visible: Vec<_> = cells
        .iter()
        .map(|cell| RECT {
            left: cell.left.max(player.left),
            top: cell.top.max(player.top),
            right: cell.right.min(player.right),
            bottom: cell.bottom.min(player.bottom),
        })
        .filter(|r| r.left < r.right && r.top < r.bottom)
        .collect();
    if merge {
        let mut rows = merge_rows(visible);
        rows.iter_mut().for_each(transpose);
        visible = merge_rows(rows);
        visible.iter_mut().for_each(transpose);
    } else {
        visible.sort_unstable_by_key(|r| (r.top, r.left, r.bottom, r.right));
    }
    visible
        .into_iter()
        .map(|rect| {
            let x = (f64::from(rect.left) - f64::from(player.left)) / width;
            let y = (f64::from(rect.top) - f64::from(player.top)) / height;
            Area {
                x,
                y,
                width: (f64::from(rect.right) - f64::from(player.left)) / width - x,
                height: (f64::from(rect.bottom) - f64::from(player.top)) / height - y,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn per_icon_does_not_reuse_the_coarse_map_or_shell_order() {
        let cells = [
            rect(50, 0, 130, 50),
            rect(-10, 0, 50, 50),
            rect(150, 0, 210, 50),
        ];
        let screen = rect(0, 0, 100, 100);
        assert_eq!(occupied_areas(&cells, screen), [area(0., 0., 1., 0.5)]);
        let items = project(&cells, screen, false);
        assert_eq!(items, [area(0., 0., 0.5, 0.5), area(0.5, 0., 0.5, 0.5)]);
        assert_eq!(
            serde_json::to_value(items[0])
                .unwrap()
                .as_object()
                .unwrap()
                .len(),
            4
        );
    }

    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
        RECT {
            left,
            top,
            right,
            bottom,
        }
    }

    fn area(x: f64, y: f64, width: f64, height: f64) -> Area {
        Area {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn clip_to_negative_monitor_and_ignore_other_screens() {
        let cells = [rect(-250, -100, -150, 0), rect(0, 0, 100, 100)];
        assert_eq!(
            occupied_areas(&cells, rect(-200, -50, 0, 150)),
            [area(0.0, 0.0, 0.25, 0.25)]
        );
    }

    #[test]
    fn one_cell_crossing_monitors_is_split_or_preserved_when_spanning() {
        let cells = [rect(-50, 50, 50, 100)];
        assert_eq!(
            occupied_areas(&cells, rect(-100, 0, 0, 100)),
            [area(0.5, 0.5, 0.5, 0.5)]
        );
        assert_eq!(
            occupied_areas(&cells, rect(0, 0, 200, 200)),
            [area(0.0, 0.25, 0.25, 0.25)]
        );
        assert_eq!(
            occupied_areas(&cells, rect(-100, 0, 100, 200)),
            [area(0.25, 0.25, 0.5, 0.25)]
        );
    }

    #[test]
    fn aligned_cells_merge_in_both_directions_without_bridging_gaps() {
        let mut cells = [
            rect(2, 2, 4, 4),
            rect(0, 0, 2, 2),
            rect(0, 2, 2, 4),
            rect(2, 0, 4, 2),
            rect(6, 0, 8, 2),
            rect(6, 0, 8, 2),
        ];
        let viewport = rect(0, 0, 8, 8);
        let expected = [area(0.0, 0.0, 0.5, 0.5), area(0.75, 0.0, 0.25, 0.25)];
        assert_eq!(occupied_areas(&cells, viewport), expected);
        cells.reverse();
        assert_eq!(occupied_areas(&cells, viewport), expected);
    }

    #[test]
    fn hidden_and_invalid_geometry_never_produce_areas() {
        let viewport = rect(0, 0, 32, 32);
        assert!(occupied_areas(&[], viewport).is_empty());
        assert!(occupied_areas(&[rect(0, 0, 0, 5)], viewport).is_empty());
        assert!(occupied_areas(&[viewport], rect(0, 2, 32, 2)).is_empty());
    }
}
