#Requires -Version 7.2
# Exercise both the portable classifier and the actual Win32 placement API.
$ErrorActionPreference = 'Stop'
$manifest = (Resolve-Path "$PSScriptRoot/../../wallitor-gui/src-tauri/windows-app-manifest.xml").Path
$build = New-Item -ItemType Directory -Force -Path "$PSScriptRoot/../x64/NativeTests"

Push-Location -LiteralPath $build.FullName
try {
    g++.exe -std=c++17 -Wall -Wextra -Werror "$PSScriptRoot/coverage.cpp" -o coverage-test.exe
    if ($LASTEXITCODE) { throw 'Could not build the coverage tests.' }
    & .\coverage-test.exe
    if ($LASTEXITCODE) { throw 'Window coverage tests failed.' }

    # setup-msbuild exposes MSBuild, but not cl.exe or the Windows SDK paths.
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($LASTEXITCODE -or !$vs) { throw 'Visual Studio C++ x64 tools are required.' }
    Import-Module (Join-Path $vs 'Common7\Tools\Microsoft.VisualStudio.DevShell.dll')
    Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64 -no_logo'

    # A layered child HWND depends on the EXE's supportedOS declaration.
    # Embed the exact manifest from the app rather than the linker default.
    cl.exe /nologo /EHsc /W4 /WX /std:c++17 /utf-8 /DUNICODE /D_UNICODE "$PSScriptRoot/desktop.cpp" `
        /link /manifest:embed "/manifestinput:$manifest" /out:desktop-test.exe user32.lib dwmapi.lib
    if ($LASTEXITCODE) { throw 'Could not build the hidden desktop tests.' }
    & .\desktop-test.exe
    if ($LASTEXITCODE) { throw 'Hidden desktop host tests failed.' }
} finally {
    Pop-Location
}
