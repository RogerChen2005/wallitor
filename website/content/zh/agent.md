# 用本地 Agent 创作壁纸

Wallitor 的命令行和图形界面共用 `wallitor-gui.exe`。把安装目录下的 `skills/wallitor/SKILL.md` 交给本地 Agent，并告诉它程序所在目录。可以这样描述任务。

> 复制 Comet 模板，在工作副本里把星空改成紫色。校验目录并检查横竖屏预览。只导入一次，返回壁纸 ID 和源文件位置，保留当前桌面。

## 复制并校验项目

在应用目录打开 PowerShell，依次运行本页命令。若 Wallitor 已在运行，使用同一安装目录。以下函数会检查退出码和 JSON 结果，遇到失败时抛出错误。

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
function Invoke-Wallitor {
  $reply = & $exe @args | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error }
  if ($reply.warning) { Write-Warning $reply.warning }
  $reply
}
(Invoke-Wallitor --help).usage
$work = Join-Path $env:TEMP ("Comet-" + [guid]::NewGuid())
Copy-Item .\skills\wallitor\templates\comet -Destination $work -Recurse
$work
Invoke-Wallitor validate $work
```

记录 `$work` 的路径。校验结果中应有 `project: true` 和文件数量。传入整个目录才能包含样式和脚本。`validate` 在本地检查结构和声明，不会执行 JS 或启动主窗口。

## 预览修改

用已安装的 uv 和 Edge 运行可选预览工具。首次运行可能需要联网安装依赖。

```powershell
$preview = '.\skills\wallitor\scripts\preview.py'
uv run $preview $work --size 1280x720 --size 720x1280 --watch
```

编辑 `$work` 中的副本。每次保存后查看最新一行 JSON，检查 `ok`、每个视口的 `errors` 和 `screenshot` 指向的 PNG。确认画面没有空白或裁切。按 **Ctrl+C** 结束。

预览在离线浏览器中运行，关闭硬件加速。从 1.4.0 起，预览使用固定模拟数据，真实的[数据权限](api.md)需要用户在桌面播放时核实。

## 导入并保留 ID

`import` 等库命令会连接当前用户的应用，必要时自动启动到托盘。启动恢复和轮换设置仍会生效。

导入前请向用户说明每项数据的用途。新导入的 HTML 壁纸默认开启入口声明的可选数据，`.wallitor` 包也遵循相同规则。用户可在 **个性化 → 数据权限** 中逐项关闭或全部撤销。 请勿将 `playback.viewport` 和 `cursor` 写进 `uses`。在 1.4.1 中，前者为基础键，后者由用户单独授权指针位置或启用可见的自绘拖尾后提供。

```powershell
$entry = Invoke-Wallitor import $work --name "Comet" --tag "Night"
$entry.id
```

保存返回的 ID。如果同时收到 `warning`，说明内容已写入。用 `Invoke-Wallitor list` 核对，避免重复导入。

## 更新已有作品

下次编辑后，沿用同一会话和 ID。确认校验成功再执行更新。

```powershell
Invoke-Wallitor validate $work
Invoke-Wallitor update $entry.id $work
(Invoke-Wallitor displays).targets
```

`update` 保留 ID 和兼容的参数。更新 HTML 会清除旧授权，需由用户核对新代码后手动开启所需权限。新画面在下次应用时载入。用户明确要求切换桌面时，才从 `targets` 选择屏幕并执行 `apply <id> --display <target-id>`。应用会停止冲突的轮换队列。
