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


def wait_for_doc(page, base, directory, fragment=None):
    """Check the full deployment prefix, with or without an explicit directory index."""
    target = urljoin(base, directory + "/")

    def matches(url):
        path, _, anchor = url.partition("#")
        return path.removesuffix("index.html") == target and (fragment is None or anchor == fragment)

    page.wait_for_url(matches)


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
    wait_for_doc(page, base, "docs/api")
    assert urlsplit(page.url).fragment, "Search should navigate to the matching section"
    page.locator("a.locale").click()
    wait_for_doc(page, base, "en/docs/api")
    assert page.locator("html").get_attribute("lang").startswith("en")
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
    wait_for_doc(page, base, "en/docs/personalization", "layout-events")
    assert page.locator("#layout-events").inner_text() == "Layout events"

    # Published pre-Astro links must still reach the requested language and section.
    for lang, prefix in (("zh", ""), ("en", "en/")):
        old_url = f"docs/{lang}/personalization.html#layout-events"
        page.goto(urljoin(base, old_url), wait_until="commit")
        wait_for_doc(page, base, prefix + "docs/personalization", "layout-events")
        page.locator("#layout-events").wait_for()

    page.emulate_media(reduced_motion="reduce")
    paths = [SITE / "index.html", SITE / "en/index.html"]
    for directory in (SITE / "docs", SITE / "en/docs"):
        paths.extend(sorted(directory.rglob("index.html")))
    assert len(paths) >= 22, "Expected both homepages and at least ten guides per language"
    for path in paths:
        page.goto(urljoin(base, path.relative_to(SITE).as_posix()))
        page.evaluate("document.fonts.ready")
        # A rapid navigation cancels off-screen lazy images after the load
        # event. Exercise every cover and verify decoding before leaving.
        page.locator(".sample img").evaluate_all("""images => Promise.all(
            images.map(async image => {
                image.loading = 'eager'
                await image.decode()
                if (!image.naturalWidth) throw new Error(image.src)
            })
        )""")
        assert page.locator(".sky iframe").count() == 0
        for width in (320, 390, 600, 820, 942, 1065, 1280, 1600):
            page.set_viewport_size({"width": width, "height": 840})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (path, width)
    print(f"Checked {len(paths)} pages at 8 widths")

    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(base)
    page.locator(".menu").click()
    page.locator('#home-navigation a[href*="docs/examples/"]').click()
    wait_for_doc(page, base, "docs/examples")
    page.locator('button[popovertarget="starlight__sidebar"]').click()
    page.locator("#starlight__sidebar:popover-open").wait_for()
    page.keyboard.press("Escape")
    page.locator("#starlight__sidebar:popover-open").wait_for(state="detached")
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
        assert page.locator(".stage iframe.ready").get_attribute("sandbox") == "allow-scripts"
        preview = page.frame_locator(".stage iframe.ready")
        assert preview.locator("script[src]").count() == 0, key
        assert preview.locator("script[data-fps]").get_attribute("data-channels") == registry, key
        assert page.locator(".scene-note").text_content()
        if key == "bloom":
            # A live preview follows the iframe, including resizes. The SDK's
            # fixed 1280x720 demo would overdraw this small mobile preview.
            body = preview.locator("body")
            body.evaluate("""() => {
                window.stopViewportTest = window.wallitor.subscribe('playback.viewport', ({ value }) => {
                    window.testViewport = value
                })
            }""")
            for width in (390, 820):
                page.set_viewport_size({"width": width, "height": 844})
                assert body.evaluate("""async () => {
                    for (let i = 0; i < 30; i++) {
                        await new Promise(resolve => setTimeout(resolve, 40))
                        const v = window.testViewport
                        if (!v || v.scaleFactor !== devicePixelRatio || v.zoom !== 1) continue
                        const r = v.visibleRect
                        if (r.x || r.y || r.width !== 1 || r.height !== 1) continue
                        if (Math.abs(v.width - innerWidth * devicePixelRatio) <= 1 &&
                            Math.abs(v.height - innerHeight * devicePixelRatio) <= 1) return true
                    }
                    return false
                }"""), (key, width)
            body.evaluate("() => window.stopViewportTest()")
        if key == "tide-clock":
            # Poll the preview's existing subscription. Never ask the browser for audio.
            samples = preview.locator("body").evaluate("""async () => {
                const values = []
                for (let i = 0; i < 18; i++) {
                    const {status, value} = window.wallitor.get('audio.spectrum')
                    if (status === 'ready') values.push(value.bands[0])
                    await new Promise(resolve => setTimeout(resolve, 60))
                }
                return values
            }""")
            assert len(samples) >= 10 and max(samples) - min(samples) > 0.3, samples
            # An unrelated, previously unread fixture must not have been
            # pushed at startup. A one-shot read should populate just that key.
            assert preview.locator("body").evaluate("""async () => {
                const {get} = window.wallitor
                if (get('system.uptime').status !== 'pending') return false
                for (let i = 0; i < 20; i++) {
                    await new Promise(resolve => setTimeout(resolve, 40))
                    if (get('system.uptime').status === 'ready')
                        return get('audio.beat').status === 'pending'
                }
                return false
            }"""), "The site should send fixtures only on demand"
        if key in ("bloom", "gargantua"):
            assert preview.locator("body").evaluate("""async () => {
                const strengths = new Set()
                for (let i = 0; i < 26; i++) {
                    const beat = window.wallitor.get('audio.beat')
                    if (beat.status === 'ready') strengths.add(beat.value.bass)
                    if (strengths.size >= 3) return true
                    await new Promise(resolve => setTimeout(resolve, 60))
                }
                return false
            }"""), key
        if key in ("aurora", "autumn-canal"):
            assert preview.locator("body").evaluate("""async () => {
                const clock = () => window.wallitor.get('clock').value?.unixMs
                const first = clock()
                await new Promise(resolve => setTimeout(resolve, 1250))
                return Number.isFinite(first) && clock() !== first
            }"""), key
        if key == "spring-creek":
            assert preview.locator("body").evaluate("""async () => {
                for (let i = 0; i < 20; i++) {
                    if (school.some(f => f.goalX !== f.homeX || f.goalY !== f.homeY)) return true
                    await new Promise(resolve => setTimeout(resolve, 50))
                }
                return false
            }"""), "Koi should move away from the simulated icon"
        if key in ("fishing-village", "gargantua"):
            # Observe the sandbox input after it passes through the real MessagePort.
            canvas = preview.locator("canvas").first
            canvas.evaluate("""el => {
                window.stopPointerTest = window.wallitor.subscribe('cursor', ({status, value}) => {
                    if (status === 'ready')
                        el.dataset.pointer = value ? [value.x, value.y].map(v => v.toFixed(2)).join() : 'away'
                })
            }""")
            preview.locator('canvas[data-pointer]').wait_for()
            box = page.locator(".stage").bounding_box()
            for x, y in [(0.15, 0.25), (0.85, 0.75)]:
                page.mouse.move(box["x"] + x * box["width"], box["y"] + y * box["height"])
                preview.locator(f'canvas[data-pointer="{x:.2f},{y:.2f}"]').wait_for()
            page.mouse.move(box["x"] + 20, box["y"] - 10)
            preview.locator('canvas[data-pointer="away"]').wait_for()
            canvas.evaluate("() => window.stopPointerTest()")
        page.locator("#preview [data-motion]").click()
        assert page.locator("#preview [data-paused]").count() == 1
        if key == "tide-clock":
            assert preview.locator("body").evaluate("""async () => {
                const level = () => window.wallitor.get('audio.spectrum').value?.level
                await new Promise(resolve => setTimeout(resolve, 100))
                const before = level()
                await new Promise(resolve => setTimeout(resolve, 180))
                return before === level()
            }"""), "The demo spectrum must stop when paused"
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
        page = browser.new_page(offline=not url, service_workers="block", color_scheme="light")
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
