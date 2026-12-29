#include "pch.h"
#include "playerInstance.h"
#include "coverage.h"
#include <dwmapi.h>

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

    struct Report {
        CoverageSource* sources;
        DWORD remaining;
        DWORD enabled;
        LPCWSTR const* exceptions;
        DWORD count;

        bool ignores(LPCWSTR program) const {
            if (!program[0]) return false;
            for (DWORD i = 0; i < count; ++i) {
                if (exceptions[i] &&
                    CompareStringOrdinal(program, -1, exceptions[i], -1, TRUE) == CSTR_EQUAL)
                    return true;
            }
            return false;
        }
    };

    void describeWindow(CoverageSource& source, HWND window, DWORD kind, LPCWSTR display) {
        source = {};
        source.kind = kind;
        source.pid = ownerProcess(window);
        lstrcpynW(source.display, display, ARRAYSIZE(source.display));
        GetWindowTextW(window, source.title, ARRAYSIZE(source.title));
        GetClassNameW(window, source.windowClass, ARRAYSIZE(source.windowClass));
        HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, source.pid);
        if (!process) return;
        WCHAR path[1024]{};
        DWORD length = ARRAYSIZE(path);
        if (QueryFullProcessImageNameW(process, 0, path, &length)) {
            const WCHAR* name = wcsrchr(path, L'\\');
            lstrcpynW(source.program, name ? name + 1 : path, ARRAYSIZE(source.program));
        }
        CloseHandle(process);
    }

    struct CoverageSearch {
        HMONITOR monitor;
        coverage::Display display;
        HWND shell;
        DWORD ownProcess;
        DWORD result;
        Report& report;
        LPCWSTR device;
    };

    coverage::Rect bounds(RECT r) {
        return { r.left, r.top, r.right, r.bottom };
    }

    bool desktopSurface(HWND window) {
        if (window == GetDesktopWindow()) return true;
        WCHAR name[64]{};
        if (!GetClassNameW(window, name, ARRAYSIZE(name))) return true;
        // Only skip shell surfaces. Explorer file windows are regular apps.
        return lstrcmpiW(name, L"Progman") == 0 || lstrcmpiW(name, L"WorkerW") == 0 ||
               lstrcmpiW(name, L"Shell_TrayWnd") == 0 ||
               lstrcmpiW(name, L"Shell_SecondaryTrayWnd") == 0;
    }

    coverage::Rect clientBounds(HWND window) {
        RECT client{};
        if (!GetClientRect(window, &client)) return {};
        // A zero offset is valid when the client starts at the desktop origin.
        SetLastError(ERROR_SUCCESS);
        if (!MapWindowPoints(window, nullptr, reinterpret_cast<POINT*>(&client), 2)
            && GetLastError() != ERROR_SUCCESS) {
            return {};
        }
        return bounds(client);
    }

    BOOL CALLBACK checkCoverage(HWND window, LPARAM context) {
        auto& search = *reinterpret_cast<CoverageSearch*>(context);
        if (window == search.shell || !IsWindowVisible(window) || IsIconic(window) ||
            ownerProcess(window) == search.ownProcess) return TRUE;

        const bool maximizedHere = IsZoomed(window) &&
            MonitorFromWindow(window, MONITOR_DEFAULTTONULL) == search.monitor;
        RECT outer{};
        const bool canCover = GetWindowRect(window, &outer) &&
                              coverage::covers(bounds(outer), search.display.monitor);
        const bool needMaximized = maximizedHere && !(search.result & coverage::Maximized);
        const bool needFullscreen = canCover && !(search.result & coverage::Fullscreen);
        if ((!needMaximized && !needFullscreen) || desktopSurface(window)) return TRUE;

        // Only query DWM for candidates, including windows on other virtual desktops.
        DWORD cloaked = 0;
        if (SUCCEEDED(DwmGetWindowAttribute(window, DWMWA_CLOAKED, &cloaked, sizeof(cloaked)))
            && cloaked) return TRUE;

        // GetWindowRect can include invisible resize borders. The actual client
        // area must cover the screen before treating the window as fullscreen.
        coverage::Window candidate{ {}, maximizedHere, false };
        // IsWindowVisible also succeeds for fully transparent layered overlays.
        // Only a global alpha reported with LWA_ALPHA applies to the whole window.
        if (GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_LAYERED) {
            BYTE alpha = 255;
            DWORD flags = 0;
            if (GetLayeredWindowAttributes(window, nullptr, &alpha, &flags) && (flags & LWA_ALPHA)) {
                candidate.opacity = alpha;
            }
        }
        if (canCover) {
            candidate.client = clientBounds(window);
            const LONG_PTR style = GetWindowLongPtrW(window, GWL_STYLE);
            candidate.framed = (style & WS_CAPTION) == WS_CAPTION || (style & WS_THICKFRAME) != 0;
        }
        const DWORD kind = coverage::classify(search.display, candidate);
        auto& report = search.report;
        if (!kind || (search.result & kind)) return TRUE;
        // Filter BEFORE aggregating coverage. A second window with the same
        // kind behind an exception may still pause this display.
        const bool record = (kind & report.enabled) && report.remaining;
        if (record || report.count) {
            CoverageSource source;
            describeWindow(source, window, kind, search.device);
            if (report.ignores(source.program)) return TRUE;
            if (record) {
                *report.sources++ = source;
                --report.remaining;
            }
        }
        search.result |= kind;
        return search.result != (coverage::Maximized | coverage::Fullscreen);
    }

    DWORD monitorCoverage(HMONITOR monitor, Report& report) {
        MONITORINFOEXW info{};
        info.cbSize = sizeof(info);
        if (!monitor || !GetMonitorInfoW(monitor, &info)) return coverage::Uncovered;

        CoverageSearch search{ monitor, { bounds(info.rcMonitor), bounds(info.rcWork) },
                               GetShellWindow(), GetCurrentProcessId(), coverage::Uncovered,
                               report, info.szDevice };
        EnumWindows(checkCoverage, reinterpret_cast<LPARAM>(&search));
        return search.result;
    }

    struct SpanSearch {
        coverage::Span span;
        Report& report;
    };

    BOOL CALLBACK checkMonitor(HMONITOR monitor, HDC, LPRECT, LPARAM context) {
        auto& search = *reinterpret_cast<SpanSearch*>(context);
        search.span.include(monitorCoverage(monitor, search.report));
        return search.span.result() != coverage::Uncovered;
    }

    bool positionPlayer(HWND player, HWND worker, const RECT& target) {
        // The host uses a per-monitor DPI context for the whole call. Map the
        // physical desktop rectangle (possibly negative) into WorkerW coordinates.
        RECT local = target;
        SetLastError(ERROR_SUCCESS);
        if (!MapWindowPoints(nullptr, worker, reinterpret_cast<POINT*>(&local), 2)
            && GetLastError() != ERROR_SUCCESS) return false;

        // The first move to another DPI can cause WM_DPICHANGED to adjust the
        // suggested size. Reapply the requested physical bounds once if needed.
        for (int attempt = 0; attempt < 2; ++attempt) {
            if (!SetWindowPos(player, nullptr, local.left, local.top,
                              local.right - local.left, local.bottom - local.top,
                              SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED)) return false;
            const auto actual = clientBounds(player);
            if (coverage::matches(actual, bounds(target))) return true;
        }
        return false;
    }
}

BOOL isWallpaperAttached(HWND player, const RECT& target) {
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId()) return FALSE;
    // Read-only. A healthy probe must not create WorkerW, reposition the
    // player or change its z-order, even while covered by another app.
    HWND progman = FindWindowW(L"Progman", nullptr);
    HWND worker = progman ? findWorker(progman) : nullptr;
    return worker && GetAncestor(player, GA_PARENT) == worker &&
           coverage::matches(clientBounds(player), bounds(target));
}

BOOL set_as_wallpaper(HWND player, const RECT& target) {
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId() ||
        target.left >= target.right || target.top >= target.bottom) {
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
    if (GetAncestor(player, GA_PARENT) == worker) return positionPlayer(player, worker, target);

    // SetParent does not change WS_POPUP / WS_CHILD for us.
    const LONG_PTR style = GetWindowLongPtrW(player, GWL_STYLE);
    SetLastError(ERROR_SUCCESS);
    const LONG_PTR childStyle = (style & ~(WS_POPUP | WS_OVERLAPPEDWINDOW)) | WS_CHILD;
    if (!SetWindowLongPtrW(player, GWL_STYLE, childStyle)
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
    if (positionPlayer(player, worker, target)) return TRUE;
    SetParent(player, previous);
    SetWindowLongPtrW(player, GWL_STYLE, style);
    return FALSE;
}

DWORD detectWallpaperCoverage(HWND player, bool span, CoverageSource* sources,
                              DWORD capacity, DWORD enabled,
                              LPCWSTR const* exceptions, DWORD count) {
    Report report{ sources, sources ? capacity : 0, enabled,
                   exceptions, exceptions ? count : 0 };
    if (report.remaining) sources[0].kind = 0;
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId()) {
        return coverage::Uncovered;
    }
    DWORD result = coverage::Uncovered;
    if (!span) {
        result = monitorCoverage(MonitorFromWindow(player, MONITOR_DEFAULTTONULL), report);
    } else {
        SpanSearch search{ {}, report };
        if (EnumDisplayMonitors(nullptr, nullptr, checkMonitor, reinterpret_cast<LPARAM>(&search))) {
            result = search.span.result();
        }
    }
    if (report.remaining) report.sources->kind = 0;
    return result;
}
