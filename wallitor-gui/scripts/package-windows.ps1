#Requires -Version 7.2
# Run after the Windows x64 build and Tauri NSIS bundle. Only assets/ is distributable.
param([Parameter(Mandatory)][string]$WorkDirectory)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$gui = Split-Path $PSScriptRoot -Parent
$repo = Split-Path $gui -Parent
$release = Join-Path $gui 'src-tauri/target/release'
$version = (Get-Content -Raw "$gui/package.json" | ConvertFrom-Json).version
$tauri = Get-Content -Raw "$gui/src-tauri/tauri.conf.json" | ConvertFrom-Json
$metadata = cargo metadata --locked --offline --no-deps --format-version 1 --manifest-path "$gui/src-tauri/Cargo.toml"
if ($LASTEXITCODE) { throw 'Cannot read Cargo package metadata.' }
$app = ($metadata | ConvertFrom-Json).packages | Where-Object name -eq 'wallitor-gui'
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $tauri.version -ne $version -or $app.version -ne $version) {
    throw 'Expected matching stable versions in package.json, tauri.conf.json and Cargo.toml.'
}

$installer = "$release/bundle/nsis/Wallitor_${version}_x64-setup.exe"
$exe = "$release/wallitor-gui.exe"
$dll = "$repo/wallitor-core/x64/Release/wallitor-core.dll"
foreach ($path in $exe, $installer) {
    if ((Get-Item -LiteralPath $path).VersionInfo.ProductVersion -ne $version) {
        throw "Expected version $version in $path"
    }
}
foreach ($path in $exe, $dll) {
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($path))
    try {
        $reader.BaseStream.Position = 0x3c
        $reader.BaseStream.Position = $reader.ReadUInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
            throw "Expected an AMD64 PE file at $path"
        }
    } finally {
        $reader.Dispose()
    }
}

# Always use fresh folders. A missing installer resource must not match an old extraction.
$work = New-Item -ItemType Directory -Path $WorkDirectory
$extracted = New-Item -ItemType Directory -Path "$work/nsis"
$portable = New-Item -ItemType Directory -Path "$work/portable"
$assets = New-Item -ItemType Directory -Path "$work/assets"
# Read the same source-to-destination map as Tauri. Preserve each directory's
# relative paths and fail on duplicate destinations or stale build inputs.
$tauriDir = Join-Path $gui 'src-tauri'
$bundle = (Get-Content -Raw "$tauriDir/installer.conf.json" | ConvertFrom-Json -AsHashtable).bundle
$files = @{ 'wallitor-gui.exe' = $exe }
foreach ($entry in $bundle.resources.GetEnumerator()) {
    $source = Get-Item -LiteralPath (Join-Path $tauriDir $entry.Key)
    if ($source.PSIsContainer) {
        foreach ($file in Get-ChildItem -LiteralPath $source.FullName -Recurse -File -Force) {
            $relative = [IO.Path]::GetRelativePath($source.FullName, $file.FullName)
            $files.Add((Join-Path $entry.Value $relative), $file.FullName)
        }
    } else {
        $files.Add($entry.Value, $source.FullName)
    }
}
if ((Get-FileHash -LiteralPath $files['wallitor-core.dll']).Hash -ne (Get-FileHash -LiteralPath $dll).Hash) {
    throw 'Stage the matching wallitor-core.dll before bundling.'
}

$sevenZip = "$env:ProgramFiles/7-Zip/7z.exe"
# Exclude NSIS runtime files. Extracting the payload also catches deleted
# resources left over in a stale installer, without a per-file argument list.
& $sevenZip x "-o$extracted" $installer '-x!$PLUGINSDIR\*'
if ($LASTEXITCODE) { throw 'Could not extract the NSIS installer for verification.' }
foreach ($file in Get-ChildItem -LiteralPath $extracted -Recurse -File -Force) {
    $name = [IO.Path]::GetRelativePath($extracted.FullName, $file.FullName)
    # Some 7-Zip versions expose the NSIS-generated uninstaller as a file.
    if ($name -eq 'uninstall.exe') { continue }
    if (!$files.ContainsKey($name)) { throw "Unexpected installer resource: $name" }
}
foreach ($name in $files.Keys) {
    $source = $files[$name]
    $expected = (Get-FileHash -LiteralPath $source).Hash
    if ($name -eq 'wallitor-gui.exe') {
        # Tauri changes the bundle marker from UNK to NSS inside the installer.
        # Reproduce that exact substitution in memory, never in the portable EXE.
        $bytes = [IO.File]::ReadAllBytes($source)
        $marker = [Text.Encoding]::ASCII.GetString($bytes).IndexOf('__TAURI_BUNDLE_TYPE_VAR_UNK', [StringComparison]::Ordinal)
        if ($marker -ge 0) {
            [Text.Encoding]::ASCII.GetBytes('__TAURI_BUNDLE_TYPE_VAR_NSS').CopyTo($bytes, $marker)
            $expected = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
        }
    }
    if ((Get-FileHash -LiteralPath "$extracted/$name").Hash -ne $expected) {
        throw "NSIS resource differs from this build: $name"
    }
    $destination = if ($name -eq 'LICENSE.txt') { 'LICENSE' } else { $name }
    [IO.Directory]::CreateDirectory((Split-Path -Parent "$portable/$destination")) | Out-Null
    Copy-Item -LiteralPath $source -Destination "$portable/$destination"
}

# Windows GUI executables can return control to the shell before they finish.
function Assert-WallitorCommand([string[]]$Arguments, [int]$ExpectedExitCode = 0) {
    $start = [Diagnostics.ProcessStartInfo]::new("$portable/wallitor-gui.exe")
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = $start.StandardErrorEncoding = [Text.Encoding]::UTF8
    foreach ($argument in $Arguments) { $start.ArgumentList.Add($argument) }
    $process = [Diagnostics.Process]::Start($start)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $tasks = @($process.WaitForExitAsync(), $stdout, $stderr)
        if (-not [Threading.Tasks.Task]::WaitAll($tasks, 15000)) {
            if (-not $process.HasExited) { $process.Kill($true) }
            throw "Timed out running wallitor-gui.exe $Arguments"
        }
        $details = "wallitor-gui.exe $Arguments exited $($process.ExitCode). stdout: $($stdout.Result) stderr: $($stderr.Result)"
        if ($process.ExitCode -ne $ExpectedExitCode -or $stderr.Result -or $stdout.Result -notmatch '\A[^\r\n]+(?:\r?\n)?\z') {
            throw "Expected exit $ExpectedExitCode and one JSON line. $details"
        }
        try {
            $json = [Text.Json.JsonSerializer]::Deserialize($stdout.Result, [Text.Json.JsonElement])
            $ok = $json.GetProperty('ok').GetBoolean()
        } catch {
            throw "Expected a JSON object with a boolean ok field. $details"
        }
        if ($ok -ne ($ExpectedExitCode -eq 0)) { throw "Unexpected ok value. $details" }
    } finally {
        $process.Dispose()
    }
}

$templates = "$portable/skills/wallitor/templates"
if (!(Test-Path -LiteralPath "$portable/skills/wallitor/scripts/preview.js" -PathType Leaf)) {
    throw 'Missing compiled agent preview runtime.'
}
Assert-WallitorCommand @('--help')
Assert-WallitorCommand @('import', '--help')
$examples = @(Get-ChildItem -LiteralPath $templates | Where-Object { $_.PSIsContainer -or $_.Extension -eq '.html' })
if (!$examples.Count) { throw 'No bundled wallpaper templates found.' }
foreach ($example in $examples) {
    Assert-WallitorCommand @('validate', $example.FullName)
    $snapshot = Join-Path $work ([guid]::NewGuid().ToString() + '.bin')
    Assert-WallitorCommand @('validate', $example.FullName, '--snapshot', $snapshot)
    if ((Get-Item -LiteralPath $snapshot).Length -le 0) { throw 'Empty preview snapshot' }
}
Assert-WallitorCommand @('validate', "$work/missing file.html") -ExpectedExitCode 1

$sourceRef = if ($env:GITHUB_SHA) { $env:GITHUB_SHA } else { 'main' }
@"
# Wallitor $version · Windows x64

解压至可写目录，运行 wallitor-gui.exe。升级前从托盘退出，备份 settings.json 和 resource，同时替换 EXE 和 DLL。

Extract to a writable directory and run wallitor-gui.exe. Before upgrading, quit from the tray, back up settings.json and resource, and replace both the EXE and DLL.

本地 Agent / Local agents: wallitor-gui.exe --help · docs/agent.md · skills/wallitor/SKILL.md

需要 / Requires WebView2 and Microsoft Visual C++ x64 runtime.

[使用指南与源码 / Guide and source](https://github.com/r3turNO/wallitor/tree/$sourceRef)
"@ | Set-Content -LiteralPath "$portable/README.md" -Encoding utf8NoBOM

$base = "$assets/Wallitor_${version}_amd64"
Copy-Item -LiteralPath $installer -Destination "$base-setup.exe"
[IO.Compression.ZipFile]::CreateFromDirectory($portable.FullName, "$base.zip")
$checksums = foreach ($path in "$base-setup.exe", "$base.zip") {
    $entries = & $sevenZip l -ba -slt $path
    if ($LASTEXITCODE) { throw "Could not list package contents: $path" }
    if ($entries -notcontains 'Path = wallitor-gui.exe' -or $entries -match '^Path = (?:.*[\\/])?wallitor-cli\.exe$') {
        throw "Expected wallitor-gui.exe without a standalone wallitor-cli.exe in $path"
    }
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
    "$hash  $(Split-Path -Leaf $path)"
}
Set-Content -LiteralPath "$assets/SHA256SUMS.txt" -Value (($checksums -join "`n") + "`n") -NoNewline -Encoding ascii
Get-ChildItem -LiteralPath $assets.FullName
