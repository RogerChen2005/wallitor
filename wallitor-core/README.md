# wallitor-core

Wallitor 使用 C++ 动态库将播放器挂到 Windows 桌面，并检测播放器所在屏幕上的最大化和全屏窗口。请在安装了 Visual Studio 2022 C++ 桌面开发工具和 Windows SDK 的开发者命令提示符中，从本目录执行以下命令。

```powershell
msbuild wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
```

将 `x64\Release\wallitor-core.dll` 与同版 x64 的 `wallitor-gui.exe` 放在一起。项目已链接 Windows SDK 的 `Dwmapi.lib`。1.1.0 引入带目标矩形的挂载接口和跨屏检测，升级时请同时替换两个文件。旧版的 `set_wallpaper_hwnd` 和 `any_maximized` 不再导出。

## 显示器与电源

主窗口调用 `list_displays` 读取 `{ id, x, y, width, height, primary }` 数组。原点在主屏左上角，所有尺寸和坐标均以物理像素计，左侧或上方的副屏可以有负坐标。`id` 来自 Windows 的显示设备名，例如 `\\.\DISPLAY2`。显示器枚举顺序变化不影响按名称查找。更换显卡、接口或驱动后，Windows 可能重新分配名称。

播放器窗口标签以 `wallitor_video_playback-` 开头，后接一个或多个小写英文字母或数字。播放器调用 `set_wallpaper({ displayId })` 时，Rust 在当前布局中重新查找目标，若设备已断开会返回错误。保留标签 `wallitor_video_playback-span` 和目标 `span` 用于单个播放器跨屏展示。跨屏矩形包含所有屏幕的最小外接矩形，屏幕错位产生的空白区域不可见。

主窗口和播放器均可调用 `power_status`。每次查询都会重新读取 Windows 的 `GetSystemPowerStatus`。`onBattery` 表示是否正在使用电池供电，`percent` 返回 0 到 100 的整数。没有电池时分别返回 `false` 和 `null`。未知的字段返回 `null`，查询失败时两个字段均为 `null`。

## DLL 接口

所有函数都使用 C 调用约定，接收当前进程内的播放器窗口句柄。调用线程需启用按显示器感知 DPI 的模式。Rust 在调用结束后恢复线程原有的 DPI 设置。

| 函数 | 返回值 |
| --- | --- |
| `BOOL set_wallpaper_rect(HWND player, const RECT* target)` | 将物理屏幕矩形映射到 `WorkerW` 客户区。首次挂载或重新定位成功返回非零值。 |
| `BOOL wallpaper_attached(HWND player, const RECT* target)` | 只读检查当前桌面的挂载关系和客户区四边的物理位置，允许两像素误差。支持两种挂载方式。 |
| `DWORD set_wallpaper_backend(HWND player, const RECT* target, DWORD backend, DWORD flags)` | 按首选策略执行一次挂载尝试。返回成功、失败或等待外壳就绪，重试由 Rust 调度。 |
| `DWORD wallpaper_desktop_status(HWND player, const RECT* target)` | 只读获取实际父窗口类型、挂载状态和可能的同层遮挡，详见[桌面兼容性与测试](../docs/desktop-host.md)。 |
| `DWORD wallpaper_coverage(HWND player)` | 返回播放器所在屏幕的 32 位掩码。句柄或显示器无效时返回 0。 |
| `DWORD wallpaper_span_coverage(HWND player)` | 汇总所有显示器的覆盖情况。任何一屏未被覆盖时返回 0。 |

| 值 | 含义 |
| --- | --- |
| 0 | 未检测到符合条件的窗口 |
| 1 | 最大化窗口 |
| 2 | 全屏窗口 |
| 3 | 不同窗口分别满足最大化和全屏条件 |
| 4 | 仅跨屏模式使用。每屏都被覆盖，但没有一种覆盖类型同时满足所有屏幕 |

布局稳定时，播放器约每分钟通过 `set_wallpaper({ displayId, backend, probe: true })` 检查挂载。检测到宿主、层级、位置或设置的目标模式不匹配时才重新挂载，不重载媒体。疑似遮挡本身不触发重新排序。未导出任何检查接口的旧版 DLL 保留原有心跳和显示事件响应，不触发周期性重挂。

跨屏模式先对各屏幕的掩码按位取交集。例如两屏分别为 3 和 2，返回 2，只要启用全屏暂停便可暂停。若分别为 1 和 2，返回 4，只有两个暂停选项都开启才暂停。播放器通过同一个 `wallpaper_coverage` 命令读取 `{ maximized, fullscreen, mixed }`。

检测会跳过隐藏、最小化、DWM 隐藏的窗口，以及桌面外壳、任务栏和 Wallitor 自身。对于分层窗口，若系统报告整窗透明度为零（`LWA_ALPHA`），即使窗口仍有可见标志也会跳过。不会仅凭窗口类名或分层样式排除正常应用。

最大化按窗口主要所在屏幕判断。全屏要求客户区覆盖播放器所在屏幕的四条边，每侧容许两像素误差，支持负坐标和跨屏应用。全屏游戏、浏览器 F11 和全屏视频优先归入全屏。

任务栏自动隐藏时，工作区可能等于整屏。此时带常规边框的最大化窗口仍归入最大化。若两个窗口的客户区、边框和最大化标记完全相同，系统提供的这些信息无法区分应用内部的全屏模式。检测不计算窗口之间的逐像素遮挡。

## 几何分类测试

测试仅依赖标准 C++。在本目录使用 Visual Studio 开发者 PowerShell 运行以下命令。

```powershell
cl /nologo /EHsc /W4 /WX /std:c++17 tests\coverage.cpp /Fe:coverage-test.exe
.\coverage-test.exe
```

Linux 或安装了 GCC 的环境也可以运行测试。

```sh
g++ -std=c++17 -Wall -Wextra -Werror tests/coverage.cpp -o coverage-test
./coverage-test
```

## Windows 桌面验证

1. 将副屏放在主屏左侧或上方，两块屏幕设为不同的缩放比例。分别设置独立壁纸，检查边缘是否对齐。调整屏幕布局，重新应用后检查位置。
2. 分别在两块屏幕上最大化窗口并切换浏览器 F11。再检查最小化、切换虚拟桌面和任务栏自动隐藏，确认只有播放器所在屏幕的匹配窗口触发相应策略。
3. 切换为跨屏壁纸。一屏全屏而另一屏未覆盖时应继续播放。再将另一屏的窗口最大化，验证只有两项暂停策略都开启时才暂停。
4. 笔记本接入和拔掉电源，检查供电状态和电量变化。在无电池的台式机上检查是否正确隐藏电量。

[接口和 Rust 迁移评估](../docs/core-rust-assessment.md) · [核心许可](LICENSE.txt)
