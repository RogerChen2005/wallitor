# Install Wallitor and apply a wallpaper

Wallitor plays videos and HTML animations behind your Windows desktop icons. Wallitor opens in **Library**. Follow the prompt in an empty library or select **Workshop** in the sidebar.

## Choose a Windows x64 package

Open **Assets** on the [latest stable release](https://github.com/r3turNO/wallitor/releases/latest). Both packages require WebView2 Runtime and the x64 Microsoft Visual C++ runtime.

| Download | How to run it |
| --- | --- |
| `Wallitor_*_amd64-setup.exe` | Follow the installer to set up Wallitor for your Windows account. |
| `Wallitor_*_amd64.zip` | Extract the entire archive to a writable folder. Keep `wallitor-core.dll` beside `wallitor-gui.exe` and double-click the EXE. |

The app opens in Simplified Chinese even if you chose English during setup. Click the gear at the bottom of the sidebar and choose **设置 → 常规 → 语言 / Language → English**. The window and tray menu change immediately.

## Put Bloom on your desktop

In the Workshop, **Home** shows daily picks, today's download rankings and recent submissions. Browse all wallpapers to search by keyword or filter by tag. Downloads require no account.

1. Search for **Bloom**, open it and review the author and requested permissions. Choose **Download to library** and confirm.
2. Select a display below the library and click the Bloom cover. Use **Personalize** to adjust the ribbon color and speed.
3. Click **Apply wallpaper**. If the details panel is docked on the right, the button names the target display.
4. Minimize Wallitor to see the ribbons behind your icons. To put a different wallpaper on a second monitor, see [Displays and rotation](displays.md).

If you are offline, open **Library → Add wallpaper** and follow the [import guide](library.md) to add a local video or trusted HTML wallpaper. Upgrades keep your existing wallpapers and local edits.

## Keep the wallpaper running

Closing the main window leaves Wallitor in the system tray. Click its icon to reopen the window or right-click and choose **Quit** to exit completely.

## Try Tide Clock

Search for [Tide Clock](examples.md#tide-clock) in **Workshop** and download it. The clock follows the Windows theme and moves the clock away from desktop icons. **Personalize → Data permissions** lists the six [optional keys](api.md) it declares. Choose **Revoke all** to keep the time without sharing optional data.

Enable **Audio spectrum**, apply the wallpaper and play music to see the glass pulse to the beat. To edit the source, download the HTML from the [gallery](examples.md#tide-clock). The browser preview uses a simulated beat. With reduced motion enabled, this version stops subscribing to the spectrum.

## Try pointer parallax

Download [Harbor Breeze](examples.md#fishing-village) from **Workshop**. Enable **Personalize → Allow wallpaper to read pointer position**, set parallax above zero and apply the wallpaper. Move the pointer on the desktop to see the nearby leaves and pier shift more than the distant mountains. Try it with trails off or with a built-in trail. Previously imported copies stay unchanged.
