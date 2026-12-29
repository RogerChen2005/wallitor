# <img src="wallitor-gui/src/assets/logo.svg" width="40" alt=""> Wallitor

Wallitor plays local videos and self-contained HTML wallpapers behind the desktop icons on Windows. Search by title, file name, type or description, then choose a wallpaper from a cover card. Wallitor can pause playback when a fullscreen or maximized window covers the wallpaper. Closing the main window hides it to the system tray.

[English](#install-and-upgrade) · [简体中文](#中文指南) · [Latest release](https://github.com/r3turNO/wallitor/releases/latest) · [Native core and Rust migration assessment](docs/core-rust-assessment.md)

## 中文指南

Wallitor 是 Windows 动态壁纸工具，支持本地视频和单文件 HTML。可给每块屏幕设置不同壁纸，也可以多屏同图或跨屏铺满。关闭主窗口后，程序会继续在系统托盘运行。

### 下载与升级

在[最新正式版](https://github.com/r3turNO/wallitor/releases/latest)的 **Assets** 中选择以下文件。需要 WebView2 运行时和 x64 版 Microsoft Visual C++ 运行库。

- **安装包**（`Wallitor_*_amd64-setup.exe`）支持中文和英文安装向导，安装到当前用户目录。
- **便携包**（`Wallitor_*_amd64.zip`）解压到可写目录后运行 `wallitor-gui.exe`。请保留同目录的 `wallitor-core.dll`。
- 升级前，从系统托盘选择 **退出**，备份程序目录内的 `settings.json` 和 `resource` 文件夹。便携版请同时替换 EXE 和 DLL。若更换目录，请把配置和壁纸库一起复制到新程序旁。

### 切换语言与使用

在右上角齿轮进入 **设置 → 常规 → 语言 / Language**，选择 **简体中文** 或 **English**。选择立即生效并写入 `settings.json`。新安装及旧配置缺少语言字段时默认中文。已有壁纸的名称、描述和轮换队列会保留。

1. 选择 **添加壁纸**，导入本地视频、可信的 UTF-8 单文件 HTML（不超过 20 MiB），或试用内置示例。点击封面，选择 **应用壁纸**。
2. 使用壁纸库上方的显示器菜单切换目标。打开 **轮换队列**，添加至少两张壁纸，设置 1–1440 分钟的间隔后选择 **开始轮换**。
3. 在 **设置 → 性能** 分别控制全屏、最大化和电池供电时的暂停行为。全透明且整体透明度为零的覆盖层会被忽略。
4. 设置文件损坏时，**备份并重置** 会先保存原始文件，再恢复默认偏好并清空队列。壁纸库会保留。

### 1.2.2 新功能

以下功能需要 1.2.2 或更高版本。可下载的版本以[发布页](https://github.com/r3turNO/wallitor/releases)为准。

- **启动检查更新**。启动后在后台匿名检查 GitHub 正式版。有新版时，点 **查看新版** 打开官方发布页，自行选择安装包或便携包。不会自动下载或安装。可在 **设置 → 版本与诊断** 关闭启动检查，或点 **立即检查**。离线时不打断播放。
- **启动恢复**。默认记住每个屏幕最后成功应用的壁纸库 ID 和静音选择，包括多屏同图、跨屏和正在轮换的壁纸。再次启动时从该项开始新的轮换间隔。**设置 → 常规 → 启动时恢复上次的壁纸** 与开机自启独立，关闭后清除布局记录，已启用的轮换队列仍会运行。
- **播放器恢复**。资源管理器重启后重新挂载壁纸。播放器意外退出或多次没有响应时，自动重建受影响的播放器。反复加载失败时延长重试间隔，也可从托盘重新适配。
- **限帧与诊断**。限帧视频按屏幕物理尺寸分配绘制画布，暂停时释放画布。遇到问题可在 **设置 → 版本与诊断 → 导出报告** 保存 JSON，包含屏幕和播放状态、本次运行最近 120 条事件，不包含文件路径、窗口标题或应用名单。报告只保存在本地。

#### 托盘和多屏操作

**右键单击托盘图标** 可以显示主窗口、暂停或恢复全部壁纸、将所有视频静音、切换下一张、重新适配屏幕、打开设置或退出。左键单击仍会显示主窗口。

- 手动暂停会冻结轮换倒计时。恢复后从剩余时间继续，全屏、最大化和电池规则仍然有效。暂停和全局静音只在本次运行中生效，也能在主窗口的播放状态面板中切换。取消全局静音会保留各屏原来的静音选择。
- **下一张** 旁会显示目标。优先使用当前选中的轮换队列，若只有一条可用队列则使用该队列。手动暂停或无法确定目标时，此项不可用。

- **休眠恢复**。收到 Windows 唤醒或显示变化通知后，Wallitor 会重新调整壁纸窗口，约 5 秒后再检查一次。屏幕布局未变时也能生效，正在播放的内容会继续播放。
- **外接屏重连**。拔掉屏幕后会关闭对应播放器。相同 Windows 设备名的屏幕重新连接时，恢复之前的壁纸和静音选择。换接口后设备名可能变化。停止所有播放、删除该壁纸或改用新的多屏布局会取消相应的恢复记录。
- **暂停例外**。点击播放状态，再点触发窗口旁的 **忽略此应用**。也可在 **设置 → 性能 → 暂停例外** 选择程序、输入 `player.exe` 或移除条目。例外按完整文件名匹配，忽略大小写，对所有屏幕上的同名程序生效。其他窗口和电池暂停仍然有效。

例外名单仅保存程序文件名。请将 1.2.2 主程序和配套的 `wallitor-core.dll` 一起更新，旧版 DLL 不支持例外过滤。

### 壁纸库操作

主窗口的最小尺寸为 800 × 600 逻辑像素，可继续放大或最大化。此限制只作用于主窗口。

- 首次打开时可直接点选内置示例。导入后，点卡片右下角的播放键即可切换壁纸并保持窗口打开。点击封面进入详情，可以更换目标屏幕、设置本次静音和选择应用后是否最小化。
- 按 **Ctrl+F** 搜索，按 **Esc** 清空搜索词。从设置页返回时会恢复搜索、排序和滚动位置。刷新按钮同时更新壁纸库和显示器列表。
- 点播放状态查看按 Windows 布局排列的屏幕、各自的壁纸和暂停原因。点屏幕可切换操作目标。全屏或最大化导致暂停时，状态栏会显示触发窗口的标题和程序名，面板里可查看各屏幕的详情。电池供电也会单独标出。
- 把视频或可信的单文件 HTML 拖入壁纸库。单个文件可先编辑，多选时确认清单后批量导入。部分失败时只重试失败项。
- 点星标收藏壁纸，在添加或编辑时输入标签并按 **Enter** 确认。搜索包含标签，可与类型、收藏和标签筛选组合使用。
- 将鼠标移到卡片上，用列表按钮加入或移出当前屏幕的队列。也可以打开 **轮换队列**，按顺序多选封面后一次加入。全选只作用于当前搜索结果。轮换时，主界面的 **下一张** 可直接跳过当前壁纸。
- 拖动队列条目左侧的手柄可以调整播放顺序，也可使用上下箭头。

显示窗口名称需要配套的新版 `wallitor-core.dll`。旧版 DLL 仍可显示暂停原因。窗口信息只用于本机实时显示，不写入配置或日志。

## Install and upgrade

Open **Assets** on the [latest release](https://github.com/r3turNO/wallitor/releases/latest). Choose the Windows x64 installer (`Wallitor_*_amd64-setup.exe`) for a per-user installation or extract the portable ZIP (`Wallitor_*_amd64.zip`) to a writable folder and run `wallitor-gui.exe`. Both require WebView2 and the x64 Microsoft Visual C++ runtime.

**Switch to English** using the gear in the top right, then **设置 → 常规 → 语言 / Language → English**. To switch back, go to **Settings → General → Language / 语言 → 简体中文**. Changes apply immediately, including the tray menu. The installer language applies to the wizard only. Wallitor defaults to Simplified Chinese when no supported preference is saved. Switching languages preserves wallpaper names, descriptions and queues.

Before upgrading, choose **Quit** in the system tray and back up `resource` and `settings.json` beside the executable. For a portable upgrade, replace **both** `wallitor-gui.exe` and `wallitor-core.dll` with the matching x64 build. If you move to a new folder, copy your library and settings there too.

- A failed switch leaves the previous wallpaper playing. Video playback depends on the codecs available in WebView2.
- Use **Stop** to stop the current wallpaper. Deleting a library entry removes its imported copy and cover, leaving the original source file intact.
- If settings cannot be read, saving preferences and starting queues are disabled. Use **Reload settings** after repairing the file. For a corrupt file, **Back up and reset** saves the original bytes as `settings-*.json.bak` beside the executable before restoring default settings and empty queues. Your wallpaper library stays intact.

## What's new in 1.2.2

These features require version 1.2.2 or later. See [Releases](https://github.com/r3turNO/wallitor/releases) for available builds.

- **Update checks.** At startup Wallitor checks stable GitHub releases anonymously in the background. **View release** opens the official download page. No update is downloaded or installed automatically. Turn off startup checks or choose **Check now** in **Settings → Version and diagnostics**. Offline startup stays quiet.
- **Restore wallpapers on startup.** This default-on option saves library IDs, display assignments and mute choices, including mirror, span and the current rotation item. A restored queue starts a fresh interval. Disabling restoration under **Settings → General** clears the saved layout. Windows startup and enabled rotation queues are independent.
- **Player recovery.** Wallitor refits after Explorer restarts and recreates missing or unresponsive players. It backs off repeated load failures. Use **Refit to displays** in the tray to retry immediately.
- **Frame limiting and diagnostics.** Capped video uses a canvas sized for the physical viewport and releases it while paused. Choose **Settings → Version and diagnostics → Export report** to save a local JSON report with display and playback status and up to 120 recent session events. It excludes paths, window titles and app names. No report is uploaded.

### Tray and display controls

**Right-click the tray icon** to show Wallitor, pause or resume all wallpapers, mute videos, skip to the next wallpaper, refit players to displays, open Settings or quit. Left-click still shows the main window.

- A manual pause freezes rotation countdowns. Resuming continues from the remaining time and respects automatic window and battery rules. Manual pause and global mute last only for this session. Both controls are also available in **Displays and playback**. Restoring video sound preserves individual mute choices.
- **Next** names the selected running queue or the only eligible queue. It is disabled during manual pause or when the target is ambiguous.

- **Wake and reconnect.** Wallitor refits existing players after Windows reports a resume or display change, even if display bounds match the last scan. It checks again about five seconds later while drivers settle.
- **External displays.** Unplugging a display closes its player. Reconnecting the same Windows display device restores its wallpaper and mute choice. Stopping all playback, deleting that wallpaper or replacing the layout with a new mirror or span clears the corresponding assignments.
- **Pause exceptions.** Click the playback status and choose **Ignore app** beside the window. In **Settings → Performance → Pause exceptions**, pick a program, enter a name such as `player.exe`, or remove an entry. Only executable file names are saved. Matches are exact, case-insensitive and apply to all displays. Other covering windows and battery power can still pause playback.

Update both the executable and the matching 1.2.2 `wallitor-core.dll`. Older cores do not support exception filtering.

## Library shortcuts

The main window starts at its minimum size of 800 × 600 logical pixels. Resize it larger or maximize it as needed. Wallpaper windows follow the selected displays.

Choose a built-in sample directly from an empty library. After importing a wallpaper, use the play button on its card to apply it without minimizing Wallitor. Click the cover to choose a display, override mute for this session or change whether the window minimizes after applying.

Press **Ctrl+F** to search and **Esc** to clear the query. Returning from Settings restores the search, sort order and scroll position. **Refresh** updates both the library and available displays.

Click the playback status to see the Windows display layout, the wallpaper on each screen and any pause reasons. Click a screen to select it. When a fullscreen or maximized window triggers a pause, the status shows its title and application when available. Battery power appears as a separate reason. Window details require the matching new `wallitor-core.dll` and stay in memory on this computer. Older builds of the DLL still report the pause reason.

Drop videos or trusted, self-contained HTML files into the library. A single file opens the editor. For multiple files, confirm the list and retry just the failed imports if needed. Star favorites on each card. Enter tags in the editor, pressing **Enter** after each tag. Search includes tags and works alongside type, favorite and tag filters.

Hover over a card or focus it with the keyboard to add or remove it from the selected display's queue. In **Queue**, pick multiple covers in playback order and add them together. **Select all** affects only the visible search results. Reorder entries with the drag handles or up and down arrows. During rotation, use **Next** directly above the library cards.

## Displays and rotation

Use the display selector above the library cards to choose where the next wallpaper will play. Selecting a display leaves the current layout alone until you apply a wallpaper or start a queue.

| Target | Playback |
| --- | --- |
| Display 1, Display 2, … | Apply or stop a wallpaper on one display. Other displays keep their own players. |
| Mirror displays | Fit the same wallpaper to each display separately. Only the primary video player can produce sound. Playback clocks run independently. |
| Span displays | Stretch one desktop surface across the bounding rectangle of all displays. Gaps between offset displays hide parts of the image. |

Switching between a spanned wallpaper and individual screens replaces the previous layout. Wallitor checks for changes to the display layout every ten seconds and when the main window regains focus. Queues use Windows device names, which can change when you move a monitor to another port.

Open **Queue** or use the menu on a card to add wallpapers. Each display and each group mode has its own ordered list. Add at least two items, set a 1–1440 minute interval, and choose **Start rotation**. **Next** skips ahead. **Pause rotation** keeps the current image. Enabled queues start again when Wallitor launches. A manual wallpaper choice or stop disables queues that control the same output. A missing or broken item is skipped. If all replacements fail, the player retains the current wallpaper.

## Performance

In **Settings → Performance**, enable **Pause for full-screen apps** for fullscreen video and borderless games. **Pause for maximized windows** covers ordinary maximized windows. For example, keep only the first option enabled to play the wallpaper while working in a maximized editor.

Both options are enabled on a fresh install. Upgrading a configuration with a single pause preference applies it to both options. Changes apply to the current wallpaper immediately. Playback resumes once all enabled reasons clear. Turning both options off stops window polling.

Wallitor checks each player's display about once a second. A maximized application on a different display does not trigger a pause. Fully transparent overlays with zero global alpha are ignored. A maximized or fullscreen app behind such an overlay still counts. A spanned wallpaper pauses when every display meets an enabled condition.

- **Pause on battery** is off by default. When enabled, battery power pauses playback and defers scheduled changes. Reconnecting power resumes playback once the other pause conditions clear. Unknown power status does not trigger a pause.
- **Frame rate limit** defaults to unrestricted. Choose 15, 24, 30 or 60 FPS to limit HTML animation frame callbacks and video presentation. Video stays at normal speed and still decodes in WebView2. Drawing video into a canvas can add overhead. HTML timers and CSS animations run at their own rates.

## HTML wallpapers

Open **Add wallpaper**, pick a sample, then choose **Add to library**. Each sample is copied into the library with its cover. You can also open the files in [examples](examples) directly in a browser.

| [卡冈图雅 · WebGL 2 with a Canvas fallback](examples/gargantua.html) | [海风渔村 · A harbor rendered in perspective](examples/fishing-village.html) |
| --- | --- |
| ![A glowing black hole](wallitor-gui/src/assets/examples/gargantua.jpg) | ![Fishing boats by a lighthouse](wallitor-gui/src/assets/examples/fishing-village.jpg) |
| [春溪垂钓 · A pixel art stream](examples/spring-creek.html) | [极光湖畔 · Northern lights](examples/aurora.html) |
| ![Fishing under cherry blossoms](wallitor-gui/src/assets/examples/spring-creek.jpg) | ![An aurora above a mountain lake](wallitor-gui/src/assets/examples/aurora.jpg) |
| [暮秋灯舟 · A dusk canal town](examples/autumn-canal.html) | |
| ![A lantern boat on an autumn canal](wallitor-gui/src/assets/examples/autumn-canal.jpg) | |

To import your own page, select **Choose HTML**. Only use trusted files. A wallpaper runs JavaScript inside a sandboxed frame and can still consume CPU and memory.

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

To package that build with a bilingual NSIS wizard, run `pnpm tauri bundle --bundles nsis --config src-tauri/installer.conf.json` from `wallitor-gui`. The installer includes the staged DLL and license files.

The [message catalogs](wallitor-gui/src/i18n) share keys and named placeholders. Native commands and the player send error codes to the main window for translation. The language setting uses `zh-CN` or `en`.

The title bar and favicon use [the SVG logo](wallitor-gui/src/assets/logo.svg). After editing the SVG, run `pnpm icons` from `wallitor-gui` to regenerate icons for the executable, main window and system tray. Interface controls use [Lucide](https://lucide.dev/). Include [its license](LICENSE-lucide.txt) with the portable files.

### Windows packages

Run **Actions → Build Windows packages → Run workflow** to build the x64 installer and portable ZIP, verify the bundled application, DLL and licenses, and generate `SHA256SUMS.txt`. Manual runs upload unsigned artifacts only, even when you select a tag.

To verify locally after creating the NSIS installer, run the following in PowerShell 7.2+ from `wallitor-gui`, with 7-Zip installed in Program Files. The script requires a new working directory and places the three files under `assets`.

```powershell
./scripts/package-windows.ps1 -WorkDirectory (Join-Path $env:TEMP ("Wallitor-" + [guid]::NewGuid()))
```

### 发布版本 / Publishing a release

只有向 GitHub 推送新的 `X.Y.Z` 标签（不带 `v`）才会触发正式发布。合并 PR、推送分支或手动打包都不会发布。标签必须与该提交中 `package.json`、`src-tauri/tauri.conf.json` 和 `src-tauri/Cargo.toml` 的应用版本一致。测试和校验通过后，工作流会把安装包、便携包和 `SHA256SUMS.txt` 上传到 GitHub Release。已有 Release 不会被覆盖。

Push a new `X.Y.Z` tag without a `v` prefix to publish the tagged commit. Branch pushes, PR merges and manual builds never publish. The tag must match the app version in the frontend, Tauri and Cargo manifests. After tests and package verification, the workflow publishes the installer, portable ZIP and `SHA256SUMS.txt` with generated release notes. Existing releases are left intact.

To release 1.2.2 from `main` after merging the workflow, for example, run these commands from the repository root.

```sh
git fetch origin main
git tag -a 1.2.2 origin/main -m "Wallitor 1.2.2"
git push origin refs/tags/1.2.2
```

## Checks

From `wallitor-gui` on Windows, run the following commands.

```powershell
pnpm lint
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The first three checks also run without Windows. The frontend tests use simulated Tauri events and media elements. Before releasing, verify on a Windows desktop that icons remain interactive, video and HTML wallpapers can replace one another, a broken file preserves playback, disabling automatic pause resumes playback, and stopping and deleting a wallpaper leaves the source file intact.

On a laptop, try a short sleep and a longer sleep with an external display disconnected and reconnected while asleep. Check the full desktop bounds after waking in independent, mirror and span modes. Switch the primary display during an unmuted mirror and verify that only the new primary plays audio. With two maximized apps on one display, ignore the first, verify that the other still pauses the wallpaper, then remove the exception.

## Contributing

Issues and pull requests are welcome. For playback reports, include your Windows and WebView2 versions, monitor layout, video format and steps to reproduce.

Wallitor uses [Tauri](https://github.com/tauri-apps/tauri), [Vite](https://github.com/vitejs/vite), [Vue](https://github.com/vuejs/core) and [Pinia](https://github.com/vuejs/pinia). See the [root MIT license](LICENSE) and the [AGPLv3 license shipped with wallitor-core](wallitor-core/LICENSE.txt).
