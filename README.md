# <img src="wallitor-gui/src/assets/logo.svg" width="40" alt=""> Wallitor

Wallitor plays local videos and self-contained HTML wallpapers behind the desktop icons on Windows. Search by title, file name, type or description, then choose a wallpaper from a cover card. Wallitor can pause playback when a fullscreen or maximized window covers the wallpaper. Closing the main window hides it to the system tray.

[Releases](https://github.com/RogerChen2005/wallitor/releases) · [Native core and Rust migration assessment](docs/core-rust-assessment.md)

## Upgrading to 1.1.0

Quit Wallitor from the system tray before updating. Replace **both** `wallitor-gui.exe` and `wallitor-core.dll` with the matching x64 build. Version 1.1.0 requires the new display placement and coverage functions. Keep the existing `resource` folder and `settings.json` beside the executable in a writable location.

- A failed switch leaves the previous wallpaper playing. Video playback depends on the codecs available in WebView2.
- Use **停止播放** to stop the current wallpaper. Deleting a library entry removes its imported copy and cover, leaving the original source file intact.
- If settings cannot be read, saving preferences and starting queues are disabled. Use **重试读取** after repairing the file. For a corrupt file, **备份并重置** saves the original bytes as `settings-*.json.bak` beside the executable before restoring default settings and empty queues. Your wallpaper library stays intact.

## Displays and rotation

Use the display selector above the library cards to choose where the next wallpaper will play. Selecting a display leaves the current layout alone until you apply a wallpaper or start a queue.

| Target | Playback |
| --- | --- |
| 屏幕 1, 屏幕 2, … | Apply or stop a wallpaper on one display. Other displays keep their own players. |
| 多屏同图 | Fit the same wallpaper to each display separately. Only the primary video player can produce sound. Playback clocks run independently. |
| 跨屏铺满 | Stretch one desktop surface across the bounding rectangle of all displays. Gaps between offset displays hide parts of the image. |

Switching between a spanned wallpaper and individual screens replaces the previous layout. Wallitor checks for changes to the display layout every ten seconds and when the main window regains focus. Use **刷新显示器** to check immediately. Queues use Windows device names, which can change when you move a monitor to another port.

Open **轮换队列** or use the menu on a card to add wallpapers. Each display and each group mode has its own ordered list. Add at least two items, set a 1–1440 minute interval, and choose **开始轮换**. **下一张** skips ahead. **暂停轮换** keeps the current image. Enabled queues start again when Wallitor launches. A manual wallpaper choice or stop disables queues that control the same output. A missing or broken item is skipped. If all replacements fail, the player retains the current wallpaper.

## Performance

In **设置 → 性能**, enable **全屏时自动暂停** for fullscreen video and borderless games. **最大化时自动暂停** covers ordinary maximized windows. For example, keep only the first option enabled to play the wallpaper while working in a maximized editor.

Both options are enabled on a fresh install. Upgrading copies the previous automatic pause preference to both options. Changes apply to the current wallpaper immediately. Playback resumes once all enabled reasons clear. Turning both options off stops window polling.

Wallitor checks each player's display about once a second. A maximized application on a different display does not trigger a pause. Fully transparent overlays with zero global alpha are ignored. A maximized or fullscreen app behind such an overlay still counts. A spanned wallpaper pauses when every display meets an enabled condition.

- **电池供电时暂停** is off by default. When enabled, battery power pauses playback and defers scheduled changes. Reconnecting power resumes playback once the other pause conditions clear. Unknown power status does not trigger a pause.
- **帧率上限** defaults to unrestricted. Choose 15, 24, 30 or 60 FPS to limit HTML animation frame callbacks and video presentation. Video stays at normal speed and still decodes in WebView2. Drawing video into a canvas can add overhead. HTML timers and CSS animations run at their own rates.

## HTML wallpapers

Open **添加壁纸**, pick a sample, then choose **添加到壁纸库**. Each sample is copied into the library with its cover. You can also open the files in [examples](examples) directly in a browser.

| [卡冈图雅 · WebGL 2 with a Canvas fallback](examples/gargantua.html) | [海风渔村 · A harbor rendered in perspective](examples/fishing-village.html) |
| --- | --- |
| ![A glowing black hole](wallitor-gui/src/assets/examples/gargantua.jpg) | ![Fishing boats by a lighthouse](wallitor-gui/src/assets/examples/fishing-village.jpg) |
| [春溪垂钓 · A pixel art stream](examples/spring-creek.html) | [极光湖畔 · Northern lights](examples/aurora.html) |
| ![Fishing under cherry blossoms](wallitor-gui/src/assets/examples/spring-creek.jpg) | ![An aurora above a mountain lake](wallitor-gui/src/assets/examples/aurora.jpg) |

To import your own page, select **选择 HTML**. Only use trusted files. A wallpaper runs JavaScript inside a sandboxed frame and can still consume CPU and memory.

- Save a single UTF-8 `.html` or `.htm` file of up to 20 MiB. Inline scripts and styles. Embed images as data URLs or generate them in Canvas or WebGL. The player blocks external subresources and does not copy adjacent files.
- Design for a full-screen, non-interactive view. Use `requestAnimationFrame` for drawing. Wallitor suspends these callbacks and pauses running CSS animations when automatic pause activates.
- Custom timers keep running unless your page handles the `wallitor:pause` and `wallitor:resume` events on `window`. Clamp elapsed time after a pause to avoid a jump in motion.

## Build on Windows x64

Install Visual Studio 2022 with Desktop development with C++ (v143 and Windows SDK), stable Rust with the MSVC toolchain, WebView2 Runtime, Node.js 24 and the pnpm version pinned in [package.json](wallitor-gui/package.json).

From the repository root in a Developer PowerShell for Visual Studio, build a portable pair.

```powershell
msbuild wallitor-core\wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
Set-Location wallitor-gui
pnpm install --frozen-lockfile
pnpm tauri build --no-bundle
Copy-Item ..\wallitor-core\x64\Release\wallitor-core.dll src-tauri\target\release\
```

Run `wallitor-gui\src-tauri\target\release\wallitor-gui.exe`. For development, create `src-tauri\target\debug` under `wallitor-gui`, copy the DLL there and run `pnpm tauri dev`.

The title bar and favicon use [the SVG logo](wallitor-gui/src/assets/logo.svg). After editing the SVG, run `pnpm icons` from `wallitor-gui` to regenerate icons for the executable, main window and system tray. Interface controls use [Lucide](https://lucide.dev/). Include [its license](LICENSE-lucide.txt) with the portable files.

## Checks

From `wallitor-gui` on Windows, run the following commands.

```powershell
pnpm lint
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The first three checks also run without Windows. The frontend tests use simulated Tauri events and media elements. Before releasing, verify on a Windows desktop that icons remain interactive, video and HTML wallpapers can replace one another, a broken file preserves playback, disabling automatic pause resumes playback, and stopping and deleting a wallpaper leaves the source file intact.

## Contributing

Issues and pull requests are welcome. For playback reports, include your Windows and WebView2 versions, monitor layout, video format and steps to reproduce.

Wallitor uses [Tauri](https://github.com/tauri-apps/tauri), [Vite](https://github.com/vitejs/vite), [Vue](https://github.com/vuejs/core) and [Pinia](https://github.com/vuejs/pinia). See the [root MIT license](LICENSE) and the [AGPLv3 license shipped with wallitor-core](wallitor-core/LICENSE.txt).
