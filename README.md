# Wallitor

Wallitor plays local videos behind the desktop icons on Windows. Browse the library, search by title, file name or description, and choose a wallpaper from a cover card. The app can pause playback when a window is maximized. Closing the main window hides it to the system tray.

[Releases](https://github.com/RogerChen2005/wallitor/releases) · [Native core and Rust migration assessment](docs/core-rust-assessment.md)

## Upgrading to 1.0.1

Quit Wallitor from the system tray before updating. Replace **both** `wallitor-gui.exe` and `wallitor-core.dll` with the matching x64 build. The new DLL accepts a window handle and cannot be mixed with 1.0.0. Keep the existing `resource` folder and `settings.json` beside the executable in a writable location.

- A failed switch leaves the previous video playing. Playback support depends on the codecs available in WebView2.
- Use **停止播放** to stop the current wallpaper. Deleting a library entry removes its imported copy and cover, leaving the original source file intact.
- Turning off automatic pause resumes a video that Wallitor paused.

## Build on Windows x64

Install Visual Studio 2022 with Desktop development with C++ (v143 and Windows SDK), stable Rust with the MSVC toolchain, WebView2 Runtime, Node.js 24 and the pnpm version pinned in [package.json](wallitor-gui/package.json).

From the repository root in a Developer PowerShell for Visual Studio, build a portable pair.

```powershell
msbuild wallitor-core\wallitor-core.sln /m /p:Configuration=Release /p:Platform=x64
Set-Location wallitor-gui
pnpm install --frozen-lockfile
pnpm tauri build --no-bundle
Copy-Item ..\wallitor-core\x64\Release\wallitor-core.dll src-tauri\target\release\
```

Run `wallitor-gui\src-tauri\target\release\wallitor-gui.exe`. For development, create `src-tauri\target\debug` under `wallitor-gui`, copy the DLL there and run `pnpm tauri dev`.

## Checks

From `wallitor-gui` on Windows, run the following commands.

```powershell
pnpm lint
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The first three checks also run without Windows. The frontend tests use simulated Tauri events and media elements. Before releasing, verify on a Windows desktop that icons remain interactive, switching from a working video to a broken file preserves playback, disabling automatic pause while paused resumes playback, and stopping and deleting a wallpaper leaves the source file intact.

## Contributing

Issues and pull requests are welcome. For playback reports, include your Windows and WebView2 versions, monitor layout, video format and steps to reproduce.

Wallitor uses [Tauri](https://github.com/tauri-apps/tauri), [Vite](https://github.com/vitejs/vite), [Vue](https://github.com/vuejs/core) and [Pinia](https://github.com/vuejs/pinia). See the [root MIT license](LICENSE) and the [AGPLv3 license shipped with wallitor-core](wallitor-core/LICENSE.txt).
