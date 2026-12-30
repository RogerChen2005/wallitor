// Windows-only regression test for the private placement helpers. These are
// hidden local windows. Never discover Explorer or request a WorkerW here.
#include "../desktop.cpp"
#include <cstdio>

#define CHECK(expr) do { if (!(expr)) { \
    std::fprintf(stderr, "Line %d: %s failed (%lu)\n", __LINE__, #expr, GetLastError()); \
    return 1; \
} } while (false)

int main() {
    constexpr DWORD noFocus = WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
    const HWND active = GetActiveWindow();
    const HWND root = CreateWindowExW(noFocus, L"STATIC", nullptr, WS_POPUP,
                                      -20, -40, 1000, 800, nullptr, nullptr, nullptr, nullptr);
    CHECK(root);
    const HWND worker = CreateWindowExW(0, L"STATIC", nullptr, WS_CHILD,
                                        7, 13, 920, 760, root, nullptr, nullptr, nullptr);
    const HWND icons = CreateWindowExW(0, L"STATIC", nullptr, WS_CHILD,
                                       0, 0, 920, 760, root, nullptr, nullptr, nullptr);
    const HWND player = CreateWindowExW(noFocus, L"STATIC", nullptr, WS_POPUP,
                                        35, 67, 300, 200, nullptr, nullptr, nullptr, nullptr);
    CHECK(icons && worker && player);
    CHECK(SetWindowPos(icons, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE));

    RECT target{ 2, 4, 765, 531 };
    Hosts fake{ GetCurrentProcessId(), root, icons, worker, true, bounds(target) };
    Snapshot initial{};
    CHECK(initial.save(player));
    CHECK(mount(player, fake, target, Worker, initial));
    CHECK(GetParent(player) == worker && coverage::matches(clientBounds(player), bounds(target)));
    CHECK(GetWindowLongPtrW(player, GWL_STYLE) & WS_CHILD);

    Snapshot inside{};
    CHECK(inside.save(player));
    CHECK(mount(player, fake, target, Progman, inside));
    CHECK(GetParent(player) == root && ordered(player, fake));
    CHECK(GetWindowLongPtrW(player, GWL_EXSTYLE) & WS_EX_LAYERED);
    CHECK(GetWindowLongPtrW(player, GWL_EXSTYLE) & WS_EX_NOACTIVATE);
    CHECK(coverage::matches(clientBounds(player), bounds(target)));

    // An impossible anchor order must roll back even after SetParent.
    Snapshot raised{};
    CHECK(raised.save(player));
    CHECK(mount(player, fake, target, Worker, raised));
    CHECK(!(GetWindowLongPtrW(player, GWL_EXSTYLE) & WS_EX_LAYERED));
    CHECK(GetPropW(player, addedLayer) == nullptr);
    Hosts broken = fake;
    broken.icons = worker;
    CHECK(!mount(player, broken, target, Progman, inside));
    CHECK(inside.restore(player));
    CHECK(GetParent(player) == worker);
    CHECK(GetWindowLongPtrW(player, GWL_EXSTYLE) == inside.ex);
    CHECK(coverage::matches(clientBounds(player), bounds(target)));

    CHECK(initial.restore(player));
    CHECK(GetParent(player) == nullptr);
    CHECK(GetWindowLongPtrW(player, GWL_STYLE) == initial.style);
    CHECK(GetWindowLongPtrW(player, GWL_EXSTYLE) == initial.ex);
    CHECK(coverage::matches(clientBounds(player), bounds(initial.rect)));
    // A layer owned by the renderer must survive both mode changes.
    CHECK(writeStyle(player, GWL_EXSTYLE, initial.ex | WS_EX_LAYERED));
    CHECK(SetLayeredWindowAttributes(player, 0, 195, LWA_ALPHA));
    Snapshot renderer{};
    CHECK(renderer.save(player));
    CHECK(mount(player, fake, target, Progman, renderer));
    CHECK(GetPropW(player, addedLayer) == nullptr);
    CHECK(raised.save(player));
    CHECK(mount(player, fake, target, Worker, raised));
    BYTE alpha{};
    DWORD flags{};
    CHECK(GetLayeredWindowAttributes(player, nullptr, &alpha, &flags));
    CHECK(alpha == 195 && flags == LWA_ALPHA);
    CHECK(!IsWindowVisible(player) && GetActiveWindow() == active);
    DestroyWindow(player);
    DestroyWindow(root);
    std::puts("Hidden desktop host tests passed");
    return 0;
}
