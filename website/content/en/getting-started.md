# Install Wallitor and apply a wallpaper

Wallitor plays videos and HTML animations behind your Windows desktop icons. Start with Bloom, a built-in wallpaper that needs no extra files.

## Choose a Windows x64 package

Open **Assets** on the [latest stable release](https://github.com/r3turNO/wallitor/releases/latest). Both packages require WebView2 Runtime and the x64 Microsoft Visual C++ runtime.

| Download | How to run it |
| --- | --- |
| `Wallitor_*_amd64-setup.exe` | Follow the installer to set up Wallitor for your Windows account. |
| `Wallitor_*_amd64.zip` | Extract the entire archive to a writable folder. Keep `wallitor-core.dll` beside `wallitor-gui.exe` and double-click the EXE. |

The app opens in Simplified Chinese even if you chose English during setup. Click the gear at the bottom of the sidebar and choose **设置 → 常规 → 语言 / Language → English**. The window and tray menu change immediately.

## Put Bloom on your desktop

1. Open **Add wallpaper → Built-in samples**, choose **Bloom**, then click **Add to library**.
2. Select a display below the library and click the Bloom cover. Use **Personalize** to adjust the ribbon color and speed.
3. Click **Apply wallpaper**. If the details panel is docked on the right, the button names the target display.
4. Minimize Wallitor to see the ribbons behind your icons. To put a different wallpaper on a second monitor, see [Displays and rotation](displays.md).

## Keep the wallpaper running

Closing the main window leaves Wallitor in the system tray. Click its icon to reopen the window or right-click and choose **Quit** to exit completely.

## Try Tide Clock

In 1.4.0 or later, choose **Add wallpaper → Built-in samples → Tide Clock**. The [sample](examples.md#tide-clock) follows the Windows theme and moves the clock away from desktop icons. **Personalize → Data permissions** lists the six [optional keys](api.md) it declares. Choose **Revoke all** to keep the time without sharing optional data.

Tide Clock in 1.4.1 also moves the glass in response to music. Download the HTML from the [gallery](examples.md#tide-clock), import it into Wallitor, enable **Audio spectrum**, and play music. The browser preview uses a simulated beat. With reduced motion enabled, this version stops subscribing to the spectrum.

## Try pointer parallax

In 1.4.1, add a fresh copy of [Harbor Breeze](examples.md#fishing-village). Enable **Personalize → Allow wallpaper to read pointer position**, set parallax above zero and apply the wallpaper. Move the pointer on the desktop to see the nearby leaves and pier shift more than the distant mountains. Try it with trails off or with a built-in trail. Previously imported copies stay unchanged.
