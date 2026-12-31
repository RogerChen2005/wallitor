# Wallitor 创意工坊

[工坊首页](https://wallitor.cast1e.top/workshop/) · [全部壁纸](https://wallitor.cast1e.top/workshop/all/) · [OpenAPI](openapi.json) · [部署说明](deploy/README.md)

创意工坊是 Wallitor 的壁纸发布与发现平台。网页和 Windows 客户端共用作品目录、标签、推荐与排行榜。访客可以浏览作品、查看历史版本，在客户端免登录下载。登录后可以投稿、发布新版本、打星和评论。

## 项目结构

| 目录 | 职责 |
| --- | --- |
| [web/](web/) | Vue 3、Vue Router 和 TypeScript 构建的工坊网页，包含账号、我的作品、投稿和管理后台 |
| [shared/](shared/) | 网页和客户端共用的推荐区、作品卡片、评分、标签筛选组件及类型 |
| [src/](src/) | Rust 服务通过 Axum 提供 [`/api/v1/` 接口](src/app.rs)，通过 SQLx 访问 PostgreSQL |
| [migrations/](migrations/) | 账号、会话、作品、版本文件、评分、下载记录和邮件配置的数据库迁移 |
| [deploy/](deploy/README.md) | Nginx 路由、systemd 服务、管理员和邮件配置 |

工坊网页独立于 [Astro 文档站](../website/README.md)，挂载在 `/workshop/`。网页通过同源 API 访问服务，桌面端通过 [Tauri 的 Rust 模块](../wallitor-gui/src-tauri/src/handler/wallpaper/workshop.rs)访问当前工坊源。HTML 壁纸无法获取工坊会话。

## 作品与权限

- **投稿**支持单个 HTML 文件或指定 HTML 入口的前端项目 ZIP。服务端[校验压缩包](src/archive.rs)并将多文件项目转换为 Wallitor 壁纸包。只有原作者可以为作品追加版本。
- **评分**按账号和作品去重，每人可打 1 至 5 星，评论可留空。修改评分后，平均分按每位用户的最新评分计算。
- **下载**由客户端完成。网页通过 `wallitor://workshop/<UUID>` 打开作品详情，可附加 `?version=1.0.0` 指定版本。客户端在用户确认后下载并校验 SHA-256。公开请求头 `X-Wallitor-Client: desktop` 用于区分下载请求，不能用作身份认证。
- **更新**只检查当前工坊源的关联作品，检测到本地修改时停止覆盖。镜像同时提供文件和摘要，请只使用可信的 HTTPS 工坊源。
- **管理**由[服务端](src/admin/mod.rs)按请求校验管理员权限，支持统计、下架、恢复和 SMTP 配置。下架后保留作品数据，公开列表和下载接口不再提供该作品。

## 开发与构建

构建工坊需要完整仓库、Rust 1.101+、Node.js 24+ 和 pnpm 11.25。API 使用 PostgreSQL 18，默认监听 `127.0.0.1:4107`。[Vite](web/vite.config.mjs) 在 `127.0.0.1:4174/workshop/` 提供网页，并代理 API 和封面请求。

| 工作目录 | 命令 | 用途 |
| --- | --- | --- |
| `workshop/` | `cargo run --locked -- migrate` | 应用数据库迁移 |
| `workshop/` | `cargo run --locked -- seed` | 可选，导入仓库中的[七张示例壁纸](../examples/) |
| `workshop/` | `cargo run --locked -- serve` | 启动 API，不自动迁移或写入示例 |
| `workshop/` | `cargo run --quiet --locked -- openapi` | 从路由导出 OpenAPI JSON，无需数据库 |
| `workshop/` | `cargo test --locked` | 运行默认测试，跳过依赖真实数据库的用例 |
| `workshop/web/` | `pnpm install --frozen-lockfile` | 安装锁定版本的依赖 |
| `workshop/web/` | `pnpm dev` | 从接口定义生成 TypeScript 客户端并启动 Vite |
| `workshop/web/` | `pnpm build` | 生成客户端、检查类型并输出到当前目录的 `dist/` |

## 配置与测试

- `DATABASE_URL` 指向工坊专用的 PostgreSQL 数据库。Windows 可用 [local-db.ps1](scripts/local-db.ps1) 在本机启动独立开发实例，默认端口为 `55432`。
- `WALLITOR_SMTP_KEY_FILE` 指向独立保存的 32 字节随机密钥文件，用于保护 SMTP 凭据。注册、绑定邮箱和找回密码依赖邮件验证码。密钥和管理员配置见[部署说明](deploy/README.md)。
- [工坊 CI](../.github/workflows/workshop.yml) 构建网页，并在独立 PostgreSQL 实例上用 `cargo test --locked -- --include-ignored` 运行完整测试。测试角色需有建库权限。
- [浏览测试](web/tests/workshop.py)依赖七张示例壁纸。[账号与邮件测试](web/tests/accounts.py)需要本地测试证书和专用管理员账号，会写入数据，只能使用可丢弃的开发数据库。
