# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2"]
# ///
"""Check the local build offline or the same files served at a deployment URL."""

import json
from argparse import ArgumentParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "dist"


def check_download(page, link, name):
    with page.expect_download() as event:
        link.click()
    file = event.value
    assert file.suggested_filename == name
    assert file.path().read_bytes() == (SITE / "downloads" / (name + ".txt")).read_bytes(), name


def check_site(page, base):
    page.goto(base)
    page.wait_for_selector(".sky iframe.ready")
    page.locator(".hero [data-motion]").click()
    assert page.locator(".hero [data-paused]").count() == 1
    page.keyboard.press("Control+k")
    page.locator(".query input").fill("audio.spectrum")
    page.keyboard.press("Enter")
    page.wait_for_url("**/docs/zh/api.html#*")
    page.locator(".locale").click()
    page.locator("#langs [lang=en]").click()
    page.wait_for_url("**/docs/en/api.html")
    page.locator(".theme").click()
    assert page.locator("html").get_attribute("data-theme") == "dark"
    for name in ("wallitor.d.ts", "schema.json", "clock.html"):
        check_download(page, page.locator(f'a[download="{name}"]'), name)
    schema = json.loads((SITE / "downloads/schema.json.txt").read_text(encoding="utf-8"))
    channels = schema["channels"]
    registry = ",".join(f"{row['key']}:{row['periodMs']}" for row in channels)
    index = page.locator(".api-index")
    index.locator("summary").click()
    assert index.locator("tbody td:first-child").all_inner_texts() == [row["key"] for row in channels]
    index.locator("summary").click()
    page.locator('.prose a[href$="#layout-events"]').click()
    page.wait_for_url("**/docs/en/personalization.html#layout-events")
    assert page.locator("#layout-events").inner_text() == "Layout events"

    page.emulate_media(reduced_motion="reduce")
    paths = [SITE / "index.html", SITE / "en/index.html", *SITE.glob("docs/*/*.html")]
    for path in paths:
        page.goto(urljoin(base, path.relative_to(SITE).as_posix()))
        page.evaluate("document.fonts.ready")
        assert page.locator(".sky iframe").count() == 0
        for width in (320, 390, 600, 820, 942, 1065, 1280, 1600):
            page.set_viewport_size({"width": width, "height": 840})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
    print(f"Checked {len(paths)} pages at 8 widths")

    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(base)
    page.locator(".menu").click()
    page.locator('#side [href$="examples.html"]').click()
    page.wait_for_url("**/docs/zh/examples.html")
    page.locator(".find").click()
    page.locator(".query input").fill("壁纸")
    page.keyboard.press("ArrowDown")
    assert page.locator(".query input").get_attribute("aria-activedescendant") == "match-1"
    page.keyboard.press("Escape")

    page.emulate_media(reduced_motion="no-preference")
    buttons = page.locator("[data-preview]").all()
    assert len(buttons) == len(list((SITE / "covers").glob("*.jpg")))
    for button in buttons:
        key = button.get_attribute("data-preview")
        button.click()
        page.wait_for_selector(".stage iframe.ready")
        preview = page.frame_locator(".stage iframe.ready")
        assert preview.locator("script[src]").count() == 0, key
        assert preview.locator("script[data-fps]").get_attribute("data-channels") == registry, key
        assert page.locator(".scene-note").text_content()
        page.locator("#preview [data-motion]").click()
        assert page.locator("#preview [data-paused]").count() == 1
        page.locator("#preview [data-motion]").click()
        check_download(page, page.locator("#scene-save"), key + ".html")
        page.keyboard.press("Escape")
        page.wait_for_selector(".stage iframe", state="detached")
        page.set_viewport_size({"width": 1280, "height": 840})
    print(f"Checked {len(buttons)} previews and their source downloads")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", help="HTTP(S) site directory, including any subpath")
    url = parser.parse_args().base_url
    base = url.rstrip("/") + "/" if url else (SITE / "index.html").as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(offline=not url, service_workers="block")
        page.set_default_timeout(12_000)
        errors = []
        monitoring = []

        def request_failed(request):
            target = urlsplit(request.url)
            # The host can add telemetry outside the documentation subpath.
            # Report those failures separately, never suppress asset errors.
            if (
                url
                and target.netloc == urlsplit(base).netloc
                and target.path == "/cdn-cgi/rum"
                and request.method == "POST"
                and request.frame == page.main_frame
            ):
                monitoring.append(request.failure)
                return
            errors.append((request.url, request.failure))

        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", request_failed)
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        check_site(page, base)
        browser.close()
        if monitoring:
            print(f"Host telemetry outside the site: {len(monitoring)} failed POSTs ({set(monitoring)})")
        assert not errors, errors
