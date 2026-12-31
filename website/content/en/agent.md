# Create wallpapers with a local agent

The desktop app and command line share `wallitor-gui.exe`. Give your agent the installation path and the bundled `skills/wallitor/SKILL.md`. Try this prompt.

> Copy the Comet template and turn the night sky purple in the working copy. Validate the folder and check portrait and landscape previews. Import once and return the library ID and source path. Leave my current desktop in place.

## Copy and validate a project

Open PowerShell in the application directory and run the commands in order. If Wallitor is running, use that installation. This helper checks both the exit code and the JSON result and throws on failure.

```powershell
$exe = (Resolve-Path .\wallitor-gui.exe).Path
function Invoke-Wallitor {
  $reply = & $exe @args | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or !$reply.ok) { throw $reply.error }
  if ($reply.warning) { Write-Warning $reply.warning }
  $reply
}
(Invoke-Wallitor --help).usage
$work = Join-Path $env:TEMP ("Comet-" + [guid]::NewGuid())
Copy-Item .\skills\wallitor\templates\comet -Destination $work -Recurse
$work
Invoke-Wallitor validate $work
```

Keep the path printed by `$work`. Look for `project: true` and the file count in the result. Pass the folder to include scripts and styles. Offline `validate` checks the structure and declarations without running JavaScript or opening the main window.

## Preview your edits

The optional preview tool uses uv and Edge. The first run may need a network connection to install dependencies.

```powershell
$preview = '.\skills\wallitor\scripts\preview.py'
uv run $preview $work --size 1280x720 --size 720x1280 --watch
```

Edit the copy in `$work`. After each save, read the latest JSON line. Check `ok`, each view's `errors` and the PNG at `screenshot`. Inspect each image for blank areas and clipping. Stop with **Ctrl+C**.

Preview runs in an offline browser with hardware acceleration disabled. In 1.4.0 and later the preview uses fixed sample data. Check actual [data permissions](api.md) during desktop playback.

## Import and keep the ID

Library commands such as `import` contact the current user's application or launch it in the tray. Playback restoration and rotation preferences still apply on startup.

Before importing, explain which data the wallpaper will receive. A new import enables only the optional keys declared in the HTML entry file. This also applies to `.wallitor` packages. Users can turn off individual items or revoke them all under **Personalize → Data permissions**. Keep `playback.viewport` and `cursor` out of `uses`. In 1.4.1, the first is a basic channel and the second requires the user's separate opt-in through pointer access or a visible custom trail.

```powershell
$entry = Invoke-Wallitor import $work --name "Comet" --tag "Night"
$entry.id
```

Save the returned ID. An ID with a `warning` means the write succeeded. Use `Invoke-Wallitor list` to verify it before trying another import.

## Update the same wallpaper

After further edits, reuse this session and the same ID. Check the validation result before running the update.

```powershell
Invoke-Wallitor validate $work
Invoke-Wallitor update $entry.id $work
(Invoke-Wallitor displays).targets
```

`update` keeps the ID and compatible settings. Updating HTML clears previous grants. Leave it to the user to review the updated code and turn permissions back on. The new scene loads on the next application. Only when the user asks to change the desktop, choose a screen from `targets` and run `apply <id> --display <target-id>`. Applying stops conflicting rotation queues.
