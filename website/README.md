# Wallitor Docs

Wallitor 产品首页和文档使用 Astro 与 Starlight，默认发布到[中文首页](https://wallitor.cast1e.top/)、[英文首页](https://wallitor.cast1e.top/en/)、[中文文档](https://wallitor.cast1e.top/docs/)和[英文文档](https://wallitor.cast1e.top/en/docs/)。旧的 `docs/<zh|en>/<slug>.html` 地址可跳转，并保留查询参数和章节锚点。

[创意工坊](../workshop/README.md) 使用独立的 Vue 应用和 Rust 服务，挂载在 `/workshop/`。Astro 仅生成导航链接，不构建工坊或请求工坊 API。

[查看网站与创意工坊规划](PLAN.md)

## 构建和部署

- 由 Astro 7 生成静态 HTML。Starlight 通过 [docs 内容集合](src/content.config.js) 读取已有指南和 API 参考，提供双语路由、目录和上下篇导航。`lib/documents.js` 为文档与搜索生成一致的数据，`lib/markdown.js` 使用 markdown-it 与 highlight.js 保留原有章节锚点和语法高亮。
- Vue 只在构建时把 Lucide 组件渲染成 SVG。浏览器运行原生 JavaScript，使用 MiniSearch 检索当前语言的本地索引。服务器无需运行 Node.js、Rust 或数据库。
- [构建配置](astro.config.mjs) 从同一仓库读取客户端版本、示例、封面、播放器脚本、模拟数据、模板和类型声明。`.generated/` 是构建中间目录。[离线打包](lib/portable.js) 用 parse5 将站内路径改为相对链接，并通过 Rolldown 合并浏览器模块以支持本地文件。构建需要完整仓库，部署只需要 `dist/`。
- 发布时从干净的输出目录构建，避免把旧的下载文件一并上传。先校验压缩包，再切换站点目录。部署后检查首页、搜索、双语跳转和实际下载内容，尤其注意代理对 HTML 响应的改写。

## 在本地运行

需要完整的 Wallitor 仓库、Node.js 24 或更高版本，以及 pnpm 11.25。进入仓库的 `website/` 目录后运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

打开 [localhost:4173](http://localhost:4173/)。`pnpm test` 构建并运行结构测试，`pnpm build` 只构建。构建完成后可用 `pnpm preview` 或直接打开 `dist/index.html`，文档和搜索支持离线使用。工坊、GitHub 发布页和问题反馈链接需要联网。

如需复现原测试站的子目录构建，在 PowerShell 中先设置 `$env:WALLITOR_PUBLIC_URL = 'https://app.cast1e.top/wallitor/'`，再运行 `pnpm test`。该变量同时控制 Astro 的站点地址、挂载路径与双语 canonical 地址测试。清除变量后重新构建即可恢复独立域名。

可选的浏览器回归测试需要 uv 和 Microsoft Edge，首次安装 Playwright 依赖可能需要联网。先构建，再运行以下命令。测试使用一次性的离线浏览器配置。

```powershell
uv run tests/browser.py
```

如果要验证子目录部署，在同一份构建产物上传后运行 `uv run tests/browser.py --base-url https://example.com/wallitor/`。测试使用独立的 Edge 配置，检查双语导航、站内搜索、页面宽度、动态预览和下载文件。下载内容会逐字节比对本地 `dist/downloads/`。

## 维护内容

| 修改目标 | 文件 |
| --- | --- |
| 导航、排序、双语标题和示例清单 | [lib/catalog.js](lib/catalog.js) |
| 用户和创作者指南 | [中文](content/zh) 与 [英文](content/en) 同名 Markdown |
| 只读 API 参考 | 仓库中的 [中文版](../docs/html-api-cn.md) 和 [英文版](../docs/html-api.md) |
| 接口速查和下载 | [schema.json](../skills/wallitor/schema.json)、[wallitor.d.ts](../skills/wallitor/wallitor.d.ts) 和 [clock.html](../skills/wallitor/templates/clock.html) |
| 网站首页与导航 | [Home.astro](src/components/Home.astro)、[Sidebar.astro](src/components/Sidebar.astro) 和 [Header.astro](src/components/Header.astro) |
| 示例、样式与交互 | [Examples.astro](src/components/Examples.astro)、[src/styles](src/styles) 和 [src/assets](src/assets) |

新增指南时，在两个语言目录各添加一篇同名文件，并在 `pages` 和 `groups` 中注册。第一行用一级标题，首段概述用途，二、三级标题生成章节目录。跨页链接写同目录的 Markdown 相对路径，例如 `[API](api.md)`。构建时 Astro 生成 HTML、语言对应链接和分语言的搜索索引。MiniSearch 在浏览器本地搜索，按 **Ctrl+K** 或 **⌘K** 打开。

接口键名、类型和采样周期由 [Rust 注册表](../wallitor-gui/src-tauri/src/wallpaper_api/catalog.rs) 定义。修改接口后，在 `wallitor-gui/` 运行 `pnpm api:generate`，再更新中英文 API 参考。网站监听 `schema.json` 的变化，用它生成类型速查表和沙盒预览脚本的 `data-channels`。结构测试会对照清单核对双语正文表格、速查表、预览数据和采样周期。

## 预览与下载

「海风渔村」只在预览框内接收归一化指针坐标，移出后回到自动运镜。「潮汐时钟」在预览中使用模拟频谱展示玻璃背景的律动。两者都在暂停、关闭或取消订阅后停止发送数据。桌面端仍由 Wallitor 按实际授权提供数据。

只在示例清单中登记仓库里已审阅的壁纸。文档站提供示例源码，客户端引导用户前往创意工坊下载作品。构建器按清单复制 [示例源码](../examples) 和 [封面](../wallitor-gui/src/assets/examples)，单独生成受限的预览页面。网站复用桌面端的 [播放器脚本](../wallitor-gui/video/frame.js) 和 [模拟快照](../wallitor-gui/video/demoSnapshots.json)，不会连接本机应用、读取桌面图标或采集音频。预览的 iframe 仅允许脚本，使用独立来源和限制网络连接的内容安全策略。

下载与预览共用构建时写入 `assets/sources.js` 的源码字符串。预览在沙盒 iframe 的 `srcdoc` 中先加载限制网络的策略和播放器脚本，再加载示例。下载时从原始字符串创建 Blob 并保留原文件名。直接链接指向 `downloads/*.txt`，避免代理把 HTML 当成网页追加脚本，或服务器把 TypeScript 声明当成视频。结构测试核对原文件、文本副本和源码字符串，浏览器测试再检查实际下载的字节。不要将外部投稿接入此构建流程。未来的工坊需要独立的上传、隔离渲染和审核流程。
