#pragma once
#include "framework.h"

BOOL set_as_wallpaper(HWND player, const RECT& target);
DWORD detectWallpaperCoverage(HWND player, bool span);
