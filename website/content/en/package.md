# Package and share wallpapers

A `.wallitor` file carries a wallpaper, its custom cover and saved effects. Each import creates a new library ID, so someone else can try your work in their own library.

## Export from the library

1. Check colors, zoom and other settings under **Personalize**. Click **Save effects**.
2. Right-click the wallpaper card, choose **Export wallpaper** and select an unused filename.
3. Review filenames, descriptions, scripts and images before sharing. A folder project includes every supported asset, even if the page never uses it. Keep only files you intend to publish in that directory.

| Shared in the package | Kept on this computer |
| --- | --- |
| Media, project assets, custom cover | Cached video thumbnails |
| Name, description, tags | Favorites, library folders, rotation queues, display layout |
| Compatible saved settings, built-in trails, dimming behind icons | Permission for pointer position, custom trails, icon avoidance and display sync |

In 1.4.0 and later, a package includes the [HTML API](api.md) declaration but leaves the author’s permission choices on their device. Each import creates a new entry and enables the optional keys declared in the HTML entry file.

## Check a package offline

Open PowerShell in the application directory and run this snippet. At the prompt, paste the full path including the filename.

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
$file = Read-Host 'Path to the .wallitor file'
$result = & $exe validate $file | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$result.ok) { throw $result.error }
$result
```

Validation runs without executing page scripts. Previewing or applying HTML runs JavaScript, so check that you trust the source. Open **Add wallpaper → Import package**, choose the file and confirm the import. Before applying the wallpaper, open **Personalize → Data permissions** to turn off individual items or revoke them all.

## Understand the layout

Wallitor uses a ZIP container. Its root `manifest.json` is UTF-8, up to 256 KiB. An optional JPEG, PNG, GIF or WebP cover can be up to 20 MiB.

| Format version | Entry point | Limits |
| --- | --- | --- |
| 1 | `wallpaper.html`, `wallpaper.mp4` or another supported extension | Single HTML file up to 20 MiB or video up to 2 GiB |
| 2 | `project/index.html` | [Project folder](html.md) with up to 256 files including the entry, 50 MiB total and 20 MiB per file |

## Export at the command line

In the same PowerShell session where you defined [Invoke-Wallitor](agent.md), look up the wallpaper ID and export to a new file in your temporary directory. The last line prints the path.

```powershell
(Invoke-Wallitor list).items
$id = Read-Host 'Wallpaper ID'
$file = Join-Path $env:TEMP ("Moon-" + [guid]::NewGuid() + ".wallitor")
Invoke-Wallitor export $id $file
Invoke-Wallitor validate $file
$file
```
