# Wallitor 原生核心迁移评估

## 建议

1.0.1 继续使用 C++ DLL。下一次原生功能迭代前，建议在 Windows 10 和 11 上验证一个直接编译进 Tauri 的 Rust 原型。待桌面层级、失败恢复和自动暂停三类行为通过同一组桌面测试，再决定是否替换 DLL。

当前核心只有两个职责。它把播放器窗口放到桌面图标后面，并检测播放器所在屏幕的全屏和最大化窗口。两者都通过 Win32 实现，适合用 Rust 的 `windows` crate 封装。迁移后可省去单独的 Visual Studio 解决方案、部署 DLL 和动态查找符号的步骤。Windows 目标仍需 MSVC 工具链与 Windows SDK。

## 当前接口和兼容性

| 调用 | 1.0.1 的约定 |
| --- | --- |
| `invoke('set_wallpaper')` | Rust 从发起调用的 `wallitor_video_playback` 窗口获取 HWND，首次挂载成功返回 `true`。DLL 加载、版本或挂载失败时返回可展示的错误。 |
| `set_wallpaper_hwnd(HWND)` | C 调用约定，返回 32 位 Win32 BOOL。DLL 检查播放器所属进程并验证实际父窗口，不保存上次找到的 WorkerW。 |
| `wallpaper_coverage(HWND)` | C 调用约定，返回 32 位 DWORD。位值 1 表示最大化，2 表示全屏。不同窗口可以同时触发这两种情况。Tauri 命令 `wallpaper_coverage` 将其转换为两个布尔值。 |

1.0.0 的 `set_wallpaper(const char*)` 按窗口标题查找播放器。为防止同名窗口被挂载，1.0.1 删除了这个入口，并为接收 HWND 的函数单独命名。新旧 GUI 与 DLL 不能交叉使用。升级时请将同一版本、同一架构的 `wallitor-gui.exe` 和 `wallitor-core.dll` 一起替换。

## 迁移时的关键风险

- Explorer 使用的 `0x052C` 消息和 WorkerW 窗口层级没有稳定的公开契约。两种实现都要处理 Progman 子窗口和桌面图标后方的同级窗口。Explorer 重启后，旧 HWND 可能已失效，自动恢复需要单独实现。
- Rust 调用 Win32 时仍有 `unsafe` 边界。把枚举回调、句柄生命周期、`SetParent` 返回值与 `GetAncestor` 验证集中在 Windows 模块中。其他代码只暴露挂载和查询接口。
- 最大化按所属显示器判断，全屏按窗口客户区是否覆盖目标显示器判断。移植时应保留对最小化、隐藏和 DWM 隐匿窗口的过滤，复用[边界测试](../wallitor-core/tests/coverage.cpp)中的场景，重点验证隐藏任务栏与不同 DPI 下的误差。
- 根目录 [MIT 许可](../LICENSE) 与 [核心的 AGPLv3 许可](../wallitor-core/LICENSE.txt) 分别存放。移植现有源码、合并为单一可执行文件或重新分发前，应核实相应授权和源码提供义务。仅改变编程语言不会自动改变许可。

## 原型和验收

1. 将 `src-tauri/src/handler/apply.rs` 中的两次原生调用隔离成 Windows 模块。先保持现有 Tauri 命令签名，在测试分支用同一套调用方分别运行 DLL 和 Rust 实现。
2. 在 Windows 10、Windows 11 的交互式桌面测试首次挂载、连续切换、切换失败和停止后重开。检查图标可点击，其他同名窗口不受影响，且没有额外的顶层视频窗口。
3. 分别测试窗口最大化、还原、最小化、浏览器 F11、无边框游戏与手动关闭自动暂停。副屏在主屏左侧、100% 与 150% 缩放混用时，确认副屏的窗口不会误停主屏壁纸，跨屏铺满主屏时仍能暂停。
4. 测试 Explorer 暂时不可用、重启后手动重新应用和挂载失败。确认错误可见，程序可以继续操作。记录启动耗时、常驻内存、CPU 占用和发布包体积，结合减少的发布步骤判断迁移收益。
5. 通过上述检查并确认授权后，再移除 DLL、`libloading` 和独立 C++ 构建步骤。保留原版发布包用于回退。

类型检查、交叉编译和导出表检查只能验证构建及接口的一部分。涉及桌面窗口层级的行为必须在真实 Windows 会话中检查。
