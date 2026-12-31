# 本地 Agent 与壁纸创作 / Local agents and wallpaper authoring

Wallitor 的图形界面和命令行共用 `wallitor-gui.exe`。无参数时打开主窗口，`--tray` 启动到托盘。要调用命令行，直接在程序名后加子命令。

将 [SKILL.md](../skills/wallitor/SKILL.md) 提供给本地 Agent，或让它直接阅读这个文件。安装版和便携版均将技能放在应用目录的 `skills/wallitor/SKILL.md`，同目录下的 [templates/wallpaper.html](../skills/wallitor/templates/wallpaper.html) 是可独立运行的示例。若把技能复制到其他位置，请保留模板目录，并告知 Agent 所用安装目录。

> 在我的项目里写一份蓝调月夜的单页 HTML 壁纸，支持调节月光颜色、波速和星光。使用 Wallitor CLI 校验并添加到壁纸库，告诉我 ID，保留当前桌面。

## 只读 HTML 壁纸 API / Read-only HTML API

[API 文档](html-api-cn.md)提供完整时钟示例、数据键表和状态说明。[接口清单](../skills/wallitor/schema.json)列出键名、类型和采样间隔。`clock`、`params`、`playback`、`playback.reason`、`playback.fps` 和 1.4.1 新增的 `playback.viewport` 无需声明。只把实际需要的可选键写进入口 HTML 的 `wallitor-api`。例如，跟随系统主题只需声明一项。

```html
<script type="application/json" id="wallitor-api">
  {"apiVersion":1,"uses":["system.theme"]}
</script>
```

- 先检查 `window.wallitor?.apiVersion === 1`。`get` 同步读取快照，首次读取可能返回 `pending` 并触发一次刷新。要持续更新请用 `subscribe`，只在 `ready` 时使用数据。最后一个订阅者退订后停止该项的定期采样。
- `preview.py` 使用 Rust 生成的固定样本，可能含未声明的键。应用内动态预览按声明提供模拟数据。只有实际桌面播放能验证真实采样与授权。
- 导入前向用户说明每项数据的用途。新导入的 HTML 壁纸默认开启入口声明的可选项，`.wallitor` 包遵循相同规则。用户可在 **个性化 → 数据权限** 中逐项关闭或全部撤销。CLI `update` 清除旧授权，需由用户核对代码后重新开启。请勿修改本地权限记录。

See the [v1 API guide](html-api.md), [channel list](../skills/wallitor/schema.json) and [TypeScript declarations](../skills/wallitor/wallitor.d.ts). Use `get` for a snapshot, which may initially be `pending`. Use `subscribe` for updates and unsubscribe when the effect ends. Rust samples optional keys only on demand. Agent and in-app previews use simulated values.

Explain each optional key before importing. New HTML imports, including packages, enable declared keys by default. Users can turn them off under **Personalize → Data permissions**. CLI `update` clears grants. Leave re-enabling to the user after code review.

## 在 PowerShell 中查看命令

1.3.1 中，`list` 与图形界面共用扫描结果的校验规则。若 `unreadable` 大于零，请先检查原来的目录结构和文件。没有可用显示器时，`displays` 和 `apply` 会报错。恢复连接后重新查询目标，不要缓存上次的屏幕 ID 列表。导入或更新返回 ID 和 `warning` 时，文件已经写入，应先刷新确认，避免重复导入。

在应用目录打开 PowerShell。若 Wallitor 已运行，请使用该实例所在目录的 `wallitor-gui.exe`。通过管道读取结果，让 PowerShell 等待命令结束。`Start-Process -Wait` 可能会一直等到托盘子进程退出。

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
$info = & $exe --help | ConvertFrom-Json
$info.version
$info.usage
(& $exe import --help | ConvertFrom-Json).usage
```

用 `--help` 查看当前版本支持的命令，用 `<命令> --help` 查看参数。例如 `import --help` 和 `help import` 都会返回导入用法。查看帮助、查询版本（`--version`）和 `validate` 均可离线运行，不启动图形界面。其他命令通过当前 Windows 用户的本地命名管道联系应用。若程序尚未运行，会自动用同一个 EXE 加 `--tray` 启动，并沿用启动恢复、轮换和更新设置。

每条命令向标准输出写入一个 UTF-8 编码的 JSON 对象。成功时退出码为零且 `ok` 为 `true`。失败时退出码非零，`ok` 为 `false`，请查看 `error`。若终端中的中文显示异常，可先执行 `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)`。

## 导入前预览与热重载 / Preview before import

从 1.3.3 开始，安装版和便携版都带有可选的 [preview.py](../skills/wallitor/scripts/preview.py)。它只执行离线 `validate`，在独立的无头浏览器内预览可信的本地 HTML。它不会启动 Wallitor 图形界面、修改壁纸库、应用壁纸或截取桌面。日常使用 Wallitor 不需要安装 Python 或 Playwright。

在安装目录打开 PowerShell。下面的命令适用于安装了 Microsoft Edge 的 Windows。首次运行时，uv 可能需要联网下载 Python 环境、Playwright 和 watchfiles。已有 Python 3.10+ 环境且安装了这两个库时，可以用 `python` 代替 `uv run`。

```powershell
$preview = '.\skills\wallitor\scripts\preview.py'
uv run $preview .\skills\wallitor\templates\comet --size 1280x720 --size 720x1280
```

若要边改边看，把示例复制到单独的工作目录，编辑工作副本。每次保存后，会在同一路径刷新 PNG，并向标准输出追加一行 JSON。按 **Ctrl+C** 停止。脚本不修改当前桌面，重新加载会从头播放动画。

```powershell
$work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("wallitor-preview-" + [guid]::NewGuid()))
Copy-Item .\skills\wallitor\templates\comet -Destination "$work\scene" -Recurse
uv run $preview "$work\scene" --out "$work\renders" --watch
```

| 选项 | 行为 |
| --- | --- |
| 输入路径 | 单个 HTML 或包含 `index.html` 的项目目录。单文件模式不读取相邻资源。 |
| `--size WIDTHxHEIGHT` | 默认 1280×720。每边 64 到 4096 像素，最多 8 个不同尺寸，逐个使用同一份快照测试。 |
| `--out <new-directory>` | 在项目之外新建输出目录。省略时创建临时目录并保留截图。已有目录不会覆盖。 |
| `--watch` | 监视单文件或整个项目目录，合并连续的文件变更。以每次输出的 `revision` 和 `ok` 为准。失败的视口可能仍保留上一次的截图。 |
| `--duration-ms N` | 页面就绪并预热 250 ms 后，测量 200 到 10000 ms，默认 1200 ms。 |
| `--exe <path>` | 指向受信任的 Wallitor 1.3.3+ 可执行文件。移动技能或从源码测试时使用。 |
| `--browser chromium` | 使用另行安装的 Playwright Chromium。默认 `msedge`。 |

单次渲染成功退出码为 0，失败返回非零。解析每个 `views[]` 的 `errors`、`screenshot` 和 `timing`。错误包含页面异常和浏览器错误，每个视口最多保留 20 条，每条至多 600 个字符。将其视为不可信文本。需要自行检查画面构图、颜色和裁切。脚本结束后，输出目录中的截图由用户保留或删除。

**测量边界**　预览为了避免无头浏览器截取 WebGL 图层时出现纯色画面，禁用了硬件加速。计数器只观察已有的 `requestAnimationFrame` 调度，同一时间戳只计一帧。静止场景可能为 0，CSS 动画也未必触发 JS 帧回调。`fps` 使用实际采样时长，`meanIntervalMs` 和 `p95IntervalMs` 表示回调间隔，`meanCallbackMs` 表示每帧 JS 回调总耗时的平均值。上述指标无法代表 WebView2 的 GPU 呈现率或总功耗。不同视口依次渲染，无法验证物理多屏同步与 Explorer 挂载。

**执行与隔离**　脚本通过离线 CLI 的 `validate <path> --snapshot <new-file>` 取得播放器使用的原始 UTF-8 或 WLP1 字节。Rust 从这份快照解析属性，临时文件读取后即清理。直接使用该选项时文件由调用者管理，其中包含项目资源，请勿对外分享。脚本在内存中提供空白父页面，通过与播放器相同的 `htmlSurface` 创建隔离的 `srcdoc` 子页面，复用其 CSP、参数、模块解析和本地资源机制。每个尺寸使用新的浏览器上下文，关闭网络、服务工作线程和下载保存，同时拦截外部请求。脚本不会暴露文件 URL、Tauri IPC 或桌面输入。HTML 仍能执行 JavaScript、占用资源，自动化调用方应设置进程超时，且只预览可信项目。

For a one-shot check run `uv run skills/wallitor/scripts/preview.py <file-or-directory>` in the installation directory. Use `--size 1280x720 --size 720x1280` for sequential landscape and portrait checks, or `--watch` for save-triggered reloads and one JSON line per revision. Inspect each view’s PNG and errors. The optional script requires Python 3.10+, Playwright, watchfiles and Edge. Dependency setup may use the network. The renderer uses detached, offline contexts with software rendering. Frame statistics measure animation callbacks only. This does not test desktop attachment. Only preview trusted content.

From a source checkout, run the normal frontend and Rust builds first. Pass `--exe .\wallitor-gui\src-tauri\target\debug\wallitor-gui.exe` to use the local CLI and `wallitor-gui/dist-preview/preview.js`. Run the opt-in integration smoke test with `uv run wallitor-gui/tests/agent_preview.py .\wallitor-gui\src-tauri\target\debug\wallitor-gui.exe` from the repository root.

## 首次导入

继续使用上面的 PowerShell 会话。以下示例在临时目录保留一份可编辑源文件，并将副本导入壁纸库。导入不会修改源文件或主动更换桌面。

```powershell
$work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("wallitor-" + [guid]::NewGuid()))
$page = Join-Path $work.FullName "Blue Hour.html"
Copy-Item .\skills\wallitor\templates\wallpaper.html -Destination $page
$check = & $exe validate $page | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$check.ok) { throw $check.error }
$wallpaper = & $exe import $page --name "Blue Hour" --tag "Night" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$wallpaper.ok) { throw $wallpaper.error }
$wallpaper
& $exe list | ConvertFrom-Json
```

如果 Agent 沙盒限制了管道访问，仍可先在沙盒内完成创作和 `validate`。入库时请通过 Agent 的授权机制允许本次 CLI 操作，或在当前用户的 PowerShell 中运行相同命令。无需管理员权限。修改或应用前，请先保存正在编辑的参数并关闭模态对话框。

修改源文件后，用 `update` 更新原条目。它保留 ID、名称、收藏、标签、逻辑文件夹、自定义封面和仍符合新声明的参数。更换视频会清除旧视频的自动封面。若要切换播放内容，再显式调用 `apply`。目标 ID 直接取自 `displays` 的 `targets`，省略 `--display` 会沿用当前选中目标。应用壁纸会停止冲突的轮换队列。

从 1.3.4 开始，成功替换 HTML 文件或项目会关闭自绘拖尾、由壁纸避让和跨屏联动，并通知旧播放器停止向页面提供这些数据。从 1.4.1 起也会重置独立的指针位置授权。用户可在审阅新代码后自行重新开启。若 `warning` 提示旧播放器已停止，需重新应用才能继续播放。若无法确认撤权，请退出 Wallitor 停止共享。两种情况下都已写入新内容，无需重复更新。

**视频**会分段读取文件。在任一显示器上仍然播放或暂停时，`update` 会拒绝替换它。请先在对应显示器上停止播放或切换到其他壁纸。启动恢复、切换或轮换进行中如提示忙碌，等操作结束后再试。单文件或目录 HTML 会在载入时保留内存副本，更新后会在下次应用时显示新内容。

```powershell
$updated = & $exe update $wallpaper.id $page | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$updated.ok) { throw $updated.error }
$updated
$screens = & $exe displays | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$screens.ok) { throw $screens.error }
$screens.targets
# 确定要更换当前选中屏幕的壁纸时，取消下一行的注释
# & $exe apply $wallpaper.id --display $screens.selected | ConvertFrom-Json
```

## HTML 目录项目 / Local CSS and JavaScript

需要将样式和脚本拆成独立文件时，复制整个 [comet 示例目录](../skills/wallitor/templates/comet/)，将**目录路径**交给 CLI。只传 `index.html` 会按单文件壁纸导入，不会带上相邻文件。壁纸库保存一份独立副本，编辑完成后需再次 `update`。

```powershell
$project = Join-Path $work.FullName "Comet"
Copy-Item -LiteralPath .\skills\wallitor\templates\comet -Destination $project -Recurse
$check = & $exe validate $project | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$check.ok) { throw $check.error }
$check.files
$check.bytes
$comet = & $exe import $project --name "Comet" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$comet.ok) { throw $comet.error }
# 编辑本地源文件后更新同一条目
& $exe update $comet.id $project | ConvertFrom-Json
```

Use a dedicated project directory with `index.html` at its root. Pass that directory to `validate`, `import` and `update`. Reference files relative to the page or stylesheet. Keep parameter declarations in `index.html`. For example, load `./style.css` and `./comet.js` with ordinary HTML tags.

```html
<link rel="stylesheet" href="./style.css">
<script defer src="./comet.js"></script>
```

- 根入口文件必须为 `index.html`，文本资源使用 UTF-8。目录支持 `css`、`js`、`mjs`、`png`、`jpg`、`jpeg`、`webp`、`gif`、`avif`、`svg`、`woff`、`woff2`、`ttf` 和 `otf`。其他普通文件、隐藏项及 `node_modules` 会跳过。所有受支持的资源都会复制，包括未被引用的文件，请单独准备发布目录。
- 路径使用相对引用，避免符号链接、目录联接、硬链接、Windows 保留名称，以及文件名中的 `%`、`#`、`?`。脚本不能依赖网络、`fetch`、XHR 或外部 JSON。可将静态数据写入本地 JS 模块或入口内的 JSON 声明。
- The entry and assets share a 50 MiB budget across at most 256 files, with 20 MiB per file, eight nested directories and 4,096 scanned entries. Offline validation reports `project: true`, `files` and `bytes` for a directory. It checks paths, file types, size and text encoding. Test the rendered page to catch broken references or script errors.

## CLI reference

Run `wallitor-gui.exe <command> [arguments]` from the installation you use. Without arguments the same executable opens the main window. `--tray` starts the app in the tray. The bundled [skill](../skills/wallitor/SKILL.md) and [template](../skills/wallitor/templates/wallpaper.html) live under `skills/wallitor` relative to the executable.

Start with `--help` to discover commands in the installed version. Read `usage` from `<command> --help` for the exact options. Help, `--version` and `validate` work offline without opening the GUI. Other commands connect to the user's running copy or start the same executable with `--tray`. Normal startup preferences still apply. Only `apply` explicitly changes the playback target.

Each command emits one UTF-8 JSON object on stdout. The final `--json` flag is optional. In PowerShell, use a pipeline such as `& $exe list | ConvertFrom-Json` to wait for the command and capture its output. `Start-Process -Wait` can wait for the tray process too. Agents can invoke the executable directly and capture stdout as shown in the [Python example](../skills/wallitor/SKILL.md#run-a-command).

A zero exit code and `ok: true` indicate success. Failures return a nonzero code, `ok: false` and `error`. Keep IDs as opaque strings. A receipt with an ID and a refresh warning means the library write succeeded. Check the library before retrying a timed-out import.

| Command | Result and scope |
| --- | --- |
| `--help` | `version` and `usage` listing the available commands |
| `--version` | Installed version |
| `<command> --help` or `help <command>` | Command-specific usage and options, e.g. `import --help` |
| `validate <path>` | Offline content checks and parsed properties for a file or project directory. No JavaScript execution or codec test |
| `validate <path> --snapshot <new-file>` | Offline HTML validation plus a new snapshot containing the raw single page or the project’s WLP1 bytes. No execution or overwriting. Intended for the preview tool. |
| `list` | Library `items` with IDs, names, types, folders, tags and favorite flags, plus an unreadable count |
| `displays` | Native display geometry, available `targets` and the selected ID |
| `import <path>` | New library ID. For video, single HTML or an HTML directory add `--name`, `--description`, `--cover` and repeatable `--tag` as needed |
| `update <id> <path>` | Replaces video with video or HTML with HTML, including switching between one file and a project directory. Keeps the ID and compatible parameters. Resets HTML access to cursor, icon and display data in 1.3.4+ and optional API grants in 1.4.0+. |
| `apply <id> [--display <target-id>]` | Returns the library ID and target after the player acknowledges playback. Stops conflicting rotations |
| `export <id> <new-file.wallitor>` | Writes a new shareable package to a previously unused path |

Stop the video on every display before updating. Paused video players can still need the old file. If a switch, startup recovery or rotation is busy, retry once it finishes. A loaded HTML wallpaper and its assets stay in memory until the next application.

## HTML 参数 / HTML controls

新导入的 HTML 壁纸默认开启指针位置、图标避让和跨屏联动，用户可在 **个性化 → 壁纸属性** 中关闭。`wallitor-properties` 只能声明壁纸参数。请让页面在未授权或没有事件时也能正常绘制。

- 从 1.4.1 起，订阅 [`playback.viewport`](html-api-cn.md#只绘制可见区域) 获取播放器物理像素宽高和缩放后的可见区域。按输出尺寸分配画布，不要再乘设备像素比或壁纸缩放倍数。
- 视差等交互建议订阅 `cursor`，由用户在 **个性化 → 壁纸属性 → 指针位置** 中控制。无需打开拖尾。自绘拖尾使用 `wallitor:cursor`。由壁纸避让和跨屏联动使用 `wallitor:layout`，收到 `null` 时清除旧数据。图标区域已换算为本地坐标，跨屏场景才需要按 `viewport` 投影。见[事件与代码示例](personalization.md#html-runtime-api)。
- `preview.py` 不提供真实桌面数据，多个 `--size` 只测试各自的构图。可用应用内的动态预览测试模拟图标。验证跨屏效果时，由用户开启 **跨屏联动** 并通过 **多屏同图** 应用到实际屏幕。

单文件 HTML 或 HTM 使用 UTF-8 编码，最大 20 MiB。选择单文件时，将 CSS 和脚本内联，嵌入图片、字体等资源。目录项目可引用本地资源。两种页面都在沙盒中执行，无法依赖外部请求或应用接口。仅导入可信内容。

Use one optional, inert JSON block of up to 64 KiB. Supply at most 64 keys matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$` and avoid `constructor` and `prototype`. Labels are plain text up to 100 characters. Set a default of the correct type on each control.

```html
<script type="application/json" id="wallitor-properties">
{
  "pace": { "type": "range", "label": "波速 / Speed", "min": 0, "max": 2, "step": 0.1, "default": 0.7 },
  "light": { "type": "color", "label": "月光 / Light", "default": "#ffd3a4" },
  "stars": { "type": "toggle", "label": "星光 / Stars", "default": true },
  "sky": { "type": "select", "label": "天空 / Sky", "options": ["Day", "Night"], "default": "Night" }
}
</script>
<script>
  const props = JSON.parse(document.getElementById('wallitor-properties').textContent)
  const defaults = Object.fromEntries(Object.entries(props).map(([key, p]) => [key, p.default]))
  let settings = defaults
  window.addEventListener('wallitor:params', event => {
    settings = { ...defaults, ...event.detail }
  })
</script>
```

Range controls default to a minimum of 0, maximum of 100 and step of 1. Colors use six-digit hexadecimal RGB. Select controls support up to 64 distinct nonempty strings of up to 256 UTF-16 code units. Use `requestAnimationFrame` and elapsed time. Wallitor can limit frame rate and pause animation callbacks. Suspend independent timers on `wallitor:pause`, restart on `wallitor:resume`, and reset the previous frame timestamp.

## 分享与导出 / Sharing

```powershell
$bundle = Join-Path $work.FullName "Blue Hour.wallitor"
$saved = & $exe export $wallpaper.id $bundle | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$saved.ok) { throw $saved.error }
& $exe validate $bundle | ConvertFrom-Json
```

`.wallitor` 打包一份媒体或整个 HTML 项目、可选自定义封面、名称、描述、标签和个性化选项。包不含本机授权记录。导入会创建新 ID，默认开启 HTML 入口声明的 v1 可选数据。指针位置、图标避让和跨屏联动按新导入规则处理。自绘拖尾需手动开启。自动生成的视频封面、个人收藏、文件夹、队列、屏幕布局和本地路径不写入包。视频上限为 2 GiB，单文件 HTML 和封面各 20 MiB。发布前请检查媒体、目录资源、封面和文字本身是否含敏感信息。

The [package format](wallpaper-package.md) uses version 1 for single HTML files and videos, version 2 for directories with `project/index.html` and relative assets. The importer checks media and options before publishing a new library entry. The supported video extensions are MP4, WebM, MKV, TS and FLV. Playback depends on local codec support. Import only trusted HTML because it runs JavaScript when displayed.
