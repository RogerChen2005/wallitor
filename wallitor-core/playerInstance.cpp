#include "pch.h"
#include "playerInstance.h"
#include "windowGeometry.h"
#include <dwmapi.h>

namespace {
    using namespace geometry;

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

    bool desktopSurface(HWND window) {
        if (window == GetDesktopWindow()) return true;
        WCHAR name[64]{};
        if (!GetClassNameW(window, name, ARRAYSIZE(name))) return true;
        // Only skip shell surfaces. Explorer file windows are regular apps.
        return lstrcmpiW(name, L"Progman") == 0 || lstrcmpiW(name, L"WorkerW") == 0 ||
               lstrcmpiW(name, L"Shell_TrayWnd") == 0 ||
               lstrcmpiW(name, L"Shell_SecondaryTrayWnd") == 0;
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
