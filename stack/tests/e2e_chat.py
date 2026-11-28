"""The Chat app (bulwark-chatto, /apps/chat) in a browser, as alice and bob, with the stack running
and the plugin installed: her rooms in the menu, addresses, unread marks arriving live, a
lost live connection (shown, then resumed from Chatto's cursor with nothing missed), dark
and phone layouts. tests/run_chat.sh drives the server's side through files in /out.
Needs BASE_DOMAIN, TEST_USER_PASSWORD, CHAT_BOB_ID."""
import os, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D

BOB = os.environ["CHAT_BOB_ID"]
ok, errors, subscribed = {}, [], []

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

def fields(data):
    """The field numbers of a protobuf message."""
    at, found = 0, set()
    def varint():
        nonlocal at
        value = shift = 0
        while True:
            byte = data[at]; at += 1; value |= (byte & 0x7f) << shift; shift += 7
            if byte < 128: return value
    while at < len(data):
        key = varint(); found.add(key >> 3)
        if key & 7 == 2:
            size = varint(); at += size                    # in two steps: reading the size moves `at`
        else: varint()
    return found

def chat(browser, name, scheme="light", size=(1440, 900), phone=False, path="", user="alice"):
    e2e_plugin.USER = user
    context = browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme, has_touch=phone, is_mobile=phone)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {str(e)[:300]}"))
    def socket(ws):
        if "/chat-relay" not in ws.url: return
        sent = []; subscribed.append(sent)
        ws.on("framesent", lambda payload: sent.append(payload))
    page.on("websocket", socket)
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/chat{path}", wait_until="load")
    found = []
    def frame():
        found[:] = [f for f in page.frames if "frame=slot" in f.url and f.locator("[data-testid=chat], [data-testid=problem]").count()]
        return found
    if not until(page, frame, 60):
        page.screenshot(path=f"/out/chat-{name}-broken.png"); ok[f"{name}: the app opens"] = False; return None, None
    f = found[0]
    ok[f"{name}: the app opens"] = until(page, lambda: f.locator("[data-testid=chat]").count() == 1, 30)
    page.wait_for_timeout(2000)
    return page, f

def row(f, name): return f.locator("nav button[type=button]:not([data-testid=me])", has_text=name).first
def unread(f, name): return lambda: row(f, name).get_attribute("data-unread") == "true"
def title(f, name): return lambda: f.locator("h1", has_text=name).count() == 1
def status(f): return f.locator("[data-testid=status]").inner_text()

with sync_playwright() as p:
    browser = p.chromium.launch()
    page, f = chat(browser, "light")
    if f:
        ok["her rooms are listed"] = until(page, lambda: row(f, "general").count() == 1 and row(f, "announcements").count() == 1)
        ok["the direct message goes by the other's name"] = until(page, lambda: row(f, "Bob Test").count() == 1)
        ok["connected"] = until(page, lambda: status(f) == "Online")
        ok["asks to choose a room"] = f.get_by_text("Choose a room").count() == 1
        row(f, "general").click()
        ok["a room opens with its name"] = until(page, title(f, "general"))
        ok["and has its own address"] = until(page, lambda: "/apps/chat/r/R" in page.url)
        row(f, "Bob Test").click()
        ok["a direct message goes by the person"] = until(page, lambda: page.url.endswith(f"/apps/chat/dm/{BOB}") and title(f, "Bob Test")())
        page.screenshot(path="/out/chat-light.png")
        f.get_by_label("Jump to a room or person").fill("annou")
        ok["the jump field narrows the menu"] = until(page, lambda: row(f, "general").count() == 0 and row(f, "announcements").count() == 1, 5)
        f.get_by_label("Jump to a room or person").fill("")
        ok["rooms start read"] = until(page, lambda: row(f, "general").get_attribute("data-unread") is None, 10)
        ask(page, "post-general")
        ok["a new message marks its room, live"] = until(page, unread(f, "general"))
        ask(page, "read-general")
        ok["read elsewhere: the mark goes, live"] = until(page, lambda: row(f, "general").get_attribute("data-unread") is None)
        before = len(subscribed)
        ask(page, "cut")
        ok["a lost connection is shown"] = until(page, lambda: f.get_by_text("Reconnecting to Chat").count() == 1 and status(f) == "Reconnecting…", 20)
        page.screenshot(path="/out/chat-reconnecting.png")
        ask(page, "post-gap")                              # written while the relay is away; then it is back
        ok["it reconnects by itself"] = until(page, lambda: f.get_by_text("Reconnecting to Chat").count() == 0 and status(f) == "Online", 60)
        ok["what was written meanwhile arrives"] = until(page, unread(f, "general"), 30)
        resumed = [fields(sent[0]) for sent in subscribed[before:] if sent]
        ok["the new connection resumes from the cursor"] = any(3 in found for found in resumed)
        ok["the first one had no cursor"] = bool(subscribed and subscribed[0]) and 3 not in fields(subscribed[0][0])
        page.goto(f"https://mail.{D}/en/apps/chat/dm/{BOB}", wait_until="load")
        ok["an address opens its conversation"] = until(page, lambda: any(x.locator("h1", has_text="Bob Test").count() for x in page.frames if "frame=slot" in x.url), 60)
    page, f = chat(browser, "bob", user="bob")
    if f:
        ok["bob: his rooms are listed"] = until(page, lambda: row(f, "general").count() == 1 and row(f, "announcements").count() == 1)
        ok["bob: the direct message goes by alice's name"] = until(page, lambda: row(f, "Alice Test").count() == 1 and row(f, "Bob Test").count() == 0)
    page, f = chat(browser, "dark", scheme="dark")
    if f:
        ok["dark: follows the theme"] = f.evaluate("() => document.documentElement.classList.contains('dark')")
        row(f, "general").click(); until(page, title(f, "general")); page.screenshot(path="/out/chat-dark.png")
    page, f = chat(browser, "phone", size=(390, 844), phone=True)
    if f:
        fits = lambda: f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
        ok["phone: the menu first"] = until(page, lambda: row(f, "general").count() == 1 and f.locator("h1").count() == 0) and fits()
        page.screenshot(path="/out/chat-phone-menu.png")
        row(f, "general").tap()
        ok["phone: then the room alone"] = until(page, title(f, "general")) and f.locator("nav[aria-label=Chat]").count() == 0 and fits()
        page.screenshot(path="/out/chat-phone-room.png")
        f.get_by_role("button", name="Menu").tap()
        ok["phone: and back to the menu"] = until(page, lambda: f.locator("nav[aria-label=Chat]").count() == 1, 5)
    browser.close()

ok["no script errors"] = not errors
for e in errors[:10]: print("ERROR", e)
for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", all(ok.values()))
sys.exit(not all(ok.values()))
