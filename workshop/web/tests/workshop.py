# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2"]
# ///
"""Exercise Vite → Axum → seeded PostgreSQL in Edge."""

from argparse import ArgumentParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

parser = ArgumentParser(description=__doc__)
parser.add_argument("--screenshots", type=Path)
parser.add_argument("--port", type=int, default=4174)
args = parser.parse_args()
base = f"http://127.0.0.1:{args.port}/"
home = base + "workshop/"
catalog = home + "all/"
api = base + "api/v1/"
clock = "00000000-0000-4000-8000-000000000001"


def capture(page, name):
    if args.screenshots:
        args.screenshots.mkdir(exist_ok=True, parents=True)
        page.screenshot(path=args.screenshots / (name + ".png"))


def endpoint(path, **params):
    """Match API query values without relying on their encoding or order."""
    def matches(response):
        url = urlsplit(response.url)
        values = parse_qs(url.query)
        return (response.url.startswith(api) and url.path == "/api/v1/" + path
                and all(values.get(key) == [value] for key, value in params.items()))
    return matches


def check_catalog_url(page, **params):
    url = urlsplit(page.url)
    assert url.path == "/workshop/all/", page.url
    assert parse_qs(url.query) == {k: [v] for k, v in params.items()}, page.url


def check_mobile_width(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.url


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 920}, color_scheme="light")
    page.set_default_timeout(15_000)
    expect.set_options(timeout=12_000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    cards = page.locator(".catalog-grid a")
    search = page.locator(".header-search input[type=search]")
    hero = page.locator(".hero")
    with page.expect_response(endpoint("home")) as response:
        page.goto(home)
    data = response.value.json()
    assert 2 <= len(data["featured"]) <= 5
    assert 0 < len(data["latest"]) <= 8
    assert len(data["top"]) <= 4
    assert all(row["todayDownloads"] > 0 for row in data["top"])
    expect(hero).to_be_visible()
    expect(page.locator(".rankings")).to_be_visible()
    expect(page.locator(".rankings time")).to_have_attribute("datetime", data["day"])
    # The all-time fallback must stay separate from real downloads today.
    top_ids = {row["id"] for row in data["top"]}
    fallback = [row for row in data["popular"] if row["id"] not in top_ids]
    ranked = (data["top"] + fallback)[:4]
    expect(page.locator(".rank-list h3")).to_have_text([row["title"] for row in ranked])
    expect(page.locator(".popular-caption")).to_have_count(int(len(data["top"]) < len(ranked)))
    expect(page.locator(".latest")).to_be_visible()
    expect(cards).to_have_count(len(data["latest"]))
    for index, work in enumerate(data["latest"]):
        expect(cards.nth(index)).to_contain_text(work["title"])
    expect(hero).to_contain_text(data["featured"][0]["title"])
    page.locator(".hero-next").click()
    expect(hero).to_contain_text(data["featured"][1]["title"])
    expect(hero.locator(".dot").nth(1)).to_have_attribute("aria-pressed", "true")
    expect(hero.locator(".feature")).to_have_count(1)
    capture(page, "home")

    with page.expect_response(endpoint("tags")) as categories, page.expect_response(endpoint("wallpapers")) as listing:
        page.locator(".nav-all").click()
    tags = {tag["key"]: tag for tag in categories.value.json()}
    assert {"anime", "people", "landscape", "3d"} <= tags.keys()
    assert tags["landscape"]["label"] == "风景"
    total = len(listing.value.json()["items"])
    assert total >= 7
    expect(page).to_have_url(catalog)
    expect(hero).to_have_count(0)
    expect(cards).to_have_count(total)
    page.wait_for_function("""() => {
        const images = [...document.querySelectorAll('.catalog-grid a img')];
        return images.length > 0 && images.every(i => i.naturalWidth > 0)
    }""")
    capture(page, "catalog")
    page.locator(".tags-more").click()
    expect(page.locator(".tag-filter [data-tag=aurora]")).to_be_visible()
    landscape = page.locator(".tag-filter [data-tag=landscape]")
    with page.expect_response(endpoint("wallpapers", tag="landscape")):
        landscape.click()
    expect(cards).to_have_count(tags["landscape"]["count"])
    expect(page.locator(".tag-filter .selected")).to_have_attribute("data-tag", "landscape")
    check_catalog_url(page, tag="landscape")
    with page.expect_response(endpoint("wallpapers", tag="landscape", query="harbor")):
        search.fill("harbor")
    expect(cards).to_have_count(1)
    expect(cards.first).to_contain_text("海风渔村")
    check_catalog_url(page, tag="landscape", q="harbor")
    cards.first.click()
    expect(page.locator(".work-detail h1")).to_have_text("海风渔村")
    page.locator(".back").click()
    expect(search).to_have_value("harbor")
    expect(cards).to_have_count(1)
    check_catalog_url(page, tag="landscape", q="harbor")

    # Starting a search on the home page opens an unfiltered results route.
    page.locator(".nav-home").click()
    expect(hero).to_be_visible()
    page.keyboard.press("Control+k")
    expect(search).to_be_focused()
    with page.expect_response(endpoint("wallpapers", query="音乐")):
        search.fill("音乐")
    expect(cards).to_have_count(3)
    check_catalog_url(page, q="音乐")
    with page.expect_response(endpoint("wallpapers/" + clock)):
        cards.filter(has_text="潮汐时钟").click()
    expect(page.locator(".work-detail h1")).to_have_text("潮汐时钟")
    check_catalog_url(page, q="音乐", id=clock)
    expect(page.locator(".work-detail li")).to_have_count(6)
    expect(page.locator(".work-detail .download-current")).to_be_visible()
    capture(page, "detail")
    locale = page.locator(".site-head .locale")
    trigger = locale.locator("summary")
    trigger.click()
    expect(locale.locator("[aria-current]")).to_have_text("简体中文")
    page.keyboard.press("Escape")
    expect(trigger).to_be_focused()
    expect(locale.locator(".menu-panel")).to_be_hidden()
    trigger.press("ArrowUp")
    expect(locale.locator("a[lang=en]")).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator(".work-detail h1")).to_have_text("Tide Clock")
    check_catalog_url(page, q="音乐", id=clock, lang="en")
    page.locator(".back").click()
    expect(search).to_have_value("音乐")
    expect(cards).to_have_count(3)
    check_catalog_url(page, q="音乐", lang="en")
    search.fill("%")
    expect(page.get_by_text("No matching wallpapers.")).to_be_visible()
    check_catalog_url(page, q="%", lang="en")
    page.get_by_text("Show all").click()
    expect(cards).to_have_count(total)
    check_catalog_url(page, lang="en")
    page.set_viewport_size({"width": 375, "height": 812})
    trigger.click()
    expect(locale.locator("[aria-current]")).to_have_text("English")
    expect(locale.locator(".menu-panel")).to_be_in_viewport(ratio=1)
    page.locator(".theme").click()
    expect(locale.locator(".menu-panel")).to_be_hidden()
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    check_mobile_width(page)
    capture(page, "mobile")
    page.goto(home + "?id=00000000-0000-4000-8000-000000000099")
    expect(page.get_by_text("这张壁纸不存在或已下架。")).to_be_visible()
    # Only this single response is simulated. Retry must go back to PostgreSQL.
    page.route(api + "home*", lambda route: route.fulfill(status=503, json={"code": "database_unavailable"}), times=1)
    page.goto(home)
    expect(page.get_by_text("暂时无法连接创意工坊。")).to_be_visible()
    with page.expect_response(endpoint("home")) as retry:
        page.get_by_role("button", name="重试").click()
    assert retry.value.ok
    expect(hero).to_be_visible()
    expect(cards).to_have_count(len(data["latest"]))
    check_mobile_width(page)
    capture(page, "mobile-home")
    assert not errors, errors
    print("PASS local home, carousel, tags, search, detail, locale, mobile, 404 and retry")
    browser.close()
