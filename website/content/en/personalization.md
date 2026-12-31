# Add personalization controls

Let people change the color and size of the moon in **Personalize**. Your HTML defines the controls and draws the scene. Wallitor delivers changes as events and saves the user's choices.

## Change the moonlight

Append the following code after `<div class="moon"></div>` in the [moon example](html.md). For a folder project, keep the declaration in `index.html`. Keep the quotes around the `id` and `type` attribute values.

```html
<script type="application/json" id="wallitor-properties">
{
  "tint": { "type": "color", "label": "Moonlight", "default": "#ffedbb" },
  "size": {
    "type": "range", "label": "Diameter",
    "min": 6, "max": 32, "step": 1, "default": 14
  }
}
</script>
<script>
  const moon = document.querySelector('.moon')
  const controls = JSON.parse(
    document.getElementById('wallitor-properties').textContent
  )
  const defaults = Object.fromEntries(
    Object.entries(controls).map(([key, item]) => [key, item.default])
  )
  function paint(values) {
    const { tint, size } = { ...defaults, ...values }
    moon.style.background = tint
    moon.style.boxShadow = '0 0 8vmin ' + tint + '88'
    moon.style.width = size + 'vmin'
  }
  paint(defaults)
  window.addEventListener('wallitor:params', event => paint(event.detail))
</script>
```

Import the revised wallpaper, open **Live preview** and change **Diameter** from 14 to 24 in **Personalize**. Try a new color and check the glow. The handler starts from the defaults on each event so resetting a control clears the previous color.

## Choose a control type

Each control needs a `type`, a nonempty `label` of up to 100 characters and a matching `default`.

| Type | Declaration |
| --- | --- |
| `range` | Numeric slider. The range defaults to 0 through 100 in steps of 1. Set the default within bounds |
| `color` | A six-digit hexadecimal color such as `#ffedbb` |
| `toggle` | A Boolean, either `true` or `false` |
| `select` | Up to 64 distinct nonempty strings in `options`. Pick one as the default |

Use one declaration per page. The JSON body can contain up to 64 keys and occupy up to 64 KiB. Start keys with an ASCII letter and use only ASCII letters, digits, underscores and hyphens after it. Keep each key within 64 characters and avoid `constructor` and `prototype`.

## Preview and save changes

- The `wallitor:params` event includes unsaved preview edits. **Save effects** or **Apply** writes the choices to `option.params` in `resource/<id>/config.json`. Keep key names stable across revisions so compatible choices carry over.
- In 1.4.0 and later, the [read-only API](api.md) exposes saved values merged with defaults through `get('params')`. Declare optional data separately in the `uses` array of `wallitor-api`. New imports enable declared keys by default. Sampling begins when the page reads or subscribes to a key. Wallpaper controls cannot change these permissions.

## Pointer interaction and drawing size

From 1.4.1, enable **Personalize → Allow wallpaper to read pointer position** for parallax. You can leave trails off or choose a built-in trail. A visible **Drawn by wallpaper** trail also needs the pointer, so the switch is locked on until you change styles or set opacity to zero. Then the switch returns to its independent value. To stop sharing, make sure it is off too.

- Subscribe to `cursor` for the local position. It can be `null` outside the wallpaper. Use the legacy `wallitor:cursor` event only for custom trails.
- Subscribe to `playback.viewport` for output pixel dimensions and the visible part of the local scene after zoom. Do not multiply `width` or `height` by the display scale or wallpaper zoom again. See the [canvas and pointer examples](api.md).

## HTML runtime API

In a folder project, `window.wallitorAsset('./images/sky.webp')` returns a local object URL you can assign to `image.src`. If you switch images at runtime, include every candidate in the project.

Listen on `window` and read the payload from `event.detail`.

| Event | How to respond |
| --- | --- |
| `wallitor:trail` | With **Drawn by wallpaper** enabled, use the supplied color, duration and other trail styles. Stop the effect on `null` |
| `wallitor:cursor` | For custom trails, multiply the zoom-adjusted `{ x, y }` by page width and height respectively. Coordinates run from 0 to 1 from the top left. Clear the trail on `null` |
| `wallitor:pause` / `wallitor:resume` | Wallitor pauses animation frame callbacks and running CSS animations. Stop and restart independent timers yourself. Reset the last frame timestamp on resume |

## Layout events

Starting with 1.3.4, **Sync displays** or **Adapt scene** enables `wallitor:layout`. Cache the latest snapshot. Use the full scene before the first event and restore this default on `null`, even while paused.

```js
const single = {
  viewport: { x: 0, y: 0, width: 1, height: 1 },
  timeOrigin: 0,
  occupiedAreas: []
}
let layout = single
window.addEventListener('wallitor:layout', ({ detail }) => {
  layout = detail ?? single
})

function scenePoint(x, y) {
  const v = layout.viewport
  return {
    x: (x - v.x) * innerWidth / v.width,
    y: (y - v.y) * innerHeight / v.height
  }
}

function sceneSeconds(localSeconds) {
  const start = layout.timeOrigin
  return start > 0 ? Math.max(0, Date.now() - start) / 1000 : localSeconds
}
```

- **Sync displays** supplies `viewport`, the current display's normalized rectangle within the whole scene. For example, `scenePoint(0.5, 0.5)` maps the scene center to CSS pixels on this page. The displays share a Unix timestamp in milliseconds, `timeOrigin`. When it is zero, use local animation time in seconds.
- **Adapt scene** supplies `occupiedAreas` in normalized coordinates local to this page. Multiply `x` and `width` by `innerWidth`, and `y` and `height` by `innerHeight`. Skip `scenePoint` for these rectangles. Adjacent areas may merge. An empty array means no areas are available.
