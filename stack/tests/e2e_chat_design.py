"""The proposed Chat screen (bulwark-chatto, /apps/chat/design; made-up content) in light,
dark and on a phone: it renders in Bulwark without errors, its controls work, nothing is
cut off sideways. Screenshots go to /out for people to judge the design.
Usage: python e2e_chat_design.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D

ok, errors = {}, []

def until(page, check, seconds=20):
    for _ in range(seconds * 4):
        try:
            if check(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def screen(browser, name, scheme, size, phone=False):
    e2e_plugin.USER = "alice"
    context = browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme, has_touch=phone, is_mobile=phone)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {str(e)[:300]}"))
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/chat/design", wait_until="load")
    found = []
    def frame():
        found[:] = [f for f in page.frames if "frame=slot" in f.url and f.locator("[data-testid=chat-design]").count()]
        return found
    if not until(page, frame, 30):
        page.screenshot(path=f"/out/design-{name}-broken.png"); ok[f"{name}: the screen opens"] = False; return None, None
    ok[f"{name}: the screen opens"] = True
    page.wait_for_timeout(2500)       # icons load as they are first used
    return page, found[0]

def fits(f): return f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def shot(page, name): page.screenshot(path=f"/out/design-{name}.png")

with sync_playwright() as p:
    browser = p.chromium.launch()
    for scheme in ("light", "dark"):
        page, f = screen(browser, scheme, scheme, (1440, 900))
        if not f: continue
        shot(page, scheme)
        ok[f"{scheme}: follows the theme"] = f.evaluate("() => document.documentElement.classList.contains('dark')") == (scheme == "dark")
        ok[f"{scheme}: fits"] = fits(f)
        f.get_by_role("button", name="2 replies").click()
        ok[f"{scheme}: a thread opens beside"] = f.get_by_role("complementary", name="Thread").count() == 1
        page.wait_for_timeout(1000)
        f.locator("article").filter(has_text="The colours follow").hover()
        shot(page, f"{scheme}-thread")
        if scheme == "light":
            f.get_by_role("button", name="Close the thread").click()
            box = f.get_by_role("textbox", name="Message #design")
            box.fill("A **test** line"); box.press("Enter")
            ok["a written message appears"] = until(page, lambda: f.locator("article strong", has_text="test").count() == 1, 5)
            f.get_by_role("button", name="random").click()
            ok["an empty room says so"] = f.get_by_text("No messages yet").count() == 1
            shot(page, "light-empty")
    page, f = screen(browser, "medium", "light", (1000, 800))
    if f:
        f.get_by_role("button", name="2 replies").click(); page.wait_for_timeout(800); shot(page, "medium-thread")
        ok["medium: fits"] = fits(f)
    page, f = screen(browser, "phone", "light", (390, 844), phone=True)
    if f:
        shot(page, "phone")
        ok["phone: fits"] = fits(f)
        f.get_by_role("button", name="Menu").tap(); page.wait_for_timeout(800); shot(page, "phone-menu")
        ok["phone: the menu opens"] = f.get_by_role("navigation", name="Chat").count() == 1 and fits(f)
        f.get_by_role("button", name="design").tap()
        f.get_by_role("button", name="2 replies").tap(); page.wait_for_timeout(800); shot(page, "phone-thread")
        ok["phone: a thread takes the screen, and back"] = fits(f) and f.get_by_role("button", name="Back").count() == 1
        f.get_by_role("button", name="Back").tap()
        ok["phone: back to the room"] = f.get_by_role("textbox", name="Message #design").count() == 1
    page, f = screen(browser, "phone-dark", "dark", (390, 844), phone=True)
    if f: shot(page, "phone-dark")
    browser.close()

ok["no script errors"] = not errors
for e in errors[:10]: print("ERROR", e)
for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", all(ok.values()))
sys.exit(not all(ok.values()))
