# Troubleshoot playback

Try a different trusted wallpaper on the affected display, such as Bloom from the **Workshop**. If it plays, check the original wallpaper and its settings. If the screen stays blank with every wallpaper, check playback status and the desktop host first.

## The picture is frozen

Click playback status below the library and look for pause reasons on that display. Manual pause, battery power and a covering window can all apply at once. Playback resumes once every reason clears. To keep a particular app from triggering a pause, [add a pause exception](displays.md).

## A wallpaper disappears after sleep or a display change

1. Right-click the Wallitor tray icon and choose **Refit to displays**.
2. If you changed ports, Windows may have assigned a different device name. Refresh the library, select the display again and reapply the wallpaper.
3. If the status suggests another window is covering the wallpaper, quit other animated wallpaper apps. If the problem persists, try **Settings → Performance → Desktop host → Progman**. Switch back to **Automatic** if it makes no difference.

## Only one file has a problem

| Symptom | What to check |
| --- | --- |
| A video imports but will not play | Playback depends on the codecs available to WebView2. Try a video you know works. |
| An HTML page lacks images or styles | Check relative paths, keep assets in the local project and [import the folder](library.md). |
| Wallpapers are missing after an upgrade | Look for the `resource` folder beside the executable. Back up the current files before restoring a complete copy from the previous installation. |

## Export a diagnostic report

After reproducing the problem, open **Settings → Version and diagnostics → Export report** before quitting. The local JSON file contains display status and recent events from this session. It excludes paths, window titles and app names. Wallitor does not upload the report automatically.
