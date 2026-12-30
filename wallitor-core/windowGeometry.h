#pragma once
#include "framework.h"
#include "coverage.h"

namespace geometry {
    inline DWORD ownerProcess(HWND window) {
        DWORD process = 0;
        GetWindowThreadProcessId(window, &process);
        return process;
    }

    inline coverage::Rect bounds(RECT r) {
        return { r.left, r.top, r.right, r.bottom };
    }

    inline bool mapRect(HWND from, HWND to, RECT& rect) {
        SetLastError(ERROR_SUCCESS);
        return MapWindowPoints(from, to, reinterpret_cast<POINT*>(&rect), 2)
            || GetLastError() == ERROR_SUCCESS;
    }

    inline coverage::Rect clientBounds(HWND window) {
        RECT client{};
        if (!GetClientRect(window, &client) || !mapRect(window, nullptr, client)) return {};
        return bounds(client);
    }
}
