# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2", "watchfiles>=1.1,<2"]
# ///
"""Opt-in end-to-end smoke test. Pass the freshly built wallitor-gui.exe."""

import argparse
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch


def check(exe, root):
    repo = Path(__file__).resolve().parents[2]
    preview = runpy.run_path(str(repo / "skills/wallitor/scripts/preview.py"))
    runner = preview["run"]
    project = root / "scene"
    project.mkdir()
    (project / "index.html").write_text(
        '<script type="application/json" id="wallitor-api">'
        '{"apiVersion":1,"uses":["audio.spectrum"]}</script>'
        '<link rel="stylesheet" href="./style.css"><script type="module" src="./main.js"></script>'
    )
    (project / "main.js").write_text('import "./module.js"')
    # Only color the page after the actual private port receives Rust's
    # fixture. Both capture colors would otherwise be the same default.
    (project / "module.js").write_text("""
        const api = window.wallitor
        if (api?.apiVersion !== 1 || !Object.isFrozen(api) || window.__TAURI_INTERNALS__) {
            throw new Error("Unexpected API surface")
        }
        api.subscribe('clock', ({status, value}) => {
            if (status !== 'ready') return
            const bands = api.get('audio.spectrum')?.value?.bands
            if (!Number.isFinite(value?.unixMs) || bands?.length !== 32 || !Object.isFrozen(bands)) {
                console.error("Invalid read-only preview data")
                return
            }
            document.body.dataset.loaded = "yes"
        })
    """)
    style = project / "style.css"
    style.write_text("body[data-loaded] { background: red }")
    args = argparse.Namespace(
        exe=exe, source=project, out=root / "screenshots", watch=True, size=[(320, 180), (180, 320)],
        browser="msedge", duration_ms=250
    )
    captures = []

    def capture(report):
        print(report, flush=True)
        assert report["revision"] == len(captures) + 1
        views = report["views"]
        assert len(views) == 2
        if not captures:
            assert report["ok"]
            captures.append(Path(views[0]["screenshot"]).read_bytes())
            assert all(view["timing"]["frames"] == 0 for view in views)
            style.write_text("body[data-loaded] { background: blue }")
        elif len(captures) == 1:
            assert report["ok"]
            assert Path(views[0]["screenshot"]).read_bytes() != captures[0]
            captures.append(True)
            (project / "module.js").write_text('throw new Error("preview-test")')
        elif len(captures) == 2:
            assert not report["ok"] and "preview-test" in str(views[0]["errors"])
            captures.append(True)
            (project / "module.js").write_text("fetch('https://example.invalid/blocked')")
        else:
            assert not report["ok"] and "connect-src" in str(views[0]["errors"])
            captures.append(True)
            raise KeyboardInterrupt

    with patch.dict(runner.__globals__, {"emit": capture}):
        try:
            runner(args)
        except KeyboardInterrupt:
            assert len(captures) == 4
        else:
            raise AssertionError("Watch returned early")


if __name__ == "__main__":
    with TemporaryDirectory(prefix="wallitor-preview-test-") as path:
        check(Path(sys.argv[1]).resolve(strict=True), Path(path))
