# Wallitor 创意工坊 · 跟着一次请求学 Axum

打开[创意工坊首页](https://wallitor.cast1e.top/workshop/)查看今日推荐、今日下载榜、累计热门和最新投稿。在[全部作品](https://wallitor.cast1e.top/workshop/all/)里可以组合搜索词和标签，查看评论，在详情页选择「在 Wallitor 中打开」。客户端确认后可下载最新或历史版本，无需登录，打星、留言和发布作品需要账号。想了解桌面壁纸能读取哪些系统数据，请看[产品文档](https://wallitor.cast1e.top/docs/)。

工坊和 [Astro 文档站](../website/README.md) 分开构建。文档站位于[域名根目录](https://wallitor.cast1e.top/)，仅提供到工坊的链接。工坊使用 Vue 3、Vue Router、TypeScript 和 Vite，[路由表](web/src/main.ts)挂载在 `/workshop/`。浏览器请求同源的 `/api/v1/` 和 `/covers/`。工坊 HTTP API 与每张壁纸里的只读 `window.wallitor` 各自独立，工坊账号和会话不传给壁纸。

## 在本机启动

登录、注册、找回密码和绑定邮箱分别使用 `/workshop/login/`、`/workshop/register/`、`/workshop/reset/` 和 `/workshop/bind/`。四个路由按需加载 [AccountPage.vue](web/src/components/AccountPage.vue) 和左侧插图。登录完成后，[账号模块](web/src/api/account.ts)根据站内路由名恢复详情、搜索和标签，投稿入口还会重新打开投稿表单。登录后的「[我的作品](web/src/components/MyWorks.vue)」位于 `/workshop/mine/`，可以分页查看自己的公开作品并从详情页发布更新。管理页使用 `/workshop/admin/`，服务端在每次请求时检查当前角色。

使用完整仓库、Rust 1.101 或更新版本、PostgreSQL 18、Node.js 24 或更新版本、pnpm 11.25。以下命令从仓库根目录开始，分两个 PowerShell 7.2 或更新版本的窗口执行。

**窗口一 · PostgreSQL 和 Rust**

```powershell
Set-Location workshop
./scripts/local-db.ps1
cargo run --locked -- migrate
cargo run --locked -- seed
cargo run --locked -- serve
```

Windows 上的 [local-db.ps1](scripts/local-db.ps1) 在 `.local/pgdata` 创建独立实例，监听 `127.0.0.1:55432`，在当前窗口设置 `DATABASE_URL`。凭据由当前 Windows 用户加密保存。它不会连接系统默认的 5432 服务。在其他平台上，给 `DATABASE_URL` 设置专用本地 PostgreSQL 开发库的连接地址，跳过脚本即可。

`migrate` 应用未执行的 SQL 迁移。`seed` 写入 [7 张示例](fixtures/examples.sql)，再由 [seed_downloads](src/wallpapers/publication.rs) 补齐缺失的内置 HTML 文件。重复执行会保留已有记录。示例的作品版本号和发布时间用于教学。`serve` 默认监听 `127.0.0.1:4107`，启动时不会自动建表或写入示例。

**窗口二 · Vue 工坊**

```powershell
Set-Location workshop/web
pnpm install --frozen-lockfile
pnpm dev
```

打开[中文工坊](http://127.0.0.1:4174/workshop/)或[英文工坊](http://127.0.0.1:4174/workshop/?lang=en)。[Vite 配置](web/vite.config.mjs) 将 API 和封面请求从 4174 代理到 4107。调试时使用这个统一的浏览器地址，登录和投稿也走同一来源。无需启动文档站。停止时在两个窗口分别按 Ctrl+C，然后在窗口一执行 `./scripts/local-db.ps1 -Stop`，开发库中的记录会保留。

线上目录和进程见[部署说明](deploy/README.md)。[已部署接口定义](https://wallitor.cast1e.top/api/v1/openapi.json)由同一套路由生成。

### 首次使用管理员和邮件功能

**SMTP 默认关闭。** 浏览、下载和已有账号登录都能使用。新注册、绑定邮箱和找回密码都需要验证码。要在本机调试这些流程，先在窗口一停止 `serve`，保留开发库和 `DATABASE_URL`，在 `workshop/` 目录中执行以下命令。

```powershell
$env:WALLITOR_SMTP_KEY_FILE = Join-Path $PWD '.local/smtp.key'
if (!(Test-Path -LiteralPath $env:WALLITOR_SMTP_KEY_FILE)) {
    [IO.File]::WriteAllBytes($env:WALLITOR_SMTP_KEY_FILE, [Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}
$adminName = Read-Host '新管理员用户名'
Read-Host '新管理员密码' -MaskInput | cargo run --locked -- create-admin $adminName
cargo run --locked -- serve
```

`create-admin` 只从标准输入读取密码，已有用户名不会被覆盖。重复启动只需重新设置密钥文件路径并运行 `serve`。登录后打开[本地管理页](http://127.0.0.1:4174/workshop/admin/)的「邮件配置」，填入开发用 SMTP 服务、发件地址和授权码，启用并保存，向自己控制的邮箱发送测试邮件。收信后给管理员绑定邮箱，以便找回密码。开发和线上环境应分别生成并保管自己的密钥。

## 先跟踪一次查询

打开浏览器开发者工具的 Network → Fetch/XHR，在[全部作品](http://127.0.0.1:4174/workshop/all/)搜索「音乐」，再打开「潮汐时钟」。如果数据库里只有示例，列表会返回 3 张壁纸。切换英文后，同一个 ID 显示为 Tide Clock。可以直接在浏览器里对照[搜索响应](http://127.0.0.1:4107/api/v1/wallpapers?query=%E9%9F%B3%E4%B9%90&lang=en&limit=2)、[作品详情](http://127.0.0.1:4107/api/v1/wallpapers/00000000-0000-4000-8000-000000000001?lang=en)和 [OpenAPI 定义](http://127.0.0.1:4107/api/v1/openapi.json)。

### 1. 从页面到路由

[WorkshopBrowser.vue](web/src/components/WorkshopBrowser.vue) 根据路由选择首页、全部作品或管理页。地址栏里的 `q` 映射为 API 参数 `query`，`tag` 指定标签，`id` 打开作品详情。[client.ts](web/src/api/client.ts) 封装请求和错误处理，基础类型与请求函数由 [openapi.json](openapi.json) 生成。

在 [main.rs](src/main.rs) 里找到 `Command::Serve`。Clap 解析子命令，`#[tokio::main]` 建立异步运行时，Tokio 监听端口，`axum::serve` 接收请求。SQLx 连接池最多有 5 个连接，等待获取连接的上限为 5 秒。

[app.rs](src/app.rs) 将[作品](src/wallpapers/mod.rs)、[评分](src/reviews/mod.rs)、[账号](src/auth/mod.rs)、[管理](src/admin/mod.rs)和[邮件](src/mail/mod.rs)的路由合并到 `/api/v1`。如果用过 ASP.NET Core Minimal API，可以把 `.nest("/api/v1", …)` 理解为 `MapGroup`，也类似给 Fastify 插件设置 `prefix`。`.with_state(AppState { db })` 把共享依赖交给路由，克隆 `PgPool` 只会共享同一连接池。

### 2. Handler 负责 HTTP 参数和响应

查看 [handler.rs](src/wallpapers/handler.rs) 的 `detail`。Axum 根据函数参数类型提取请求数据，`#[utoipa::path]` 和 `routes!` 同时为运行时路由与 OpenAPI 提供信息。

| Axum 写法 | 在详情请求中的作用 | ASP.NET Core 的相近概念 |
| --- | --- | --- |
| `State(state)` | 取得共享连接池 | `[FromServices]` |
| `Path(id)` | 把路径片段解析为 UUID | `[FromRoute] Guid id` |
| `Query(query)` | 把 `lang=en` 解析为 `Some(Language::En)` | `[FromQuery]` |
| `Json(wallpaper)` | 将返回值写成 JSON | `Results.Ok(wallpaper)` |

这里的参数是 `Result<Path<Uuid>, PathRejection>`。即使 UUID 无效，Handler 也能收到解析失败的结果，交给 [ApiError](src/error.rs) 统一返回 HTTP 400 与 `invalid_id`。直接使用 `Path<Uuid>` 时，Axum 会在调用函数体前返回默认的拒绝响应。

### 3. Service 区分「没查到」与「查询失败」

在 [service.rs](src/wallpapers/service.rs) 的 `detail` 中，可以给这几行打断点。

```rust
let row = repository::find_by_id(db, id)
    .await?
    .ok_or(ApiError::NotFound)?;
Ok(localize(row, &lang))
```

1. `.await` 等待查询完成，结果类型为 `Result<Option<PublishedWallpaper>, sqlx::Error>`。
2. 第一个 `?` 遇到数据库错误会通过 `From<sqlx::Error>` 提前返回。`ApiError::into_response` 将其转成 503，详细错误留在服务端日志里。
3. SQL 成功后得到 `Option`。`.ok_or(…)?` 把空结果转成 404，有记录时取出该行。
4. `localize` 选择对应语言的标题、简介和标签，组装封面地址、版本、评分与下载信息。[DTO](src/wallpapers/dto.rs) 用 Serde 将 `min_app_version` 等字段输出为 `minAppVersion`。

列表默认取 24 条，允许 1 到 48 条，查询词最多 80 个 Unicode 字符。`list` 会多取一条判断是否还有下一页，省去一次总数查询。假设有 3 个匹配项、每页取 2 条，`nextCursor` 就是第二条的 ID。下一次在相同条件下用 `id > cursor` 查出第三条。

### 4. Repository 和数据库决定哪些记录可见

[repository.rs](src/wallpapers/repository.rs) 用 `query_as` 和 `FromRow` 把 SQL 结果映射为 Rust 结构体，接近 Dapper 的用法。`.bind(id)` 给 `$1` 占位符传值，`fetch_optional` 返回零或一行，`fetch_all` 返回列表。检索用 `strpos` 匹配双语标题、简介、作者和标签，`%`、`_` 按字面处理。输出语言不会缩小搜索范围。

按迁移顺序阅读，能看清一次查询为什么能同时获得版本和评分。

| 迁移 | 表与视图的职责 |
| --- | --- |
| [0001_catalog](migrations/0001_catalog.sql) | `authors` 记录作者，`wallpapers` 保存作品的稳定 ID，`wallpaper_versions` 以「作品 ID + 版本」区分发布记录。`published_wallpapers` 只选上架作品，使用 `JOIN LATERAL` 为每张作品按发布时间倒序取一条已发布版本，忽略草稿和未来版本。 |
| [0002_reviews](migrations/0002_reviews.sql) | `users` 保存账号，`wallpaper_reviews` 保存评分与可选评论。`catalog_wallpapers` 追加每张作品的平均分和评分数。 |
| [0003_accounts](migrations/0003_accounts.sql) | `lower(username)` 上的唯一索引避免仅大小写不同的重复账号。`sessions` 记录会话摘要、账号 ID 与过期时间。 |
| [0004_publications](migrations/0004_publications.sql) | `authors.user_id` 关联可登录的作者。版本表增加发布说明、格式、文件字节和自动计算的 SHA-256 摘要。`workshop_catalog` 供列表和详情查询，不读取文件正文。 |
| [0005_discovery](migrations/0005_discovery.sql) | `workshop_tags` 维护标签键和双语名称，`wallpaper_downloads` 按作品和北京时间日期计数。`discovery_catalog` 在原视图上追加标签键和下载量。 |
| [0006_admin](migrations/0006_admin.sql) | `users.is_admin` 默认关闭。管理员删除作品时记录 `deleted_at` 和 `deleted_by`，恢复时清除两项。 |
| [0007_smtp](migrations/0007_smtp.sql) | `smtp_settings` 保存站点邮件配置及加密凭据，密钥独立存放。 |
| [0008_email_auth](migrations/0008_email_auth.sql) | `users.email` 只保存已验证的唯一地址，`email_challenges` 按邮箱摘要和用途保存验证码摘要、签发时间与尝试次数。 |

### 首页排序和标签筛选

[`GET /home`](http://127.0.0.1:4107/api/v1/home) 按北京时间换日。今日推荐按作品 ID 和当天日期生成稳定顺序，优先展示有独立封面的作品。今日榜只含当天有下载的作品，按今日下载量排序，累计热门按总下载量排序。最新投稿按首次发布时间排序，更新版本不会重新置顶。下载量统计服务端成功提供附件的 GET 请求，同一人多次请求会重复计数，HEAD 和失败请求不计数。

[`GET /tags?lang=zh`](http://127.0.0.1:4107/api/v1/tags?lang=zh) 返回标签键、显示名称和上架作品数，包括暂无投稿的分类。前端用语言无关的键筛选，例如[在风景标签下搜索海港](http://127.0.0.1:4107/api/v1/wallpapers?tag=landscape&query=harbor)。`tag` 精确匹配一个键或中英文名称，`query` 在结果中做字面查询。改变筛选条件时应清空分页游标。

## 登录、评分和发布如何写入数据库

下表的路径都相对于 `/api/v1`。公开接口允许访客访问，涉及写入的请求还会检查浏览器发送的来源信息。

| 方法与路径 | 谁可以用 | 用途 |
| --- | --- | --- |
| `GET /home`、`GET /tags` | 所有人 | 首页分区、标签目录与数量 |
| `GET /wallpapers`、`GET /wallpapers/{id}` | 所有人 | 列表、搜索、详情 |
| `GET /wallpapers/{id}/versions` | 所有人 | 版本历史，详情请求加 `?version=1.0.0` 可查看特定版本的权限和摘要 |
| `GET /wallpapers/{id}/versions/{version}/download` | 客户端，无需登录 | 携带 `X-Wallitor-Client: desktop` 获取附件 |
| `GET /me/wallpapers` | 登录用户 | 按会话中的用户 ID 查询自己的公开作品，支持 `lang`、`cursor`、`limit`，响应禁用缓存 |
| `POST /auth/register-code`、`POST /auth/register` | 访客 | 申请验证码，验证邮箱并注册 |
| `POST /auth/login` | 访客 | 用户名和密码登录 |
| `POST /auth/reset-code`、`POST /auth/reset-password` | 访客 | 找回密码，撤销旧会话 |
| `POST /auth/bind-code`、`POST /auth/bind-email` | 尚未绑定邮箱的登录用户 | 验证当前密码和邮箱，首次绑定 |
| `GET /auth/session`、`DELETE /auth/session` | 所有人 | 恢复或结束当前会话 |
| `GET /wallpapers/{id}/reviews` | 所有人 | 评分汇总、近期评论和本人评分 |
| `PUT /wallpapers/{id}/reviews/me` | 登录用户 | 提交或替换本人的评分 |
| `POST /wallpapers` | 登录用户 | 发布新作品 |
| `POST /wallpapers/{id}/versions` | 原作者 | 为已有作品追加版本 |
| `GET /admin/stats`、`GET /admin/wallpapers` | 管理员 | 查看统计、搜索上架及已删除作品 |
| `DELETE /admin/wallpapers/{id}`、`POST /admin/wallpapers/{id}/restore` | 管理员 | 删除或恢复作品 |
| `GET /admin/smtp`、`PUT /admin/smtp`、`POST /admin/smtp/test` | 管理员 | 查看和保存邮件配置、发送测试邮件 |

### 账号和会话

[AccountMenu.vue](web/src/components/AccountMenu.vue) 与评分、发布组件通过 [account.ts](web/src/api/account.ts) 共享当前用户。刷新页面时，`GET /auth/session` 返回 `user`，访客得到 `null`。用户名会显示在作品和评论旁，允许 3 到 24 位英文字母、数字或下划线，登录时不区分大小写。密码允许 10 到 128 个字符。

[认证处理函数](src/auth/mod.rs) 收到 JSON 后交给 [password.rs](src/auth/password.rs) 处理密码。这里用随机盐和 Argon2 生成密码哈希。计算放进 `spawn_blocking`，信号量限制同时运行的任务数，计算期间不占用数据库连接。

[邮件模板](src/mail/template.html)由 [Rust](src/mail/template.rs) 填充。注册、绑定、重置和 SMTP 测试各有独立主题。lettre 将纯文本备选正文、HTML 和内嵌的 PNG 图标一起发送，收件人无需从外部加载图片。

[邮箱验证](src/auth/email.rs)分两步。先向对应的 `*-code` 接口提交 `email`，再提交 `email`、`code` 和 `password`，注册还需 `username`。绑定填写当前密码，重置填写新密码。验证码为 8 位数字字符串，需保留开头的零。[验证逻辑](src/auth/challenge.rs)将注册、绑定、重置隔离，每个邮箱每种用途间隔 60 秒，验证码 10 分钟有效，最多尝试 5 次。验证码核销和账号变更在同一个事务里提交。

找回密码时，无论邮箱是否已绑定，首次有效申请都返回 204。重置成功后全部旧会话失效，需要重新登录。旧账号可先用用户名和密码登录，再通过「绑定邮箱」完成验证。会话响应中的 `user` 只包含 `username`、`hasEmail`、`isAdmin`。

注册成功或登录后，服务生成新的随机会话值，数据库只保存该值的摘要。浏览器通过 `HttpOnly`、`SameSite=Lax`、路径为 `/api/v1` 的 `wallitor_session` Cookie 携带会话，有效期 30 天。`current_user` 查询有效会话取得用户 ID。退出时服务删除对应记录并让 Cookie 过期。

### 作品管理和统计

[管理页](web/src/components/AdminPanel.vue)的「数据与作品」显示账号数、上架及已删除作品数、评分数、累计下载量、近七天下载量和版本文件总字节数。删除会立即隐藏作品及其历史下载、评论和评分，数据库保留版本、评分和下载记录，仍计入总体统计和存储占用。恢复仅适用于管理员删除的作品，不能发布草稿。

[Admin 提取器](src/admin/mod.rs)在每个管理请求中查验有效会话和数据库中的实时权限。未登录返回 401，普通用户返回 403。管理写入还会检查请求来源。公开注册无法指定角色，授予和撤销权限使用[服务端命令](deploy/README.md)。

### 一个账号对一张作品只计一票

[ReviewPanel.vue](web/src/components/ReviewPanel.vue) 发送形如 `{"stars":5,"comment":null}` 的 JSON。[评分 Handler](src/reviews/handler.rs) 从会话取得用户 ID，[Service](src/reviews/service.rs) 检查星级为 1 到 5 的整数，评论最多 500 个字符。省略评论、传入 `null` 或只输入空白都会清除旧评论。

[评分 SQL](src/reviews/repository.rs) 用 `ON CONFLICT (wallpaper_id, reviewer_id) DO UPDATE` 更新同一条记录。写入和重新查询汇总在同一个事务里完成。所有打星都进入 `AVG(stars)` 和 `COUNT(*)`，无人评分时平均分为 `null`。`comments` 最多列出最近 20 条有文字的评论。`myReview` 只返回当前登录者自己的记录，访客得到 `null`。发布新版本不会重置评分。

### 投稿、入口选择和版本历史

[PublishDialog.vue](web/src/components/PublishDialog.vue) 使用 `multipart/form-data` 上传。新作品包含 `title`、`description`、`version`、`notes`、`file` 和 `entry`。标题必填，最多 64 个字符。简介和发布说明可留空，各限 400 个字符。更新时沿用原作品标题和简介，填写更高的正式版本号，例如从 `1.0.0` 升到 `1.0.1`。

可选字段 `tags` 接收最多 5 个互不重复的标签键，使用英文逗号分隔，例如 `anime,people,3d`。新作品省略该字段使用「其他」，更新时省略保留原标签，显式提交空值重设为「其他」。未知标签会拒绝整次投稿。

- 单文件可在页面上选择不超过 1 MiB 的 UTF-8 `.html`。服务保存原始字节，下载得到 HTML 附件。
- 多文件项目请先完成前端构建，把输出目录打成不超过 20 MiB 的 ZIP。浏览器按需加载 `@zip.js/zip.js`，只读取目录列出 `.html` 和 `.htm` 入口，优先选择 `index.html`。工坊不会安装依赖、执行构建或预览上传的脚本。
- 例如 Vite 项目可以运行 `pnpm exec vite build --base ./`，然后打包 `dist/` 目录。把资源放在所选入口的同级或更深目录，检查产物不依赖开发服务器、绝对路径、远端 API 或浏览器的网络权限。
- [upload.rs](src/wallpapers/upload.rs) 校验字段、版本、文件与入口页的 [API 声明](../docs/html-api-cn.md)。声明中的可选数据通道要能在[注册表](../skills/wallitor/schema.json)中找到，不能重复。这些是作者声明的需求，用户实际授权保留在桌面端。

[archive.rs](src/archive.rs) 在内存中检查路径、文件类型和体积，按[壁纸包格式](../docs/wallpaper-package.md)重建 `.wallitor` v2。源 ZIP 最多 256 个文件，单个文件解压后最多 20 MiB，合计最多 50 MiB，生成的包最多 24 MiB。选定入口所在的目录是项目根目录，请将需要的静态资源放在这里或其子目录中，并使用相对路径。只会打包选中的入口和支持的资源，页面里原有的资源引用不会自动改写。

例如选中 `lake/sunrise.htm`，它引用的 `css/sky.css` 会保留相对位置。

```text
上传的 ZIP                    下载的 .wallitor
index.html                    manifest.json
lake/sunrise.htm         →    project/index.html
lake/css/sky.css         →    project/css/sky.css
```

[publication.rs](src/wallpapers/publication.rs) 根据会话和 `authors.user_id` 判断归属。新作品生成新的 UUID，更新保留作品 ID 并插入新的版本行。事务内锁定作者记录，检查版本顺序和每位作者累计 100 MiB 的存储配额。版本冲突返回 409，无权更新返回 403。发布成功后作品即可公开访问。下载路由只提供已上架作品的已发布文件，以附件形式返回。版本列表还提供每个文件的 `sha256`，便于下载后比对。

在浏览器中打开一张新投稿，会看到[社区默认封面](fixtures/community.svg)。当前投稿只有一份标题和简介，两种语言都显示作者原文。再观察 Network 面板，展开版本历史时才会触发 `listVersions`，网页将作品编号和可选版本交给桌面端，下载请求由客户端发出。

### 桌面客户端怎样知道哪个作品需要更新

网页和桌面端都用 Vue 3。两个 Vite 构建直接引入 [shared](shared/) 下的作品卡片、评分徽章、标签筛选和展示类型。网页负责 Vue Router 导航、登录、投稿和管理，用 OpenAPI 生成的客户端访问同源接口。桌面端把组件编译进本地应用，通过 Tauri 调用 Rust 访问工坊，镜像只提供数据和资源。

网页上的「在 Wallitor 中打开」会生成 `wallitor://workshop/<UUID>`，历史版本附加 `?version=1.0.0`。Windows 安装版注册协议。便携版可以从侧栏进入「创意工坊」，或在「添加壁纸」中粘贴作品链接或 UUID。链接只定位作品，无法修改工坊源或自动安装。

点击「工坊源」可设置 HTTPS 镜像，例如 `https://mirror.example/wallitor`。镜像应在此前缀下直接提供 `/api/v1/` 和 `/covers/`，下载请求不跟随重定向。客户端将规范化后的 `baseUrl` 保存到 `workshop.json`。留空恢复官方源。镜像能看到搜索词、作品编号，并同时提供内容和摘要，请只使用可信来源。

1. [桌面端的 Rust 模块](../wallitor-gui/src-tauri/src/handler/wallpaper/workshop.rs) 从当前源请求 `GET /api/v1/wallpapers/{id}`。历史版本按版本号查询，确认后作为独立副本安装。
2. 确认版本和声明权限后，客户端重新查询发布记录，检查它是否仍与用户看到的一致。再下载文件，校验 SHA-256、入口声明和版本要求。下载和导入都不会自动应用壁纸。附件 GET 要求 `X-Wallitor-Client: desktop`，普通浏览器直链返回 403。这个公开标记用于区分客户端请求，兼容客户端也能设置它，不能作为身份认证。
3. 每个关联作品的本地配置保存 `workshop.base_url`、`workshop.id`、`version`、`sha256` 和 `content_sha256`。前一个摘要对应下载的原始文件，后一个对应播放器实际读取的内容。对于多文件项目，后一个摘要覆盖整个 WLP1 快照，因此只改动一个 JS 文件也能被发现。
4. [应用启动](../wallitor-gui/src/App.vue)完成设置和壁纸库读取后，如果启用了启动检查，[检查函数](../wallitor-gui/src/ts/workshop.ts)只查询当前工坊源的作品，旧配置默认属于官方源。按作品 ID 和已安装版本去重，最多并发两个请求。没有关联作品就不访问工坊。发现更新只显示提示，详情页可以手动检查并确认更新。
5. [更新写入](../wallitor-gui/src-tauri/src/handler/wallpaper/library.rs)在提交新版本前再次核对原作品内容。检测到本地修改会停止覆盖。成功更新保留本地作品 ID 和偏好，旧版数据访问授权失效，需要在个性化面板重新核对。用本地文件或 Agent 主动替换内容会解除工坊关联。

## 三个动手实验

**实验一 · 观察分页和语言。** 在只含示例的开发库中，`music` 会匹配 3 条记录。第一页看两条，第二页只剩一条。把第一页第一个 ID 用于中文详情，应该读到「潮汐时钟」。

```powershell
$api = 'http://127.0.0.1:4107/api/v1/wallpapers'
$first = Invoke-RestMethod "$($api)?query=music&limit=2&lang=en"
$first.items | Select-Object title, id
$last = Invoke-RestMethod "$($api)?query=music&limit=2&lang=en&cursor=$($first.nextCursor)"
$last.items | Select-Object title, id
Invoke-RestMethod "$api/$($first.items[0].id)?lang=zh"
```

**实验二 · 比较两个 400。** 第一条在 `service::list` 发现上限越界，第二条在 `handler::detail` 解析 UUID 时失败。两者都不需要执行查询。

```powershell
(Invoke-WebRequest "$($api)?limit=49" -SkipHttpErrorCheck).Content
(Invoke-WebRequest "$api/bad" -SkipHttpErrorCheck).Content
```

**实验三 · 追踪两次评分。** 在专用本地开发库里，用两个账号给一张还没有评分的作品分别打 5 星和 3 星。第一个只打星，第二个写评论。检查 `GET /wallpapers/{id}/reviews` 响应，平均分应为 4，评分数为 2，评论只有 1 条。用第二个账号改成 4 星并清空评论，平均分变成 4.5，评分数仍为 2。再用作者账号更新作品，查看版本列表是否同时保留两版下载。

## 修改接口、构建与测试

Rust 端使用 `utoipa` 和 `utoipa-axum` 生成接口定义。改动路由或 DTO 后，在 `workshop/` 运行以下命令。导出 OpenAPI 无需连接数据库。

```powershell
cargo run --quiet --locked -- openapi | Set-Content openapi.json -Encoding utf8NoBOM
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
```

[路由测试](src/tests.rs) 通过 Tower 的 `oneshot` 直接把请求送入 Axum，检查实际响应与提交的接口定义。[邮箱测试](src/auth/tests.rs)使用进程内测试信箱，覆盖验证码过期、并发核销、密码重置和首次绑定。[管理测试](src/admin/tests.rs)覆盖角色变更、删除、恢复和统计。需要真实数据库的测试默认跳过。Windows 上可以在独立开发实例里临时切换到具备创建测试库权限的角色，运行后恢复开发账号。

```powershell
./scripts/local-db.ps1 -TestAdmin
try { cargo test --locked -- --include-ignored } finally { ./scripts/local-db.ps1 }
```

在 `workshop/web/` 运行 `pnpm check` 可用 `@hey-api/openapi-ts` 重新生成 `src/api/generated/` 并执行 Vue 类型检查。`pnpm build` 包含这一步，再由 Vite 生成 `workshop/web/dist/`。生成的 SDK 无需手改，桌面客户端将来也可以从同一份 OpenAPI 生成调用代码。

浏览器验收时，先启动本地 API 和工坊开发服务器。在只含 7 张示例的专用开发数据库上，用 uv 和 Microsoft Edge 运行[浏览测试](web/tests/workshop.py)。

```powershell
uv run tests/workshop.py
```

手工验收可依次检查首页、标签和关键词组合、客户端免登录下载、验证码注册、发布和版本更新。使用另一个浏览器会话登录管理员，删除并恢复测试作品，确认公开列表与下载权限同步变化。最后重置测试账号密码，验证旧会话失效。

[账号浏览器测试](web/tests/accounts.py)需要单独配置本地邮件测试环境和证书。**测试会保留写入的数据，只能在可丢弃的本地开发数据库上运行，禁止指向线上服务。** [文档站](../website/README.md) 的 `pnpm test` 及离线浏览器测试单独运行。

1. 在 `workshop/.local/` 放置测试 CA 签发的 `localhost.crt` 与 `localhost.key`，证书需包含 `DNS:localhost`。为调试版 API 设置 `WALLITOR_SMTP_TEST_CA` 为该 CA 的 PEM 文件路径，`WALLITOR_SMTP_KEY_FILE` 为单独生成的 32 字节随机密钥文件路径。发布版不接受测试 CA 或回环 SMTP。
2. 本地库保留初始空白 SMTP 配置。按[部署说明](deploy/README.md)创建一次性管理员。仅在测试终端设置 `WALLITOR_TEST_ADMIN` 和 `WALLITOR_TEST_PASSWORD`。若要验证首次绑定，给未绑定的测试管理员设置 `WALLITOR_TEST_BIND_EMAIL=1`，该测试会保留绑定。
3. 同时运行开发 API 和 Vite，在 `workshop/web/` 执行 `uv run tests/accounts.py`。脚本启动只监听 `127.0.0.1:2525` 的 TLS 测试收件箱，仅接收 `@example.invalid`，并在结束时恢复原有 SMTP 设置。
