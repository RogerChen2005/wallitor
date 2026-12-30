# Wallitor HTML wallpaper API v1

[简体中文](html-api-cn.md) · [TypeScript declarations](../skills/wallitor/wallitor.d.ts) · [HTML projects and events](personalization.md#html-runtime-api)

Wallitor 1.4.0 exposes `window.wallitor` inside a local HTML wallpaper. Rust produces the v1 data. JavaScript reads immutable snapshots already delivered to its own page. No installation, network connection or native calls are needed.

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

For the complete sample, choose **Add wallpaper → Built-in samples → Tide Clock → Add to library**. [Tide Clock](https://github.com/r3turNO/wallitor/blob/main/examples/tide-clock.html) declares all six optional keys, so a new copy starts with all six enabled. The frosted glass follows the Windows theme. The clock formats the date in the display language, shows CPU, memory and battery usage, moves away from icons and turns the second marks into a spectrum. Choose **Revoke all** and the clock still shows the time.

## Declare only the data you use

An HTML file or a folder's root `index.html` can contain one inline `<script type="application/json" id="wallitor-api">`, as above. Omit it for a basic clock. The JSON body can use up to 4,096 UTF-8 bytes and has exactly two fields.

- `apiVersion` is the number `1`.
- `uses` is an array of distinct, case-sensitive keys from the six optional rows below. Exclude basic keys and keys controlled by existing effects.

Rust reads the original entry bytes. Editing the DOM at runtime cannot expand access. An external `src`, duplicate declarations or keys, additional fields, unknown keys and unsupported versions invalidate the declaration. Keep user-editable controls in a separate `wallitor-properties` script. Check your source offline with `wallitor-gui.exe validate <file-or-folder>`.

## Read snapshots

| Member | Behavior |
| --- | --- |
| `apiVersion` | Integer `1`, independent of the app version. Check `window.wallitor?.apiVersion === 1` first. |
| `get(key)` | Synchronously reads the latest local snapshot, e.g. `api.get('clock')`. |
| `subscribe(key, callback)` | Immediately calls the callback with the current snapshot, then reports updates. Returns a function that removes this listener. Calling it repeatedly is safe. |

A snapshot has the form `{ status: 'ready', value: ... }`. Snapshots and their nested objects are frozen. Every status other than `ready` has `value: null`. Check the status first, since `cursor` can also be `ready` with a null value.

| Status | How to handle it |
| --- | --- |
| `pending` | Waiting for the first or a refreshed sample. Clear stale data and use a fallback. |
| `ready` | Render the value. Silence and an empty list of icons are valid. |
| `denied` | Missing declaration, disabled effect or missing or revoked permission. Clear this channel’s state. |
| `unavailable` | The system or device cannot provide a sample yet. Keep the subscription and render a fallback. |
| `paused` | Stop timers and keep the last frame. Wait for a fresh sample on resume. |
| `unsupported` | Unknown key. Skip the effect on this runtime. |

The trusted player controls sampling. Reading a key or subscribing never initiates IPC, requests a grant, changes a rate or starts capture. Unsubscribing only removes the local callback. The rates below are targets during playback. Unchanged values may be skipped and a refresh may publish the same value again. Each batch is stored before callbacks run, so a callback can use `get` to read another key.

## Keys

### Basic

| Key | Ready value | Updates |
| --- | --- | --- |
| `clock` | `{ unixMs }`, Unix time in milliseconds. Format with `new Date(value.unixMs)`. | Every second |
| `playback` | `{ paused }`, a boolean flag. Remains ready on pause. No window titles, app names or reasons. | On state changes |
| `params` | Object mapping control names to saved values merged with defaults. Use `wallitor:params` for unsaved preview changes. | On load and saved changes |

### Optional

List each key you need in `uses`. A new import enables those keys by default. During desktop playback, an undeclared or disabled key returns `denied`.

| Key | Ready value | Sampling interval |
| --- | --- | --- |
| `system.theme` | `'dark'` or `'light'` for Windows apps | 2 s |
| `system.language` | Windows display language tag such as `en-US` or `zh-CN`, independent of Wallitor's UI language | 5 s |
| `system.load` | `{ cpu, memory }`, whole-system usage fractions from 0 to 1, with no process details | 2 s |
| `system.power` | `{ source, battery }`. Source is `'ac'`, `'battery'` or `'unknown'`. Battery is a fraction from 0 to 1 or `null` if missing or unknown. | 5 s |
| `audio.spectrum` | `{ bands, level }`. An array of 32 strengths from low to high frequencies and one overall strength, all from 0 to 1. | 50 ms (20 Hz) |
| `desktop.icons` | Array of individual visible desktop item rectangles, clipped to this player | 2 s |

**Sound.** Rust uses WASAPI loopback on the default playback device. It reduces the mix to quantized frequency bands and a level for visualization. The values can reflect calls and alerts. The wallpaper receives no microphone input, raw audio, phase information or app names. Level measures signal strength, independent of the position of a volume slider.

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

**Icons.** Each rectangle is `{ x, y, width, height }` relative to the wallpaper canvas after accounting for zoom and anchor. The origin is the upper left. Multiply `x` and `width` by the canvas width and `y` and `height` by its height. The rectangles describe grid cells, which can reveal layout habits. They carry no names, paths, images or stable IDs. Avoid relying on order. A successful read with no visible icons returns `[]`. An inaccessible desktop or more than 512 items can yield `unavailable`.

### Existing effect controls

Leave these keys out of `uses`. The corresponding wallpaper settings control access independently of **Data permissions**. Wallitor preserves existing 1.3.x effect choices for their original purposes. Custom trails, **Adapt scene** and **Sync displays** still require opt-in. **Adapt scene** shares merged regions independently of `desktop.icons`.

On the first read after an upgrade, Rust binds existing custom trail, icon avoidance and display sync choices to the files it sees. Check the source first if you edited those files before upgrading. Later source changes invalidate these grants. If a setting still appears enabled, review the new content and switch that effect off and back on to allow it again.

| Key | Ready value | When available |
| --- | --- | --- |
| `trail` | `{ kind: 'custom', color, duration, opacity, count }`. Color is `#RRGGBB`, duration is in ms and opacity is a percentage. | **Drawn by wallpaper**, on changes |
| `cursor` | Normalized local `{ x, y }` or `null` when outside the player | **Drawn by wallpaper** with nonzero opacity, up to about 30 Hz |
| `layout` | `{ viewport, timeOrigin, occupiedAreas }` | **Adapt scene** or **Sync displays**, about every 2 s |

**Adapt scene** supplies merged local rectangles in `occupiedAreas`. Otherwise this array is empty. **Dim behind icons** alone never enables this channel. **Sync displays** supplies a normalized scene rectangle in `viewport` and a shared Unix start time in milliseconds in `timeOrigin`. Without sync, the viewport covers the full scene and the origin is `0`. See [layout examples](personalization.md#layout-events).

## Permissions and privacy

1. A new import enables the optional keys declared in the HTML entry file. This applies to files and projects added in the app, built-in samples, CLI `import` and `.wallitor` packages. Packages carry the declaration without the author’s permission choices.
2. Select the wallpaper and open **Personalize → Data permissions**. Turn off individual items or choose **Revoke all**. Wallitor immediately clears the affected snapshots and stops delivering new values. Scripts may retain values they already copied. Use the separate effect controls to stop sharing pointer or layout data. Turning audio spectrum or individual icon positions back on requires confirmation.
3. Rust stores grants in `%LOCALAPPDATA%\Wallitor\permissions-v1.json`. They are scoped to the library, wallpaper ID, entry path and SHA-256 digest of the delivered content, including bundled CSS, JavaScript and other project files. Wallitor keeps your choices for existing entries, even if you turned everything off. A missing or damaged record blocks all six optional keys, including for older entries that never had a record. `config.json` cannot grant them.
4. A CLI `update` clears the old grants. Wallitor checks manual file edits the next time it reads the document or inspects permissions. If it detects changes, the old grants no longer apply. Neither case restores the import defaults. Review the new code, then turn the keys you want back on in the app.

## Preview and compatibility

| Environment | What the page receives |
| --- | --- |
| Desktop playback | Rust snapshots subject to the user's choices, pause state and device availability |
| In-app live preview | Rust-generated simulation for the declared optional keys, including animated sample audio and a simulated clock |
| [Agent preview](agent.md) | A fixed set of Rust-generated example snapshots. It can include undeclared channels. Use it to check rendering. |
| Standalone browser or older Wallitor | `window.wallitor` may be absent. Provide a static background or placeholder. |

Neither preview checks real device access or confirms desktop permissions. Test with all optional keys disabled first, then enable one at a time, pause, resume and revoke.

The Rust snapshot contract applies to v1. Existing [`wallitor:*` events and `window.wallitorAsset`](personalization.md#html-runtime-api) keep their original behavior. Keep assets local. The sandbox blocks `fetch`, XHR and other connections. Only run trusted wallpaper code.
