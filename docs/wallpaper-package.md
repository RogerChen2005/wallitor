# 壁纸包 / Wallpaper packages

Wallitor 支持把一张壁纸导出为 `.wallitor` 文件。视频和单文件 HTML 仍使用版本 1，含本地 CSS、JavaScript、图片或字体的 HTML 项目使用版本 2。建议用壁纸的 **导出壁纸包** 或[本地 CLI](agent.md)生成文件，避免漏掉资源。

## 导入与分享

- 导入会创建新的壁纸库 ID。名称、描述、标签、自选封面、个性化选项和已声明的 HTML 参数随包分享。收藏、逻辑文件夹、轮换队列、屏幕布局和本地自动截帧缓存留在本机。
- 目录项目会包含项目目录中所有符合条件的文件，包括没有被页面引用的资源。分享前请检查文件名、脚本、图片和文字中的敏感信息。
- 只导入可信来源的壁纸。校验和导入阶段不会运行脚本，预览或应用时 HTML 会执行 JavaScript。
- 从 1.4.0 起，包内源码保留[只读 API](html-api-cn.md) 声明，不包含本机授权记录。导入会按新壁纸处理，默认开启入口声明的可选数据。请在应用壁纸前到 **个性化 → 数据权限** 中逐项关闭不需要的数据或全部撤销。
- 从 1.3.4 起，导出时会从包内移除自绘拖尾、由壁纸避让和跨屏联动的授权，不改变本机设置。即使包中指定了这些选项，导入时也会重置为关闭。确认代码可信后，可在[个性化](personalization.md)中逐项开启。 从 1.4.1 起，独立的指针位置授权（`option.pointer`）也会在导入和导出时移除。
- 内置拖尾和 **压暗图标背景** 由播放器绘制，可随包保留。若接收方使用 1.3.4 之前的版本，请在导出前关闭压暗效果，旧版可能拒绝包含新字段的包。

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

Since 1.3.4, export and import clear permissions for custom trails, icon avoidance and display sync. In the package, `option.trail.kind` falls back from `custom` to `off`, `option.icon_mode` keeps only `dim`, and `option.sync_displays` is omitted. Export leaves local permissions intact. Import creates a new entry with these permissions off. In 1.4.1 and later, both directions also strip the independent pointer grant (`option.pointer`).

In 1.4.0+, packages retain [HTML API](html-api.md) declarations in the source. Local grants stay on the device. A newly imported copy enables the optional keys declared in its entry file. Before applying it, review **Personalize → Data permissions** and turn off individual items or revoke them all. Only preview or apply trusted HTML. See [local agents and HTML controls](agent.md) for command examples.
