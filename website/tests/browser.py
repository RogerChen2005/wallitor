# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2"]
# ///
"""Exercise the built site over file: in an offline, disposable Edge profile."""

from pathlib import Path
from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "dist"


def check_download(page, link, name):
    with page.expect_download() as event:
        link.click()
    file = event.value
    assert file.suggested_filename == name
    assert file.path().read_bytes() == (SITE / "downloads" / name).read_bytes()


def check_site(page):
    page.goto((SITE / "index.html").as_uri())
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
    for name in ("wallitor.d.ts", "clock.html"):
        check_download(page, page.locator(f'a[download][href$="/{name}"]'), name)
    page.locator('.prose a[href$="#layout-events"]').click()
    page.wait_for_url("**/docs/en/personalization.html#layout-events")
    assert page.locator("#layout-events").inner_text() == "Layout events"

    page.emulate_media(reduced_motion="reduce")
    paths = [SITE / "index.html", SITE / "en/index.html", *SITE.glob("docs/*/*.html")]
    for path in paths:
        page.goto(path.as_uri())
        page.evaluate("document.fonts.ready")
        assert page.locator(".sky iframe").count() == 0
        for width in (320, 390, 600, 820, 942, 1065, 1280, 1600):
            page.set_viewport_size({"width": width, "height": 840})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
    print(f"Checked {len(paths)} pages at 8 widths")

    page.set_viewport_size({"width": 390, "height": 844})
    page.goto((SITE / "index.html").as_uri())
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
    assert len(buttons) == len(list((SITE / "previews").glob("*.html")))
    for button in buttons:
        key = button.get_attribute("data-preview")
        button.click()
        page.wait_for_selector(".stage iframe.ready")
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
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(offline=True, service_workers="block")
        page.set_default_timeout(12_000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda req: errors.append(req.url))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        check_site(page)
        browser.close()
        assert not errors, errors
