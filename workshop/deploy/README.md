# 测试站的运行方式

域名为 `wallitor.cast1e.top`。Nginx 负责 HTTPS，原有站点配置保留证书和其他业务路由。以版本目录组织文件，`/srv/wallitor/current` 是指向当前版本的软链接。静态页面和 API 可以分别更新。

| 服务 | 请求路径 | 产物或进程 |
| --- | --- | --- |
| 文档 | `/`、`/docs/`、`/en/` | `website/` 中运行 `pnpm build`，把 `dist/` 内容放入 `public/` |
| 工坊 | `/workshop/`、`/workshop/all/`、`/workshop/mine/`、`/workshop/admin/` | `workshop/web/` 中运行 `pnpm build`，把 `dist/` 内容放入 `public/workshop/` |
| 内置封面 | `/covers/` | 文档构建提供的 JPG，另复制 `workshop/fixtures/community.svg` 到 `public/covers/` |
| 工坊 API | `/api/v1/` | [systemd 服务](wallitor.service)以 `wallitor` 运行，反代至 `127.0.0.1:4107` |
| PostgreSQL | 仅本机 | 服务通过 Unix 套接字，以同名本地用户访问 `wallitor` 数据库 |

## 构建和配置

在和服务器架构、系统库兼容的 Linux 环境安装 Rust 1.101 或更新版本及 C 编译工具链，在完整仓库的 `workshop/` 目录构建。前端需要 Node.js 24 或更新版本和 pnpm 11.25。

```sh
cargo build --locked --release
cd web
pnpm install --frozen-lockfile
pnpm build
```

将 `workshop/target/release/wallitor-workshop` 放在新版本目录的根部，保留执行权限。只上传构建产物及需要的配置。开发库、个人配置、源码和密钥均不进入发布包。

Nginx 的 `http` 块引入 [limits.conf](limits.conf)，指定域名的 HTTPS `server` 块引入 [site.conf](site.conf)。Vue Router 使用浏览器历史模式，直接访问或刷新 `/workshop/all/` 和 `/workshop/admin/` 时需回退到 `/workshop/index.html`，保留查询参数。`/api/v1/` 只代理到后端，保留原始 Host 以便核对 Origin，登录 Cookie 加上 Secure。改动前备份配置，执行 `nginx -t` 成功后再重载。

## 首次准备邮件密钥

在 [systemd 服务](wallitor.service)的 `[Service]` 中设置 `Environment=WALLITOR_SMTP_KEY_FILE=/etc/wallitor/smtp.key`。每套环境使用独立的 **32 字节原始随机数据**，不做十六进制或 Base64 编码。初次安装时，以 root 身份运行以下命令。文件已存在时保留原值。

```sh
(
    set -eu
    umask 077
    key=/etc/wallitor/smtp.key
    install -d -o root -g wallitor -m 0750 /etc/wallitor
    if [ ! -e "$key" ]; then
        dd if=/dev/urandom of="$key" bs=32 count=1 iflag=fullblock conv=excl status=none
    fi
    test "$(wc -c < "$key")" -eq 32
    chown root:wallitor "$key"
    chmod 0640 "$key"
    runuser -u wallitor -- test -r "$key"
)
```

[邮件凭据模块](../src/mail/secret.rs)使用 AES-256-GCM 加密 SMTP 密码，数据库只保存加密凭据。密钥文件应在发布目录外独立备份并限制访问。重装服务器或恢复数据库时应恢复配套密钥。若密钥丢失，必须生成新密钥，再由管理员重新填写 SMTP 授权码。日常发版和回滚都保留原文件。

## 迁移和切换

上线迁移前备份 PostgreSQL，版本文件、账号、评分、下载统计和邮件配置都在库中。用服务的 `DATABASE_URL` 以 `wallitor` 身份执行新二进制的 `migrate`，初次填入示例时再运行 `seed`。这两个命令都独立于 `serve`，单纯替换前端无需操作数据库。

校验上传包摘要后，将 `current` 原子切到新目录。如果更新了服务单元，先执行 `systemctl daemon-reload`。服务单元或 API 有变更时重启 `wallitor.service`。回滚先确认数据库兼容性，切回上一份目录并重启对应服务。回退二进制不会撤销迁移。

## 初始化管理员和 SMTP

公开注册只创建普通用户。首次部署可在服务器的 root Bash 会话中运行下列命令，使用与服务相同的本地数据库。密码由终端隐藏输入，只通过标准输入传给程序。`create-admin` 遇到重名账号会停止，不会覆盖密码或修改原有角色。

```bash
set +x
workshop_cli() {
    runuser -u wallitor -- env 'DATABASE_URL=postgres://wallitor@localhost/wallitor?host=/var/run/postgresql' \
        /srv/wallitor/current/wallitor-workshop "$@"
}
read -r -p '新管理员用户名 ' admin_name
read -r -s -p '新管理员密码 ' admin_password
printf '\n'
printf '%s\n' "$admin_password" | workshop_cli create-admin "$admin_name"
unset admin_password
```

对已有账号，核对用户名后用 `workshop_cli grant-admin "$admin_name"` 授权，或用 `workshop_cli revoke-admin "$admin_name"` 撤销。后台每次请求都会从数据库读取角色，刷新页面即可同步菜单。

1. 用管理员账号登录[工坊管理](https://wallitor.cast1e.top/workshop/admin/)，打开「邮件配置」。默认关闭邮件服务，已有账号仍能登录。新注册、首次绑定和找回密码均需要邮件验证码。
2. 填写 SMTP 公网域名、端口、加密方式、用户名、授权码及发件地址。支持 465、587、2525 端口和 TLS 或强制 STARTTLS，按邮件服务商提供的组合设置。确保服务器允许出站连接。启用后保存，向自己控制的邮箱发送测试邮件。
3. 确认收信后为管理员绑定邮箱，输入当前密码和验证码。更改 SMTP 主机、端口、加密方式或用户名时，需重新提供授权码。后台只返回是否已保存凭据。

## 验收

```sh
systemctl is-active wallitor
curl -fsS http://127.0.0.1:4107/api/v1/auth/session
curl -fsS 'https://wallitor.cast1e.top/api/v1/home?lang=zh'
curl -fsS 'https://wallitor.cast1e.top/api/v1/tags'
curl -fsS 'https://wallitor.cast1e.top/api/v1/wallpapers?tag=landscape&limit=1'
curl -fsSI https://wallitor.cast1e.top/workshop/all/
curl -fsSI https://wallitor.cast1e.top/workshop/admin/
curl -sS -o /dev/null -w '%{http_code}\n' https://wallitor.cast1e.top/api/v1/admin/stats
```

匿名访问管理统计和 `/api/v1/me/wallpapers` 应返回 401。浏览器中检查首页、搜索、标签、历史版本与「在 Wallitor 中打开」。附件 GET 缺少 `X-Wallitor-Client: desktop` 应返回 403。反向代理需要保留此请求头，并避免将附件及账号接口缓存为公共响应。用客户端验证免登录下载。使用专用测试账号检查注册、密码重置和旧会话失效，在管理页删除并恢复测试作品，确认公开页面与下载权限同步变化。

每个账号累计上传文件上限为 100 MiB，删除作品会保留所有版本文件、评分和下载记录。Nginx 为账号、打分及投稿请求分别限速。公开推广前应补充举报流程，并演练数据库及密钥恢复。
