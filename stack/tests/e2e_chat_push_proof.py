"""Chat milestone M0, proof 6 (bulwark-chatto K3): Chat's browser push beside mail's, with
the stack and compose.chat-proof.yaml running (Bulwark's proof image serves /chat-push-sw.js).
Firefox, because headless Chromium can't subscribe. It needs outbound access to the
browser's push service (Mozilla): the test messages travel through it, encrypted.
Mail's side is a stand-in: Bulwark's own worker, subscribed with a throwaway key, so the
mail push relay is never contacted.
Needs BASE_DOMAIN, CHAT_VAPID_PUBLIC_KEY and the two Chat passwords; run with
tests/run_chat_push_proof.sh."""
import json, os, secrets, sys, time, urllib.error, urllib.request
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]
MAIL = f"https://mail.{D}"
ok = {}

def rpc(method, body, token=None, path=None):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request("http://chatto:4000" + (path or f"/api/connect/chatto.api.v1.{method}"), json.dumps(body).encode(), headers)
    with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)

def login(who):
    return rpc(None, {"login": who, "password": os.environ[f"CHAT_{who.upper()}_PASSWORD"]}, path="/auth/login")["token"]

def find(node, name):
    if isinstance(node, dict):
        if node.get("name") == name and node.get("id"): return node["id"]
        node = list(node.values())
    if isinstance(node, list):
        return next((found for found in (find(n, name) for n in node) if found), None)

# Registers a worker under a scope and subscribes it with a server key.
SUBSCRIBE = """async ([script, scope, key]) => {
  const reg = await navigator.serviceWorker.register(script, { scope });
  for (let i = 0; i < 100 && !reg.active; i++) await new Promise((r) => setTimeout(r, 200));
  const bytes = key ? Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    : new Uint8Array(await crypto.subtle.exportKey('raw', (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])).publicKey));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  return sub.toJSON(); }"""
ENDPOINT = "async (scope) => (await (await navigator.serviceWorker.getRegistration(scope))?.pushManager.getSubscription())?.endpoint ?? null"
SHOWN = """async (scope) => (await (await navigator.serviceWorker.getRegistration(scope)).getNotifications())
  .map((n) => ({ title: n.title, body: n.body }))"""

with sync_playwright() as p:
    browser = p.firefox.launch(firefox_user_prefs={
        "dom.push.enabled": True, "dom.push.connection.enabled": True, "dom.push.serverURL": "wss://push.services.mozilla.com/",
        "dom.serviceWorkers.enabled": True, "permissions.default.desktop-notification": 1})
    context = browser.new_context()
    def mail_page():
        page = context.new_page(); page.goto(f"{MAIL}/en/login", wait_until="load"); return page
    page = mail_page()
    alice = bob = chat = None
    try:
        mail = page.evaluate(SUBSCRIBE, ["/sw.js", "/", None])
        ok["mail's stand-in subscription"] = bool(mail.get("endpoint"))
        refused = page.evaluate("""async (key) => { const reg = await navigator.serviceWorker.getRegistration('/');
          try { await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); return false; } catch { return true; } }""",
                                os.environ["CHAT_VAPID_PUBLIC_KEY"])
        ok["mail's registration takes no second key"] = refused
        chat = page.evaluate(SUBSCRIBE, ["/chat-push-sw.js", "/chat-push/", os.environ["CHAT_VAPID_PUBLIC_KEY"]])
        ok["Chat's own subscription beside it"] = bool(chat.get("endpoint")) and chat["endpoint"] != mail["endpoint"]
        ok["mail's subscription is untouched"] = page.evaluate(ENDPOINT, "/") == mail["endpoint"]

        alice, bob = login("alice"), login("bob")
        rpc("PushNotificationService/Subscribe", {"endpoint": chat["endpoint"], "p256dh": chat["keys"]["p256dh"], "auth": chat["keys"]["auth"],
            "clientHost": f"mail.{D}", "cleanupToken": secrets.token_hex(32)}, alice)
        ok["Chat accepts the subscription"] = True
        room = find(rpc("RoomDirectoryService/ListRooms", {}, bob), "general")
        for token in (alice, bob):
            try: rpc("RoomService/JoinRoom", {"roomId": room}, token)
            except urllib.error.HTTPError: pass       # already a member

        # With every page closed: bob mentions alice.
        page.close()
        stamp = f"push {int(time.time())}"
        rpc("MessageService/CreateMessage", {"roomId": room, "body": f"@alice {stamp}"}, bob)
        waiting = browser.contexts[0].new_page()
        waiting.wait_for_timeout(12000); waiting.close()
        page = mail_page()
        shown = page.evaluate(SHOWN, "/chat-push/"); print("Chat notifications:", shown)
        ok["a mention arrives with no page open"] = any(stamp in n["body"] for n in shown)
        ok["mail's worker shows nothing of Chat's"] = not any(stamp in n["body"] for n in page.evaluate(SHOWN, "/"))

        page.wait_for_timeout(11000)       # Chat allows one test push per 10 s
        rpc("PushNotificationService/SendTestNotification", {}, alice)
        for _ in range(30):
            page.wait_for_timeout(500)
            shown = page.evaluate(SHOWN, "/chat-push/")
            if any(n["title"] == "Test notification" for n in shown): break
        print("after the test push:", shown)
        ok["Chat's test push arrives"] = any(n["title"] == "Test notification" for n in shown)
        ok["both subscriptions still there"] = page.evaluate(ENDPOINT, "/") == mail["endpoint"] and page.evaluate(ENDPOINT, "/chat-push/") == chat["endpoint"]
    finally:
        if alice and chat:
            try: rpc("PushNotificationService/Unsubscribe", {"endpoint": chat["endpoint"]}, alice)
            except Exception as e: print("unsubscribe at Chat failed:", type(e).__name__)
        if page.is_closed(): page = mail_page()
        page.evaluate("""async () => { for (const r of await navigator.serviceWorker.getRegistrations()) {
          await (await r.pushManager.getSubscription())?.unsubscribe(); await r.unregister(); } }""")
        browser.close()

for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", bool(ok) and all(ok.values()))
sys.exit(not (ok and all(ok.values())))
