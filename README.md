# <img src="wallitor-gui/src/assets/logo.svg" width="40" alt=""> Wallitor

[![GitHub Stars](https://img.shields.io/github/stars/r3turNO/wallitor?style=flat&logo=github&label=Stars&color=c58a05)](https://github.com/r3turNO/wallitor/stargazers)
[![Latest release](https://img.shields.io/github/v/release/r3turNO/wallitor?style=flat&label=Release&color=1677df)](https://github.com/r3turNO/wallitor/releases/latest)
[![Release asset downloads](https://img.shields.io/github/downloads/r3turNO/wallitor/total?label=Downloads&color=0d9488)](https://github.com/r3turNO/wallitor/releases)
[![Windows build](https://img.shields.io/github/actions/workflow/status/r3turNO/wallitor/build-windows.yml?event=push&label=Windows)](https://github.com/r3turNO/wallitor/actions/workflows/build-windows.yml)

Wallitor plays local videos and HTML wallpapers behind the desktop icons on Windows. Give each display its own wallpaper, mirror one across several screens or span the entire desktop. Playback can pause when a game or maximized window covers a screen.

[简体中文](README-cn.md) · [Download for Windows x64](https://github.com/r3turNO/wallitor/releases/latest) · [Docs](https://wallitor.cast1e.top/en/docs/) · [Workshop](https://wallitor.cast1e.top/workshop/?lang=en) · [HTML wallpaper API](docs/html-api.md) · [Build from source](#build-on-windows-x64)

![Wallitor library centered over the Spring Creek wallpaper](.github/images/wallitor-en.png)

## How Wallitor compares

The [Wallitor 1.3.2 installer](https://github.com/r3turNO/wallitor/releases/tag/1.3.2) is **5.45 MiB** (5,716,842 bytes). Wallitor uses the system WebView2 runtime for both local video and HTML. The same executable runs the GUI and the [JSON CLI](docs/agent.md). An agent can validate a project offline, update a library entry by ID, and apply it to a named display.

| Project and release | Windows download | What you can do |
| --- | --- | --- |
| [Wallitor 1.3.2](https://github.com/r3turNO/wallitor/releases/tag/1.3.2) | x64 setup **5.45 MB** · portable ZIP **7.81 MB** | Run local HTML projects with network requests blocked, adjust per-wallpaper controls, and see which app paused each display. |
| [Lively Wallpaper 2.2.1.0](https://github.com/lively-community/lively/releases/tag/v2.2.1.0) | Full installer (`lively_setup_x86_full_v2210.exe`) **208 MB** | Play web pages and videos with a choice of players and video filters. |
| [AutoWall 1.13](https://github.com/SegoCode/AutoWall/releases/tag/1.13) | `AutoWall.zip` **274 MB** | Play GIFs, videos and websites, and tune mpv through its configuration file. |

Sizes follow the labels on the linked GitHub assets. Compare setup with setup and ZIP with ZIP. Bundled engines, runtimes and sample content vary. These figures exclude separately installed prerequisites and do not measure installed size, RAM or GPU use.

### Recent changes

**1.5.0 · Workshop** Browse daily picks, download rankings and new submissions in the app, or open a wallpaper from the [Workshop website](https://wallitor.cast1e.top/workshop/?lang=en). Download without signing in. Sign in to publish, update and rate wallpapers. New installations start with an empty library and seven examples available on demand. Upgrades preserve your library and local edits. Bulk deletion skips wallpapers currently playing.

**1.4.1** · [`playback.viewport`](docs/html-api.md#render-the-visible-area) gives HTML wallpapers the player's physical pixel size and the visible region after zoom. Turn on pointer interaction with or without a cursor trail. The main window uses Mica on supported Windows systems.

**1.4.0** · Try [Tide Clock](examples/tide-clock.html) or build a scene with the [read-only HTML API](docs/html-api.md). Match the Windows accent color and time format, respect accessibility settings, show uptime, avoid the taskbar or animate a pulse to the bass. Wallpapers can also read the pause reason and animation frame rate without learning which app is active.

New imports enable only the optional keys declared in the HTML entry file. Rust samples them on demand. Turn off individual items or revoke them all under **Personalize → Data permissions**.

**1.3.4** · Add a fresh copy of [Harbor breeze](examples/fishing-village.html) to adjust depth of field and camera parallax. Try [Bloom](examples/bloom.html) with **Desktop icons → Adapt scene** to bend the ribbons around icons. Enable **Sync displays** to line up the scene across monitors. See [wallpaper controls](docs/personalization.md) for details about what each wallpaper can receive.

**1.3.3** · Select a [desktop host](docs/desktop-host.md), check each display for possible interference, or [preview HTML projects](docs/agent.md) in several viewport sizes. To run the optional preview from the installation folder with uv and Edge, use this command.

```powershell
uv run .\skills\wallitor\scripts\preview.py .\skills\wallitor\templates\comet --size 1280x720 --size 720x1280 --watch
```

## Install and start playing

Open **Assets** on the [release page](https://github.com/r3turNO/wallitor/releases). Both packages require WebView2 Runtime and the x64 Microsoft Visual C++ runtime.

| Windows x64 package | Getting started |
| --- | --- |
| Installer · `Wallitor_*_amd64-setup.exe` | Run the English or Chinese wizard to install for the current user. |
| Portable · `Wallitor_*_amd64.zip` | Extract the whole archive to a writable folder. Keep `wallitor-core.dll` next to `wallitor-gui.exe` and run the EXE. |

1. **Switch to English** using the gear at the bottom of the sidebar, then **设置 → 常规 → 语言 / Language → English**. Wallitor defaults to Simplified Chinese independently of the installer language. Changes under **Settings → General** apply immediately to the window and tray, preserving wallpaper names, descriptions and queues.
2. Wallitor opens in **Library**. Follow the empty library prompt or choose **Workshop** in the sidebar. Open a wallpaper, review its permissions and choose **Download to library**. Downloads require no account. To work offline, open **Library → Add wallpaper** and import a local video, trusted HTML file or project folder.
3. In **Library**, click the cover, select a display and choose **Apply wallpaper**. The play button on a card keeps the window open. The details view also offers a mute override and a minimize-after-apply option.
4. Close the window to keep Wallitor running in the tray. Left-click the tray icon to reopen it. Right-click to pause, resume, mute, skip, refit displays, open Settings or quit.

### Wallpaper examples

The seven examples are available in the **Workshop**. New installations start with an empty library. Upgrading keeps your existing wallpapers and local edits. The [example sources](examples) and [agent templates](skills/wallitor/templates) remain available to creators.

[Tide Clock](examples/tide-clock.html) follows the Windows theme and can show CPU and memory usage. With audio spectrum enabled, the updated glass rings pulse to the bass and the second marks display the spectrum. **Live preview** uses simulated data. A standalone browser can open the [example files](examples) but has no Wallitor API.

The updated [Harbor Breeze](examples/fishing-village.html) renders in-focus objects at the display's physical resolution up to 4K UHD. Check **Personalize → Wallpaper properties → Pointer position** and set parallax above zero. You can keep trails off or add a built-in trail. The scene drifts automatically when the pointer leaves the desktop.

[![Tide Clock with a simulated spectrum and system readings](wallitor-gui/src/assets/examples/tide-clock.jpg)](examples/tide-clock.html)

| [Gargantua · WebGL 2 with a Canvas fallback](examples/gargantua.html) | [Harbor breeze · Depth of field and parallax](examples/fishing-village.html) |
| --- | --- |
| ![A glowing black hole](wallitor-gui/src/assets/examples/gargantua.jpg) | ![Fishing boats by a lighthouse](wallitor-gui/src/assets/examples/fishing-village.jpg) |
| [Spring creek · Pixel art](examples/spring-creek.html) | [Aurora · Northern lights](examples/aurora.html) |
| ![Fishing under cherry blossoms](wallitor-gui/src/assets/examples/spring-creek.jpg) | ![An aurora above a mountain lake](wallitor-gui/src/assets/examples/aurora.jpg) |
| [Autumn canal · A town at dusk](examples/autumn-canal.html) | [Bloom · Flowing 3D ribbons](examples/bloom.html) |
| ![A lantern boat on an autumn canal](wallitor-gui/src/assets/examples/autumn-canal.jpg) | ![Light flowing along undulating ribbons](wallitor-gui/src/assets/examples/bloom.jpg) |

Download the latest version of an example to try the 1.4.1 controls under **Personalize → Wallpaper parameters**. Six samples now target the player's physical size up to a 4K UHD pixel budget. **Energy saver** lowers the rendering budget per wallpaper. Software rendering can use a smaller buffer. Spring Fishing keeps its pixel-art grid.

- **Bloom** and **Gargantua** respond to the beat and support both WebGL 2 and Canvas 2D. In Bloom, adjust speed and brightness or disable System accent to pick a tint. To steer Gargantua, enable pointer access and **Follow pointer**.
- **Aurora Lake** adjusts the stars to local time while the aurora keeps its original rhythm. In **Autumn Canal** the lanterns light up at dusk. Local time and system theme have separate switches.
- **Spring Fishing** uses desktop icon rectangles to guide the koi toward open water. It never requests pointer coordinates.

## Using Wallitor

### Library

- Switch between Library, Favorites, Folders, Displays and Settings in the sidebar. Each collection keeps its own search and filters. At 1160 logical pixels or wider, the selected wallpaper and its controls stay visible on the right.
- In **Folders → New folder**, enter a name and choose wallpapers to move. Each folder previews its first three wallpapers in the default sort order. Folders are stored in wallpaper settings and leave files in place. Empty folders disappear automatically.
- Click to select a folder. Double-click or press **Enter** to open it. Right-click or press **Shift+F10** to move wallpapers into it, rename it or dissolve it. Dissolving a folder returns its wallpapers to Unfiled. Press **F2** on a folder or wallpaper card to edit its name.
- Use the layout button next to the sort control in the library, favorites or an open folder to switch between Large, Compact and List. Wallitor saves the choice and keeps **Settings → Appearance** in sync. Set the default sort order in Settings. Sorting on a page only affects the current session.
- Under **Interface font**, search and preview fonts installed in Windows. Choose **System default** to reset. Only the family name is stored in `settings.json`. The app falls back to its default font if the family is missing, and HTML wallpapers keep their own typography.
- Drop videos or standalone HTML files into the library. Edit a single item before import, or confirm a batch and retry only failed items. Video formats include MP4, WebM, MKV, TS and FLV. Playback depends on WebView2 codecs.
- Use **Choose HTML** for a UTF-8 `.html` or `.htm` file up to 20 MiB. Inline scripts and CSS, embed images as data URLs or draw with Canvas or WebGL. Only the chosen file is copied. Sandboxed pages still run JavaScript and can consume CPU and memory. Use trusted content.
- Press **Ctrl+F** to search titles, filenames, descriptions, types and tags. Press **Esc** to clear. Star favorites and confirm tags with **Enter**. Combine search with type, favorite and tag filters. Returning from Settings restores your search, sort and scroll position. Refresh updates both the library and displays.
- The main window has a minimum size of 800 × 600 logical pixels. Wallpaper windows follow their displays. **Stop** ends playback. Deleting an entry removes its imported copy and cover, leaving the original intact.

### Displays and rotation

Choose a target below the library or click a screen in **Displays and playback**. Changing the selection leaves playback alone until you apply a wallpaper or start a queue.

| Target | Playback |
| --- | --- |
| Display 1, Display 2, … | Apply or stop a wallpaper on one screen independently. |
| Mirror displays | Fit the same wallpaper separately on each screen. Players run independently and only the primary display can play audio. |
| Span displays | Fill the bounding rectangle of all screens. Gaps between offset displays hide parts of the image. Switching to individual players replaces the spanned layout. |

Each display and group mode has its own **Queue**. Hover over or focus a card to add or remove it. In the queue, pick covers in order or select all visible search results. Reorder with drag handles or the arrow buttons.

Add at least two items, set a 1–1440 minute interval and click **Start rotation**. **Pause rotation** keeps the current wallpaper. **Next** skips ahead. The tray uses the selected running queue or the only eligible queue. It disables **Next** during manual pause or when the target is ambiguous.

Enabled queues resume on launch. Applying or stopping a wallpaper manually disables conflicting queues. Broken entries are skipped. If switching fails, the current wallpaper keeps playing.

### Pause and performance

Open **Settings → Performance** to tune playback. Click the playback status for each display’s wallpaper and pause reasons. The matching DLL shows the triggering window title and app when available. Window details stay in memory on this computer.

- **Full-screen and maximized windows** have separate switches, both on by default. An older single preference applies to both. Keep only **Pause for full-screen apps** enabled to work in a maximized editor with the wallpaper playing. Changes apply immediately. Disabling both stops window polling.
- Each player checks its own screen about once a second. Wallitor ignores fully transparent overlays with zero global alpha and still checks windows underneath. A spanned wallpaper pauses when every display meets an enabled window condition.
- Choose **Ignore app** beside a trigger, or manage **Pause exceptions** in Settings. Pick a program or enter `player.exe`. Only exact executable names are saved, matched case-insensitively across screens. Other windows and battery rules still apply.
- **Pause on battery** is off by default. When enabled, battery power also defers rotation. Unknown power status does not trigger a pause. Playback resumes when all reasons clear.
- **Pause all wallpapers** freezes rotation countdowns until resumed. Manual pause and global mute last for the current session. Restoring sound preserves individual mute choices. Both controls are available in the tray and playback panel.
- **Frame rate limit** defaults to unrestricted. Choose 15, 24, 30 or 60 FPS for video presentation and HTML `requestAnimationFrame` callbacks. WebView2 still decodes video at normal speed. The display-sized canvas adds rendering work and is released on pause. CSS animations and custom timers keep their own rates.

### Recovery and diagnostics

**Restore wallpapers on startup** in **Settings → General** remembers library IDs, layouts, mute choices and the current rotation item by default. Restored queues start a fresh interval. Turning it off clears the saved layout. Launching with Windows and running enabled queues are independent settings.

Wallitor checks the display layout every ten seconds and when the main window regains focus. It refits after wake or display changes and checks again about five seconds later. Disconnecting a display closes its player. Reconnecting the same Windows device restores its wallpaper and mute choice. Changing ports can change the device name. Stopping all playback, deleting that wallpaper or replacing the layout clears the corresponding assignments.

After Explorer restarts, Wallitor reattaches players. It recreates missing or unresponsive players with longer waits after repeated failures. Use **Refit to displays** in the tray to retry. **Settings → Version and diagnostics → Export report** saves a local JSON file with display and playback status and up to 120 recent session events. It excludes paths, window titles and app names. Reports stay on your computer.

### Updates and local files

Wallitor checks GitHub for stable releases anonymously at startup. Offline checks stay quiet. Use **Settings → Version and diagnostics** to disable startup checks or **Check now**. When a release is available, click the download button in the title bar or **Update to …** in Settings. Portable builds and builds without a verification key open the GitHub release page.

Before upgrading, **Quit** from the tray and back up both items beside `wallitor-gui.exe`. If moving folders, copy them to the new location. Replace the full portable package to keep the EXE and DLL compatible. Older DLLs lack pause exceptions and window details.

| Path | Contents |
| --- | --- |
| `settings.json` | Language, preferences, display assignments and queues |
| `resource/<id>/` | Each entry’s `config.json`, optional cover and imported files under `res/`. Back up the entire `resource` directory. |

HTML API grants stay local to the Windows user and library in `%LOCALAPPDATA%\Wallitor\permissions-v1.json`. Review permissions again after moving your library or replacing a wallpaper.

Unreadable settings disable saving and queue startup. Repair the file and choose **Reload settings**, or use **Back up and reset** to preserve the original as `settings-*.json.bak`, restore defaults and clear queues. Your library stays intact.

## 1.3.1 stability improvements

- Keep each wallpaper at `resource/<id>/`. The directory name is its ID. Use library folders to organize entries. After an accidental move, restore the original name and relative paths, then refresh. Missing entries retain their saved display assignments and rotation times.
- The GUI and CLI use the same library scan. A damaged entry is skipped and counted. If the whole scan fails, the last list stays visible with a warning. Move unrelated files outside the entry before deleting it. Deletion stages the directory on the same volume and retries interrupted cleanup on later scans.
- If Windows reports no displays or repeated enumeration failures, Wallitor suspends playback and rotation. Reconnecting a display preserves manual pause and mute. Desktop checks repair a lost Explorer attachment without competing with other wallpaper apps for the foreground.
- In **Settings → Version and diagnostics**, select **GitHub repository** to open the project in the default browser.

## Workshop

In the app and on the [Workshop website](https://wallitor.cast1e.top/workshop/?lang=en), **Home** shows daily picks, today's download rankings and recent submissions. [Browse all wallpapers](https://wallitor.cast1e.top/workshop/all/?lang=en) to combine a keyword with a tag. On the website, choose **Open in Wallitor** to review permissions and confirm the download in the app. Both current and previous versions are available without signing in.

[Registration](https://wallitor.cast1e.top/workshop/register/?lang=en) requires an email verification code. You can use your verified address to [reset your password](https://wallitor.cast1e.top/workshop/reset/?lang=en). Sign in to rate a wallpaper from 1 to 5 stars, leave an optional comment, publish a work with up to five tags or upload new versions. Updating your rating replaces your previous vote. [My works](https://wallitor.cast1e.top/workshop/mine/?lang=en) appears after sign-in and lists your published wallpapers. Open one to post an update.

For a project with multiple files, build the site locally using relative paths (for Vite, run `vite build --base ./`). Zip the static output, select the HTML entry and publish. Put scripts, styles, images and fonts under the entry directory. The server packages supported files as a [version 2 .wallitor project](docs/wallpaper-package.md). Review the archive for private files before publishing.

The Workshop-enabled Windows installer registers the browser link. Portable users can browse the **Workshop** tab or paste a copied Workshop link into **Add wallpaper**. To use a trusted mirror, enter its HTTPS base URL in the Workshop source dialog. Leave the field blank to restore the official service. Click **Publish** in the top-right corner of the desktop Workshop to open the submission page in your default browser. Startup checks cover linked wallpapers from the active source only. Wallitor asks before installing updates. See the [Workshop overview](workshop/README.md) for the API and tests.

## Wallpaper projects and customization

### Preview and personalize

Enlarge the window to keep the display map and wallpaper details on the right. Smaller windows use a drawer. Select a cover and open **Live preview** to try changes before applying them. **Save effects** updates all screens playing the same wallpaper. Applying also saves changes.

- Adjust zoom, position and HTML controls. Videos also support volume, playback speed and fit.
- For HTML wallpapers, **Data permissions** lists the optional data the page requests. Each switch takes effect immediately. Wallitor asks for confirmation when you turn **Audio spectrum**, **Audio beat** or **Individual icon positions** back on. See [privacy and revocation](docs/html-api.md#permissions-and-privacy) and the [TypeScript declarations](skills/wallitor/wallitor.d.ts).
- New HTML imports enable **Adapt scene**, **Sync displays** and **Pointer position** under **Personalize → Wallpaper properties**. Existing wallpapers keep their settings. Trails start off. A visible **Drawn by wallpaper** trail needs pointer access even if the independent switch is off. The player shares up to 30 desktop samples per second and stops sampling for a paused wallpaper. See [personalization and HTML events](docs/personalization.md).
- Select multiple items to favorite, move into logical folders, add to a queue or delete. Review the list before deleting. Wallitor skips wallpapers currently playing. Choose sequential, shuffle or daily schedules in local time. Global shortcuts can show Wallitor, pause or resume, mute or skip.

### HTML projects

Choose **HTML folder** and select a directory containing `index.html`. Use relative links to local CSS, JavaScript, images and fonts. Keep at most 256 files, 20 MiB each and 50 MiB total. Selecting just `index.html` imports only that file. Try the [Comet project](skills/wallitor/templates/comet/) or [standalone template](skills/wallitor/templates/wallpaper.html).

Pages run in a sandbox that blocks external requests, including `fetch` and XHR even for local data. Embed data in HTML or scripts. Design for a non-interactive desktop. Wallitor suspends animation frame callbacks and running CSS animations on pause. Handle `wallitor:pause` and `wallitor:resume` on `window` for your own timers and reset elapsed time on resume.

### Command line and local agents

Both packages use **one executable**, `wallitor-gui.exe`. Run it without arguments to open the main window, with `--tray` to start in the tray, or with a command to get one UTF-8 JSON object. In PowerShell, open the application directory and pipe the result to `ConvertFrom-Json` so the shell waits for the command and captures its output.

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
(& $exe --help | ConvertFrom-Json).usage
(& $exe import --help | ConvertFrom-Json).usage
& $exe validate .\skills\wallitor\templates\comet | ConvertFrom-Json
& $exe list | ConvertFrom-Json
```

`--help`, `--version` and `validate` work offline without opening the GUI. `list`, `displays`, `import`, `update`, `apply` and `export` use the running app or start the same executable with `--tray`. If Wallitor is running, use the executable from that installation. A failed command returns a nonzero exit code and `ok: false`.

Give a local agent the bundled [skill](skills/wallitor/SKILL.md) to import a copy and update it by ID. HTML revisions take effect on the next `apply`. Stop active videos before replacing them. See the [CLI guide](docs/agent.md) and [`.wallitor` package format](docs/wallpaper-package.md) to share assets, custom covers and effects.

### Download progress and automatic updates

The public 1.3.0 installer and earlier releases require one manual upgrade to a build with an embedded update key. A per-user installation with an updater verification key can download and install in-app. **Update automatically in the background** defaults to off. Enable it with startup checks under **Settings → Version and diagnostics**.

- Hover over the title bar progress ring for received bytes and verification status. **Update later** cancels the transfer or discards the verified installer. The download button returns so you can retry without changing your automatic update preference.
- After signature and version checks, automatic updates wait for 30 seconds of inactivity and pending work to finish. A manual update waits only for pending work. Wallitor exits, installs and restarts. A hidden or minimized window returns to the tray.
- Portable builds and builds without a key open GitHub Releases. Download, verification or launch failures leave a manual download link. An unverified installer never runs. See [automatic updates](docs/automatic-updates.md).

## Build on Windows x64

Install Visual Studio 2022 with Desktop development with C++ (v143 and Windows SDK), Rust 1.101 or later for MSVC, WebView2 Runtime, Node.js 24 and the pnpm version pinned in [package.json](wallitor-gui/package.json). From the repository root in Developer PowerShell for Visual Studio, build the app with its integrated CLI and the native DLL.

```powershell
msbuild wallitor-core\wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
Set-Location wallitor-gui
pnpm install --frozen-lockfile
pnpm build
cargo build --locked --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol
Copy-Item ..\wallitor-core\x64\Release\wallitor-core.dll src-tauri\target\release\
```

From `wallitor-gui` run `.\src-tauri\target\release\wallitor-gui.exe`. For development create `src-tauri\target\debug`, copy the DLL there and run `pnpm tauri dev`.

Keep [message catalogs](wallitor-gui/src/i18n) aligned across `zh-CN` and `en`, including keys and named placeholders. The main window translates native and player error codes. After editing the [SVG logo](wallitor-gui/src/assets/logo.svg) used by the title bar and favicon, run `pnpm icons` to regenerate executable, window and tray icons. Controls use [Lucide](https://lucide.dev/). Include [its license](LICENSE-lucide.txt) in portable packages. The local [GitHub mark](wallitor-gui/src/assets/github.svg) comes from [Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/icons/github.svg).

### Checks and packaging

Run these checks from `wallitor-gui`. The first three also run outside Windows. Frontend tests simulate Tauri events and media elements.

```powershell
pnpm lint
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Before release, test desktop icon interaction, switching between HTML and video, failed switches, resuming after disabling auto-pause, and source preservation after stop and deletion. Test short and long sleep with a display reconnected during sleep in all three layouts. Change the primary display during unmuted mirroring and check audio moves with it. Ignore one of two maximized apps, verify the other still pauses playback, then remove the exception.

**Actions → Build Windows packages → Run workflow** builds and checks the bilingual NSIS installer and portable ZIP, validates all bundled HTML templates with `wallitor-gui.exe validate` and produces `SHA256SUMS.txt`. Manual runs upload unsigned artifacts only, even for tags.

Both packages use the directory mappings in [installer.conf.json](wallitor-gui/src-tauri/installer.conf.json). Files under `skills/wallitor/` and `docs/` are included recursively. Keep private files and drafts outside those directories.

To package locally after the release build, use PowerShell 7.2+ in `wallitor-gui` with 7-Zip installed under Program Files. The script needs a new work directory. Its `assets` folder contains the three distribution files. Both packages include `wallitor-gui.exe`, `wallitor-core.dll`, licenses, guides, the agent skill and templates.

```powershell
pnpm tauri bundle --bundles nsis --config src-tauri/installer.conf.json
./scripts/package-windows.ps1 -WorkDirectory (Join-Path $env:TEMP ("Wallitor-" + [guid]::NewGuid()))
```

### Publish a release

Only pushing a **new `X.Y.Z` tag** without a `v` prefix triggers publication. Branch pushes, PR merges and manual builds do not publish. Match the tag to `wallitor-gui/package.json` and both `tauri.conf.json` and `Cargo.toml` under `wallitor-gui/src-tauri`. After checks pass, the [workflow](.github/workflows/build-windows.yml) publishes the installer, ZIP and checksums with generated release notes. Existing releases are preserved.

Set `TAURI_UPDATER_PUBLIC_KEY` before packaging a tag and store the private key and password in the protected `wallitor-updater` environment. After [signing and verification](docs/automatic-updates.md), the workflow also publishes `latest.json` and the installer’s `.sig`. Missing keys or a changed key stop publication. Re-run all jobs if the build key changes. Windows publisher signing is separate.

After merging the version change, check that the intended commit is at `origin/main` and the version is unused. Run these commands from the repository root in a POSIX shell.

```sh
git fetch origin main
version=$(git show origin/main:wallitor-gui/package.json | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).version")
git tag -a "$version" origin/main -m "Wallitor $version" &&
  git push origin "refs/tags/$version"
```

## Contributing and licenses

Follow the [development guidelines](AGENTS.md). For reusable features, prefer existing APIs and maintained libraries over hand-written implementations.

Issues and pull requests are welcome. For playback problems include Windows and WebView2 versions, display layout, video format and reproduction steps. See the [native core and Rust migration assessment](docs/core-rust-assessment.md).

Wallitor uses [Tauri](https://github.com/tauri-apps/tauri), [Vite](https://github.com/vitejs/vite), [Vue](https://github.com/vuejs/core) and [Pinia](https://github.com/vuejs/pinia). See the [root MIT license](LICENSE) and [wallitor-core’s AGPLv3 license](wallitor-core/LICENSE.txt).
