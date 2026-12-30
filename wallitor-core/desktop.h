#pragma once

namespace desktop {
    // ABI shared with handler/apply/desktop.rs. Status bits 0 and 1
    // describe the detected parent, even when the position is stale.
    enum Backend : unsigned { Auto = 0, Worker = 1, Progman = 2 };
    enum Status : unsigned { Attached = 4, Occluded = 8 };
    enum Flags : unsigned { Request = 1, LastAttempt = 2 };
    enum Result : unsigned { Failed = 0, Success = 1, Waiting = 2, Requested = 3 };

    // Auto prefers the background worker, allowing time for Explorer to
    // create it before trying the independent layer on a raised desktop.
    constexpr Backend choose(unsigned preference, bool worker, bool raised, bool lastAttempt) {
        if (worker && (preference == Worker || preference == Auto)) return Worker;
        if (raised && (preference == Progman || (lastAttempt && preference == Auto))) return Progman;
        return Auto; // no usable host yet
    }

    // Per-pixel opacity or a color key cannot be inferred from a rectangle.
    constexpr bool opaqueLayer(bool known, bool onlyAlpha, unsigned char alpha) {
        return known && onlyAlpha && alpha == 255;
    }
}
