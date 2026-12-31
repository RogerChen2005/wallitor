# <img src="wallitor-gui/src/assets/logo.svg" width="40" alt=""> Wallitor

[![GitHub Stars](https://img.shields.io/github/stars/r3turNO/wallitor?style=flat&logo=github&label=Stars&color=c58a05)](https://github.com/r3turNO/wallitor/stargazers)
[![最新版本](https://img.shields.io/github/v/release/r3turNO/wallitor?style=flat&label=Release&color=1677df)](https://github.com/r3turNO/wallitor/releases/latest)
[![发布附件下载次数](https://img.shields.io/github/downloads/r3turNO/wallitor/total?label=Downloads&color=0d9488)](https://github.com/r3turNO/wallitor/releases)
[![Windows 构建状态](https://img.shields.io/github/actions/workflow/status/r3turNO/wallitor/build-windows.yml?event=push&label=Windows)](https://github.com/r3turNO/wallitor/actions/workflows/build-windows.yml)

Wallitor 在 Windows 桌面图标后播放本地视频和 HTML 动态壁纸。可以给每块屏幕设置不同壁纸，也可以多屏同图或跨屏铺满。游戏全屏或应用窗口最大化时，壁纸可自动暂停。

[English](README.md) · [下载 Windows x64 版](https://github.com/r3turNO/wallitor/releases/latest) · [文档](https://wallitor.cast1e.top/docs/) · [创意工坊](https://wallitor.cast1e.top/workshop/) · [HTML 壁纸 API](docs/html-api-cn.md) · [从源码构建](#在-windows-x64-上构建)

![Wallitor 壁纸库居中显示在「春溪垂钓」壁纸上](.github/images/wallitor-zh-CN.png)

## 与其他开源动态壁纸项目对比

[Wallitor 1.3.2 安装包](https://github.com/r3turNO/wallitor/releases/tag/1.3.2)只有 **5.45 MiB**（5,716,842 字节）。视频和 HTML 共同使用系统 WebView2。图形界面与 [JSON 命令行](docs/agent.md)共用同一个可执行文件，本地 Agent 可以离线校验项目、按 ID 更新壁纸，再应用到指定屏幕。

| 项目与版本 | Windows 下载文件 | 适用场景 |
| --- | --- | --- |
| [Wallitor 1.3.2](https://github.com/r3turNO/wallitor/releases/tag/1.3.2) | x64 安装包 **5.45 MB** · 便携 ZIP **7.81 MB** | 在限制网络请求的沙盒中播放本地 HTML 项目，逐张调整个性化参数，查看各屏触发暂停的应用。 |
| [Lively Wallpaper 2.2.1.0](https://github.com/lively-community/lively/releases/tag/v2.2.1.0) | 完整安装包 `lively_setup_x86_full_v2210.exe` **208 MB** | 播放网页和视频，可选不同播放器和视频滤镜。 |
| [AutoWall 1.13](https://github.com/SegoCode/AutoWall/releases/tag/1.13) | `AutoWall.zip` **274 MB** | 播放 GIF、视频和网页，可通过配置文件调整 mpv。 |

表中大小沿用各版本 GitHub 附件的标注。请将安装包与安装包、ZIP 与 ZIP 对比。各项目捆绑的引擎、运行库和示例不同，数据不含单独安装的依赖，不能据此判断安装占用、内存或 GPU 开销。

### 近期更新

**1.5.0 · 创意工坊** 在客户端浏览今日推荐、下载榜和最新投稿，或从[工坊网站](https://wallitor.cast1e.top/workshop/)打开作品。下载无需登录，登录后可发布、更新和评价壁纸。新安装的壁纸库从空库开始，七张示例可按需下载。升级保留已有壁纸和本地修改。多选支持批量删除，正在播放的壁纸会跳过。

**1.4.1** HTML 壁纸可通过 [`playback.viewport`](docs/html-api-cn.md#只绘制可见区域) 读取播放器的物理像素尺寸和缩放后的可见区域。指针交互可以单独开启，也可与内置拖尾同时使用。主窗口在支持的 Windows 系统上使用云母材质。

**1.4.0** 试试[潮汐时钟](examples/tide-clock.html)，或用[只读 HTML API](docs/html-api-cn.md) 创作壁纸。画面可以跟随 Windows 强调色、时间格式和辅助功能设置，显示系统运行时长，避开任务栏，或跟着低音起伏。壁纸还能读取暂停原因和动画帧率，无法获知前台应用名称。

新导入时，只有 HTML 入口文件声明的可选数据默认开启。Rust 按需采样。在 **个性化 → 数据权限** 中可逐项关闭或全部撤销。

**1.3.4** 重新添加[海风渔村](examples/fishing-village.html)，即可调整景深强度和镜头视差。给新版[流光](examples/bloom.html)选择 **桌面图标 → 由壁纸避让**，光带会绕开图标。多屏同图时开启 **跨屏联动**，即可拼接连续画面。详见[个性化与数据权限](docs/personalization.md)和[开发记录](docs/development-1.3.3-1.3.4.md)。

**1.3.3** 支持选择[桌面挂载方式](docs/desktop-host.md)、逐屏查看疑似遮挡，并可[同时预览多个尺寸的 HTML 壁纸](docs/agent.md)。安装了 uv 和 Edge 的开发者可在安装目录执行以下命令。

```powershell
uv run .\skills\wallitor\scripts\preview.py .\skills\wallitor\templates\comet --size 1280x720 --size 720x1280 --watch
```

## 安装与首次使用

在[发布页](https://github.com/r3turNO/wallitor/releases)的 **Assets** 中选择文件。两种版本都需要 WebView2 运行时和 x64 版 Microsoft Visual C++ 运行库。

| Windows x64 版本 | 使用方式 |
| --- | --- |
| 安装包 · `Wallitor_*_amd64-setup.exe` | 在中文或英文向导中完成安装，仅供当前用户使用。 |
| 便携包 · `Wallitor_*_amd64.zip` | 将完整压缩包解压到可写目录，保留同目录的 `wallitor-core.dll`，运行 `wallitor-gui.exe`。 |

1. 点击侧边栏底部的齿轮，在 **设置 → 常规 → 语言 / Language** 选择 **简体中文** 或 **English**。应用默认使用简体中文，安装向导的语言单独选择。切换后主窗口和托盘菜单立即生效，已有壁纸名称、描述和队列保持不变。
2. 启动后默认打开 **壁纸库**。按空库提示进入 **创意工坊**，或从侧边栏打开工坊。选中壁纸，核对权限后点击 **下载到壁纸库**，无需登录。离线时可在 **壁纸库 → 添加壁纸** 中导入本地视频、可信的 HTML 文件或项目文件夹。
3. 在 **壁纸库** 中点击封面，选择目标屏幕，再点 **应用壁纸**。卡片上的播放键可直接切换并保持窗口打开。详情中还可设置本次静音和应用后是否最小化。
4. 关闭窗口后，程序继续在系统托盘运行。左键单击托盘图标显示主窗口。右键菜单可暂停或恢复播放、静音、切换下一张、重新适配屏幕、打开设置或退出。

### 壁纸示例

七张示例壁纸均可从 **创意工坊** 按需下载。全新安装时壁纸库为空，升级会保留已有壁纸和本地修改。创作者仍可使用仓库中的[示例源码](examples)和[本地 Agent 模板](skills/wallitor/templates)。

[潮汐时钟](examples/tide-clock.html) 会随 Windows 主题切换明暗，显示 CPU 和内存使用率。开启音频频谱后，新版示例的玻璃环随低音律动，秒刻度显示频谱。**动态预览** 使用模拟数据。在浏览器中单独打开[示例文件](examples)无法读取 Wallitor 的系统数据。

新版[海风渔村](examples/fishing-village.html) 的主体可按屏幕物理分辨率绘制，最高支持 4K UHD。确认 **个性化 → 壁纸属性 → 指针位置** 已开启，将镜头视差调到大于零，即可体验鼠标视差。拖尾可以关闭，也可选用内置样式。鼠标离开桌面时恢复自动运镜。

[![潮汐时钟中的模拟频谱和系统读数](wallitor-gui/src/assets/examples/tide-clock.jpg)](examples/tide-clock.html)

| [卡冈图雅 · WebGL 2，支持回退到 Canvas](examples/gargantua.html) | [海风渔村 · 景深与视差](examples/fishing-village.html) |
| --- | --- |
| ![黑洞周围的发光吸积盘](wallitor-gui/src/assets/examples/gargantua.jpg) | ![灯塔旁的渔船](wallitor-gui/src/assets/examples/fishing-village.jpg) |
| [春溪垂钓 · 像素画](examples/spring-creek.html) | [极光湖畔 · 北极光](examples/aurora.html) |
| ![在樱花树下垂钓](wallitor-gui/src/assets/examples/spring-creek.jpg) | ![山间湖泊上空的极光](wallitor-gui/src/assets/examples/aurora.jpg) |
| [暮秋灯舟 · 黄昏水乡](examples/autumn-canal.html) | [流光 · 动态 3D 丝带](examples/bloom.html) |
| ![秋日运河上的灯舟](wallitor-gui/src/assets/examples/autumn-canal.jpg) | ![光影沿着起伏的丝带流动](wallitor-gui/src/assets/examples/bloom.jpg) |

下载新版示例后，可在 **个性化 → 壁纸参数** 中试用 1.4.1 的交互选项。除保留像素画网格的「春溪垂钓」外，其余六张示例会按播放器物理尺寸绘制，像素预算最高为 4K UHD。这六张示例可分别开启 **节能渲染** 来降低预算。软件渲染时分辨率可能更低。

- **流光** 和 **卡冈图雅** 使用音频节拍，支持 WebGL 2 和 Canvas 2D。流光可调速度和亮度，关闭「跟随系统强调色」后可手动选色。若想用鼠标控制卡冈图雅的视角，请允许壁纸读取指针位置，并开启「指针视角」。
- **极光湖畔** 只让星空随当地时间变化，极光保持原有节奏。**暮秋灯舟** 随暮色逐盏点灯，时间和系统主题可以分别控制。
- **春溪垂钓** 根据桌面图标矩形引导锦鲤游向空出的水面，不读取鼠标坐标。

## 使用指南

### 壁纸库

- 通过侧边栏切换壁纸库、收藏、文件夹、屏幕管理和设置页面。各页独立保留搜索和筛选条件。窗口宽度达到 1160 逻辑像素时，右侧常驻所选壁纸的预览和个性化控件。
- 在 **文件夹 → 新建文件夹** 里输入名称并选入壁纸。每个文件夹按默认排序预览前三张壁纸。分类仅写入壁纸配置，不移动磁盘文件。移走最后一张后，空文件夹会自动消失。
- 单击选中文件夹，双击或按 **Enter** 打开。右键或按 **Shift+F10** 打开菜单，可以移入壁纸、重命名或解散文件夹。解散后壁纸回到「未分类」。选中文件夹或聚焦壁纸卡片时按 **F2** 可以修改名称。
- 在壁纸库、收藏或打开的文件夹里，使用排序旁的布局按钮切换大图、紧凑和列表。选择会自动保存，与 **设置 → 外观** 同步。默认排序在设置里调整，页面上的临时排序只在本次运行期间生效。
- 在 **界面字体** 中搜索并预览 Windows 已安装的字体，选择 **系统默认** 即可恢复。程序只将字体名称写入 `settings.json`。字体缺失时自动回退，HTML 壁纸仍使用各自的字体。
- 拖入视频或单文件 HTML。单个文件可先编辑，多个文件可确认清单后批量导入，部分失败时只需重试失败项。支持 MP4、WebM、MKV、TS 和 FLV，实际播放取决于 WebView2 可用的解码器。
- 点击 **选择 HTML** 导入 UTF-8 编码的 `.html` 或 `.htm`，上限 20 MiB。脚本和样式需内联，图片可嵌入为数据 URL，或使用 Canvas、WebGL 绘制。单文件导入只复制所选文件。页面在沙盒中执行 JavaScript，仍会占用 CPU 和内存，请只使用可信内容。
- 按 **Ctrl+F** 搜索标题、文件名、描述、类型和标签，按 **Esc** 清空搜索词。点星标收藏，输入标签后按 **Enter** 确认。搜索可与类型、收藏和标签筛选组合使用。从设置返回时会恢复搜索、排序和滚动位置。刷新会同时更新壁纸库和显示器列表。
- 主窗口最小为 800 × 600 逻辑像素，壁纸窗口按目标屏幕调整。点 **停止播放** 可关闭当前壁纸。删除条目会移除库内副本和封面，原始文件保留。

### 屏幕与轮换

在壁纸库下方选择目标，或打开 **屏幕布局与播放状态** 点选屏幕。选择目标后，现有壁纸继续播放，直到应用新壁纸或启动队列。

| 目标 | 播放方式 |
| --- | --- |
| 屏幕 1、屏幕 2 等 | 在单块屏幕上独立应用或停止壁纸。 |
| 多屏同图 | 每块屏幕分别适配同一张壁纸，各自独立播放，只有主屏可以发声。 |
| 跨屏铺满 | 一张壁纸覆盖全部屏幕的外接矩形。错位屏幕之间的空隙会隐藏部分画面。切换到单屏播放会替换原跨屏布局。 |

每块屏幕及每种多屏模式都有独立的 **轮换队列**。将鼠标移到卡片上或用键盘聚焦，即可加入或移出队列。在队列中可按播放顺序多选封面，全选仅作用于当前搜索结果。拖动手柄或点击上下箭头可调整顺序。

至少添加两张壁纸，设置 1–1440 分钟的间隔，点击 **开始轮换**。**暂停轮换** 会保留当前壁纸。**下一张** 可跳过当前项。托盘优先使用当前选中的运行中队列，若只有一条可用队列则使用该队列。手动暂停全部壁纸或无法确定目标时，托盘的 **下一张** 不可用。

已启用的队列会在下次启动时继续运行。手动应用或停止壁纸会停用冲突的队列。轮换时会跳过失效的条目。切换失败时，原壁纸继续播放。

### 暂停与性能

在 **设置 → 性能** 调整播放策略。点击播放状态可查看每块屏幕的壁纸和暂停原因。使用配套 DLL 时，若能读取触发窗口的标题和程序名，界面也会显示这些信息。窗口详情仅在本机内存中保留。

- **全屏时自动暂停** 和 **最大化时自动暂停** 默认都开启。旧版单个暂停选项会沿用到这两项。若希望在最大化的编辑器中工作时壁纸继续播放，可仅开启全屏暂停。设置立即生效，两项都关闭后停止轮询窗口。
- 播放器约每秒检查一次所在屏幕。整体透明度为零的覆盖层会被忽略，其下的窗口仍参与判断。跨屏壁纸在每块屏幕都满足已启用的窗口条件时暂停。
- 点击触发窗口旁的 **忽略此应用**，或在设置中的 **暂停例外** 选择程序、输入 `player.exe` 或移除条目。仅保存程序文件名，按完整名称匹配，忽略大小写，对所有屏幕生效。其他窗口和电池规则仍有效。
- **电池供电时暂停** 默认关闭。开启后，使用电池也会推迟轮换。电源状态未知时不会因此暂停。所有暂停条件解除后恢复播放。
- **暂停全部壁纸** 会冻结轮换倒计时，恢复后从剩余时间继续。手动暂停和全局静音仅在本次运行生效。取消全局静音会保留各屏原来的静音选择。托盘和播放状态面板均可操作。
- **帧率上限** 默认不限，可选择 15、24、30 或 60 FPS，限制视频画面呈现和 HTML 的 `requestAnimationFrame` 回调。WebView2 仍按正常速度解码。按屏幕物理尺寸绘制画布有额外开销，暂停时会释放画布。CSS 动画和自定义定时器仍按各自频率运行。

### 恢复与诊断

**设置 → 常规 → 启动时恢复上次的壁纸** 默认开启，会记住壁纸库 ID、屏幕布局、静音选择和当前轮换项。恢复队列后重新计算轮换间隔。关闭此项会清除布局记录，开机自启与已启用的轮换队列独立生效。

Wallitor 每 10 秒及主窗口重新获得焦点时检查屏幕布局。休眠唤醒或显示器变化后会重新适配，并在约 5 秒后复查。拔掉显示器会关闭对应播放器。重新连接相同 Windows 设备名的屏幕时，恢复之前的壁纸和静音选择。换接口可能改变设备名。停止全部播放、删除该壁纸或更换布局会清除相应的恢复记录。

资源管理器重启后会重新挂载壁纸。播放器意外退出或多次无响应时会自动重建，反复失败时延长重试间隔。可从托盘选择 **重新适配屏幕** 立即重试。在 **设置 → 版本与诊断 → 导出报告** 可保存本地 JSON，包含屏幕与播放状态、本次运行最近 120 条以内的事件，排除文件路径、窗口标题和程序名。报告只保存在本地。

### 更新与本地文件

Wallitor 会在启动时匿名检查 GitHub 正式版，离线时静默跳过。在 **设置 → 版本与诊断** 可关闭启动检查，或点 **立即检查**。发现新版后，单击标题栏下载按钮或设置中的 **更新至 …** 即可开始更新。便携版和缺少公钥的版本会打开 GitHub 发布页。

升级前请从托盘 **退出**，备份 `wallitor-gui.exe` 旁的以下两项。若更换目录，请一并复制到新位置。升级便携版时请替换完整程序包，确保 EXE 与 DLL 匹配。旧版 DLL 缺少暂停例外和窗口详情支持。

| 路径 | 内容 |
| --- | --- |
| `settings.json` | 语言、偏好、屏幕分配和轮换队列 |
| `resource/<id>/` | 每张壁纸的 `config.json`、可选封面，以及 `res/` 下的导入文件。请备份整个 `resource` 目录。 |

HTML API 授权保存在 `%LOCALAPPDATA%\Wallitor\permissions-v1.json`，仅适用于当前 Windows 用户和壁纸库。迁移壁纸库或替换壁纸后，请重新核对权限。

设置文件无法读取时，保存和启动轮换会暂停。修复文件后点 **重试读取**。也可选择 **备份并重置**，将原始文件另存为 `settings-*.json.bak`，恢复默认偏好并清空队列。壁纸库会保留。

## 1.3.1 稳定性改进

- 壁纸 ID 取自 `resource/<id>/` 的目录名。分类请使用壁纸库内的文件夹功能。手动移动后，恢复原目录名和相对路径，再刷新壁纸库。暂时不可用的条目会保留原来的屏幕关联和轮换时间。
- GUI 和 CLI 共用同一套扫描逻辑。个别条目损坏时跳过并计数，整库读取失败时显示上次结果和警告。删除前请先移出无关文件。程序先在同一磁盘上暂存待删除目录，清理中断后会在后续扫描时重试。
- Windows 确认没有显示器或连续查询失败时，会暂停播放和轮换。重新接入后保留手动暂停、静音状态。桌面挂载失效时会尝试修复，遇到其他壁纸软件遮挡时不会强行置顶。
- 在 **设置 → 版本与诊断** 底部点击 **GitHub 仓库**，可用默认浏览器打开项目主页。

## 创意工坊

客户端和[网页版创意工坊](https://wallitor.cast1e.top/workshop/)的 **首页** 均提供今日推荐、今日榜和最新投稿。在[全部壁纸](https://wallitor.cast1e.top/workshop/all/)中可以组合关键词和标签筛选。在网页详情中选择「在 Wallitor 中打开」，即可在客户端查看权限并确认下载。最新版本和历史版本都无需登录。

[注册](https://wallitor.cast1e.top/workshop/register/)需要通过邮箱验证，忘记密码时可通过绑定的邮箱[重置密码](https://wallitor.cast1e.top/workshop/reset/)。登录后可以打 1 到 5 星，评论可留空。修改评分会替换自己的旧评分。作者可以为作品选择 1 至 5 个标签。登录后可从[我的作品](https://wallitor.cast1e.top/workshop/mine/)进入已发布的作品，上传新版本。

多文件项目先在本地构建，资源使用相对路径。Vite 项目可以运行 `vite build --base ./`。把构建产物压成 ZIP，上传后选定 HTML 入口。脚本、样式、图片和字体放在入口目录或它的子目录内，工坊会把支持的文件打包成 [.wallitor v2 项目](docs/wallpaper-package.md)。发布前请检查压缩包中是否含有私密文件。

使用支持工坊的 Windows 安装版可从浏览器直接唤起客户端。便携版用户可以打开左侧「创意工坊」浏览，或将「复制工坊链接」得到的地址粘贴到「添加壁纸」。在「工坊源」中可填写受信任的 HTTPS 镜像地址，留空恢复官方源。点击客户端创意工坊右上角的「发布」，即可在默认浏览器中打开投稿页。开启启动检查后，客户端只检查来自当前源的关联壁纸，更新前会要求确认。详见[工坊项目说明](workshop/README.md)。

## 壁纸项目与个性化

### 动态预览与个性化

放大窗口后，右侧常驻屏幕布局和壁纸详情。较窄时，详情显示在抽屉中。选择封面，点 **动态预览** 试用效果。**保存效果** 会更新所有正在播放同一壁纸的屏幕。应用壁纸时也会保存改动。

- 可调整画面缩放、位置和 HTML 壁纸声明的参数。视频还支持音量、播放速度和显示方式。
- **数据权限** 列出 HTML 壁纸请求的可选数据。开关立即生效。重新开启音频频谱、音频节拍或单个图标位置时需要确认。详见[权限与隐私](docs/html-api-cn.md#权限与隐私)和 [TypeScript 类型声明](skills/wallitor/wallitor.d.ts)。
- 新导入的 HTML 壁纸在 **个性化 → 壁纸属性** 中默认开启图标避让、跨屏联动和指针位置。已有壁纸保留原设置。拖尾默认关闭。选择 **由壁纸绘制** 且不透明度大于零时，自绘拖尾也需要指针位置。桌面采样每秒最多 30 次，暂停后停止为该壁纸采样。详见[个性化与 HTML 事件](docs/personalization.md)。
- 多选后可批量收藏、移入逻辑文件夹、加入队列或删除。批量删除前可核对清单，正在播放的壁纸会跳过。轮换支持顺序、随机和按每天的本地时间切换。全局快捷键可显示主窗口、暂停或恢复、静音或切换下一张。

### HTML 项目

选择 **HTML 文件夹**，指定包含 `index.html` 的目录。可用相对路径引用本地 CSS、JavaScript、图片和字体。含入口在内最多 256 个文件，单个不超过 20 MiB，总计不超过 50 MiB。单独选择 `index.html` 只会导入该文件。可试用 [Comet 目录项目](skills/wallitor/templates/comet/)或[单文件模板](skills/wallitor/templates/wallpaper.html)。

页面在沙盒中运行，外部请求被阻止，`fetch` 和 XHR 也无法读取本地数据。请将数据嵌入 HTML 或脚本。壁纸按全屏、无需点击的方式设计。暂停时，Wallitor 会挂起动画帧回调和运行中的 CSS 动画。若使用自定义定时器，请在 `window` 上监听 `wallitor:pause` 和 `wallitor:resume`，恢复后重置时间差。

### 命令行与本地 Agent

安装版和便携版的图形界面与命令行都使用 **同一个 `wallitor-gui.exe`**。不带参数运行可打开主窗口，传入 `--tray` 可启动到托盘，传入子命令则返回一个 UTF-8 编码的 JSON 对象。在应用目录打开 PowerShell，将输出通过管道传给 `ConvertFrom-Json`，让终端等待命令结束并读取结果。

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
(& $exe --help | ConvertFrom-Json).usage
(& $exe import --help | ConvertFrom-Json).usage
& $exe validate .\skills\wallitor\templates\comet | ConvertFrom-Json
& $exe list | ConvertFrom-Json
```

`--help`、`--version` 和 `validate` 可离线运行，不启动图形界面。`list`、`displays`、`import`、`update`、`apply` 和 `export` 会复用已运行的 Wallitor，或用同一程序加 `--tray` 启动托盘进程。若 Wallitor 已运行，请使用该实例所在目录的程序。命令失败时，退出码非零，返回 `ok: false`。

将随包提供的 [Agent 技能](skills/wallitor/SKILL.md)交给本地 Agent，即可导入副本并按 ID 更新。HTML 修改会在下次 `apply` 时显示。替换视频前，请先停止对应的播放。详见 [CLI 使用指南](docs/agent.md)和 [`.wallitor` 壁纸包格式](docs/wallpaper-package.md)，可分享资源、自定义封面和个性化效果。

### 下载进度与自动更新

已发布的 1.3.0 安装包及更早版本需要先手动升级到内置更新公钥的版本。带更新验证公钥的当前用户安装版支持应用内下载和安装。**后台自动更新** 默认关闭，可在 **设置 → 版本与诊断** 中与启动检查一起开启。

- 悬停标题栏进度环，可查看已接收的字节数和验证状态。**暂不更新** 会取消传输或丢弃已验证的安装包，标题栏恢复下载按钮。再次单击可重新下载，仅授权本次更新，原偏好保持不变。
- 签名和版本验证通过后，自动更新会等到空闲 30 秒且进行中的操作结束。手动授权的更新只需等当前操作结束。程序随后退出、安装并重启。原先隐藏或最小化的窗口会回到托盘。
- 便携版和未配置公钥的版本会打开 GitHub 发布页。下载、验证或启动安装器失败时保留手动下载链接，验证未通过的安装包不会运行。详见[自动更新指南](docs/automatic-updates.md)。

## 在 Windows x64 上构建

安装 Visual Studio 2022 并选择“使用 C++ 的桌面开发”（v143 和 Windows SDK），另需 Rust 1.101 或更高版本的 MSVC 工具链、WebView2 运行时、Node.js 24 和 [package.json](wallitor-gui/package.json) 指定的 pnpm 版本。在 Visual Studio 开发者 PowerShell 中，从仓库根目录构建集成命令行的应用和原生 DLL。

```powershell
msbuild wallitor-core\wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
Set-Location wallitor-gui
pnpm install --frozen-lockfile
pnpm build
cargo build --locked --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol
Copy-Item ..\wallitor-core\x64\Release\wallitor-core.dll src-tauri\target\release\
```

在 `wallitor-gui` 目录运行 `.\src-tauri\target\release\wallitor-gui.exe`。开发时创建 `src-tauri\target\debug`，将 DLL 复制到该目录，再运行 `pnpm tauri dev`。

[语言文件](wallitor-gui/src/i18n)中的 `zh-CN` 和 `en` 使用相同的键名和命名占位符。原生命令和播放器返回错误码，由主窗口翻译。修改标题栏和网站图标使用的 [SVG 标识](wallitor-gui/src/assets/logo.svg) 后，运行 `pnpm icons` 重新生成程序、主窗口和托盘图标。界面控件使用 [Lucide](https://lucide.dev/)，便携包中需保留[许可证](LICENSE-lucide.txt)。 [GitHub 图标](wallitor-gui/src/assets/github.svg)取自 [Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/icons/github.svg)，随应用本地加载。

### 检查与打包

在 `wallitor-gui` 目录执行以下检查。前三项也可在其他系统上运行。前端测试会模拟 Tauri 事件和媒体元素。

```powershell
pnpm lint
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

发布前请在 Windows 实测桌面图标交互、HTML 与视频互换、切换失败时保留原播放、关闭自动暂停后恢复播放，以及停止并删除后保留源文件。在三种屏幕布局下测试短时间和长时间休眠，期间断开并重连外接屏。在未静音的多屏同图模式下切换主屏，确认声音随之切换。让同一屏幕的两个程序都最大化，忽略其中一个，确认另一个仍能触发暂停，最后移除例外。

从 **Actions → Build Windows packages → Run workflow** 可构建并检查双语 NSIS 安装包和便携 ZIP，使用 `wallitor-gui.exe validate` 校验全部随包 HTML 模板，并生成 `SHA256SUMS.txt`。手动运行只上传未签名的构建产物，即使选中标签也一样。

两种包共用 [installer.conf.json](wallitor-gui/src-tauri/installer.conf.json) 的目录映射，递归收录 `skills/wallitor/` 和 `docs/` 的内容。请将草稿和私人文件存放在这些目录之外。

本地完成 Release 构建后，在 `wallitor-gui` 目录使用 PowerShell 7.2 或更高版本打包，7-Zip 需安装在 Program Files 下。脚本要求使用新的工作目录，三个分发文件位于其 `assets` 子目录。两种包均包含 `wallitor-gui.exe`、`wallitor-core.dll`、许可证、指南、Agent 技能和模板。

```powershell
pnpm tauri bundle --bundles nsis --config src-tauri/installer.conf.json
./scripts/package-windows.ps1 -WorkDirectory (Join-Path $env:TEMP ("Wallitor-" + [guid]::NewGuid()))
```

### 发布正式版

只有推送**新建的 `X.Y.Z` 标签**才会发布，标签不带 `v` 前缀。推送分支、合并 PR 或手动打包均不会触发发布。标签版本须与 `wallitor-gui/package.json`、`wallitor-gui/src-tauri` 中的 `tauri.conf.json` 和 `Cargo.toml` 一致。检查通过后，[工作流](.github/workflows/build-windows.yml)会上传安装包、便携 ZIP 和校验文件，自动生成发行说明。已有 Release 保持不变。

标签构建前设置 `TAURI_UPDATER_PUBLIC_KEY`，将私钥和密码存入受保护的 `wallitor-updater` 环境。标签所指提交已合入 `main` 且通过[签名验证](docs/automatic-updates.md)后，发布页会额外提供 `latest.json` 和安装包的 `.sig`。缺少密钥、公钥变更或签名失败会中止发布。更改公钥后需要重新运行包括打包在内的所有任务。Windows 发布者签名单独处理。

合并版本变更后，确认 `origin/main` 指向预期提交且新版本号尚未使用。在仓库根目录用 Git Bash 等 POSIX shell 执行以下命令。

```sh
git fetch origin main
version=$(git show origin/main:wallitor-gui/package.json | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).version")
git tag -a "$version" origin/main -m "Wallitor $version" &&
  git push origin "refs/tags/$version"
```

## 贡献与许可

请遵循[开发规范](AGENTS.md)。可复用的通用功能优先使用标准库、框架和已有依赖。需要新增依赖时，优先选择持续维护的成熟库，避免重复造轮子。

欢迎提交 Issue 和 PR。报告播放问题时，请附上 Windows 与 WebView2 版本、显示器布局、视频格式和复现步骤。另见[原生核心与 Rust 迁移评估](docs/core-rust-assessment.md)。

Wallitor 使用 [Tauri](https://github.com/tauri-apps/tauri)、[Vite](https://github.com/vitejs/vite)、[Vue](https://github.com/vuejs/core) 和 [Pinia](https://github.com/vuejs/pinia)。请参阅[根目录 MIT 许可证](LICENSE)及 [wallitor-core 的 AGPLv3 许可证](wallitor-core/LICENSE.txt)。
