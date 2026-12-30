#include "pch.h"
#include "playerInstance.h"
#include "desktop.h"
#include "windowGeometry.h"
#include <dwmapi.h>

namespace {
    using namespace geometry;
    using namespace desktop;

    constexpr UINT createWorkerMessage = 0x052C;
    constexpr wchar_t addedLayer[] = L"Wallitor.AddedLayeredStyle";
    constexpr UINT placementFlags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED;

    struct Hosts {
        DWORD shell;
        HWND progman;
        HWND icons;
        HWND worker;
        bool raised;
        coverage::Rect target;
    };

    // Skip unrelated hidden message windows named WorkerW and never attach
    // to a similarly named host from another process.
    HWND nextWorker(HWND parent, HWND after, const Hosts& hosts) {
        for (int i = 0; i < 256; ++i) {
            after = FindWindowExW(parent, after, L"WorkerW", nullptr);
            if (!after) break;
            if (ownerProcess(after) == hosts.shell && IsWindowVisible(after) &&
                coverage::covers(clientBounds(after), hosts.target) &&
                !FindWindowExW(after, nullptr, L"SHELLDLL_DefView", nullptr)) return after;
        }
        return nullptr;
    }

    BOOL CALLBACK findClassic(HWND window, LPARAM context) {
        auto& hosts = *reinterpret_cast<Hosts*>(context);
        if (ownerProcess(window) != hosts.shell) return TRUE;
        const HWND icons = FindWindowExW(window, nullptr, L"SHELLDLL_DefView", nullptr);
        if (icons && ownerProcess(icons) == hosts.shell) {
            hosts.worker = nextWorker(nullptr, window, hosts);
            if (hosts.worker) return FALSE;
        }
        return TRUE;
    }

    Hosts discover(const RECT& target) {
        Hosts hosts{};
        hosts.target = bounds(target);
        hosts.shell = ownerProcess(GetShellWindow());
        if (!hosts.shell) return {};
        hosts.progman = FindWindowW(L"Progman", nullptr);
        if (!hosts.progman || ownerProcess(hosts.progman) != hosts.shell) return {};
        hosts.icons = FindWindowExW(hosts.progman, nullptr, L"SHELLDLL_DefView", nullptr);
        if (hosts.icons && ownerProcess(hosts.icons) == hosts.shell) {
            // Search *after* the icon window. Explorer may leave old workers
            // visible while replacing the current desktop background.
            hosts.worker = nextWorker(hosts.progman, hosts.icons, hosts);
            hosts.raised = IsWindowVisible(hosts.progman) &&
                coverage::covers(clientBounds(hosts.progman), hosts.target) &&
                (GetWindowLongPtrW(hosts.progman, GWL_EXSTYLE) & WS_EX_NOREDIRECTIONBITMAP) &&
                (GetWindowLongPtrW(hosts.icons, GWL_EXSTYLE) & WS_EX_LAYERED);
        }
        if (!hosts.worker && !hosts.raised)
            EnumWindows(findClassic, reinterpret_cast<LPARAM>(&hosts));
        return hosts;
    }

    // Check only sibling windows in the desktop, never normal top-level
    // apps. Bound traversal in case the shell is reordering concurrently.
    bool hasCover(HWND below, HWND stop, DWORD shell, coverage::Rect target) {
        HWND other = GetWindow(below, GW_HWNDPREV);
        for (int i = 0; i < 256 && other && other != stop; ++i, other = GetWindow(other, GW_HWNDPREV)) {
            const DWORD pid = ownerProcess(other);
            if (!pid || pid == shell || pid == GetCurrentProcessId()) continue;
            if (!IsWindowVisible(other) || IsIconic(other)) continue;
            const LONG_PTR ex = GetWindowLongPtrW(other, GWL_EXSTYLE);
            if (ex & WS_EX_TRANSPARENT) continue;
            if (ex & WS_EX_LAYERED) {
                BYTE alpha{};
                DWORD flags{};
                const bool known = GetLayeredWindowAttributes(other, nullptr, &alpha, &flags) != FALSE;
                if (!opaqueLayer(known, flags == LWA_ALPHA, alpha)) continue;
            }
            DWORD cloaked{};
            if (SUCCEEDED(DwmGetWindowAttribute(other, DWMWA_CLOAKED, &cloaked, sizeof(cloaked)))
                && cloaked) continue;
            if (coverage::covers(clientBounds(other), target)) return true;
        }
        return false;
    }

    bool precedes(HWND first, HWND second) {
        for (int i = 0; i < 256 && second; ++i) {
            second = GetWindow(second, GW_HWNDPREV);
            if (second == first) return true;
        }
        return false;
    }

    bool ordered(HWND player, const Hosts& hosts) {
        return precedes(hosts.icons, player) && (!hosts.worker || precedes(player, hosts.worker));
    }

    bool writeStyle(HWND player, int index, LONG_PTR value) {
        SetLastError(ERROR_SUCCESS);
        return SetWindowLongPtrW(player, index, value) || GetLastError() == ERROR_SUCCESS;
    }

    bool reparent(HWND player, HWND parent) {
        // An unowned top-level window has a null previous parent on success.
        SetLastError(ERROR_SUCCESS);
        if (!SetParent(player, parent) && GetLastError() != ERROR_SUCCESS) return false;
        return GetAncestor(player, GA_PARENT) == (parent ? parent : GetDesktopWindow());
    }

    struct Snapshot {
        LONG_PTR style, ex;
        HWND parent, owner, previous;
        RECT rect;
        bool ownLayer;

        bool save(HWND player) {
            style = GetWindowLongPtrW(player, GWL_STYLE);
            ex = GetWindowLongPtrW(player, GWL_EXSTYLE);
            parent = (style & WS_CHILD) ? GetAncestor(player, GA_PARENT) : nullptr;
            owner = parent ? nullptr : GetWindow(player, GW_OWNER);
            previous = GetWindow(player, GW_HWNDPREV);
            ownLayer = GetPropW(player, addedLayer) != nullptr;
            return GetWindowRect(player, &rect) && mapRect(nullptr, parent, rect);
        }

        bool restore(HWND player) const {
            if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId()) return false;
            bool ok = true;
            if (GetAncestor(player, GA_PARENT) != (parent ? parent : GetDesktopWindow()))
                ok = reparent(player, parent);
            ok = writeStyle(player, GWL_STYLE, style) && ok;
            ok = writeStyle(player, GWL_EXSTYLE, ex) && ok;
            if (ownLayer)
                ok = SetLayeredWindowAttributes(player, 0, 255, LWA_ALPHA) && ok;
            if (!parent && owner && GetWindow(player, GW_OWNER) != owner)
                ok = writeStyle(player, GWLP_HWNDPARENT, reinterpret_cast<LONG_PTR>(owner)) && ok;
            // Only restore order relative to a still-valid sibling.
            const bool valid = !previous || (IsWindow(previous) &&
                GetAncestor(previous, GA_PARENT) == GetAncestor(player, GA_PARENT));
            const int width = rect.right - rect.left, height = rect.bottom - rect.top;
            if (valid && SetWindowPos(player, previous, rect.left, rect.top,
                                      width, height, placementFlags)) return ok;
            // A top-level sibling can disappear or reject insertion across
            // integrity levels. Still restore the original screen rectangle.
            return SetWindowPos(player, nullptr, rect.left, rect.top, width, height,
                                placementFlags | SWP_NOZORDER) && ok;
        }
    };

    bool mount(HWND player, const Hosts& hosts, const RECT& target, Backend mode, const Snapshot& old) {
        const bool layered = mode == Progman;
        const HWND parent = layered ? hosts.progman : hosts.worker;
        RECT local = target;
        if (!parent || ownerProcess(parent) != hosts.shell || !mapRect(nullptr, parent, local))
            return false;
        const LONG_PTR childStyle = (old.style & ~(WS_POPUP | WS_OVERLAPPEDWINDOW)) | WS_CHILD;
        if (old.style != childStyle && !writeStyle(player, GWL_STYLE, childStyle)) return false;
        // Keep any transparency owned by WebView2 intact. Remove only a
        // WS_EX_LAYERED bit that we added ourselves when leaving Progman.
        const bool add = layered && !(old.ex & WS_EX_LAYERED);
        if (add && (!writeStyle(player, GWL_EXSTYLE, old.ex | WS_EX_LAYERED) ||
                    !SetLayeredWindowAttributes(player, 0, 255, LWA_ALPHA))) return false;
        if (!layered && old.ownLayer &&
            !writeStyle(player, GWL_EXSTYLE, old.ex & ~WS_EX_LAYERED)) return false;
        if (old.parent != parent && !reparent(player, parent)) return false;

        // Do not steal the Z order on a healthy refit, even when a foreign
        // wallpaper covers this one. Reapply geometry once on a DPI change.
        for (int attempt = 0; attempt < 2; ++attempt) {
            const bool reorder = layered && !ordered(player, hosts);
            if (!SetWindowPos(player, reorder ? hosts.icons : nullptr, local.left, local.top,
                              local.right - local.left, local.bottom - local.top,
                              placementFlags | (reorder ? 0 : SWP_NOZORDER))) return false;
            if (GetAncestor(player, GA_PARENT) != parent || (layered && !ordered(player, hosts)))
                return false;
            if (!coverage::matches(clientBounds(player), bounds(target))) continue;
            if (add && !SetPropW(player, addedLayer, reinterpret_cast<HANDLE>(1))) return false;
            if (!layered && old.ownLayer) RemovePropW(player, addedLayer);
            return true;
        }
        return false;
    }
}

DWORD desktopStatus(HWND player, const RECT& target) {
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId()) return 0;
    const Hosts hosts = discover(target);
    const HWND parent = GetAncestor(player, GA_PARENT);
    if (!parent) return 0;
    const bool layered = parent == hosts.progman && hosts.raised;
    if (!layered && parent != hosts.worker) return 0;
    DWORD status = layered ? Progman : Worker;
    if (!coverage::matches(clientBounds(player), bounds(target)) ||
        (layered && !ordered(player, hosts))) return status;
    status |= Attached;
    const bool nested = !layered && GetAncestor(parent, GA_PARENT) == hosts.progman;
    if (hasCover(player, layered ? hosts.icons : nullptr, hosts.shell, bounds(target)) ||
        (nested && hasCover(parent, hosts.icons, hosts.shell, bounds(target)))) status |= Occluded;
    return status;
}

DWORD attachWallpaper(HWND player, const RECT& target, DWORD backend, DWORD flags) {
    if (!IsWindow(player) || ownerProcess(player) != GetCurrentProcessId() ||
        target.left >= target.right || target.top >= target.bottom || backend > Progman)
        return Failed;

    Hosts hosts = discover(target);
    bool requested = false;
    if (hosts.progman && !hosts.worker && (flags & Request)) {
        requested = true;
        SendMessageTimeoutW(hosts.progman, createWorkerMessage, 0, 0, SMTO_ABORTIFHUNG, 1000, nullptr);
        hosts = discover(target);
    }
    const auto mode = choose(backend, hosts.worker != nullptr, hosts.raised, (flags & LastAttempt) != 0);
    if (mode == Auto) {
        if (backend == Progman && hosts.worker) return Failed;
        return requested ? Requested : Waiting;
    }

    Snapshot old{};
    if (!old.save(player)) return Failed;
    if (mount(player, hosts, target, mode, old)) return Success;
    if (!old.restore(player)) return Failed;
    if (backend == Auto && mode == Worker && hosts.raised) {
        if (mount(player, hosts, target, Progman, old)) return Success;
        old.restore(player);
    }
    return Failed;
}
