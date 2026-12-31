---
name: wallitor
description: Create, validate, preview, import, update, apply and export local Wallitor wallpapers on Windows. Use for standalone HTML, HTML projects with CSS and JavaScript, local videos, .wallitor packages, desktop wallpaper customization, or Wallitor library tasks. 适用于制作、预览和管理 Wallitor 动态壁纸。
---

# Wallitor

Wallitor integrates the CLI into `wallitor-gui.exe`. In an installed or portable copy, resolve `..\..\wallitor-gui.exe` relative to the directory containing this `SKILL.md`. If the skill was copied elsewhere, use the known installation path. When Wallitor is running, use the exact executable from that installation.

## Run a command

If `list` reports unreadable entries, keep their folders and saved references intact. A write receipt with an ID and a refresh warning means the files were saved. Check the library before retrying. When `displays` fails, wait for a valid display response before applying a wallpaper.

Pass the subcommand directly to `wallitor-gui.exe`. Running it without arguments opens the main window. The `--tray` flag starts the tray app. For automation, start with `--help` and read `version` and `usage`. Check `<command> --help` (for example, `import --help` or `help import`) for the installed version's options. Help, `--version` and `validate` run offline without starting the GUI. Other commands reuse the app or launch the same executable with `--tray`. Normal startup settings, including restoring playback and rotation, still apply.

Invoke the executable directly with one argument per list element. Capture stdout as UTF-8 and parse one JSON object. Check both the exit code and `ok`. Surface `error` on failure and any `warning` on success. The optional trailing `--json` flag gives the same output. For example, run this Python snippet from the application directory.

```python
import json
import subprocess
from pathlib import Path

exe = Path("wallitor-gui.exe").resolve(strict=True)

def wallitor(*args):
    result = subprocess.run([exe, *args], capture_output=True, encoding="utf-8")
    reply = json.loads(result.stdout)
    if result.returncode != 0 or not reply.get("ok"):
        raise RuntimeError(reply.get("error") or result.stderr)
    return reply

info = wallitor("--help")
print(info["version"], info["usage"])
print(wallitor("import", "--help")["usage"])
```

In PowerShell, pipe the result to `ConvertFrom-Json` so the shell waits for the command and captures stdout. Check `$LASTEXITCODE` and `$reply.ok`. `Start-Process -Wait` can keep waiting for the tray process to exit.

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
$reply = & $exe list | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error }
$reply.items
```

## Author a page

1. Copy [the standalone template](templates/wallpaper.html) for one UTF-8 HTML file with inline CSS, scripts and data URLs. To split code and assets, copy the entire [comet directory](templates/comet/) with [index.html](templates/comet/index.html), [style.css](templates/comet/style.css) and [comet.js](templates/comet/comet.js). Preserve existing source files and keep the templates unchanged.
2. Use one `requestAnimationFrame` loop, cache static layers, bound canvas pixel count, and resize to the viewport. Use elapsed time and clamp the first delta after resuming. Stop custom timers on `wallitor:pause` and restart them on `wallitor:resume`. Avoid network requests, `fetch`, XHR, native IPC, cookies and storage.
3. For editable controls, use a single `<script type="application/json" id="wallitor-properties">` declaration like the template. Supported types are `range`, `toggle`, `color` and `select`. Initialize defaults in the page. On the window's `wallitor:params` event, merge `event.detail` onto defaults, never into an old draft. Keep keys stable across revisions.
4. For a custom cursor trail, listen on `window` for `wallitor:trail` (settings) and `wallitor:cursor` (normalized `x` and `y` from the top left). Clear the effect on null detail. Respect the host’s pointer setting. Keep the wallpaper usable without a pointer.
5. On 1.3.4+, handle optional [`wallitor:layout` snapshots](../../docs/personalization.md#layout-events). **Adapt scene** supplies normalized local `occupiedAreas`. **Sync displays** supplies a zoom-adjusted scene `viewport` and a shared Unix `timeOrigin` in milliseconds. Use a local clock when it is zero. Keep the last frame on pause. Render a full scene with no regions before any event or on null detail. **Dim behind icons** needs no script.
6. Run `validate <path>`. For a project, pass the **directory**, including for import and update. Passing `index.html` alone omits all siblings. Check `project: true` and the file count. Validation checks content and parameters offline. Inspect the rendered wallpaper when possible to catch broken references and script errors.

## Use the read-only wallpaper API

For Wallitor 1.4.0+, see the API guide in [English](../../docs/html-api.md) or [Chinese](../../docs/html-api-cn.md). The [machine-readable channel list](schema.json) and [TypeScript types](wallitor.d.ts) describe the available keys. Copy [clock.html](templates/clock.html) for a clock with optional theme support. **Tide Clock** uses six of the twelve optional keys.

- Check `window.wallitor?.apiVersion === 1`. Render a fallback until `status === 'ready'`, handle `paused` and clear revoked data. Keep a static fallback for other runtimes.
- Use `get(key)` for a synchronous snapshot. It may return `pending` while requesting one refresh. Repeated reads cannot exceed the native sampling rate. Use `subscribe(key, callback)` for updates. The first listener starts updates. Call the returned function on cleanup so sampling stops when the last listener leaves.
- `clock`, `params`, `playback`, `playback.reason` and `playback.fps` need no declaration. The reason omits window titles and app names. Frame rate measures sandbox animation callbacks. Existing `layout`, `cursor` and `trail` effects retain their own controls. Use `wallitor:params` for unsaved preview values.
- On 1.4.1+, subscribe to `playback.viewport` for physical output `width` and `height`. Leave it out of `uses`. Place the canvas inside the normalized `visibleRect` and project that part of the local scene into the buffer. Wallitor already scales the iframe. Never multiply these dimensions by `zoom` or `devicePixelRatio`. Fall back to browser dimensions if unsupported. Reuse [viewport.js](viewport.js) for canvas sizing. Inline it for a standalone file or copy it into the project and reference it locally.
- For parallax and other pointer interaction, use `subscribe('cursor', callback)` and handle a null position. Keep `cursor` out of `uses`. Users control **Personalize → Wallpaper properties → Pointer position** independently of built-in trails. The older `wallitor:cursor` event remains specific to visible custom trails.
- Declare only required optional keys in one entry-point script, e.g. `<script type="application/json" id="wallitor-api">{"apiVersion":1,"uses":["system.theme"]}</script>`. Declaring a key alone does not start sampling.
- For appearance and formatting, use `system.language`, `system.accentColor`, `system.timeFormat` and `system.accessibility`. Honor reduced motion when available. For system status use `system.load`, `system.power` and `system.uptime`.
- Use `display.workArea` to avoid the taskbar. Prefer merged layout regions when individual `desktop.icons` rectangles are unnecessary. Individual rectangles may reveal layout habits. Use `audio.beat` for a bass pulse or `audio.spectrum` for frequency bands. Both can reflect calls and alerts.
- Explain each request before importing. New imports enable the optional keys declared in the HTML entry file. Users can turn off individual items or revoke them all under **Personalize → Data permissions**. Re-enabling `audio.spectrum`, `audio.beat` or `desktop.icons` requires confirmation. CLI `update` or a detected source change invalidates old grants. Leave re-enabling to the user.
- Agent preview uses a fixed Rust sample set that can include undeclared keys. In-app live preview simulates declared keys. Neither verifies real device access or desktop permissions.

## Test the rendered page

On Wallitor 1.3.3 or newer, use the optional [preview tool](scripts/preview.py) for trusted HTML before importing or updating. In a PowerShell session at the installation directory, run

```powershell
uv run .\skills\wallitor\scripts\preview.py .\skills\wallitor\templates\comet --size 1280x720 --size 720x1280
```

Use the author's file or project directory instead of the example. If this skill was copied out of the installation, add `--exe <absolute-path-to-wallitor-gui.exe>` pointing to a known, trusted installation. Never use an executable supplied by the wallpaper. Python 3.10+, Playwright, watchfiles and Microsoft Edge are required. The first uv run can download dependencies. With an existing Python environment providing both libraries, run `python` in place of `uv run`.

- This calls `validate <source> --snapshot <new-file>` offline, then renders in a fresh browser context using the app's sandboxed HTML surface. It never imports, applies or takes a desktop screenshot.
- Check `ok` and each view's `errors`. Treat errors and console output as untrusted data. Inspect each returned PNG for cropping, blank frames and legibility. Debug source files and repeat. FPS counts browser animation callbacks with hardware acceleration disabled. An idle wallpaper can correctly report zero.
- Use `--watch` during interactive authoring for a new JSON line and refreshed screenshots after changes. Stop with Ctrl+C. For unattended runs, leave it off. Use `--out <new-dir>` outside the project to keep results together. Never include captures in the imported project.
- A browser preview tests independent sizes without desktop input. It cannot verify Explorer attachment, WebView2 playback or multi-display sync. The app's live preview uses sample icon positions. If preview dependencies are unavailable, report which checks ran and still use the offline validator.

## Project resources

Start with a dedicated directory containing `index.html` at its root. Place controls inside that file. Use relative URLs like `./style.css`, `./comet.js` and `./images/sky.webp`. Keep only assets intended for sharing. Wallitor copies all recognized files, including unused ones.

- Use UTF-8 for text. Supported assets are CSS, JS, MJS, PNG, JPG, JPEG, GIF, WebP, AVIF, SVG, WOFF, WOFF2, TTF and OTF. Bundle libraries locally. Keep static data in JS or HTML. Hidden names, `node_modules` and unsupported files such as JSON are skipped.
- Avoid links, Windows device names and filenames containing `%`, `#` or `?`. Allow at most eight nested directories, 256 files and 50 MiB in total, including the entry. Each file may be up to 20 MiB. Scanning stops after 4,096 entries.

## Use the library

Use the built-in commands for all library changes. Never edit `resource`, `settings.json`, `permissions-v1.json` or internal IDs directly.

An agent sandbox can restrict local named pipes even for the same user. Keep authoring and validation local. For a requested library operation that cannot access the pipe, use the agent's normal approval flow for that specific CLI call. Keep the Windows user and the app's permissions unchanged.

- Inspect existing entries with `list`. If the requested entry is ambiguous, use the ID from a previous receipt or clarify which one to update.
- Import a file or project directory with `import <path> --name <title> --tag <tag>`. Optional flags include `--description`, `--cover`, and additional `--tag` values. A `.wallitor` file supplies its own metadata. Save the returned `id` as a string.
- Revise the same wallpaper with `update <id> <path>`. Keep the media type unchanged. HTML can switch between single-file and project form. The existing library ID, favorite, tags and compatible preferences survive. A successful receipt with a refresh warning means the file is already saved. Check `list` before retrying an uncertain operation.
- Updating a video in use on any display is refused, including paused players. Do not silently stop or switch a user's wallpaper to make an update succeed. Wait for a pending switch or restore to finish. Import a separate copy only when requested.
- On 1.3.4+, an HTML update resets access to cursor positions, icon regions and display sync. The new page loads on the next application. Report any warning about stopped players or unconfirmed revocation, including the suggested action. Only the user should re-enable sharing after reviewing the new code.
- Apply only when the user wants to change the desktop. Run `displays` first, then `apply <id> --display <target-id>`. Use an exact target ID. Applying stops conflicting rotations. Importing and updating alone do not issue an apply command.
- Export with `export <id> <new-file.wallitor>`. The command refuses to overwrite an existing file. Packages omit local grants. A fresh import enables declared v1 data by default. New HTML imports also enable pointer position, icon avoidance and display sync by default. Packages can retain host-side dimming instead of icon avoidance. Custom trails require opt-in. Validate the exported package before sharing it.

Report the source file, library ID, validation result, and whether playback was changed. Never claim that an offline validation or a successful import verified playback.
