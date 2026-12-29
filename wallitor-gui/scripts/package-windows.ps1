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
$cli = "$release/wallitor-cli.exe"
$dll = "$repo/wallitor-core/x64/Release/wallitor-core.dll"
foreach ($path in $exe, $installer) {
    if ((Get-Item -LiteralPath $path).VersionInfo.ProductVersion -ne $version) {
        throw "Expected version $version in $path"
    }
}
foreach ($path in $exe, $dll, $cli) {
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
$files = @{
    'wallitor-gui.exe' = $exe
    'wallitor-cli.exe' = $cli
    'skills/wallitor/SKILL.md' = "$repo/skills/wallitor/SKILL.md"
    'skills/wallitor/templates/wallpaper.html' = "$repo/skills/wallitor/templates/wallpaper.html"
    'skills/wallitor/templates/comet/index.html' = "$repo/skills/wallitor/templates/comet/index.html"
    'skills/wallitor/templates/comet/style.css' = "$repo/skills/wallitor/templates/comet/style.css"
    'skills/wallitor/templates/comet/comet.js' = "$repo/skills/wallitor/templates/comet/comet.js"
    'docs/personalization.md' = "$repo/docs/personalization.md"
    'docs/wallpaper-package.md' = "$repo/docs/wallpaper-package.md"
    'docs/agent.md' = "$repo/docs/agent.md"
    'LICENSE-es-module-lexer.txt' = "$repo/wallitor-gui/node_modules/es-module-lexer/LICENSE"
    'wallitor-core.dll' = $dll
    'LICENSE.txt' = "$repo/LICENSE"
    'LICENSE-lucide.txt' = "$repo/LICENSE-lucide.txt"
    'LICENSE-wallitor-core.txt' = "$repo/wallitor-core/LICENSE.txt"
}
& "$env:ProgramFiles/7-Zip/7z.exe" x "-o$extracted" $installer @($files.Keys)
if ($LASTEXITCODE) { throw 'Could not extract the NSIS installer for verification.' }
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
& "$portable/wallitor-cli.exe" validate "$portable/skills/wallitor/templates/wallpaper.html"
if ($LASTEXITCODE) { throw 'The portable CLI did not accept the supplied wallpaper template.' }
& "$portable/wallitor-cli.exe" validate "$portable/skills/wallitor/templates/comet"
if ($LASTEXITCODE) { throw 'The portable CLI did not accept the supplied directory wallpaper.' }

$sourceRef = if ($env:GITHUB_SHA) { $env:GITHUB_SHA } else { 'main' }
@"
# Wallitor $version · Windows x64

解压至可写目录，运行 wallitor-gui.exe。升级前从托盘退出，备份 settings.json 和 resource，同时替换 EXE 和 DLL。

Extract to a writable directory and run wallitor-gui.exe. Before upgrading, quit from the tray, back up settings.json and resource, and replace both the EXE and DLL.

本地 Agent / Local agents: see docs/agent.md and skills/wallitor/SKILL.md. Keep wallitor-cli.exe beside wallitor-gui.exe.

需要 / Requires WebView2 and Microsoft Visual C++ x64 runtime.

[使用指南与源码 / Guide and source](https://github.com/r3turNO/wallitor/tree/$sourceRef)
"@ | Set-Content -LiteralPath "$portable/README.md" -Encoding utf8NoBOM

$base = "$assets/Wallitor_${version}_amd64"
Copy-Item -LiteralPath $installer -Destination "$base-setup.exe"
[IO.Compression.ZipFile]::CreateFromDirectory($portable.FullName, "$base.zip")
$checksums = foreach ($path in "$base-setup.exe", "$base.zip") {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
    "$hash  $(Split-Path -Leaf $path)"
}
Set-Content -LiteralPath "$assets/SHA256SUMS.txt" -Value (($checksums -join "`n") + "`n") -NoNewline -Encoding ascii
Get-ChildItem -LiteralPath $assets.FullName
