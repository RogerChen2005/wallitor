#include "pch.h"
#include "playerInstance.h"
#include "desktop.h"

// Keep the new target rectangle distinct from the older one-argument ABI.
extern "C" __declspec(dllexport) BOOL set_wallpaper_rect(HWND player, const RECT* target) {
    return target && attachWallpaper(player, *target, desktop::Worker, desktop::Request) == desktop::Success;
}

extern "C" __declspec(dllexport) BOOL wallpaper_attached(HWND player, const RECT* target) {
    return target && (desktopStatus(player, *target) & desktop::Attached);
}

extern "C" __declspec(dllexport) DWORD set_wallpaper_backend(
    HWND player, const RECT* target, DWORD backend, DWORD flags) {
    return target ? attachWallpaper(player, *target, backend, flags) : 0;
}

extern "C" __declspec(dllexport) DWORD wallpaper_desktop_status(HWND player, const RECT* target) {
    return target ? desktopStatus(player, *target) : 0;
}

extern "C" __declspec(dllexport) DWORD wallpaper_coverage(HWND player) {
    return detectWallpaperCoverage(player, false);
}

extern "C" __declspec(dllexport) DWORD wallpaper_span_coverage(HWND player) {
    return detectWallpaperCoverage(player, true);
}

extern "C" __declspec(dllexport) DWORD wallpaper_coverage_details(
    HWND player, BOOL span, CoverageSource* sources, DWORD capacity, DWORD enabled) {
    return detectWallpaperCoverage(player, span != FALSE, sources, capacity, enabled);
}

// Keep the details ABI intact for existing clients. Names are borrowed for
// this synchronous enumeration only, including when checking a spanned player.
extern "C" __declspec(dllexport) DWORD wallpaper_coverage_filtered(
    HWND player, BOOL span, CoverageSource* sources, DWORD capacity, DWORD enabled,
    LPCWSTR const* exceptions, DWORD count) {
    return detectWallpaperCoverage(player, span != FALSE, sources, capacity, enabled,
                                   exceptions, count);
}
