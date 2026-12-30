# Create an HTML wallpaper

Start with a moon that floats slowly across a night sky. A single HTML file is enough for this scene. Switch to a project folder when you want to reuse images, fonts or scripts.

## Draw a moon

Save the following as `moon.html` in UTF-8. Open it in a browser and look for the moon drifting up and down near the top right. Resize the window to see it scale with the shorter side of the screen.

```html
<!doctype html>
<meta charset="utf-8">
<style>
  body {
    margin: 0;
    height: 100vh;
    overflow: hidden;
    background: linear-gradient(#0a1233, #475987 75%, #132e54);
  }
  .moon {
    position: absolute;
    top: 22vh;
    right: 24vw;
    width: 14vmin;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #ffedbb;
    box-shadow: 0 0 8vmin #ffd59788;
    animation: drift 8s ease-in-out infinite alternate;
  }
  @keyframes drift { to { transform: translateY(3vh) } }
</style>
<div class="moon"></div>
```

In Wallitor, open **Add wallpaper → Choose HTML**, select the file, give it a name and click **Add to library**. Use **Live preview** to check that the full moon fits. Try both landscape and portrait layouts.

## Split out local assets

Single-file mode copies only the selected `.html` or `.htm` file, up to 20 MiB. Keep styles and scripts inline and embed images as data URLs.

To add a starry sky photograph, organize the project like this.

```text
Moon/
  index.html
  style.css
  scene.js
  images/sky.webp
```

Move the styles into `style.css`. Use relative paths to load assets from the entry page. For example, add these two lines to the head of `index.html`.

```html
<link rel="stylesheet" href="./style.css">
<script defer src="./scene.js"></script>
```

Choose **Add wallpaper → HTML folder** and select the entire `Moon` folder. Selecting only `index.html` leaves out the other files. Save text as UTF-8 and keep the entry page at the root.

| Project limit | Maximum |
| --- | --- |
| Files including the entry page | 256 |
| Single file / all files | 20 MiB / 50 MiB |
| Directory depth below the root | 8 levels |

## Troubleshoot missing assets

- A CSS `url()` is relative to the stylesheet. To pick an image at runtime, use `window.wallitorAsset('./images/sky.webp')` to get its local project URL.
- The sandbox blocks `fetch`, XHR and WebSocket, even for local JSON. Put static data in a JS module and bundle dependencies locally. Wallitor skips hidden entries and `node_modules`.
- The library keeps a copy of the source at import time. After editing the original, [update the existing entry with the CLI](agent.md) and apply it again.

Next, [add color and size controls to the moon](personalization.md).
