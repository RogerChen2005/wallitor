#include "pch.h"
#include "playerInstance.h"

// v1.0.1 uses a distinct export so an older DLL cannot interpret an HWND as text.
extern "C" __declspec(dllexport) BOOL set_wallpaper_hwnd(HWND player) {
    return set_as_wallpaper(player);
}

extern "C" __declspec(dllexport) BOOL any_maximized() {
    return detectWindowMaximized();
}
