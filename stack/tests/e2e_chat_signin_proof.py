"""Chat milestone M0, proof 4 (bulwark-chatto): signing in to Chatto's own web app through
Authelia opens the account the service made for that person, and nobody else gets in.
alice and bob sign in; the mail-sorter account (not in the group that has Chat) is refused;
then, once the runner has deactivated bob, bob is refused too.
Needs BASE_DOMAIN, TEST_USER_PASSWORD, MAIL_SORTER_PASSWORD, CHAT_ALICE_ID, CHAT_BOB_ID;
run with tests/run_chat_signin_proof.sh."""
import os, sys, time
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; CHAT = f"https://chat.{D}:8443"
ok = {}

def viewer(context):
    """Who Chatto says this browser is signed in as: (status, user id, login)."""
    token = next((c["value"] for c in context.cookies(CHAT) if c["name"] == "chatto_csrf"), "")
    r = context.request.post(f"{CHAT}/api/connect/chatto.api.v1.ViewerService/GetViewer", data={},
                             headers={"Content-Type": "application/json", "Connect-Protocol-Version": "1", "X-CSRF-Token": token})
    profile = (r.json().get("user") or {}).get("profile") or {} if r.ok else {}
    return r.status, profile.get("id"), profile.get("login")

def sign_in(browser, user, password):
    """Chatto's sign-in page -> konbi -> Authelia -> back. Returns (context, page)."""
    context = browser.new_context(viewport={"width": 1300, "height": 850}); page = context.new_page()
    page.goto(f"{CHAT}/login", wait_until="networkidle")
    page.locator("a, button").filter(has_text="konbi").first.click()
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.fill("#username-textfield", user); page.fill("#password-textfield", password); page.click("#sign-in-button")
    end = time.time() + 30
    while time.time() < end:
        page.wait_for_timeout(1000)
        if page.url.startswith(CHAT): break
        accept = page.locator("#openid-consent-accept, button:has-text('Accept')")
        if accept.count(): accept.first.click()
    page.wait_for_timeout(3000)
    return context, page

def report(name, page):
    print(f"{name}: at {page.url.split('?')[0]} | {page.inner_text('body')[:220].replace(chr(10), ' | ')}")

with sync_playwright() as p:
    browser = p.chromium.launch()
    for user, expected in (("alice", os.environ["CHAT_ALICE_ID"]), ("bob", os.environ["CHAT_BOB_ID"])):
        context, page = sign_in(browser, user, os.environ["TEST_USER_PASSWORD"])
        status, user_id, login = viewer(context)
        print(f"{user}: viewer {status} {login}")
        ok[f"{user} is signed in"] = status == 200 and page.url.startswith(CHAT)
        ok[f"{user} lands on the account made for them"] = user_id == expected and login == user
        page.screenshot(path=f"/out/signin-{user}.png"); report(user, page); context.close()

    context, page = sign_in(browser, "mail-sorter", os.environ["MAIL_SORTER_PASSWORD"])
    status = viewer(context)[0]; report("outsider", page)
    # Refused for the right reason: the password was taken, the sign-in to Chat wasn't.
    ok["someone outside the group: password accepted"] = page.locator("#password-textfield").count() == 0
    ok["someone outside the group is refused"] = status == 401
    page.screenshot(path="/out/signin-outsider.png"); context.close()

    open("/out/ready-to-deactivate", "w").close()
    end = time.time() + 60
    while not os.path.exists("/out/deactivated") and time.time() < end: time.sleep(0.5)
    ok["bob was deactivated for the check"] = os.path.exists("/out/deactivated")
    if ok["bob was deactivated for the check"]:
        context, page = sign_in(browser, "bob", os.environ["TEST_USER_PASSWORD"])
        status = viewer(context)[0]; report("deactivated bob", page)
        ok["a deactivated person is refused"] = status == 401
        page.screenshot(path="/out/signin-deactivated.png"); context.close()
    browser.close()

for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", bool(ok) and all(ok.values()))
sys.exit(not (ok and all(ok.values())))
