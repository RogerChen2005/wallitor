# 壁纸包 / Wallpaper packages

Wallitor 1.3.0 支持把一张壁纸导出为 `.wallitor` 文件。视频和单文件 HTML 仍使用版本 1，含本地 CSS、JavaScript、图片或字体的 HTML 项目使用版本 2。建议用壁纸的 **导出壁纸包** 或[本地 CLI](agent.md)生成文件，避免漏掉资源。

## 导入与分享

- 导入会创建新的壁纸库 ID。名称、描述、标签、自选封面、个性化选项和已声明的 HTML 参数随包分享。收藏、逻辑文件夹、轮换队列、屏幕布局和本地自动截帧缓存留在本机。
- 目录项目会包含项目目录中所有符合条件的文件，包括没有被页面引用的资源。分享前请检查文件名、脚本、图片和文字中的敏感信息。
- 只导入可信来源的壁纸。校验和导入阶段不会运行脚本，预览或应用时 HTML 会执行 JavaScript。导入时，HTML 的自定义鼠标拖尾会重置为关闭。要向该壁纸提供鼠标位置，请在详情中自行开启。

## Package layout

Each package is a ZIP with a UTF-8 `manifest.json` (up to 256 KiB), one media entry point and an optional `preview.jpg`, `.jpeg`, `.png`, `.gif` or `.webp` cover (up to 20 MiB). Use regular files with UTF-8 names and forward slashes. Omit explicit directory entries. Links, encrypted files, duplicate names, ZIP64 and multi-disk archives are rejected.

| Format | Manifest `media` | Payload |
| --- | --- | --- |
| 1 | `wallpaper.<extension>` | One MP4, WebM, MKV, TS or FLV video up to 2 GiB, or a UTF-8 HTML or HTM file up to 20 MiB. |
| 2 | `project/index.html` | One HTML project with up to 256 files and 50 MiB in total, including the entry point. Each file can be up to 20 MiB. |

For example, a page linking to `css/main.css` and `js/scene.js` keeps both relative paths.

```text
manifest.json
preview.jpg
project/index.html
project/css/main.css
project/js/scene.js
project/images/moon.png
```

```json
{
  "version": 2,
  "name": "Moonlight",
  "description": "A night scene",
  "tags": ["Night"],
  "media": "project/index.html",
  "cover": "preview.jpg",
  "option": { "mute": true, "zoom": 1.1 }
}
```

Version 2 accepts up to eight directory levels below `project/`. Assets can use CSS, JS, MJS, PNG, JPG, JPEG, WebP, GIF, AVIF, SVG, WOFF, WOFF2, TTF and OTF. Text files must be UTF-8. Paths must stay inside the project. Hidden paths and `node_modules` are excluded. Review **all** included files before sharing, even unused assets.

From the application directory in PowerShell, use the built-in `validate` command to check a package offline without opening the GUI or rendering the wallpaper.

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
& $exe validate .\Moonlight.wallitor | ConvertFrom-Json
```

Import creates a fresh library entry and resets custom cursor access to off. Only preview or apply HTML from a trusted author. See [local agents and HTML controls](agent.md) for command examples.
