# Desktop icon geometry

The Windows player can estimate where desktop icons and labels occupy space. The geometry is suitable for keeping animated details clear of icons. It is too coarse for hit testing or selecting an icon.

## From Explorer to the player

1. The trusted player calls `desktop_layout` without arguments. The [command](../wallitor-gui/src-tauri/src/desktop_layout.rs) accepts only player window labels. It gets the HWND directly from Tauri, rechecks process ownership after sampling and reads the current client rectangle. The player does not supply a screen ID, arbitrary handle or coordinate range.
2. A [read-only Shell adapter](../wallitor-gui/src-tauri/src/desktop_layout/shell.rs) creates one short-lived COM apartment for the scan. It finds the desktop through `IShellWindows::FindWindowSW(SWC_DESKTOP)`, obtains the top-level browser and queries the active folder view. This follows the [desktop view lookup in Microsoft's Shell example](https://devblogs.microsoft.com/oldnewthing/20130318-00/?p=4933).
3. For each visible desktop item, the adapter queries [GetItemPosition](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifolderview-getitemposition). It frees the [opaque item identifier](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifolderview-item) with `CoTaskMemFree` immediately after the call. It never resolves names or paths, reads file contents, moves items or takes screenshots. [GetSpacing](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifolderview-getspacing) supplies the cell size, including spacing. Long labels and custom views may extend beyond this estimate.
4. Both the Shell client origin and the player viewport are measured under per-monitor DPI awareness. The desktop client origin can be negative. [Projection](../wallitor-gui/src-tauri/src/desktop_layout/geometry.rs) clips each rectangle to the current player, joins adjoining cells sharing the same row or column bounds, then converts edges to fractions of that viewport. A cell crossing a monitor boundary is split between the two independent players. A spanning player retains the whole cell.

The result is an array of `{x, y, width, height}` rectangles in the unit square, with the origin at the top left. The order is geometric. There are no stable item identifiers. The host controls any further delivery to a wallpaper. See the [HTML runtime API](personalization.md#html-runtime-api).

## Cost, privacy and failure behavior

- The native command only samples on demand. Concurrent players share one process-wide snapshot. A scan can start at most once per 1.5 seconds, including failed scans. The previous geometry remains in process memory until the next scan or process exit. It is never written to configuration, logs or disk by this command.
- The COM scan runs on a separate thread. Waiting callers use Tauri's blocking pool with a shared 900 ms deadline. A late result is discarded, and the scan checks its deadline between items. A stalled COM call cannot be forcibly cancelled. Until it returns, later callers fail promptly without spawning additional reader threads.
- Empty and hidden desktops return an empty array. The command reports `wallitor:desktopLayoutUnavailable` on a failed Shell query, a timeout or more than 512 items. This avoids supplying a partial map. The player should clear any previous protection regions and continue playback.
- Geometry can reveal desktop layout habits. **Adapt scene** shares merged regions. New HTML imports enable it by default unless the package uses host-side dimming. Change it under **Personalize → Wallpaper properties**. Their count does not tell you how many icons are present. The separate [v1 `desktop.icons` key](html-api.md#permissions-and-privacy) exposes individual rectangles. If a new wallpaper declares this key, Wallitor enables it on import. Turn it off under **Personalize → Data permissions**.

## Bloom example

[Bloom](../examples/bloom.html) receives `occupiedAreas` through the `wallitor:layout` event. On a layout or viewport change it paints those rectangles into a small occupancy mask, blurs the mask, then computes the outward gradient. The longest side of the field is 160 texels. Red and green encode the new displacement vector, blue and alpha retain the previous one. One RGBA8 field uses at most 100 KiB. That figure excludes transient mask data, textures and the browser's own memory.

The WebGL 2 vertex shader applies this field after projection. The Canvas fallback samples it along the ribbons' outlines. Both renderers interpolate between layouts over 450 ms during animation. With no regions, the original geometry is restored and there is no field sampling. The effect bends highlights near the edges of occupied areas. It does not guarantee that every bright pixel stays outside an icon cell.

When synchronization is enabled, `viewport` locates this player's rectangle on the virtual desktop. Bloom evaluates the scene at the virtual aspect ratio, then subtracts the viewport origin and divides by its size in top-left coordinates. WebGL performs that transformation in clip space and samples the corresponding sky region. Canvas translates and scales its drawing transform. Only the local framebuffer is allocated, with the existing 1.44 million pixel WebGL budget or 921,600 pixel Canvas budget. Icon displacement still uses local coordinates.

For a shared, positive `timeOrigin` in milliseconds, the animation phase is `2 + max(0, Date.now() - timeOrigin) * speed / 180000`. Screens with the same epoch, speed, renderer and visual settings track the same scene. A paused screen freezes and catches up on resume. Displays still schedule frames independently, and different rendering backends or scaling factors can produce visible differences. Disabling synchronization restores the original capped local clock.

## Verification

From `wallitor-gui`, run `cargo test --locked --manifest-path src-tauri/Cargo.toml desktop_layout`. The tests cover negative monitor origins, split and spanning displays, repeated cells, gaps, invalid geometry, concurrency limits and failed reads. They do not query the desktop.

For manual testing, enable the feature on a trusted wallpaper, move a desktop icon and wait for the next refresh. Hide desktop icons and check that the protected areas disappear. Repeat with a secondary monitor to the left of the primary, different scale factors and a spanning player. Disable the feature and verify that no new scans are requested.
