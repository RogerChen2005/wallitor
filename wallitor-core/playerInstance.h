#pragma once
#include "framework.h"

DWORD attachWallpaper(HWND player, const RECT& target, DWORD backend, DWORD flags);
DWORD desktopStatus(HWND player, const RECT& target);

// Fixed-width UTF-16 fields shared with Rust. A zero kind ends the output.
struct CoverageSource {
    DWORD kind, pid;
    WCHAR display[32], title[256], program[260], windowClass[128];
};
static_assert(sizeof(CoverageSource) == 1360);

DWORD detectWallpaperCoverage(HWND player, bool span, CoverageSource* sources = nullptr,
                              DWORD capacity = 0, DWORD enabled = 0,
                              LPCWSTR const* exceptions = nullptr, DWORD count = 0);
