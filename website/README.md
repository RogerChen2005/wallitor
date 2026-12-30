# Wallitor Docs

Wallitor 的中英文静态文档站。中文首页位于 `index.html`，英文首页位于 `en/index.html`。其他页面用固定的 `docs/<zh|en>/<slug>.html` 地址。网站和桌面客户端单独构建，安装程序不会包含 `website/`。

[查看网站与创意工坊规划](PLAN.md)

## 在本地运行

需要完整的 Wallitor 仓库、Node.js 24 或更高版本，以及 pnpm 11.25。进入仓库的 `website/` 目录后运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

在浏览器打开 [localhost:4173](http://localhost:4173)。生成静态站并运行结构检查时使用 `pnpm test`，只构建时使用 `pnpm build`。将 `dist/` 里的全部文件按原目录分发，可以放到静态服务器的根目录或子目录，也可以解压后直接打开 `index.html`。GitHub 发布页和问题反馈链接需要联网。

可选的浏览器回归测试需要 uv 和 Microsoft Edge，首次安装 Playwright 依赖可能需要联网。先构建，再运行以下命令。测试使用一次性的离线浏览器配置。

```powershell
uv run tests/browser.py
```

## 维护内容

| 修改目标 | 文件 |
| --- | --- |
| 导航、排序、双语标题和示例清单 | [lib/catalog.js](lib/catalog.js) |
| 用户和创作者指南 | [中文](content/zh) 与 [英文](content/en) 同名 Markdown |
| 只读 API 参考 | 仓库中的 [中文版](../docs/html-api-cn.md) 和 [英文版](../docs/html-api.md) |
| 类型声明和时钟模板 | [wallitor.d.ts](../skills/wallitor/wallitor.d.ts) 和 [clock.html](../skills/wallitor/templates/clock.html) |
| 版式、样式与交互 | [src/site.njk](src/site.njk)、[src/_includes](src/_includes) 和 [src/assets](src/assets) |

新增指南时，在两个语言目录各添加一篇同名文件，并在 `pages` 和 `groups` 中注册。第一行用一级标题，首段概述用途，二、三级标题生成章节目录。跨页链接写同目录的 Markdown 相对路径，例如 `[API](api.md)`。构建时 Eleventy 生成 HTML、语言对应链接和分语言的搜索索引。MiniSearch 在浏览器本地搜索，按 **Ctrl+K** 或 **⌘K** 打开。

## 预览与下载

只在示例清单中登记仓库里已审阅的内置壁纸。构建器按清单复制 [示例源码](../examples) 和 [封面](../wallitor-gui/src/assets/examples)，单独生成受限的预览页面。网站复用桌面端的 [播放器脚本](../wallitor-gui/video/frame.js) 和 [模拟快照](../wallitor-gui/video/demoSnapshots.json)，不会连接本机应用、读取桌面图标或采集音频。预览的 iframe 仅允许脚本，使用独立来源和限制网络连接的内容安全策略。

通过 HTTP 访问时直接下载静态源文件。从本地打开时，浏览器可能忽略跨文件的下载属性，因此站点从本地源码副本生成 Blob 下载。测试覆盖两份内容的一致性。不要将外部投稿接入此构建流程。未来的工坊需要独立的上传、隔离渲染和审核流程。
