"""Chat milestone M0, proofs 1 and 2 (bulwark-chatto), with the proof plugin installed and
compose.chat.yaml running: @chatto/client in Bulwark's sandbox, requests through the plugin
proxy, live updates through chat-relay. alice and bob open Chat; each sees the other's
message arrive without reloading. With REVOKE_WAIT=<seconds>, it then waits while someone
ends alice's token (as its expiry does) and checks that her page reconnects and misses
nothing.
Usage: python e2e_chat_proof.py"""
import os, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D

ok, errors, sockets = {}, [], []
def open_chat(browser, user):
    e2e_plugin.USER = user
    page = browser.new_context(viewport={"width": 1400, "height": 900}).new_page()
    page.on("pageerror", lambda e: errors.append(f"{user}: {str(e)[:300]}"))
    page.on("console", lambda m: errors.append(f"{user} console: {m.text[:300]}") if m.type == "error" else None)
    page.on("response", lambda r: r.status >= 400 and errors.append(f"{user} HTTP {r.status} {r.request.headers.get('x-bulwark-method', r.request.method)} {r.url[:220]}"))
    def socket(w):
        sockets.append((user, w.url.split("?")[0]))
        print(f"{time.strftime('%T')} {user}: socket opened", flush=True)
        w.on("close", lambda _: print(f"{time.strftime('%T')} {user}: socket closed", flush=True))
    page.on("websocket", socket)
    page.on("console", lambda m: "realtime" in m.text and print(f"{time.strftime('%T')} {user}: {m.text[:150]}", flush=True))
    try: sign_in(page)
    except Exception:
        page.screenshot(path=f"/out/chat-{user}-sign-in.png")
        print(user, "SIGN-IN FAILED at", page.url[:120], "PAGE:", page.inner_text("body")[:300].replace("\n", " | "), errors[-6:], flush=True); raise
    page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/chat/chat", wait_until="load")
    for _ in range(60):
        for f in page.frames:
            if "frame=slot" in f.url and f.locator("[data-testid=status], [data-testid=problem]").count(): return page, f
        page.wait_for_timeout(500)
    page.screenshot(path=f"/out/chat-{user}-no-frame.png"); return page, None

def until(page, check, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if check(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def say(f, text):
    f.locator("[data-testid=compose]").fill(text); f.locator("[data-testid=send]").click()

def sees(f, text): return lambda: f.locator("[data-testid=message]", has_text=text).count() == 1

with sync_playwright() as p:
    browser = p.chromium.launch()
    a_page, a = open_chat(browser, "alice"); b_page, b = open_chat(browser, "bob")
    ok["page opens"] = bool(a and b)
    if ok["page opens"]:
        for user, page, f in (("alice", a_page, a), ("bob", b_page, b)):
            ok[f"{user}: rooms listed"] = until(page, lambda: f.locator("[data-testid=room]", has_text="general").count() == 1)
            ok[f"{user}: live"] = until(page, lambda: "connected" in f.locator("[data-testid=status]").inner_text() and "disconnected" not in f.locator("[data-testid=status]").inner_text())
            if ok[f"{user}: rooms listed"]:
                f.locator("[data-testid=room]", has_text="general").click()
                if until(page, lambda: f.locator("[data-testid=join]").count() == 1, 4): f.locator("[data-testid=join]").click()
                ok[f"{user}: member of general"] = until(page, lambda: f.locator("[data-testid=join]").count() == 0, 10)
        for user, page, f in (("alice", a_page, a), ("bob", b_page, b)):
            if f.locator("[data-testid=compose]").count() == 0:
                page.screenshot(path=f"/out/chat-{user}-broken.png")
                print(user, "PAGE:", f.locator("body").inner_text()[:600].replace("\n", " | "), flush=True)
                print(ok, errors[-8:], flush=True); sys.exit(1)
        stamp = int(time.time())
        say(b, f"from bob {stamp}")
        ok["alice sees bob's message live"] = until(a_page, sees(a, f"from bob {stamp}"), 15)
        say(a, f"from alice {stamp}")
        ok["bob sees alice's message live"] = until(b_page, sees(b, f"from alice {stamp}"), 15)
        # Proof 6: Markdown as elements, a diagram as an image, links through Bulwark.
        a.page.context.route("https://example.com/**", lambda r: r.fulfill(body="ok", content_type="text/plain"))
        say(b, f"**bold {stamp}** :wave: [a link](https://example.com/{stamp}) <img src=x onerror=alert(1)>\n\n"
               "```js\nconst n = 1;\n```\n\n```mermaid\ngraph TD\n  A[Start] --> B[End]\n```")
        shown = a.locator("[data-testid=message]", has_text=f"bold {stamp}")
        ok["formatted message arrives"] = until(a_page, lambda: shown.count() == 1, 15)
        if ok["formatted message arrives"]:
            ok["bold and emoji"] = shown.locator("strong", has_text=f"bold {stamp}").count() == 1 and "\U0001F44B" in shown.inner_text()
            ok["source HTML stays text"] = shown.locator("img[src=x]").count() == 0 and "<img src=x" in shown.inner_text()
            ok["code is highlighted"] = shown.locator("pre .hljs-keyword", has_text="const").count() == 1
            image = shown.locator("img[data-testid=diagram]")
            ok["diagram drawn in the sandbox"] = until(a_page, lambda: image.evaluate("i => i.complete && i.naturalWidth > 0"), 10)
            shown.screenshot(path="/out/chat-formatting.png")
            try:
                with a_page.context.expect_page(timeout=10000) as popup: shown.locator("a", has_text="a link").click()
                ok["link opens outside the frame"] = popup.value.url.startswith("https://example.com/") or until(a_page, lambda: popup.value.url.startswith("https://example.com/"), 5)
                popup.value.close()
            except Exception as e:
                print("link:", str(e)[:200]); ok["link opens outside the frame"] = False
            ok["frame stays on the plugin"] = shown.count() == 1
        wait = int(os.environ.get("REVOKE_WAIT", "0"))
        if wait:
            closes = lambda: a.locator("[data-testid=log]").inner_text().count("live: close")
            before, opened = closes(), len([s for s in sockets if s[0] == "alice"])
            print("READY-FOR-REVOKE", flush=True)
            ok["alice's live connection was ended"] = until(a_page, lambda: closes() > before, wait)
            say(b, f"during the gap {stamp}")
            ok["alice reconnects and gets what she missed"] = until(a_page, sees(a, f"during the gap {stamp}"), 40)
            ok["a new connection was opened"] = len([s for s in sockets if s[0] == "alice"]) > opened
            say(a, f"after {stamp}")
            ok["and can still write (new token)"] = until(b_page, sees(b, f"after {stamp}"), 20)
            again, more = closes(), len([s for s in sockets if s[0] == "alice"])
            ok["ends again at the next expiry"] = until(a_page, lambda: closes() > again, wait)
            ok["and reconnects again"] = until(a_page, lambda: len([s for s in sockets if s[0] == "alice"]) > more, 40)
            say(b, f"much later {stamp}")
            ok["still live after two expiries"] = until(a_page, sees(a, f"much later {stamp}"), 40)
            ok["never signed out"] = "signed out" not in a.locator("[data-testid=log]").inner_text()
        ok["no token or password stored in the frame"] = a.evaluate("() => Object.keys(localStorage).every(k => !/token|auth|password/i.test(localStorage.getItem(k) || ''))")
        for user, page, f in (("alice", a_page, a), ("bob", b_page, b)):
            print(f"--- {user} log\n" + f.locator("[data-testid=log]").inner_text().replace("\n", " | ")[-2500:])
            page.screenshot(path=f"/out/chat-{user}.png")
    else:
        for f in a_page.frames: print("frame", f.url[:120])
    browser.close()

print("sockets:", sorted(set(sockets)))
for e in errors[:15]: print("ERROR", e)
for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", bool(ok) and all(ok.values()))
