# 本地 Agent 与壁纸创作 / Local agents and wallpaper authoring

Wallitor 1.3 的命令行工具与 GUI 放在同一目录。将 [SKILL.md](../skills/wallitor/SKILL.md) 提供给本地 Agent，或让它直接阅读这个文件。安装版和便携版中的路径相对于应用目录为 `skills/wallitor/SKILL.md`，同目录下的 [templates/wallpaper.html](../skills/wallitor/templates/wallpaper.html) 是可独立运行的示例。若把技能复制到其他位置，请保留模板目录，并告知 Agent 所用安装目录。

> 在我的项目里写一份蓝调月夜的单页 HTML 壁纸，支持调节月光颜色、波速和星光。使用 Wallitor CLI 校验并添加到壁纸库，告诉我 ID，保留当前桌面。

## 首次导入

在应用目录打开 PowerShell。以下示例在临时目录保留一份可编辑源文件，并将副本导入壁纸库。CLI 不会修改源文件。

```powershell
$cli = (Resolve-Path .\wallitor-cli.exe).Path
$work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("wallitor-" + [guid]::NewGuid()))
$page = Join-Path $work.FullName "Blue Hour.html"
Copy-Item .\skills\wallitor\templates\wallpaper.html -Destination $page
$check = & $cli validate $page | ConvertFrom-Json
if (!$check.ok) { throw $check.error }
$wallpaper = & $cli import $page --name "Blue Hour" --tag "Night" | ConvertFrom-Json
if (!$wallpaper.ok) { throw $wallpaper.error }
$wallpaper
& $cli list
```

`validate` 可离线运行。其余操作通过当前 Windows 用户的本地命名管道联系应用。如果尚未运行，CLI 会尝试从同目录启动 Wallitor 到托盘。程序启动时会遵循用户已有的启动恢复、轮换和更新设置。若已运行其他安装目录的 Wallitor，请使用该目录内的 CLI。

如果 Agent 沙盒限制了管道访问，仍可先在沙盒内完成创作和 `validate`。入库时请通过 Agent 的授权机制允许本次 CLI 操作，或在当前用户的 PowerShell 中运行相同命令。无需管理员权限。修改或应用前，请先保存正在编辑的参数并关闭模态对话框。

修改源文件后，用 `update` 更新原条目。它保留 ID、名称、收藏、标签、逻辑文件夹、自定义封面和仍符合新声明的参数。更换视频会清除旧视频的自动封面。若要切换播放内容，再显式调用 `apply`。目标 ID 直接取自 `displays` 的 `targets`，省略 `--display` 会沿用当前选中目标。应用壁纸会停止冲突的轮换队列。

**视频**会分段读取文件。在任一显示器上仍然播放或暂停时，`update` 会拒绝替换它。请先在对应显示器上停止播放或切换到其他壁纸。启动恢复、切换或轮换进行中如提示忙碌，等操作结束后再试。单文件或目录 HTML 会在载入时保留内存副本，更新后会在下次应用时显示新内容。

```powershell
& $cli update $wallpaper.id $page
$screens = & $cli displays | ConvertFrom-Json
$screens.targets
# 确定要更换桌面时才执行下一行
& $cli apply $wallpaper.id --display $screens.selected
```

## HTML 目录项目 / Local CSS and JavaScript

需要将样式和脚本拆成独立文件时，复制整个 [comet 示例目录](../skills/wallitor/templates/comet/)，将**目录路径**交给 CLI。只传 `index.html` 会按单文件壁纸导入，不会带上相邻文件。壁纸库保存一份独立副本，编辑完成后需再次 `update`。

```powershell
$project = Join-Path $work.FullName "Comet"
Copy-Item -LiteralPath .\skills\wallitor\templates\comet -Destination $project -Recurse
$check = & $cli validate $project | ConvertFrom-Json
if (!$check.ok) { throw $check.error }
$check.files
$check.bytes
$comet = & $cli import $project --name "Comet" | ConvertFrom-Json
if (!$comet.ok) { throw $comet.error }
# 编辑本地源文件后更新同一条目
& $cli update $comet.id $project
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

The CLI runs on Windows and ships beside the GUI. The bundled [skill](../skills/wallitor/SKILL.md) and [template](../skills/wallitor/templates/wallpaper.html) live under `skills/wallitor` relative to the executable. Validation operates offline. Other commands contact the user's local Wallitor process and can start it in the tray. Normal startup preferences still apply. Only `apply` explicitly changes the playback target.

Each command emits one JSON object. The final `--json` flag is optional. A zero exit code and `ok: true` indicate success. Failures return a nonzero code and `error`. Keep IDs as opaque strings. A receipt with an ID and a refresh warning means the library write succeeded. Check the library before retrying a timed-out import.

| Command | Result and scope |
| --- | --- |
| `--help` | Version and available commands |
| `validate <path>` | Offline content checks and parsed properties for a file or project directory. No JavaScript execution or codec test |
| `list` | Library `items` with IDs, names, types, folders, tags and favorite flags, plus an unreadable count |
| `displays` | Native display geometry, available `targets` and the selected ID |
| `import <path>` | New library ID. For video, single HTML or an HTML directory add `--name`, `--description`, `--cover` and repeatable `--tag` as needed |
| `update <id> <path>` | Replaces video with video or HTML with HTML, including switching between one file and a project directory. Keeps the existing ID and compatible parameters |
| `apply <id> [--display <target-id>]` | Returns the library ID and target after the player acknowledges playback. Stops conflicting rotations |
| `export <id> <new-file.wallitor>` | Writes a new shareable package to a previously unused path |

Stop the video on every display before updating. Paused video players can still need the old file. If a switch, startup recovery or rotation is busy, retry once it finishes. A loaded HTML wallpaper and its assets stay in memory until the next application.

## HTML 参数 / HTML controls

自定义鼠标拖尾的开关、事件和示例见[个性化指南](personalization.md)。仅在用户主动开启自定义拖尾时，页面才会收到鼠标坐标。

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
& $cli export $wallpaper.id $bundle
& $cli validate $bundle
```

`.wallitor` 打包一份媒体或整个 HTML 项目、可选自定义封面、名称、描述、标签和个性化选项。导入会创建新 ID，HTML 自定义鼠标拖尾需由用户重新开启。自动生成的视频封面、个人收藏、文件夹、队列、屏幕布局和本地路径不写入包。视频上限为 2 GiB，单文件 HTML 和封面各 20 MiB。发布前请检查媒体、目录资源、封面和文字本身是否含敏感信息。

The [package format](wallpaper-package.md) uses version 1 for single HTML files and videos, version 2 for directories with `project/index.html` and relative assets. The importer checks media and options before publishing a new library entry. The supported video extensions are MP4, WebM, MKV, TS and FLV. Playback depends on local codec support. Import only trusted HTML because it runs JavaScript when displayed.
