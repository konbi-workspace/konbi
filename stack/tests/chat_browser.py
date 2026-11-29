"""What the Chat browser checks share (e2e_chat_talk.py, e2e_chat_threads.py): a signed-in
person in the app, and results said as they are known. run_chat_talk.sh runs the checks."""
import os, sys
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D

BOB, ALICE, MARK = os.environ["CHAT_BOB_ID"], os.environ["CHAT_ALICE_ID"], os.environ["CHAT_MARK"]
class Results(dict):
    """Says each result as it is known, so a check that stops early still tells."""
    def __setitem__(self, name, value):
        print("PASS" if value else "FAIL", name, flush=True)
        super().__setitem__(name, value)

ok, errors = Results(), []

def until(page, check, seconds=20):
    for _ in range(seconds * 4):
        try:
            if check(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def ask(page, step):
    """Has the runner do `step` on the server, and waits for it."""
    open(f"/out/{step}.ask", "w").close()
    return until(page, lambda: os.path.exists(f"/out/{step}.done"), 90)

class Person:
    def __init__(self, browser, user, size=(1440, 900), phone=False, scheme="light", path=""):
        e2e_plugin.USER = user
        context = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=phone, is_mobile=phone, color_scheme=scheme)
        self.page = context.new_page()
        self.page.on("pageerror", lambda e: errors.append(f"{user}: {str(e)[:300]}"))
        sign_in(self.page); self.page.wait_for_timeout(1500)
        self.page.goto(f"https://mail.{D}/en/apps/chat{path}", wait_until="load")
        until(self.page, self.find, 60)
        self.wait(lambda: self.f.locator("[data-testid=chat]").count() == 1, 30)

    def find(self):
        for f in self.page.frames:
            if "frame=slot" in f.url and f.locator("[data-testid=chat]").count(): self.f = f; return True
        return False

    def wait(self, check, seconds=20): return until(self.page, check, seconds)
    def row(self, name): return self.f.locator("nav button[type=button]", has_text=name).first
    def open(self, name):
        self.row(name).click()
        return self.wait(lambda: self.f.locator("h1", has_text=name).count() == 1 and self.f.locator("[data-testid=timeline], [data-testid=chat] textarea, [data-testid=read-only]").count() > 0)
    def box(self): return self.f.locator("section textarea")
    def messages(self, text): return self.f.locator("[data-message]", has_text=text)
    def send(self, text): self.box().fill(text); self.box().press("Enter")
    def sees(self, text, seconds=20): return self.wait(lambda: self.messages(text).count() >= 1, seconds)
    def at_bottom(self):
        return self.f.locator("[data-testid=timeline]").evaluate("e => e.scrollHeight - e.scrollTop - e.clientHeight < 40")
    def in_view(self, locator):
        a, b = locator.bounding_box(), self.f.locator("[data-testid=timeline]").bounding_box()
        return bool(a and b and a["y"] >= b["y"] - 2 and a["y"] + a["height"] <= b["y"] + b["height"] + 2)

# One's settings: Chat's page in the webmail's Settings, outside the app.
def settings_page(who, tab=None):
    """Waits for that page and takes its frame as who.f; then opens a tab of it."""
    def found():
        for f in who.page.frames:
            if "frame=slot" in f.url and f.locator("[data-settings]").count(): who.f = f; return "/settings/plugin" in who.page.url
        return False
    shown = who.wait(found, 40)
    if shown and tab: who.f.get_by_role("tab", name=tab, exact=True).click()
    return shown

def web_settings(who, tab=None):
    who.page.goto(f"https://mail.{D}/en/settings/plugin%3Achat", wait_until="load")
    return settings_page(who, tab)

# One's status: in the webmail's account menu (the avatar), outside the app's frame.
def avatar(who): return who.page.get_by_test_id("account-switcher").first
def chosen(who):
    """What the avatar says of one's status, e.g. "…, Chat: Online · 🌴 On vacation"."""
    return avatar(who).get_attribute("aria-label") or ""
def account_menu(who):
    """Opens the account menu if it isn't; its Chat entries."""
    entries = who.page.locator("[data-account-menu='chat']")
    if not entries.count(): avatar(who).click()
    who.wait(lambda: entries.count() == 1, 30)
    return entries

def status_dialog(who):
    """The frame of "Set a status…", once it shows the form; None until then."""
    def found():
        who.dialog = next((f for f in who.page.frames if "frame=slot" in f.url and f.get_by_role("group", name="Ready-made statuses").count()), None)
        return who.dialog is not None
    who.wait(found, 30)
    return who.dialog

def finish():
    ok["no script errors"] = not errors
    for e in errors[:10]: print("ERROR", e)
    print("ok:", all(ok.values()))
    sys.exit(not all(ok.values()))
