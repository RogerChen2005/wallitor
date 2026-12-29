#pragma once

namespace coverage {
    enum Kind : unsigned {
        Uncovered = 0,
        Maximized = 1,
        Fullscreen = 2,
        Mixed = 4
    };

    // Every display must be covered. Mixed requires both pause options.
    struct Span {
        unsigned common = Maximized | Fullscreen;
        bool seen = false;
        bool allCovered = true;

        constexpr void include(unsigned flags) {
            common &= flags;
            allCovered = allCovered && (flags & (Maximized | Fullscreen)) != 0;
            seen = true;
        }

        constexpr unsigned result() const {
            if (!seen || !allCovered) return Uncovered;
            return common ? common : Mixed;
        }
    };

    struct Rect {
        long left, top, right, bottom;
    };

    // Compare edges in desktop coordinates. A spanning game can cover a
    // monitor even when the largest part of its window is on another one.
    constexpr bool covers(Rect area, Rect monitor) {
        constexpr long tolerance = 2;
        return area.left < area.right && area.top < area.bottom &&
               area.left <= monitor.left + tolerance &&
               area.top <= monitor.top + tolerance &&
               area.right >= monitor.right - tolerance &&
               area.bottom >= monitor.bottom - tolerance;
    }

    // Placement should match on all four edges, including rounding on
    // mixed-DPI displays. An oversized window can cover the wrong monitors.
    constexpr bool matches(Rect actual, Rect target) {
        return covers(actual, target) && covers(target, actual);
    }

    struct Display {
        Rect monitor;
        Rect work;
    };

    struct Window {
        Rect client;
        bool maximizedHere;
        bool framed;
        unsigned char opacity = 255;
    };

    constexpr Kind classify(Display display, Window window) {
        if (window.opacity == 0) return Uncovered;
        // Auto-hiding the taskbar can give a normal maximized app the whole
        // screen. Retain its maximize state if the normal window frame remains.
        const bool normalMaximize = window.maximizedHere && window.framed &&
                                    covers(display.work, display.monitor);
        if (!normalMaximize && covers(window.client, display.monitor)) {
            return Fullscreen;
        }
        return window.maximizedHere ? Maximized : Uncovered;
    }
}
