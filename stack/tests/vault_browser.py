"""What the Vault browser checks share: signing a person in, opening the app, creating and
unlocking a vault, adding a login. Needs e2e_plugin and e2e_page beside it."""
import re, secrets
import e2e_plugin
from e2e_plugin import D
from e2e_page import page_frame

def until(page, fn, seconds=30):
    for _ in range(seconds * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

class Person:
    """One person in a browser of their own."""
    def __init__(self, browser, user, width=1400, height=900, clock=False, errors=None):
        self.user, self.master = user, "vault check " + secrets.token_urlsafe(15)
        self.context = browser.new_context(viewport={"width": width, "height": height}, accept_downloads=True)
        if clock: self.context.clock.install()          # every frame's clock, still running on its own
        self.page = self.context.new_page()
        self.bodies = []
        self.page.on("request", lambda r: self.bodies.append((r.url, r.post_data_buffer or b"")))
        if errors is not None: self.page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
        e2e_plugin.USER = user
        e2e_plugin.sign_in(self.page); self.page.wait_for_timeout(2000)
        self.f = None

    def open(self, needle="All items", path="/en/apps/vault"):
        self.page.goto(f"https://mail.{D}{path}", wait_until="load")
        self.f = page_frame(self.page, needle, 40)
        assert self.f, f"{self.user}: the Vault page didn't show {needle!r}"
        return self.f

    def app(self, name):
        """Another app in the menu bar, within the page."""
        link = re.compile("^" + name)
        self.page.get_by_role("link", name=link).or_(self.page.get_by_role("button", name=link)).first.click()
        self.page.wait_for_timeout(2500)

    def create(self):
        f = self.open("Create your vault")
        f.get_by_test_id("new-password").fill(self.master); f.get_by_test_id("new-password-again").fill(self.master)
        f.get_by_role("checkbox").click(); f.get_by_role("button", name="Create vault").click()
        f.get_by_test_id("vault-open").wait_for(timeout=45000); self.page.wait_for_timeout(1000)
        return f

    def unlock(self, password=None):
        self.f.get_by_test_id("master-password").fill(password or self.master); self.f.get_by_role("button", name="Unlock").click()
        self.f.get_by_test_id("vault-open").wait_for(timeout=45000); self.page.wait_for_timeout(800)

    def row(self, name): return self.f.get_by_test_id("vault-list").get_by_role("listitem").filter(has_text=name)
    def pane(self): return self.f.get_by_test_id("vault-pane")
    def nav(self, view): self.f.get_by_test_id(f"nav-{view}").click(); self.page.wait_for_timeout(400)

    def new(self, kind):
        self.f.get_by_test_id("new-menu").get_by_role("button").first.click(); self.f.get_by_test_id(f"menu-{kind}").click()

    def add_login(self, name, username="", password="", uri="", notes=""):
        self.new("login"); pane = self.pane()
        pane.get_by_test_id("edit-name").fill(name); pane.get_by_test_id("edit-username").fill(username)
        pane.get_by_test_id("edit-password").fill(password); pane.get_by_test_id("edit-notes").fill(notes)
        if uri: pane.get_by_test_id("edit-uri").fill(uri)
        pane.get_by_role("button", name="Save").click()
        assert until(self.page, lambda: self.row(name).count() >= 1 and pane.get_by_test_id("item-edit").count() == 0), f"{name} wasn't saved"

    def sent(self):
        """Everything this browser sent, as one blob to search for what must stay in it."""
        from urllib.parse import unquote_to_bytes
        return b" ".join(unquote_to_bytes(url.encode() + b" " + body.replace(b"+", b" ")) + b" " + body for url, body in self.bodies)

def report(ok, expected, title):
    good = len(ok) == expected and all(ok.values())
    print(ok); print(f"{title} ok:", good, f"({sum(bool(v) for v in ok.values())}/{expected})")
    return 0 if good else 1
