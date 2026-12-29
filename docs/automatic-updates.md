# 自动更新 / Automatic updates

## 使用

已发布的 1.3.0 安装包和更早版本需要先从[发布页](https://github.com/r3turNO/wallitor/releases/latest)手动升级一次。只有包含更新验证公钥、安装在当前用户注册目录里的 x64 安装版支持应用内升级。便携版的下载按钮打开发布页，避免误改同一台电脑上的安装版。

在 **设置 → 版本与诊断** 中开启启动检查和 **后台自动更新**。后台自动更新默认关闭。手动检查只显示提示。关闭提示后，标题栏仍保留下载按钮，单击可授权本次升级，自动更新偏好保持不变。

- 标题栏进度环显示安装包实际接收的字节数。服务器未提供总大小时只显示已接收大小。下载结束后还要验证签名和版本。
- 安装开始前可选 **暂不更新**。这会取消传输或丢弃本次已验证的安装包。再次单击会重新下载。
- 自动更新会等到应用空闲 30 秒，且配置写入、编辑和其他操作结束。手动授权的更新等当前操作结束就安装。程序自动退出，安装成功后重新启动。原来隐藏或最小化的窗口会回到托盘。播放恢复沿用原有的恢复偏好。
- 下载、校验或启动安装器失败时，保留发布页链接。安装器本身运行失败时，可退出 Wallitor 后在原目录重新安装。建议定期备份 `settings.json` 和 `resource`。

## 使用 GitHub Actions 发布可验证的更新

更新包使用 [Tauri Updater](https://v2.tauri.app/plugin/updater/) 的独立密钥。客户端只内置公钥，下载后验证安装包与版本。此签名不提供 Windows Authenticode 发布者身份，Windows 仍可能显示安全提示。

### 一次性配置

1. 在受信任的电脑上安装项目所需的完整版本的 Tauri CLI。进入 `wallitor-gui`，执行以下命令，按提示设置强密码。请在仓库之外选择新的私密目录，避免覆盖已有密钥。

   ```powershell
   $keys = New-Item -ItemType Directory -Path (Join-Path $HOME 'wallitor-update-keys') -ErrorAction Stop
   pnpm tauri signer generate -w (Join-Path $keys.FullName 'wallitor.key')
   ```

2. 离线备份私钥及密码。将 `wallitor.key.pub` 中的单行公钥放入 GitHub **Settings → Secrets and variables → Actions → Variables** 的仓库变量 `TAURI_UPDATER_PUBLIC_KEY`。应在首个支持自动更新的版本构建前设置此值。
3. 在 **Settings → Environments** 中创建 `wallitor-updater`，限制为维护者有权创建的正式发布标签，建议添加签名审批人。将 `wallitor.key` 的完整内容和密码分别存为该环境的 `TAURI_SIGNING_PRIVATE_KEY` 和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。保护标签创建权限及工作流修改权限。不要把私钥放入代码、构建参数、日志或普通构建任务。
4. 核对将要发布的提交已合并到 `main`，再按 [README](../README.md) 推送匹配版本的 `X.Y.Z` 标签。PR、分支提交和手动打包均不签名、不发布。构建机器使用仓库公钥，独立的签名任务使用固定版本和校验值的 Tauri CLI，并把签名绑定到标签版本。发布任务会把 `latest.json` 和 `Wallitor_X.Y.Z_amd64-setup.exe.sig` 与安装包一起上传到 GitHub Release。
5. 检查发布页附件，在隔离的 Windows 环境用上一版已内置同一公钥的安装版测试。至少覆盖空闲更新、编辑时延迟、取消后重试、隐藏到托盘后重启，以及安装目录和壁纸库保留。便携版须继续打开发布页。

标签发布要求公钥与私钥匹配。工作流会记录打包时的公钥摘要，签名前再次核对，发布前匹配安装包、签名、版本和清单 URL，上传后核对五个附件的 SHA-256。更改公钥后需要重新运行包含打包在内的所有任务。已有 Release 会保留原附件，运行摘要会列出跳过发布的原因。手动构建仍可用于无签名测试。更换公钥前应先用原密钥签署包含新公钥的过渡版本。无法使用原密钥时，旧版用户需要从可信渠道手动升级。

### 本地离线检查

在 Windows 的 `wallitor-gui` 目录运行以下测试。签名验证使用上游公开测试向量，不访问生产密钥，不启动安装器。

```powershell
pnpm exec vitest run tests/updates.test.ts tests/silentUpdates.test.ts
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib updates::silent
```

## English

Users of the published 1.3.0 installer and earlier versions must manually upgrade once to a build with an embedded update key. An installed x64 build with an embedded updater public key can check for updates at startup and optionally download, verify, install and restart. Automatic installation is off by default. Select **Update automatically in the background** in **Settings → Version and diagnostics** to opt in.

Dismiss a notice or defer an update to keep the download button in the title bar. Clicking it authorizes one attempt. Cancelling discards the download. Clicking again starts a fresh transfer. Portable builds and builds without a verification key open the release page instead. Automatic installation waits for 30 seconds of inactivity and for pending work to finish. Explicit updates still wait for work to finish. A hidden or minimized app returns to the tray after installation.

Before the first signed release, generate the key pair outside the repository using the PowerShell commands above. Back up the private key and password offline. Set the repository variable `TAURI_UPDATER_PUBLIC_KEY` to the public key file contents. Store the private key and password in a protected, tag-only `wallitor-updater` GitHub environment as `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Restrict tag creation to trusted maintainers. Publish by pushing a matching numeric version tag on a commit merged into `main`. Check the release for the signed installer, its detached signature and `latest.json`. Smoke-test the upgrade on Windows. The updater signature does not replace Windows code signing.

Tags require matching keys throughout the build and signing jobs. After changing the public key, re-run all jobs including packaging. Existing releases keep their original assets. Check the job summary to distinguish a skipped release from five verified uploads. Use a manual workflow run for unsigned package tests.
