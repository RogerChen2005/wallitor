---
name: wallitor
description: Create, validate, import, update, apply and export local Wallitor wallpapers on Windows. Use for standalone HTML, HTML projects with CSS and JavaScript, local videos, .wallitor packages, desktop wallpaper customization, or Wallitor library tasks. 适用于制作和管理 Wallitor 动态壁纸。
---

# Wallitor

Use `wallitor-cli.exe` from the same installation as `wallitor-gui.exe`. In an installed or portable copy, this skill lives in `skills/wallitor/` relative to the application directory. Resolve the CLI two directories above this file. If the skill was copied elsewhere, use a known installation path or locate the CLI on PATH. Run `--help` to verify the version. Quote Windows paths and pass each argument separately.

## Author a page

1. Copy [the standalone template](templates/wallpaper.html) for one UTF-8 HTML file with inline CSS, scripts and data URLs. To split code and assets, copy the entire [comet directory](templates/comet/) with [index.html](templates/comet/index.html), [style.css](templates/comet/style.css) and [comet.js](templates/comet/comet.js). Preserve existing source files and keep the templates unchanged.
2. Use one `requestAnimationFrame` loop, cache static layers, bound canvas pixel count, and resize to the viewport. Use elapsed time and clamp the first delta after resuming. Stop custom timers on `wallitor:pause` and restart them on `wallitor:resume`. Avoid network requests, `fetch`, XHR, app APIs, cookies and storage.
3. For editable controls, use a single `<script type="application/json" id="wallitor-properties">` declaration like the template. Supported types are `range`, `toggle`, `color` and `select`. Initialize defaults in the page. On the window's `wallitor:params` event, merge `event.detail` onto defaults, never into an old draft. Keep keys stable across revisions.
4. For a custom cursor trail, listen on `window` for `wallitor:trail` (settings) and `wallitor:cursor` (normalized `x` and `y` from the top left). Clear the effect on null detail. Only the user can opt in to a page receiving cursor positions. Keep the wallpaper usable without a pointer.
5. Run `validate <path>`. For a project, pass the **directory**, including for import and update. Passing `index.html` alone omits all siblings. Check `project: true` and the file count. Validation checks content and parameters offline. Inspect the rendered wallpaper when possible to catch broken references and script errors.

## Project resources

Start with a dedicated directory containing `index.html` at its root. Place controls inside that file. Use relative URLs like `./style.css`, `./comet.js` and `./images/sky.webp`. Keep only assets intended for sharing. Wallitor copies all recognized files, including unused ones.

- Use UTF-8 for text. Supported assets are CSS, JS, MJS, PNG, JPG, JPEG, GIF, WebP, AVIF, SVG, WOFF, WOFF2, TTF and OTF. Bundle libraries locally. Keep static data in JS or HTML. Hidden names, `node_modules` and unsupported files such as JSON are skipped.
- Avoid links, Windows device names and filenames containing `%`, `#` or `?`. Allow at most eight nested directories, 256 files and 50 MiB in total, including the entry. Each file may be up to 20 MiB. Scanning stops after 4,096 entries.

## Use the library

Every command writes one JSON object. Check the exit code, `ok`, `error` and optional `warning`. When writing from PowerShell, pipe output to `ConvertFrom-Json`. Use the CLI for all library changes. Never edit `resource`, `settings.json`, or internal IDs directly.

An agent sandbox can restrict local named pipes even for the same user. Keep authoring and validation local. For a requested library operation that cannot access the pipe, use the agent's normal approval flow for that specific CLI call. Keep the Windows user and the app's permissions unchanged.

- Inspect existing entries with `list`. If the requested entry is ambiguous, use the ID from a previous receipt or clarify which one to update.
- Import a file or project directory with `import <path> --name <title> --tag <tag>`. Optional flags include `--description`, `--cover`, and additional `--tag` values. A `.wallitor` file supplies its own metadata. Save the returned `id` as a string.
- Revise the same wallpaper with `update <id> <path>`. Keep the media type unchanged. HTML can switch between single-file and project form. The existing library ID, favorite, tags and compatible preferences survive. A successful receipt with a refresh warning means the file is already saved. Check `list` before retrying an uncertain operation.
- Updating a video in use on any display is refused, including paused players. Do not silently stop or switch a user's wallpaper to make an update succeed. Wait for a pending switch or restore to finish. Import a separate copy only when requested. Updating HTML leaves the loaded page unchanged until the next application.
- Apply only when the user wants to change the desktop. Run `displays` first, then `apply <id> --display <target-id>`. Use an exact target ID. Applying stops conflicting rotations. Importing and updating alone do not issue an apply command.
- Export with `export <id> <new-file.wallitor>`. The command refuses to overwrite an existing file. Validate the exported package before sharing it.

Report the source file, library ID, validation result, and whether playback was changed. Never claim that an offline validation or a successful import verified playback.
