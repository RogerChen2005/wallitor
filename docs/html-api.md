# Wallitor HTML wallpaper API v1

[简体中文](html-api-cn.md) · [TypeScript declarations](../skills/wallitor/wallitor.d.ts) · [Channel list](../skills/wallitor/schema.json) · [HTML projects and events](personalization.md#html-runtime-api)

Since Wallitor 1.4.0, local HTML wallpapers can read immutable snapshots of playback and system data from Rust through `window.wallitor`. Version 1.4.1 adds the visible drawing area and a separate pointer setting. The API needs no library or network connection.

## Try a clock

Save this as `clock.html` and import it with **Add wallpaper**. The clock needs no optional data to show the time. It declares `system.theme`, so a new copy follows the Windows app theme on the desktop. Turn off **Personalize → Data permissions → System theme** to restore the light background.

```html
<!doctype html>
<meta charset="utf-8">
<style>
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: #edf7ff;
    color: #08182b;
    font: bold 18vmin system-ui;
  }
  body.dark { background: #08182b; color: #edf7ff }
</style>
<script type="application/json" id="wallitor-api">
  {"apiVersion":1,"uses":["system.theme"]}
</script>
<time>--:--:--</time>
<script>
  const api = window.wallitor
  if (api?.apiVersion === 1) {
    const clock = document.querySelector('time')
    const two = n => String(n).padStart(2, '0')
    const stopClock = api.subscribe('clock', ({ status, value }) => {
      if (status !== 'ready') return
      const d = new Date(value.unixMs)
      clock.textContent = [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(':')
    })
    const stopTheme = api.subscribe('system.theme', ({ status, value }) => {
      if (status === 'paused') return
      document.body.classList.toggle('dark', status === 'ready' && value === 'dark')
    })
    window.addEventListener('pagehide', () => {
      stopClock()
      stopTheme()
    }, { once: true })
  }
</script>
```

In **Workshop**, search for **Tide Clock**, review the requested permissions and choose **Download to library**. [Tide Clock](https://github.com/r3turNO/wallitor/blob/main/examples/tide-clock.html) declares six of the twelve optional keys. A new copy enables those six. The frosted glass follows the Windows theme. The clock formats the date in the display language, shows CPU, memory and battery usage, moves away from icons and turns the second marks into a spectrum. Choose **Revoke all** and the clock still shows the time.

## Declare only the data you use

An HTML file or a folder's root `index.html` can contain one inline `<script type="application/json" id="wallitor-api">`, as above. Omit it for a basic clock. The JSON body can use up to 4,096 UTF-8 bytes and has exactly two fields.

- `apiVersion` is the number `1`.
- `uses` is an array of distinct, case-sensitive keys from the optional table below. Exclude basic keys and keys controlled by existing effects.

Rust reads the original entry bytes. Editing the DOM at runtime cannot expand access. An external `src`, duplicate declarations or keys, additional fields, unknown keys and unsupported versions invalidate the declaration. Keep user-editable controls in a separate `wallitor-properties` script. Check your source offline with `wallitor-gui.exe validate <file-or-folder>`.

## Read snapshots

| Member | Behavior |
| --- | --- |
| `apiVersion` | Integer `1`, independent of the app version. Check `window.wallitor?.apiVersion === 1` first. |
| `get(key)` | Returns the latest local snapshot immediately. The first read may return `pending` while the player requests one sample. |
| `subscribe(key, callback)` | Calls the callback immediately with the current snapshot and again on updates. Returns an unsubscribe function you can safely call more than once. |

A snapshot has the form `{ status: 'ready', value: ... }`. Snapshots and their nested objects are frozen. Every status other than `ready` has `value: null`. Check the status first, since `cursor` can also be `ready` with a null value.

| Status | How to handle it |
| --- | --- |
| `pending` | Waiting for the first or a refreshed sample. Clear stale data and use a fallback. |
| `ready` | Render the value. Silence and an empty list of icons are valid. |
| `denied` | Missing declaration, disabled effect or missing or revoked permission. Clear this channel’s state. |
| `unavailable` | The system or device cannot provide a sample yet. Keep the subscription and render a fallback. |
| `paused` | Stop timers and keep the last frame. Wait for a fresh sample on resume. |
| `unsupported` | Unknown key. Skip the effect on this runtime. |

Desktop sampling is demand-driven. Declarations and grants only determine access. Sampling requires `get`, `subscribe`, or a corresponding legacy event listener. The first subscription starts updates at the key's interval or on relevant events. Call the returned function when the effect stops. Once the last subscriber leaves, the player stops periodic sampling for this wallpaper and key. Pausing stops polling. Resuming refreshes the data.

Use `get` for a one-time read and `subscribe` when you need the result as soon as it arrives. Repeated `get` calls are limited to the native sampling interval, so polling on every frame cannot speed up updates. Neither method changes permissions. The player caches a whole batch before running callbacks and may skip unchanged values.

## Keys

### Basic

| Key | Ready value | Updates |
| --- | --- | --- |
| `clock` | `{ unixMs }`, Unix time in milliseconds. Format with `new Date(value.unixMs)`. | Every second |
| `playback` | `{ paused }`, a boolean flag. Remains ready on pause. | On state changes |
| `playback.reason` | One of `playing`, `manual`, `fullscreen`, `maximized`, `battery` or `unknown`. No window titles or app names. | On reason changes |
| `playback.fps` | `{ target, actual }`. The frame cap `target` is `0` (unlimited), `15`, `24`, `30` or `60` FPS. `actual` is the measured frame rate or `null`. | Every second |
| `playback.viewport` | (1.4.1+) `{ width, height, scaleFactor, zoom, visibleRect }`, the physical output and visible part of this scene | On load, resize, DPI, zoom or anchor changes |
| `params` | Object mapping control names to saved values merged with defaults. Use `wallitor:params` for unsaved preview changes. | On load and saved changes |

Subscribe to `playback.fps` to measure `actual`. It counts frames with sandboxed `requestAnimationFrame` callbacks per second. The result is `null` during the first measurement interval, when no frames ran or while paused. It does not measure GPU presentation.

### Render the visible area

In 1.4.1 and later, `window.wallitor.get('playback.viewport')` requests one snapshot. Subscribe to track changes without polling. Rust reads the physical client size of this player. The app preview uses the preview frame's size. No monitor name or global position is exposed. Leave this basic key out of `uses`.

- `width` and `height` are the final pixel dimensions. Use them directly for a full-resolution canvas. Multiplying by `devicePixelRatio` or `zoom` again would allocate extra pixels.
- `scaleFactor` reports the display scale, such as `1.5` at 150%. `zoom` is Wallitor's separate wallpaper magnification.
- `visibleRect` gives the visible part of the unzoomed local scene in normalized coordinates from the top left. At 2× centered zoom on a 4K player, the output remains 3840 × 2160 and the rectangle is `{ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }`. The separate `layout.viewport` maps a display into a multi-screen scene.

The player still applies the CSS transform to the iframe. To render just the visible area, position the canvas inside that rectangle and map scene coordinates into the pixel buffer. This example draws a blue bar centered in the original scene. Put it after a `<canvas></canvas>` element.

```js
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
if (window.wallitor?.apiVersion === 1) {
  const stop = window.wallitor.subscribe('playback.viewport', ({ status, value }) => {
    if (status !== 'ready') return
    const { width, height, visibleRect: v } = value
    Object.assign(canvas.style, {
      position: 'fixed',
      left: v.x * 100 + '%', top: v.y * 100 + '%',
      width: v.width * 100 + '%', height: v.height * 100 + '%'
    })
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const sx = width / v.width
    const sy = height / v.height
    ctx.setTransform(sx, 0, 0, sy, -v.x * sx, -v.y * sy)
    ctx.fillStyle = '#0b1838'
    ctx.fillRect(v.x, v.y, v.width, v.height)
    ctx.fillStyle = '#42d6ff'
    ctx.fillRect(0.49, 0.2, 0.02, 0.6)
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

For a WebGL scene, set the GPU viewport to the output pixel size and adjust the camera to the visible rectangle. If the API is missing or the key is `unsupported`, size the full scene using the browser viewport and device pixel ratio. Keep the last frame while paused.

### Optional

List each key you need in `uses`. A new import enables those keys by default. During desktop playback, an undeclared or disabled key returns `denied`.

| Key | Ready value | Sampling interval |
| --- | --- | --- |
| `system.theme` | `'dark'` or `'light'` for Windows apps | 2 s |
| `system.accentColor` | Windows accent color as a `#RRGGBB` string | 2 s |
| `system.language` | Windows display language tag such as `en-US` or `zh-CN`, independent of Wallitor's UI language | 5 s |
| `system.timeFormat` | Windows clock preference, `'12h'` or `'24h'` | 5 s |
| `system.accessibility` | `{ highContrast, reducedMotion }`, two booleans indicating whether Windows requests high contrast or reduced motion | 2 s |
| `system.load` | `{ cpu, memory }`, whole-system usage fractions from 0 to 1, with no process details | 2 s |
| `system.power` | `{ source, battery }`. Source is `'ac'`, `'battery'` or `'unknown'`. Battery is a fraction from 0 to 1 or `null` if missing or unknown. | 5 s |
| `system.uptime` | `{ seconds }`, whole seconds since Windows started | 1 s |
| `display.workArea` | `{ x, y, width, height }`, the usable area of the current display, clipped and normalized to the wallpaper canvas | 2 s |
| `audio.spectrum` | `{ bands, level }`. An array of 32 strengths from low to high frequencies and one overall strength, all from 0 to 1. | 50 ms (20 Hz) |
| `audio.beat` | `{ strength, bass }`, the rise in bass level and the current bass level, each from 0 to 1 | 50 ms (20 Hz) |
| `desktop.icons` | Array of individual visible desktop item rectangles, clipped to this player | 2 s |

**Sound.** Rust analyzes the default playback device’s mix through WASAPI loopback. Declare `audio.beat` for a pulse or `audio.spectrum` for frequency bands. The two keys have separate permissions. Either can reflect calls and alerts. Neither provides microphone input, raw audio, phase information or app names. `level` measures signal strength independently of the volume slider.

`bass` averages the lowest three quantized frequency bands. `strength` measures the positive change in `bass` since the previous sample. It starts at `0` and resets after an interruption. Use it to animate pulses. It does not measure beats per minute.

All displays share one audio stream. Wallitor stops capturing for these channels when no wallpaper reads audio. Starting in 1.4.1, beat-only requests analyze just the low frequencies. If any wallpaper requests the full spectrum, beat readers reuse the same transform. For a pulse effect, subscribing to `audio.beat` alone is sufficient.

To display a meter, add `"audio.spectrum"` to the existing `uses` array. Run this in a separate script after the body has started.

```js
if (window.wallitor?.apiVersion === 1) {
  const meter = document.body.appendChild(document.createElement('meter'))
  const stop = window.wallitor.subscribe('audio.spectrum', ({ status, value }) => {
    if (status === 'paused') return
    meter.hidden = status !== 'ready'
    meter.value = status === 'ready' ? value.level : 0
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

**Coordinates.** Use `display.workArea` to keep a clock clear of the taskbar. The player clips the work area and `desktop.icons` to the current view and accounts for zoom and anchor. Both use normalized local scene coordinates from the top left, just like `cursor`. With the canvas transform above, draw directly in those coordinates. For a full-scene buffer, multiply horizontal coordinates by its width and vertical coordinates by its height.

**Icons.** The rectangles describe grid cells, which can reveal layout habits. They carry no names, paths, images or stable IDs. Avoid relying on order. A successful read with no visible icons returns `[]`. An inaccessible desktop or more than 512 items can yield `unavailable`.

### Existing effect controls

Leave these keys out of `uses`. The corresponding wallpaper settings control access independently of **Data permissions**. Wallitor preserves existing 1.3.x effect choices for their original purposes. New HTML imports enable **Adapt scene**, **Sync displays** and **Pointer position** under **Personalize → Wallpaper properties**. Custom trails require opt-in. **Adapt scene** shares merged regions independently of `desktop.icons`.

On the first read after an upgrade, Rust binds existing custom trail, icon avoidance and display sync choices to the files it sees. Check the source first if you edited those files before upgrading. Later source changes invalidate these grants. If a setting still appears enabled, review the new content and switch that effect off and back on to allow it again.

| Key | Ready value | When available |
| --- | --- | --- |
| `trail` | `{ kind: 'custom', color, duration, opacity, count }`. Color is `#RRGGBB`, duration is in ms and opacity is a percentage. | **Drawn by wallpaper** with nonzero opacity, on changes |
| `cursor` | Normalized local `{ x, y }` or `null` when outside this wallpaper or over another window | **Wallpaper properties → Pointer position** (1.4.1+) or **Drawn by wallpaper** with nonzero opacity, up to about 30 Hz |
| `layout` | `{ viewport, timeOrigin, occupiedAreas }` | **Adapt scene** or **Sync displays**, about every 2 s |

**Adapt scene** supplies merged local rectangles in `occupiedAreas`. Otherwise this array is empty. **Dim behind icons** alone never enables this channel. **Sync displays** supplies a normalized scene rectangle in `viewport` and a shared Unix start time in milliseconds in `timeOrigin`. Without sync, the viewport covers the full scene and the origin is `0`. See [layout examples](personalization.md#layout-events).

### Pointer interaction without a trail

For parallax, subscribe to `cursor` and check **Personalize → Wallpaper properties → Pointer position**. Upgrading the app preserves existing choices. It works with trails off, with a built-in trail, or at zero opacity. Use automatic motion in your animation loop whenever `pointer` below is `null`.

```js
let pointer = null
if (window.wallitor?.apiVersion === 1) {
  const stop = window.wallitor.subscribe('cursor', ({ status, value }) => {
    pointer = status === 'ready' ? value : null
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

The older `wallitor:cursor` event remains reserved for custom trails. To stop sharing positions, change the trail style or set opacity to zero, then check that the independent switch is off. Built-in trails alone never grant the page access. The player shares desktop samples across readers and sends no clicks or keystrokes.

## Permissions and privacy

1. A new import enables the optional keys declared in the HTML entry file. This applies to files and projects added in the app, Workshop downloads, CLI `import` and `.wallitor` packages. Packages carry the declaration without the author’s permission choices.
2. Select the wallpaper and open **Personalize → Data permissions**. Turn off individual items or choose **Revoke all**. Wallitor immediately clears the affected snapshots and stops delivering new values. Scripts may retain values they already copied. Review **Wallpaper properties** and the custom trail setting to stop sharing pointer or layout data. Re-enabling `audio.spectrum`, `audio.beat` or `desktop.icons` requires confirmation.
3. Rust stores grants in `%LOCALAPPDATA%\Wallitor\permissions-v1.json`. They are scoped to the library, wallpaper ID, entry path and SHA-256 digest of the delivered content, including bundled CSS, JavaScript and other project files. Wallitor keeps your choices for existing entries, even if you turned everything off. If the record is missing or damaged, all optional data stays off. This also applies to older entries without a record. `config.json` cannot grant them.
4. A CLI `update` clears the old grants. Wallitor checks manual file edits the next time it reads the document or inspects permissions. If it detects changes, the old grants no longer apply. Neither case restores the import defaults. Review the new code, then turn the keys you want back on in the app.

## Preview and compatibility

| Environment | What the page receives |
| --- | --- |
| Desktop playback | Rust snapshots subject to the user's choices, pause state and device availability |
| In-app live preview | Simulated clock, sample audio and declared optional data. The viewport fits the preview frame. Pointer input stays inside it. |
| [Agent preview](agent.md) | A fixed set of Rust-generated example snapshots. It can include undeclared channels. Use it to check rendering. |
| Standalone browser or older Wallitor | `window.wallitor` may be absent. Provide a static background or placeholder. |

Neither preview checks real device access or confirms desktop permissions. Test with all optional keys disabled first, then enable one at a time, pause, resume and revoke.

The Rust snapshot contract applies to v1. Existing [`wallitor:*` events and `window.wallitorAsset`](personalization.md#html-runtime-api) keep their original behavior. Keep assets local. The sandbox blocks `fetch`, XHR and other connections. Only run trusted wallpaper code.
