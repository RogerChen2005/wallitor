# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2", "watchfiles>=1.1,<2"]
# ///
"""Render a Wallitor HTML snapshot in an offline, disposable browser context."""

import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import Error, sync_playwright
from watchfiles import watch


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
DEFAULT_EXE = ROOT / "wallitor-gui.exe"
TIMEOUT = 10_000
HOST = "https://preview.wallitor.invalid/"


def size(text):
    try:
        width, height = map(int, text.lower().split("x"))
        if 64 <= width <= 4096 and 64 <= height <= 4096:
            return width, height
    except ValueError:
        pass
    raise argparse.ArgumentTypeError("Expected WIDTHxHEIGHT, 64 to 4096 pixels per side")


def arguments():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path, help="One HTML file or a project folder")
    cli.add_argument("--exe", type=Path, default=DEFAULT_EXE, help="Trusted Wallitor installation")
    cli.add_argument("--out", type=Path, help="New output directory outside the wallpaper")
    cli.add_argument("--size", type=size, action="append", help="WIDTHxHEIGHT, repeat up to 8 times")
    cli.add_argument("--watch", action="store_true", help="Re-render on save until Ctrl+C")
    cli.add_argument("--duration-ms", type=int, default=1200, help="Sample 200–10000 ms after warmup")
    cli.add_argument("--browser", choices=["msedge", "chromium"], default="msedge")
    args = cli.parse_args()
    args.size = list(dict.fromkeys(args.size or [(1280, 720)]))
    if len(args.size) > 8 or not 200 <= args.duration_ms <= 10000:
        cli.error("Use at most 8 sizes and 200 to 10000 ms")
    return args


def snapshot(exe, source):
    with tempfile.TemporaryDirectory(prefix="wallitor-input-") as scratch:
        target = Path(scratch) / "input.bin"
        result = subprocess.run(
            [exe, "validate", source.absolute(), "--snapshot", target],
            capture_output=True, timeout=30, encoding="utf-8", check=False
        )
        report = json.loads(result.stdout)
        if result.returncode or not report.get("ok"):
            raise ValueError(report.get("error", "Wallitor validation failed"))
        return {
            "project": bool(report.get("project")),
            "params": {k: v["default"] for k, v in report["properties"].items()},
            "source": base64.b64encode(target.read_bytes()).decode("ascii"),
        }


def render(browser, runtime, payload, out, width, height, duration):
    errors = []
    result = {"width": width, "height": height, "errors": errors}

    def record(message):
        if len(errors) < 20:
            errors.append(str(message)[:600])

    # No user profile, file:// navigation, local server or application bridge.
    # Keep interception in addition to the real frame CSP and opaque origin.
    context = browser.new_context(
        viewport={"width": width, "height": height},
        offline=True, service_workers="block", accept_downloads=False
    )
    try:
        context.set_default_timeout(TIMEOUT)
        context.add_init_script(script=(HERE / "frame-monitor.js").read_text(encoding="utf-8"))
        page = context.new_page()
        # Give the top page a stable site for Chromium's sandboxed renderer.
        # Fulfil exactly one request from memory, even with networking offline.
        context.route("**/*", lambda route: route.abort())
        page.route(HOST, lambda route: route.fulfill(
            content_type="text/html", body="<!doctype html><meta charset=utf-8><body></body>"
        ), times=1)
        page.on("pageerror", lambda error: record(error.stack or error))
        page.on("console", lambda msg: record(msg.text) if msg.type == "error" else None)
        page.goto(HOST)
        page.add_script_tag(content=runtime)
        # Poll a host-side status so an unresolved prepare() has a deadline.
        page.evaluate("""data => {
            WallitorPreview.mount(data).then(
                () => window.renderStatus = 'ready',
                error => window.renderStatus = String(error)
            )
        }""", payload)
        status = page.wait_for_function("() => window.renderStatus").json_value()
        if status != "ready":
            raise ValueError(status)
        page.wait_for_timeout(250)
        frame = page.frames[1]
        if frame.url != "about:srcdoc":
            raise ValueError("The wallpaper navigated away")
        frame.evaluate("() => window.wallitorAgentSample()")
        page.wait_for_timeout(duration)
        result["timing"] = frame.evaluate("() => window.wallitorAgentSample()")
        png = page.screenshot(type="png", timeout=TIMEOUT)
        if frame.url != "about:srcdoc" or page.url != HOST:
            raise ValueError("The wallpaper navigated away")
        # This run owns its output directory. Publish each PNG atomically so
        # a watch client never reads a half-written image.
        destination = out / f"{width}x{height}.png"
        with tempfile.NamedTemporaryFile(dir=out, delete=False) as temp:
            temp.write(png)
        os.replace(temp.name, destination)
        result["screenshot"] = str(destination)
    except (Error, ValueError, OSError, IndexError) as exc:
        record(exc)
    finally:
        context.close()
    result["ok"] = not errors
    return result


def revisions(source, watching):
    if not watching:
        yield 1
        return
    # Arm the native watcher before the first render, including for atomic saves.
    folder = source.is_dir()
    revision = 0
    for changes in watch(
        source if folder else source.parent, recursive=folder,
        debounce=300, step=100, rust_timeout=500, yield_on_timeout=True
    ):
        if revision and not any(folder or Path(path) == source for _, path in changes):
            continue
        revision += 1
        yield revision


def emit(report):
    # ASCII escaping also keeps structured diagnostics intact in legacy shells.
    print(json.dumps(report, ensure_ascii=True, allow_nan=False), flush=True)


def run(args):
    source = args.source.absolute()
    exe = args.exe.resolve(strict=True)
    script = exe.parent / "skills/wallitor/scripts/preview.js"
    if not script.is_file() and (ROOT / "wallitor-gui/package.json").is_file():
        script = ROOT / "wallitor-gui/dist-preview/preview.js"
    runtime = script.read_text(encoding="utf-8")
    if args.out:
        out = args.out.resolve()
        if out.is_relative_to(source.resolve()):
            raise ValueError("Select an output directory outside the wallpaper")
        out.mkdir(parents=True, exist_ok=False)
    else:
        out = Path(tempfile.mkdtemp(prefix="wallitor-preview-"))
    ok = False
    with sync_playwright() as api:
        # Hardware-composited WebGL surfaces can be solid purple in headless
        # Edge screenshots. Prefer software rendering for repeatable captures.
        browser = api.chromium.launch(
            channel=args.browser, chromium_sandbox=True,
            args=["--disable-gpu", "--disable-background-networking",
                  "--host-resolver-rules=MAP * ~NOTFOUND"]
        )
        try:
            for revision in revisions(source, args.watch):
                try:
                    payload = snapshot(exe, source)
                    views = [
                        render(browser, runtime, payload, out, w, h, args.duration_ms)
                        for w, h in args.size
                    ]
                    ok = all(view["ok"] for view in views)
                    emit({"ok": ok, "revision": revision, "browser": args.browser,
                          "hardwareAcceleration": False, "views": views})
                except (OSError, ValueError, Error, subprocess.TimeoutExpired) as exc:
                    ok = False
                    emit({"ok": False, "revision": revision, "error": str(exc)[:1200]})
        finally:
            browser.close()
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(run(arguments()))
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, ValueError, Error, subprocess.TimeoutExpired) as exc:
        emit({"ok": False, "error": str(exc)[:1200]})
        sys.exit(1)
