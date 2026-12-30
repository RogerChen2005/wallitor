#include "../coverage.h"
#include "../desktop.h"
#include <cstdio>

using namespace coverage;

constexpr Rect screen{ 0, 0, 1920, 1080 };
constexpr Display primary{ screen, { 0, 0, 1920, 1040 } };
constexpr Display autoHide{ screen, screen };
constexpr Display left{ { -2560, -360, 0, 1080 }, { -2512, -360, 0, 1080 } };

struct Case {
    const char* name;
    Display display;
    Window window;
    Kind expected;
};

constexpr Case cases[] = {
    { "borderless game", primary, { screen, false, false }, Fullscreen },
    { "invisible layered overlay within tolerance", primary, { { 0, 0, 1919, 1080 }, false, false, 0 }, Uncovered },
    { "transparent maximized overlay", primary, { screen, true, false, 0 }, Uncovered },
    { "visible layered fullscreen", primary, { screen, false, false, 230 }, Fullscreen },
    { "F11 with maximize bit and frame styles", primary, { screen, true, true }, Fullscreen },
    { "borderless video over hidden taskbar", autoHide, { screen, true, false }, Fullscreen },
    { "ordinary maximize", primary, { primary.work, true, true }, Maximized },
    { "framed maximize with hidden taskbar", autoHide, { screen, true, true }, Maximized },
    { "maximize beside vertical taskbar", left, { left.work, true, false }, Maximized },
    { "manually fitted work area", primary, { primary.work, false, false }, Uncovered },
    { "missing client bounds", primary, { {}, false, false }, Uncovered },
    { "maximized with unavailable client bounds", primary, { {}, true, true }, Maximized },
    { "two pixels of rounding", primary, { { 2, 2, 1918, 1078 }, false, false }, Fullscreen },
    { "visible gap", primary, { { 0, 0, 1917, 1080 }, false, false }, Uncovered },
    { "negative screen coordinates", left, { left.monitor, false, false }, Fullscreen },
    { "other monitor", left, { screen, false, false }, Uncovered },
    { "overlap from neighbor", left, { { -8, 0, 1928, 1088 }, false, true }, Uncovered },
    { "span covers left", left, { { -2560, -360, 1920, 1080 }, false, false }, Fullscreen },
    { "span covers primary", primary, { { -2560, -360, 1920, 1080 }, false, false }, Fullscreen },
    { "span misses top", left, { { -2560, 0, 1920, 1080 }, false, false }, Uncovered },
};

int main() {
    using namespace desktop;
    static_assert(Worker == 1 && Progman == 2 && Attached == 4 && Occluded == 8,
                  "Desktop status bits shared with Rust");
    static_assert(choose(Auto, true, true, true) == Worker, "prefer WorkerW");
    static_assert(choose(Auto, false, true, false) == Auto, "wait for WorkerW");
    static_assert(choose(Auto, false, true, true) == Progman, "raised fallback");
    static_assert(choose(Auto, false, false, true) == Auto, "no unverified fallback");
    static_assert(choose(Worker, false, true, true) == Auto, "honor forced WorkerW");
    static_assert(choose(Progman, true, false, true) == Auto, "no forced Progman on classic desktop");
    static_assert(choose(Progman, true, true, false) == Progman, "explicit raised desktop");
    static_assert(choose(9, true, true, true) == Auto, "reject unknown options");
    static_assert(opaqueLayer(true, true, 255), "opaque layered cover");
    static_assert(!opaqueLayer(false, true, 255), "unknown per-pixel alpha");
    static_assert(!opaqueLayer(true, false, 255), "color key");
    static_assert(!opaqueLayer(true, true, 0), "transparent");
    static_assert(!opaqueLayer(true, true, 254), "partly transparent");
    static_assert(matches({ -2562, -358, 2, 1078 }, left.monitor), "DPI rounding");
    static_assert(!matches({ -2560, -360, 1920, 1080 }, left.monitor), "old span");
    static_assert(!matches({ 3, 0, 1923, 1080 }, screen), "shifted player");
    static_assert(!matches({}, screen), "missing client bounds");
    static_assert(Uncovered == 0 && Maximized == 1 && Fullscreen == 2 && Mixed == 4,
                  "DLL bit assignments");
    static_assert((classify(primary, { screen, true, false }) |
                   classify(primary, { primary.work, true, true })) == 3, "both bits");
    constexpr Window transparent{ { 0, 0, 1919, 1080 }, false, false, 0 };
    static_assert((classify(primary, transparent) |
                   classify(primary, { primary.work, true, true })) == Maximized,
                  "an invisible overlay must not turn a maximized desktop into fullscreen");
    static_assert((classify(primary, transparent) |
                   classify(primary, { screen, false, false })) == Fullscreen,
                  "an invisible overlay must not suppress real fullscreen playback");
    // Mixed applies only if all displays have coverage but no bit in common.
    Span span;
    if (span.result() != Uncovered) return 1;
    span.include(Maximized | Fullscreen);
    if (span.result() != (Maximized | Fullscreen)) return 1;
    span.include(Fullscreen);
    if (span.result() != Fullscreen) return 1;
    span.include(Maximized);
    if (span.result() != Mixed) return 1;
    span.include(Uncovered);
    if (span.result() != Uncovered) return 1;
    span = {};
    span.include(Maximized);
    span.include(Fullscreen);
    if (span.result() != Mixed) return 1;
    span = {};
    span.include(Maximized);
    span.include(Maximized);
    if (span.result() != Maximized) return 1;
    span.include(Uncovered);
    if (span.result() != Uncovered) return 1;
    for (const auto& item : cases) {
        if (classify(item.display, item.window) != item.expected) {
            std::fprintf(stderr, "Failed: %s\n", item.name);
            return 1;
        }
    }
    std::puts("Window coverage tests passed");
    return 0;
}
