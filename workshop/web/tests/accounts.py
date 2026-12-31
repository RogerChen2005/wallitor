# /// script
# requires-python = ">=3.10"
# dependencies = ["playwright>=1.55,<2", "aiosmtpd>=1.4.6,<2"]
# ///
"""Run with uv against the loopback workshop backed by a disposable test database.

Run `uv run tests/accounts.py` from workshop/web. The local Rust debug server
must trust the test root via WALLITOR_SMTP_TEST_CA. Place the localhost
certificate and key in workshop/.local. Supply a disposable local administrator
via WALLITOR_TEST_ADMIN and WALLITOR_TEST_PASSWORD. Opt into permanently linking
that test account to an invalid address with WALLITOR_TEST_BIND_EMAIL=1.

Creates two users, two releases of one work and two ratings. Requires unconfigured
SMTP. Restores mail settings and the test work, including on assertion failures.
"""

import asyncio
import json
import os
import re
import secrets
import ssl
from contextlib import contextmanager
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from queue import Empty, Queue
from urllib.parse import parse_qs, urlsplit
from uuid import UUID
from zipfile import ZIP_DEFLATED, ZipFile

from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult, LoginPassword
from playwright.sync_api import Locator, Page, expect, sync_playwright


ORIGIN = "http://127.0.0.1:4174"
BASE = ORIGIN + "/workshop/"
API = ORIGIN + "/api/v1"
DESKTOP = {"X-Wallitor-Client": "desktop"}
LOCAL = Path(__file__).resolve().parents[2] / ".local"
LOGO = LOCAL.parent.parent / "wallitor-gui/src-tauri/icons/128x128.png"
SENDER = "wallitor@example.invalid"
ACCOUNT = ".account-page"
TITLE = "清晨湖畔 " + secrets.token_hex(4)
FIRST = '<!doctype html><html><head><meta charset="utf-8"></head><body>清晨</body></html>'.encode()
SECOND = (
    b'<!doctype html><html><head><link rel="stylesheet" href="css/sky.css"></head>'
    b'<body>Lake sunrise</body></html>'
)
CSS = b"body { background: #ffe0c2; }"
CODE = re.compile(r"(?<![0-9])[0-9]{8}(?![0-9])")


class MailView(HTMLParser):
    """Read rendered text and image references, excluding digits in attributes and styles."""

    def __init__(self):
        super().__init__()
        self.images = []
        self.text = []
        self.in_body = False

    def handle_starttag(self, tag, attrs):
        if tag == "body":
            self.in_body = True
        if self.in_body and tag == "img":
            self.images.append(dict(attrs).get("src"))

    def handle_endtag(self, tag):
        if tag == "body":
            self.in_body = False

    def handle_data(self, data):
        if self.in_body:
            self.text.append(data)


class Inbox:
    """Receive local test messages in memory. No delivery or forwarding."""

    def __init__(self):
        self.password = secrets.token_urlsafe(24)
        self.messages = Queue()

    def authenticate(self, server, session, envelope, mechanism, credentials):
        valid = (
            mechanism == "PLAIN"
            and isinstance(credentials, LoginPassword)
            and credentials.login == SENDER.encode()
            and secrets.compare_digest(credentials.password, self.password.encode())
        )
        return AuthResult(success=valid, handled=False)

    async def handle_DATA(self, server, session, envelope):
        if not session.authenticated or envelope.mail_from != SENDER or len(envelope.rcpt_tos) != 1:
            return "550 Unexpected sender or recipient"
        recipient = envelope.rcpt_tos[0]
        if not recipient.endswith("@example.invalid"):
            return "550 Invalid local recipient"
        message = BytesParser(policy=policy.default).parsebytes(envelope.original_content)
        self.messages.put((recipient, message))
        return "250 Accepted"

    def receive(self, recipient: str, subject: str) -> str:
        try:
            address, message = self.messages.get(timeout=15)
        except Empty:
            raise AssertionError("Local SMTP sink did not receive a message") from None
        title = str(message["Subject"])
        assert address == recipient and subject in title
        assert not CODE.search(title), "Code exposed in subject"
        assert message.get_content_type() == "multipart/alternative"
        plain, related = message.iter_parts()
        assert plain.get_content_type() == "text/plain"
        assert related.get_content_type() == "multipart/related"
        html, logo = related.iter_parts()
        assert html.get_content_type() == "text/html"
        assert logo.get_content_type() == "image/png"
        assert logo.get_content_disposition() == "inline"
        assert logo.get_content() == LOGO.read_bytes(), "Unexpected inline logo"
        cid = logo.get("Content-ID", "").strip("<>")
        assert cid, "Missing logo content ID"

        view = MailView()
        view.feed(html.get_content())
        view.close()
        assert view.images == ["cid:" + cid], "Missing or external logo"
        text = plain.get_content()
        rendered = " ".join(view.text)
        assert "Wallitor" in rendered and "Wallitor" in text
        codes = CODE.findall(text)
        assert len(codes) == (0 if subject == "SMTP" else 1)
        assert CODE.findall(rendered) == codes, "Verification code differs between mail formats"
        return text


@contextmanager
def local_mail():
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(LOCAL / "localhost.crt", LOCAL / "localhost.key")
    inbox = Inbox()
    # The controller wraps the listening socket in TLS before SMTP. The separate
    # auth_require_tls option specifically requires a STARTTLS upgrade.
    relay = Controller(
        inbox, hostname="127.0.0.1", port=2525, ssl_context=tls,
        loop=asyncio.SelectorEventLoop(),
        authenticator=inbox.authenticate, auth_require_tls=False,
        auth_exclude_mechanism={"LOGIN"}, data_size_limit=128 * 1024,
    )
    relay.start()
    try:
        yield inbox
    finally:
        relay.stop()


def fill_secret(field: Locator, value: str):
    try:
        field.fill(value)
    except Exception:
        # Playwright diagnostics can include the supplied argument.
        raise AssertionError("Could not fill secret field") from None


def verify_email(dialog: Locator, inbox: Inbox, email: str, purpose: str):
    dialog.locator("input[name=email]").fill(email)
    button = dialog.locator(".account-send-code")
    button.click()
    expect(dialog.locator(".account-status")).to_be_visible()
    expect(button).to_be_disabled()
    message = inbox.receive(email, purpose)
    codes = CODE.findall(message)
    fill_secret(dialog.locator("input[name=code]"), codes[0])


@contextmanager
def smtp_settings(admin: Page, inbox: Inbox):
    admin.locator(".account-menu summary").click()
    admin.locator(".nav-admin").click()
    expect(admin.locator(".account-menu .menu-panel")).to_be_hidden()
    expect(admin.locator(".admin-stats .plot")).to_have_count(7)
    admin.locator(".admin-smtp-tab").click()
    form = admin.locator(".smtp-form")
    expect(form).to_be_visible()
    endpoint = API + "/admin/smtp"
    saved = admin.request.get(endpoint, max_redirects=0).json()
    if saved["host"] or saved["enabled"] or saved["passwordSet"]:
        raise RuntimeError("Use a disposable local database with unconfigured SMTP")
    assert "password" not in saved
    form.locator("[name=enabled]").check()
    form.locator("[name=host]").fill("localhost")
    mode = form.locator("[name=mode]")
    port = form.locator("[name=port]")
    mode.select_option("starttls")
    expect(port).to_have_value("587")
    mode.select_option("tls")
    expect(port).to_have_value("465")
    port.select_option("2525")
    form.locator("[name=username]").fill(SENDER)
    form.locator("[name=fromEmail]").fill(SENDER)
    form.locator("[name=fromName]").fill("Workshop E2E")
    fill_secret(form.locator("[name=password]"), inbox.password)
    try:
        form.locator(".smtp-save").click()
        expect(form.locator(".smtp-status")).to_be_visible()
        expect(form.locator("[name=password]")).to_have_value("")
        snapshot = admin.request.get(endpoint, max_redirects=0).json()
        assert snapshot["passwordSet"] and "password" not in snapshot
        assert snapshot["host"] == "localhost" and snapshot["port"] == 2525 and snapshot["enabled"]
        assert inbox.messages.empty()
        test = admin.locator(".smtp-test-form")
        address = "probe@example.invalid"
        test.locator("[name=testEmail]").fill(address)
        port.select_option("465")
        expect(form.locator("#smtp-password-hint")).to_be_visible()
        expect(test.locator(".smtp-test-send")).to_be_disabled()
        port.select_option("2525")
        test.locator(".smtp-test-send").click()
        expect(test.locator(".smtp-status")).to_be_visible()
        assert "Wallitor" in inbox.receive(address, "SMTP")
        yield
    finally:
        saved.pop("passwordSet")
        result = admin.request.put(endpoint, data=saved, max_redirects=0)
        assert result.status == 200 and not result.json()["passwordSet"], "SMTP cleanup failed"


def project() -> bytes:
    data = BytesIO()
    with ZipFile(data, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("index.html", b"<!doctype html><html><body>Default page</body></html>")
        archive.writestr("lake/sunrise.htm", SECOND)
        archive.writestr("lake/css/sky.css", CSS)
    return data.getvalue()


def sign_in(page: Page, account: tuple[str, str], *, register: Inbox | None = None, from_review: bool = False):
    if urlsplit(page.url).path != "/workshop/login/":
        page.locator(".review-login" if from_review else ".account-login").click()
    form = page.locator(ACCOUNT)
    expect(form.locator(".account-forgot")).to_be_visible()
    assert urlsplit(page.url).path == "/workshop/login/"
    expect(page.locator(".workshop-header")).to_have_count(0)
    if register is not None:
        form.locator(".account-switch").click()
        verify_email(form, register, account[0] + "@example.invalid", "注册")
        assert urlsplit(page.url).path == "/workshop/register/"
    form.locator("input[name=username]").fill(account[0])
    fill_secret(form.locator("input[name=password]"), account[1])
    form.locator(".account-submit").click()
    form.wait_for(state="hidden")
    expect(page.locator(".account-username")).to_have_text(account[0])
    expect(page.locator(".account-username")).to_be_hidden()
    if register:
        expect(page.locator(".account-bind")).to_have_count(0)


def bind_admin_email(page: Page, inbox: Inbox, password: str):
    page.locator(".account-menu summary").click()
    page.locator(".account-bind").click()
    dialog = page.locator(ACCOUNT)
    verify_email(dialog, inbox, "admin-" + secrets.token_hex(6) + "@example.invalid", "绑定")
    assert urlsplit(page.url).path == "/workshop/bind/"
    fill_secret(dialog.locator("input[name=password]"), password)
    dialog.locator(".account-submit").click()
    dialog.wait_for(state="hidden")
    expect(page.locator(".account-bind")).to_have_count(0)


def reset_password(page: Page, inbox: Inbox, account: tuple[str, str]) -> tuple[str, str]:
    page.locator(".account-login").click()
    dialog = page.locator(ACCOUNT)
    dialog.locator(".account-forgot").click()
    verify_email(dialog, inbox, account[0] + "@example.invalid", "重置")
    assert urlsplit(page.url).path == "/workshop/reset/"
    new_password = secrets.token_urlsafe(24)
    fill_secret(dialog.locator("input[name=password]"), new_password)
    dialog.locator(".account-submit").click()
    expect(dialog.locator(".account-reset-success .account-status")).to_be_visible()
    dialog.locator(".account-reset-success .account-submit").click()
    expect(dialog.locator(".account-forgot")).to_be_visible()
    return account[0], new_password


def sign_out(page: Page):
    page.locator(".account-menu summary").click()
    page.locator(".account-logout").click()
    expect(page.locator(".nav-mine")).to_have_count(0)
    expect(page.locator(".review-login")).to_be_visible()
    expect(page.locator(".review-stars")).to_have_count(0)
    expect(page.locator(".work-detail .publish-update")).to_have_count(0)


def rate(page: Page, stars: int, comment: str, average: str, count: int):
    panel = page.locator(".review-panel")
    panel.locator(f'.review-stars input[value="{stars}"]').check()
    panel.locator("textarea").fill(comment)
    panel.locator("button[type=submit]").click()
    expect(panel.locator(".review-status")).to_be_visible()
    expect(panel.locator(".review-average")).to_have_text(average)
    expect(panel.locator(".review-count")).to_contain_text(str(count))
    expect(panel.locator(".review-comments li")).to_have_count(1 if comment else 0)
    if comment:
        expect(panel.locator(".review-comments li p")).to_have_text(comment)


def check_workshop_link(link: Locator, work_id: str, version: str | None = None):
    # Verify the handoff without launching a locally installed desktop client.
    suffix = f"?version={version}" if version else ""
    expect(link).to_have_attribute("href", f"wallitor://workshop/{work_id}{suffix}")
    assert link.get_attribute("download") is None


def download_version(page: Page, work_id: str, version: str) -> bytes:
    url = f"{API}/wallpapers/{work_id}/versions/{version}/download"
    assert page.request.get(url, max_redirects=0).status == 403
    result = page.request.get(url, headers=DESKTOP, max_redirects=0)
    assert result.status == 200
    return result.body()


def exercise(page: Page, inbox: Inbox) -> tuple[str, str]:
    author = ("author_" + secrets.token_hex(6), secrets.token_urlsafe(24))
    reader = ("reader_" + secrets.token_hex(6), secrets.token_urlsafe(24))
    # A desktop handoff must survive sign-in/registration and be consumed once.
    page.goto(BASE + "?publish=new")
    expect(page.locator(".account-forgot")).to_be_visible()
    assert parse_qs(urlsplit(page.url).query)["publish"] == ["new"]
    expect(page.locator(".nav-mine")).to_have_count(0)
    sign_in(page, author, register=inbox)
    expect(page.locator(".nav-admin")).to_have_count(0)
    dialog = page.locator("dialog.publish-dialog[open]")
    expect(dialog).to_be_visible()
    page.keyboard.press("Escape")
    page.goto(BASE + "?publish=new")
    expect(dialog).to_be_visible()
    assert "publish" not in parse_qs(urlsplit(page.url).query)
    page.reload()
    expect(page.locator(".publish-new")).to_be_enabled()
    expect(dialog).to_have_count(0)
    page.locator(".publish-new").click()
    dialog.locator("input[name=title]").fill(TITLE)
    dialog.locator("textarea[name=description]").fill("Workshop browser test")
    expect(dialog.locator("input[name=version]")).to_have_value("1.0.0")
    dialog.locator("textarea[name=notes]").fill("First release")
    dialog.locator('.tag-options input[value="landscape"]').check()
    dialog.locator("input[name=file]").set_input_files(
        {"name": "lake.html", "mimeType": "text/html", "buffer": FIRST}
    )
    dialog.locator(".publish-submit").click()
    expect(page.locator(".work-detail h1")).to_have_text(TITLE)
    expect(page.locator(".work-detail dl")).to_contain_text("1.0.0")
    rate(page, 5, "", "5.0", 1)
    sign_out(page)
    current = page.locator(".download-current")
    work_id = str(UUID(parse_qs(urlsplit(page.url).query)["id"][0]))
    check_workshop_link(current, work_id)
    assert download_version(page, work_id, "1.0.0") == FIRST

    sign_in(page, reader, register=inbox, from_review=True)
    expect(page.locator(".review-panel textarea")).to_have_value("")
    expect(page.locator(".review-stars input:checked")).to_have_count(0)
    expect(page.locator(".work-detail .publish-update")).to_have_count(0)
    rate(page, 3, "喜欢这片湖面的颜色", "4.0", 2)
    assert page.locator(".review-comments .comment-author").inner_text() == reader[0]
    rate(page, 4, "", "4.5", 2)
    sign_out(page)
    author = reset_password(page, inbox, author)
    sign_in(page, author)
    expect(page.locator('.review-stars input[value="5"]')).to_be_checked()
    expect(page.locator(".review-panel textarea")).to_have_value("")

    page.locator(".nav-mine").click()
    mine = page.locator(".my-works .catalog-grid a")
    expect(mine).to_have_count(1)
    expect(mine).to_contain_text(TITLE)
    page.reload()
    mine.click()
    expect(page.locator(".work-detail h1")).to_have_text(TITLE)
    page.locator(".work-detail .publish-update").click()
    expect(dialog.locator("input[name=version]")).to_have_value("1.0.1")
    expect(dialog.locator("input[name=title]")).to_have_count(0)
    expect(dialog.locator('.tag-options input[value="landscape"]')).to_be_checked()
    dialog.locator('.tag-options input[value="nature"]').check()
    dialog.locator("textarea[name=notes]").fill("Added sunrise")
    dialog.locator("input[name=file]").set_input_files(
        {"name": "lake.zip", "mimeType": "application/zip", "buffer": project()}
    )
    entry = dialog.locator("select[name=entry]")
    expect(entry).to_have_value("index.html")
    entry.select_option("lake/sunrise.htm")
    dialog.locator(".publish-submit").click()
    expect(page.locator(".work-detail dl")).to_contain_text("1.0.1")
    expect(page.locator(".work-detail h1")).to_have_text(TITLE)
    expect(page.locator(".review-panel .review-average")).to_have_text("4.5")
    sign_out(page)

    check_workshop_link(current, work_id)
    packaged = download_version(page, work_id, "1.0.1")
    with ZipFile(BytesIO(packaged)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["version"] == 2 and manifest["media"] == "project/index.html"
        assert archive.read("project/index.html") == SECOND
        assert archive.read("project/css/sky.css") == CSS
    history = page.locator(".version-history")
    if history.get_attribute("open") is None:
        history.locator("summary").click()
    expect(history.locator("a")).to_have_count(2)
    expect(history).to_contain_text("Added sunrise")
    expect(history).to_contain_text("First release")
    for version in ("1.0.0", "1.0.1"):
        check_workshop_link(history.locator("a").filter(has_text=version), work_id, version)
        metadata = page.request.get(f"{API}/wallpapers/{work_id}?version={version}", max_redirects=0)
        assert metadata.status == 200
        pinned = metadata.json()
        assert pinned["version"] == version
        assert pinned["format"] == ("html" if version == "1.0.0" else "wallitor")
        assert pinned["downloadUrl"] == f"/api/v1/wallpapers/{work_id}/versions/{version}/download"
    assert download_version(page, work_id, "1.0.0") == FIRST
    return work_id, author[0]


def moderate(admin: Page, guest: Page, work_id: str, author: str):
    admin.locator(".admin-tabs button").first.click()
    admin.locator(".admin-search input").fill(TITLE)
    row = admin.locator(f'.admin-row[data-id="{work_id}"]')
    expect(row.locator(".work strong")).to_have_text(TITLE)
    expect(row.locator(".work small")).to_contain_text(author)
    row.locator(".admin-remove").click()
    expect(admin.locator("#remove-title")).to_contain_text(TITLE)
    admin.keyboard.press("Escape")
    expect(row.locator(".admin-remove")).to_be_visible()
    row.locator(".admin-remove").click()
    url = API + "/wallpapers/" + work_id
    try:
        admin.locator(".admin-confirm-delete").click()
        expect(row.locator(".admin-restore")).to_be_enabled()
        for suffix in ("", "?version=1.0.0", "/versions/1.0.0/download", "/versions/1.0.1/download"):
            assert guest.request.get(url + suffix, headers=DESKTOP, max_redirects=0).status == 404
        row.locator(".admin-restore").click()
        expect(row.locator(".admin-remove")).to_be_enabled()
    finally:
        if guest.request.get(url, max_redirects=0).status == 404:
            restore = API + "/admin/wallpapers/" + work_id + "/restore"
            result = admin.request.post(restore, max_redirects=0)
            assert result.status == 204, "Work cleanup failed"
    guest.reload()
    expect(guest.locator(".work-detail h1")).to_have_text(TITLE)
    expect(guest.locator(".review-panel .review-average")).to_have_text("4.5")
    expect(guest.locator(".work-detail dl")).to_contain_text("1.0.1")
    assert download_version(guest, work_id, "1.0.0") == FIRST
    item = guest.request.get(url, max_redirects=0).json()
    assert set(item["tagKeys"]) == {"landscape", "nature"}


def local_page(browser, failures: list) -> Page:
    page = browser.new_page(accept_downloads=False, service_workers="block")
    page.on("download", lambda _: failures.append("Unexpected direct browser download"))
    page.set_default_timeout(25_000)
    page.on("response", lambda r: failures.append((urlsplit(r.url).path, r.status)) if r.status >= 400 else None)
    page.on("pageerror", lambda error: failures.append(error.name))
    page.context.route(
        "**/*",
        lambda route: route.continue_() if route.request.url.startswith(ORIGIN + "/") else route.abort(),
    )
    return page


def check_admin_actions(page: Page):
    page.goto(BASE + "admin/?lang=en")
    action = page.locator(".admin-remove").first
    expect(action).to_be_visible()
    for width in (1440, 1001, 700, 390, 320):
        page.set_viewport_size({"width": width, "height": 850})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        assert action.evaluate("""button => {
            const range = document.createRange()
            range.selectNodeContents(button.lastChild)
            return range.getClientRects().length === 1 && button.scrollWidth <= button.clientWidth
        }"""), width


def main():
    credentials = (os.environ["WALLITOR_TEST_ADMIN"], os.environ["WALLITOR_TEST_PASSWORD"])
    failures = []
    with local_mail() as inbox, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        try:
            expect.set_options(timeout=25_000)
            admin = local_page(browser, failures)
            guest = local_page(browser, failures)
            admin.goto(BASE)
            sign_in(admin, credentials)
            with smtp_settings(admin, inbox):
                if os.environ.get("WALLITOR_TEST_BIND_EMAIL") == "1":
                    bind_admin_email(admin, inbox, credentials[1])
                work_id, author = exercise(guest, inbox)
                moderate(admin, guest, work_id, author)
                assert inbox.messages.empty(), "Unexpected outgoing mail"
            check_admin_actions(admin)
            assert not failures, failures
            print("PASS themed SMTP, accounts, ratings, ZIP entry, deep links, desktop downloads and moderation")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
