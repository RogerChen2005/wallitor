# wallitor-core

Wallitor 使用 C++ 动态库将播放器挂到 Windows 桌面，并检测播放器所在屏幕上的最大化和全屏窗口。请在安装了 Visual Studio 2022 C++ 桌面开发工具和 Windows SDK 的开发者命令提示符中，从本目录执行以下命令。

```powershell
msbuild wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
```

将 `x64\Release\wallitor-core.dll` 与同版 x64 的 `wallitor-gui.exe` 放在一起。项目已链接 Windows SDK 的 `Dwmapi.lib`。此次更新用 `wallpaper_coverage` 替换了旧的 `any_maximized`，升级时请同时替换两个文件。

## DLL 接口

两个函数都使用 C 调用约定，接收当前进程内的播放器窗口句柄。

| 函数 | 返回值 |
| --- | --- |
| `BOOL set_wallpaper_hwnd(HWND player)` | 挂载成功返回非零值。 |
| `DWORD wallpaper_coverage(HWND player)` | 返回下表中的 32 位掩码。句柄或显示器无效时返回 0。 |

| 值 | 含义 |
| --- | --- |
| 0 | 未检测到符合条件的窗口 |
| 1 | 最大化窗口 |
| 2 | 全屏窗口 |
| 3 | 不同窗口分别满足最大化和全屏条件 |

检测会跳过隐藏、最小化、DWM 隐藏的窗口，以及桌面外壳、任务栏和 Wallitor 自身。最大化按窗口主要所在屏幕判断。全屏要求客户区覆盖播放器所在屏幕的四条边，每侧容许两像素误差，支持负坐标和跨屏应用。全屏游戏、浏览器 F11 和全屏视频优先归入全屏。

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

在 Windows 桌面验证时，将播放器放到副屏，分别在两块屏幕上最大化窗口并切换浏览器 F11。再检查最小化、切换虚拟桌面和任务栏自动隐藏的场景，确认只有播放器所在屏幕的匹配窗口触发相应策略。

[接口和 Rust 迁移评估](../docs/core-rust-assessment.md) · [核心许可](LICENSE.txt)
