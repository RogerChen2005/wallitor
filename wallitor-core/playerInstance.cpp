#include "pch.h"
#include "playerInstance.h"

namespace {
    constexpr UINT createWorkerMessage = 0x052C;

    DWORD ownerProcess(HWND window) {
        DWORD process = 0;
        GetWindowThreadProcessId(window, &process);
        return process;
    }

    struct DesktopSearch {
        DWORD shellProcess;
        HWND worker;
    };

    BOOL CALLBACK findDesktopWorker(HWND window, LPARAM context) {
        auto& search = *reinterpret_cast<DesktopSearch*>(context);
        if (ownerProcess(window) == search.shellProcess &&
            FindWindowExW(window, nullptr, L"SHELLDLL_DefView", nullptr)) {
            // Older Explorer versions place a sibling WorkerW behind the icons.
            HWND candidate = FindWindowExW(nullptr, window, L"WorkerW", nullptr);
            if (candidate && ownerProcess(candidate) == search.shellProcess) {
                search.worker = candidate;
                return FALSE;
            }
        }
        return TRUE;
    }

    HWND findWorker(HWND progman) {
        // Newer Explorer versions host both the icons and WorkerW under Progman.
        if (FindWindowExW(progman, nullptr, L"SHELLDLL_DefView", nullptr)) {
            HWND worker = FindWindowExW(progman, nullptr, L"WorkerW", nullptr);
            if (worker && ownerProcess(worker) == ownerProcess(progman)) {
                return worker;
            }
        }
        DesktopSearch search{ ownerProcess(progman), nullptr };
        EnumWindows(findDesktopWorker, reinterpret_cast<LPARAM>(&search));
        return search.worker;
    }

    BOOL CALLBACK checkMaximized(HWND window, LPARAM context) {
        if (IsWindowVisible(window) && !IsIconic(window) && IsZoomed(window)) {
            *reinterpret_cast<BOOL*>(context) = TRUE;
            return FALSE;
        }
        return TRUE;
    }
}

BOOL set_as_wallpaper(HWND player) {
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId()) {
        return FALSE;
    }

    HWND progman = FindWindowW(L"Progman", nullptr);
    if (!progman) return FALSE;

    HWND worker = findWorker(progman);
    if (!worker) {
        SendMessageTimeoutW(progman, createWorkerMessage, 0, 0,
                            SMTO_ABORTIFHUNG, 1000, nullptr);
        worker = findWorker(progman);
    }
    if (!worker || !IsWindow(worker)) return FALSE;
    if (GetAncestor(player, GA_PARENT) == worker) return TRUE;

    // SetParent does not change WS_POPUP / WS_CHILD for us.
    const LONG_PTR style = GetWindowLongPtrW(player, GWL_STYLE);
    SetLastError(ERROR_SUCCESS);
    if (!SetWindowLongPtrW(player, GWL_STYLE, (style & ~WS_POPUP) | WS_CHILD)
        && GetLastError() != ERROR_SUCCESS) {
        return FALSE;
    }

    // A top-level window can have a null previous parent on success.
    SetLastError(ERROR_SUCCESS);
    const HWND previous = SetParent(player, worker);
    if ((!previous && GetLastError() != ERROR_SUCCESS) ||
        GetAncestor(player, GA_PARENT) != worker) {
        SetWindowLongPtrW(player, GWL_STYLE, style);
        return FALSE;
    }
    return TRUE;
}

BOOL detectWindowMaximized() {
    BOOL found = FALSE;
    EnumWindows(checkMaximized, reinterpret_cast<LPARAM>(&found));
    return found;
}
