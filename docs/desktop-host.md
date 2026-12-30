# 桌面挂载与兼容性

Wallitor 在自己的播放器窗口中运行 WebView2。Windows 桌面图标视图和背景窗口由 Explorer 管理。Wallitor 不向 Explorer 注入代码，不隐藏图标，不对其他程序或系统窗口调用 `SetParent`、`SetWindowPos` 或 `ShowWindow`。创建背景窗口时使用的 `0x052C` 是 Explorer 的内部消息，Windows 更新可能改变其行为。

## 首选策略与实际挂载位置

全局设置保存在 `settings.json` 的 `desktop_backend` 字段。缺省值和未知字符串回退到 `auto`。检测依据是运行时窗口树和样式，Windows 版本号不参与选择。

| 设置 | 挂载策略 |
| --- | --- |
| `auto` | 优先挂在可用的 WorkerW 里。若它尚未出现，先等待。等待结束仍缺失，或 WorkerW 挂载失败且能恢复原状态时，可在符合条件的新版桌面上尝试 Progman。 |
| `workerw` | 只允许 WorkerW。经典桌面下查找含图标视图的顶层窗口，选择它后面的同进程 WorkerW。新版桌面下优先从 Progman 的图标视图之后寻找子 WorkerW。 |
| `progman` | 仅适用于新版分层桌面。播放器作为 Progman 的直接子窗口，处于 `SHELLDLL_DefView` 之后，若有背景 WorkerW 则在它之前。经典桌面缺少所需窗口结构时返回错误。 |

[原生选择与定位代码](../wallitor-core/desktop.cpp)从 `GetShellWindow` 获取宿主进程，核对 Progman、图标视图和 WorkerW 所属进程。背景 WorkerW 须可见、客户区覆盖目标矩形且不直接承载图标视图。启用 Progman 模式还要求 Progman 可见、覆盖目标、带 `WS_EX_NOREDIRECTIONBITMAP`，并直接拥有带 `WS_EX_LAYERED` 的图标视图。

## Win32 窗口修改

1. [Rust 播放器命令](../wallitor-gui/src-tauri/src/handler/apply.rs)只接受播放器窗口，核对跨屏模式。每次尝试都会重新取得调用窗口的句柄，确认仍是原窗口，在每显示器 DPI 感知上下文中按设备名重读物理矩形。HTML 无权传入 HWND 或目标坐标。
2. 在改动前保存父窗口、所有者、相邻窗口、原矩形、样式和扩展样式。显式去掉弹出和常规窗口样式，添加 `WS_CHILD`。Progman 模式需要分层子窗口。如果原窗口还没有 `WS_EX_LAYERED`，添加该位并设整窗 alpha 为 255。通过播放器自身的窗口属性记录这一变更。切回 WorkerW 时只清除 Wallitor 新增的分层位，保留渲染器已有的透明度设置。
3. 调用 [SetParent](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setparent)，并核实实际父窗口。用 `MapWindowPoints` 将目标物理矩形转换为父窗口坐标，支持负坐标。定位不激活窗口。已在正确层级时保留 Z 序。检查客户区四边，每边最多允许两像素的偏差，跨 DPI 首次定位偏移时再尝试一次。
4. 挂载失败时尝试恢复旧父窗口、样式、原位置及相邻关系。原窗口被销毁时无法保证恢复，原相邻窗口消失或拒绝插入时只恢复几何位置，不抢占其他窗口的层级。恢复失败则终止本次挂载。健康探测从不移动窗口。

[应用清单](../wallitor-gui/src-tauri/windows-app-manifest.xml)保留 Tauri 的 Common Controls v6 依赖，并声明 Windows 10 与 11 共用的 `supportedOS` ID，没有新增提升权限要求。微软说明[分层子窗口要求应用声明 Windows 8 或更高版本兼容性](https://learn.microsoft.com/en-us/windows/win32/winmsg/using-windows#using-layered-windows)。只更换 DLL 无法补齐旧 EXE 的声明。

## 有界重试与宿主变化

[重试调度](../wallitor-gui/src-tauri/src/handler/apply/desktop.rs)在 Tauri 的阻塞任务池中运行。一次请求首次尝试后最多再查 15 次，间隔 100 毫秒，最多主动等待 1.5 秒。找不到背景窗口但 Progman 已可用时，每个播放器在一次挂载请求中至多发送一次 `0x052C(0,0)`，`SMTO_ABORTIFHUNG` 的超时参数为 1000 毫秒。总耗时还包括系统调用和任务调度。设备离线、句柄变化和明确的挂载错误会提前中止。

成功挂载后通知[宿主事件监听器](../wallitor-gui/src-tauri/src/host_events.rs)。Explorer 窗口销毁事件、任务栏重建、显示器变更和唤醒均复用显示器刷新流程。若事件漏报，布局稳定时还有播放器健康检查。

## 只读诊断

`desktop_status({displayId})` 仅供播放器调用。返回的 `backend` 为检测到的 `workerw`、`progman` 或 `unknown`。布尔值 `attached` 表示父窗口和几何位置匹配，Progman 模式还要求层级正确。布尔值 `possibleOcclusion` 是保守的遮挡推测，独立于最大化或全屏暂停策略。

检查仅涉及播放器前面的桌面兄弟窗口。若 WorkerW 本身嵌入 Progman，也检查它和图标之间的窗口。扫描每段兄弟链最多 256 次，跳过 Explorer、Wallitor 自身、隐藏、最小化、DWM 隐藏及显式透明的窗口。分层窗口须有可确认的整窗不透明度 255 且无颜色键。单个候选窗口的客户区覆盖整个目标才标记。探测不读取标题、文件路径或进程名，不截图，不以此为由重排窗口。

区域裁剪、透明像素、多个窗口合计遮挡和仅遮住跨屏壁纸一部分的窗口都可能影响准确性。没有告警也不代表解码或像素输出正常。

## DLL 契约与旧版兼容

| 导出 | 含义 |
| --- | --- |
| `set_wallpaper_backend(HWND, const RECT*, DWORD backend, DWORD flags)` | `backend` 依次为自动 0、WorkerW 1、Progman 2。`flags` 位 0 允许发送创建消息，位 1 表示最后一次尝试。结果 0 失败、1 成功、2 等待宿主、3 已请求创建且仍需等待。 |
| `wallpaper_desktop_status(HWND, const RECT*)` | 低两位表示未知 0、WorkerW 1、Progman 2。位 2 表示已挂载，位 3 表示可能遮挡。 |

保留 [旧 DLL 入口](../wallitor-core/README.md)。新版 GUI 如缺少新导出，自动和 WorkerW 策略使用旧的单次挂载接口，显式 Progman 返回不兼容错误。能调用旧的 `wallpaper_attached` 时仍可读取 WorkerW 位置状态，无法提供遮挡推测。缺少只读接口时显示未知，不因轮询而反复修改桌面。

## 回归验证

在 Visual Studio 开发者 PowerShell 中从仓库根目录执行。下列 Windows 测试使用进程自己的隐藏窗口，不创建 Explorer 的 WorkerW，也不移动实际桌面窗口。

```powershell
cl.exe /nologo /EHsc /W4 /WX /std:c++17 /utf-8 /DUNICODE /D_UNICODE wallitor-core\tests\desktop.cpp /link /manifest:embed /manifestinput:wallitor-gui\src-tauri\windows-app-manifest.xml /out:desktop-test.exe user32.lib dwmapi.lib
.\desktop-test.exe
```

覆盖 WorkerW 和 Progman 之间的切换、排序、失败回滚、不激活窗口、渲染器已有透明度的保留。另有 [C++ 纯逻辑测试](../wallitor-core/tests/coverage.cpp)以及 [Rust 接口与重试测试](../wallitor-gui/src-tauri/src/handler/apply/desktop.rs)。真实桌面仍需在经典与分层布局上测试 Explorer 重启、混合 DPI、多显示器、视频及 WebGL 合成，以及其他壁纸软件的覆盖行为。
