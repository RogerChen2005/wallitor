# 打包与分享壁纸

导出一份 `.wallitor` 文件，接收方就能导入作品、封面和已保存的个性化效果。每次导入都会创建新的壁纸库 ID，适合把作品发给他人试用。

## 从壁纸库导出

1. 在 **个性化** 中确认颜色、缩放等设置，点击 **保存效果**。
2. 右键点击壁纸卡片，选择 **导出壁纸包**，指定一个尚未使用的文件名。
3. 分享前检查文件名、描述、脚本和图片。文件夹项目会包含所有符合条件的资源，即使页面没有引用它们。建议只把要发布的文件放入项目目录。

| 随包发送 | 留在本机 |
| --- | --- |
| 媒体、项目资源、自选封面 | 视频自动截帧缓存 |
| 名称、描述、标签 | 收藏、文件夹、轮换队列、屏幕布局 |
| 已保存的兼容参数、内置拖尾、图标背景压暗 | 指针位置、自绘拖尾、由壁纸避让、跨屏联动的授权 |

从 1.4.0 起，[HTML API](api.md) 声明随源码保留，数据授权留在本机。导出不会改变作者的授权设置。每次导入都会创建新条目，默认开启 HTML 入口文件声明的可选数据。

## 离线检查收到的文件

在安装目录打开 PowerShell，运行以下代码。提示输入路径时，粘贴包含文件名的完整路径。

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
$file = Read-Host '壁纸包完整路径'
$result = & $exe validate $file | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$result.ok) { throw $result.error }
$result
```

校验不会执行网页脚本。HTML 在预览和应用时会运行 JavaScript，请先确认来源可信。打开 **添加壁纸 → 导入壁纸包**，选择文件并确认导入。应用壁纸前，可在 **个性化 → 数据权限** 中逐项关闭或全部撤销。

## 了解包的结构

Wallitor 使用 ZIP 封装。根目录的 `manifest.json` 使用 UTF-8，最多 256 KiB。自选封面最多 20 MiB，支持 JPEG、PNG、GIF 和 WebP。

| 格式版本 | 入口 | 内容限制 |
| --- | --- | --- |
| 1 | `wallpaper.html`、`wallpaper.mp4` 等 | 单文件 HTML 最多 20 MiB，视频最多 2 GiB |
| 2 | `project/index.html` | [目录项目](html.md)含入口最多 256 个文件、共 50 MiB，单个文件最多 20 MiB |

## 用命令行导出

在已定义 [Invoke-Wallitor 函数](agent.md)的 PowerShell 会话中，查到作品 ID 后即可导出到临时目录。最后一行会打印文件路径。

```powershell
(Invoke-Wallitor list).items
$id = Read-Host '壁纸 ID'
$file = Join-Path $env:TEMP ("Moon-" + [guid]::NewGuid() + ".wallitor")
Invoke-Wallitor export $id $file
Invoke-Wallitor validate $file
$file
```
