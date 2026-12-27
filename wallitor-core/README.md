# wallitor-core

Wallitor 1.0.1 使用 C++ 动态库将播放器挂到 Windows 桌面并检测最大化窗口。请在安装了 Visual Studio 2022 C++ 桌面开发工具和 Windows SDK 的开发者命令提示符中，从本目录执行以下命令。

```powershell
msbuild wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
```

将 `x64\Release\wallitor-core.dll` 与同版 x64 的 `wallitor-gui.exe` 放在一起。1.0.1 使用新的 `set_wallpaper_hwnd` 导出，无法与旧版 GUI 混用。

[接口和 Rust 迁移评估](../docs/core-rust-assessment.md) · [核心许可](LICENSE.txt)
