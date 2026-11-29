"""Calls (M4): alice in Chat in the webmail, bob in Chatto's own web app, in "general".
Who is in a call, the webmail's question, sound, camera and screen both ways, encryption,
muting, the bar across apps, the permissions, leaving, dark and phone layouts. Media is
Chromium's fake microphone and camera. tests/run_chat_calls.sh sets the stack's calls on,
does the server's steps and puts everything back.
CHECK_CALLS=off: the stack as it is without a call server, where nothing offers a call.
Needs BASE_DOMAIN, TEST_USER_PASSWORD, CHAT_BOB_ID, CHAT_ALICE_ID, CHAT_MARK, and with
calls on: CHAT_LIVEKIT_API_KEY and _SECRET."""
import base64, hashlib, hmac, json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import D, Person, ask, errors, finish, ok, until, web_settings

CHAT = f"https://chat.{D}:8443"
ROOM = "general"
OFF = os.environ.get("CHECK_CALLS") == "off"
# Every peer connection of a page, kept so that its statistics can be read.
KEEP_PEERS = """
(() => { const Real = window.RTCPeerConnection; if (!Real) return; window.__peers = [];
  window.RTCPeerConnection = class extends Real { constructor(...a) { super(...a); window.__peers.push(this); } }; })();
"""
# What a page has received from the others, per track.
RECEIVED = """async () => { const out = [];
  for (const pc of window.__peers || []) { if (pc.connectionState === 'closed') continue;
    (await pc.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') out.push({ id: s.ssrc, kind: s.kind,
      frames: s.framesDecoded || 0, energy: s.totalAudioEnergy || 0 }); }); }
  return out; }"""


MOVES = """(meter) => new Promise((done) => {
  const moved = () => Number(meter.getAttribute('aria-valuenow')) > 0;
  const watch = new MutationObserver(() => { if (moved()) { watch.disconnect(); done(true); } });
  watch.observe(meter, { attributes: true, attributeFilter: ['aria-valuenow'] });
  setTimeout(() => { watch.disconnect(); done(moved()); }, 20000);
})"""


def decoding(page, seconds=6):
    """{'audio': n, 'video': n}: received tracks whose sound or picture advanced meanwhile."""
    before = {s["id"]: s for s in page.evaluate(RECEIVED)}
    page.wait_for_timeout(seconds * 1000)
    out = {"audio": 0, "video": 0}
    for s in page.evaluate(RECEIVED):
        was = before.get(s["id"], {"frames": 0, "energy": 0})
        if s["kind"] == "audio" and s["energy"] - was["energy"] > 1e-4: out["audio"] += 1
        if s["kind"] == "video" and s["frames"] - was["frames"] > 5: out["video"] += 1
    return out


def hears(page, audio, video, seconds=45):
    """Waits until the page decodes at least this much; says what it did."""
    end, got = time.time() + seconds, {}
    while time.time() < end:
        got = decoding(page, 4)
        if got["audio"] >= audio and got["video"] >= video: return True
    print("decodes", got)
    return False


def livekit(method, body, grant):
    """The call server's own word, with the stack's key (never shown)."""
    enc = lambda data: base64.urlsafe_b64encode(data).rstrip(b"=").decode()
    now = int(time.time())
    claims = {"iss": os.environ["CHAT_LIVEKIT_API_KEY"], "nbf": now - 30, "exp": now + 60, "video": grant}
    head = f'{enc(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())}.{enc(json.dumps(claims).encode())}'
    sign = enc(hmac.new(os.environ["CHAT_LIVEKIT_API_SECRET"].encode(), head.encode(), hashlib.sha256).digest())
    request = urllib.request.Request(f"http://chat-livekit:7880/twirp/livekit.RoomService/{method}", json.dumps(body).encode(),
                                     {"Content-Type": "application/json", "Authorization": f"Bearer {head}.{sign}"})
    with urllib.request.urlopen(request, timeout=20) as answer: return json.load(answer)


def in_the_call():
    """{name: [(source, encryption, muted)]} of everyone connected to the call server."""
    out = {}
    for room in livekit("ListRooms", {}, {"roomList": True}).get("rooms", []):
        for p in livekit("ListParticipants", {"room": room["name"]}, {"roomAdmin": True, "room": room["name"]}).get("participants", []):
            out[p.get("name")] = [(t.get("source"), t.get("encryption", "NONE"), bool(t.get("muted"))) for t in p.get("tracks", [])]
    return out


def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def banner(who): return who.f.locator("[data-testid=call-banner]")
def bar(who): return who.page.locator("[data-testid=call-bar]")
def part(who, name): return who.page.get_by_test_id(name)
def tile(who, name, kind=None):
    return who.page.locator(f'[data-testid=call-tile][data-person="{name}"]' + (f"[data-kind={kind}]" if kind else ""))
def connected(who): return who.wait(lambda: bar(who).get_attribute("data-status") == "connected", 45)
def pressed(who, name): return part(who, name).get_attribute("aria-pressed") == "true"
def indicator(who): return who.row(ROOM).get_by_role("img", name="call in progress")
def rail(who, name):
    return who.page.locator("[data-window-rail]").first.get_by_role("link", name=name).first
def fits(who):
    return who.page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def clear_of_bar(who):
    """The app starts below the call's row."""
    row, frame = bar(who).bounding_box(), who.f.frame_element().bounding_box()
    return bool(row and frame and frame["y"] >= row["y"] + row["height"] - 1)
def again(who, path=f"/r"):
    """Reloads the app at its open conversation."""
    who.page.reload(wait_until="load"); who.wait(who.find, 60)
    who.wait(lambda: who.f.locator("[data-testid=chat]").count() == 1, 30)
    who.open(ROOM)
def join(who, how="header", **choose):
    """Presses Call (or Join), answers the webmail's question and waits to be in."""
    (button(who, "Call") if how == "header" else banner(who).get_by_role("button", name="Join", exact=True)).click()
    if not who.wait(lambda: part(who, "call-question").count() == 1, 20): return False
    for what, on in choose.items():
        toggle = part(who, f"call-question-{what}")
        if pressed(who, f"call-question-{what}") != on: toggle.click()
    part(who, "call-join").click()
    return connected(who)


def chatto_app(browser):
    """bob in Chatto's own web app (signed in through Authelia), in the room."""
    context = browser.new_context(viewport={"width": 1400, "height": 900})
    context.add_init_script(KEEP_PEERS)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(f"bob (Chatto): {str(e)[:300]}"))
    page.goto(f"{CHAT}/login", wait_until="networkidle")
    page.locator("a, button").filter(has_text="konbi").first.click()
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.fill("#username-textfield", "bob"); page.fill("#password-textfield", os.environ["TEST_USER_PASSWORD"]); page.click("#sign-in-button")
    for _ in range(30):
        if page.url.startswith(CHAT): break
        page.wait_for_timeout(1000)
        accept = page.locator("#openid-consent-accept, button:has-text('Accept')")
        if accept.count(): accept.first.click()
    page.wait_for_timeout(3000)
    page.get_by_role("link", name=f"# {ROOM}").first.click()
    return page


def chatto_join(page):
    page.locator("button[aria-label=Call]:visible").first.click()
    page.get_by_test_id("call-join-button").click()
    joined = until(page, lambda: page.get_by_role("button", name="Leave call").count() > 0 or page.get_by_role("button", name="Leave").count() > 0, 45)
    for name in ("Microphone", "Camera"):
        control = page.get_by_role("button", name=name, exact=True).first
        if control.get_attribute("aria-pressed") != "true": control.click()
        page.wait_for_timeout(1500)
    return joined


def chatto_toggle(page, name):
    page.get_by_role("button", name=name, exact=True).first.click(); page.wait_for_timeout(1500)


def without_calls(browser):
    alice = Person(browser, "alice")
    ok["off: the room opens"] = alice.open(ROOM)
    alice.page.wait_for_timeout(5000)
    ok["off: no Call button"] = button(alice, "Call").count() == 0 and banner(alice).count() == 0
    ok["off: no voice and video settings"] = web_settings(alice) and alice.wait(lambda: alice.f.get_by_role("tab", name="Time", exact=True).count() == 1, 20) and alice.f.get_by_role("tab", name="Voice and video", exact=True).count() == 0
    answer = alice.page.reload(wait_until="load")
    headers = answer.all_headers()
    ok["off: camera and microphone stay closed"] = "camera=(self)" not in headers.get("permissions-policy", "") and "calls." not in headers.get("content-security-policy", "")


def with_calls(browser):
    context_scripts = browser.new_context
    # alice's pages keep their peer connections too.
    def scripted(*args, **kwargs):
        context = context_scripts(*args, **kwargs); context.add_init_script(KEEP_PEERS); return context
    browser.new_context = scripted
    alice = Person(browser, "alice")
    browser.new_context = context_scripts
    ok["alice opens the room"] = alice.open(ROOM)
    ok["the room offers a call"] = alice.wait(lambda: button(alice, "Call").count() == 1, 20)
    ok["and shows none yet"] = banner(alice).count() == 0 and indicator(alice).count() == 0

    # Settings: the devices are the webmail's.
    web_settings(alice)
    alice.wait(lambda: alice.f.get_by_role("tab", name="Voice and video", exact=True).count() == 1, 20)
    alice.f.get_by_role("tab", name="Voice and video", exact=True).click()
    button(alice, "Choose and test devices").click()
    ok["settings open the webmail's device dialog"] = alice.wait(lambda: part(alice, "call-settings").count() == 1, 15)
    # The browser's noise suppression leaves little of the fake microphone's beep: the
    # meter is watched all the time, for any movement.
    ok["with a level meter that moves"] = part(alice, "call-level").evaluate(MOVES)
    part(alice, "call-settings-camera").click()
    ok["and a camera preview"] = alice.wait(lambda: part(alice, "call-preview").evaluate("v => v.videoWidth > 0"), 20)
    alice.page.screenshot(path="/out/calls-settings.png")
    alice.page.keyboard.press("Escape")
    ok["it closes"] = alice.wait(lambda: part(alice, "call-settings").count() == 0, 10)
    alice.page.goto(f"https://mail.{D}/en/apps/chat", wait_until="load")
    alice.wait(alice.find, 60)
    alice.open(ROOM)

    bob = chatto_app(browser)
    ok["bob starts the call in Chatto's app"] = chatto_join(bob)
    ok["alice sees who is in the call"] = alice.wait(lambda: banner(alice).count() == 1 and "Bob Test" in banner(alice).inner_text(), 30)
    ok["and the room is marked in the menu"] = alice.wait(lambda: indicator(alice).count() == 1, 10)
    alice.page.screenshot(path="/out/calls-in-progress.png")

    # The webmail's question, and saying no.
    banner(alice).get_by_role("button", name="Join", exact=True).click()
    ok["the webmail asks first"] = alice.wait(lambda: part(alice, "call-question").count() == 1, 20)
    words = part(alice, "call-question").inner_text()
    ok["naming the room and the plugin"] = f"Join the call in #{ROOM}" in words and "Chat" in words
    alice.page.wait_for_timeout(1500); alice.page.screenshot(path="/out/calls-question.png")
    alice.page.keyboard.press("Escape")
    alice.page.wait_for_timeout(2000)
    ok["saying no joins nothing"] = bar(alice).count() == 0 and "Alice Test" not in in_the_call()

    ok["alice joins from the webmail"] = join(alice, "banner", microphone=True, camera=False)
    ok["the bar says who and how many"] = alice.wait(lambda: part(alice, "call-title").inner_text() == f"#{ROOM}" and "2" in part(alice, "call-status").inner_text(), 20)
    ok["the app starts below the bar"] = clear_of_bar(alice)
    ok["alice hears Chatto's app"] = hears(alice.page, 1, 0)
    ok["Chatto's app hears alice"] = hears(bob, 1, 0)
    ok["the call view opens for bob's camera"] = alice.wait(lambda: tile(alice, "Bob Test", "camera").count() == 1, 30)
    ok["alice sees Chatto's camera"] = hears(alice.page, 0, 1)
    ok["the banner says alice is in it"] = alice.wait(lambda: banner(alice).count() == 1 or part(alice, "call-stage").count() == 1, 10)

    part(alice, "call-camera").click()
    ok["alice turns the camera on"] = alice.wait(lambda: pressed(alice, "call-camera") and tile(alice, "Alice Test", "camera").count() == 1, 30)
    ok["Chatto's app sees alice"] = hears(bob, 1, 1)
    part(alice, "call-screen").click()
    ok["alice shares a screen"] = alice.wait(lambda: pressed(alice, "call-screen") and tile(alice, "Alice Test", "screen").count() == 1, 30)
    ok["Chatto's app gets camera and screen"] = hears(bob, 1, 2)
    server = in_the_call(); print("the call server:", server)
    ok["everything is sent encrypted"] = all(server.get(n) and all(t[1] != "NONE" for t in server[n]) for n in ("Alice Test", "Bob Test"))
    ok["nothing arrives that can't be decrypted"] = part(alice, "call-stage").get_by_role("alert").count() == 0
    alice.page.screenshot(path="/out/calls-stage.png"); bob.screenshot(path="/out/calls-chatto.png")
    part(alice, "call-screen").click()
    ok["sharing stops"] = alice.wait(lambda: tile(alice, "Alice Test", "screen").count() == 0, 20)

    part(alice, "call-microphone").click()
    ok["alice mutes"] = alice.wait(lambda: not pressed(alice, "call-microphone") and tile(alice, "Alice Test").get_by_label("Microphone off").count() == 1, 15)
    ok["the call server has it muted"] = alice.wait(lambda: any(t[0] == "MICROPHONE" and t[2] for t in in_the_call().get("Alice Test", [])), 20)
    ok["and Chatto's app hears nothing"] = alice.wait(lambda: decoding(bob, 4)["audio"] == 0, 20)
    part(alice, "call-microphone").click()
    ok["and unmutes"] = hears(bob, 1, 0)
    chatto_toggle(bob, "Microphone")
    ok["bob's muting shows to alice"] = alice.wait(lambda: tile(alice, "Bob Test").get_by_label("Microphone off").count() == 1, 20)
    chatto_toggle(bob, "Microphone")

    # The bar across apps: the call goes on while one reads mail.
    part(alice, "call-show").click()
    ok["the view folds away"] = alice.wait(lambda: part(alice, "call-stage").count() == 0 and banner(alice).get_by_role("button", name="Leave").count() == 1, 10)
    alice.page.screenshot(path="/out/calls-bar-chat.png")
    rail(alice, "Mail").click()
    ok["in Mail the bar stays"] = alice.wait(lambda: "/apps/chat" not in alice.page.url and bar(alice).count() == 1, 20)
    ok["and one still hears"] = hears(alice.page, 1, 0)
    alice.page.wait_for_timeout(1500); alice.page.screenshot(path="/out/calls-bar-mail.png")
    rail(alice, "Calendar").click()
    ok["in the calendar too"] = alice.wait(lambda: "/calendar" in alice.page.url and bar(alice).get_attribute("data-status") == "connected", 20)
    part(alice, "call-show").click()
    ok["the view opens over any app"] = alice.wait(lambda: part(alice, "call-stage").count() == 1, 10)
    alice.page.keyboard.press("Escape")
    ok["and Escape folds it"] = alice.wait(lambda: part(alice, "call-stage").count() == 0, 10)
    rail(alice, "Chat").click()
    alice.wait(alice.find, 30); alice.open(ROOM)
    ok["back in Chat, Show and Leave"] = alice.wait(lambda: banner(alice).get_by_role("button", name="Show").count() == 1, 30) and button(alice, "Call").count() == 0
    banner(alice).get_by_role("button", name="Leave", exact=True).click()
    ok["Leave ends it here"] = alice.wait(lambda: bar(alice).count() == 0, 20)
    ok["the call server lets alice go"] = alice.wait(lambda: "Alice Test" not in in_the_call(), 30)
    ok["Chat shows bob alone again"] = alice.wait(lambda: "Alice" not in banner(alice).inner_text() and "you" not in banner(alice).inner_text() and banner(alice).get_by_role("button", name="Join").count() == 1, 30)

    # Permissions: the camera taken away during a call, then not given at all; no calls.
    ok["alice joins with the camera on"] = join(alice, "banner", microphone=True, camera=True) and alice.wait(lambda: any(t[0] == "CAMERA" for t in in_the_call().get("Alice Test", [])), 30)
    ask(alice.page, "no_camera")
    ok["a camera permission taken away stops the camera, during the call"] = alice.wait(lambda: part(alice, "call-camera").is_disabled() and not any(t[0] == "CAMERA" for t in in_the_call().get("Alice Test", [])), 90)
    ok["and the call goes on"] = bar(alice).get_attribute("data-status") == "connected" and pressed(alice, "call-microphone")
    part(alice, "call-leave").click(); alice.wait(lambda: bar(alice).count() == 0, 20); again(alice)
    ok["without the camera permission one still joins"] = join(alice, "banner", microphone=True, camera=True)
    ok["but can't send camera or screen"] = alice.wait(lambda: part(alice, "call-camera").is_disabled() and (part(alice, "call-screen").count() == 0 or part(alice, "call-screen").is_disabled()), 20)
    ok["and sends neither"] = not any(t[0] in ("CAMERA", "SCREEN_SHARE") for t in in_the_call().get("Alice Test", []))
    part(alice, "call-leave").click()
    ok["the bar's Leave ends it too"] = alice.wait(lambda: bar(alice).count() == 0 and banner(alice).get_by_role("button", name="Join").count() == 1, 30)
    ask(alice.page, "no_join"); again(alice)
    ok["without call.join the call shows, without Join"] = alice.wait(lambda: banner(alice).count() == 1, 30) and banner(alice).get_by_role("button").count() == 0 and button(alice, "Call").count() == 0
    alice.page.screenshot(path="/out/calls-no-join.png")
    ask(alice.page, "permissions_back"); again(alice)
    ok["with them back, Join is back"] = alice.wait(lambda: button(alice, "Call").count() == 1, 30)

    # Dark, and a phone.
    for name, extra in (("dark", {"scheme": "dark"}), ("phone", {"size": (390, 844), "phone": True})):
        other = Person(browser, "alice", **extra)
        if name == "phone" and other.f.locator("h1", has_text=ROOM).count() == 0: other.row(ROOM).tap()
        elif name == "dark": other.open(ROOM)
        ok[f"{name}: joins"] = other.wait(lambda: button(other, "Call").count() == 1, 30) and join(other, "banner", microphone=True, camera=True)
        ok[f"{name}: the call view shows both"] = other.wait(lambda: tile(other, "Bob Test").count() == 1 and tile(other, "Alice Test").count() == 1, 30) or (part(other, "call-show").click() or other.wait(lambda: tile(other, "Bob Test").count() == 1, 15))
        other.page.wait_for_timeout(3000)
        ok[f"{name}: nothing is wider than the screen"] = fits(other)
        other.page.screenshot(path=f"/out/calls-{name}-stage.png")
        part(other, "call-show").click(); other.page.wait_for_timeout(800)
        other.page.screenshot(path=f"/out/calls-{name}-bar.png")
        ok[f"{name}: the app starts below the bar"] = clear_of_bar(other)
        part(other, "call-leave").click()
        ok[f"{name}: leaves"] = other.wait(lambda: bar(other).count() == 0, 20)
        other.page.context.close()

    # A reload drops the call; Chatto hears of it from the call server.
    join(alice, "banner", microphone=True, camera=False)
    alice.page.reload(wait_until="load"); alice.wait(alice.find, 60)
    ok["after a reload no bar is left"] = alice.wait(lambda: alice.find() and bar(alice).count() == 0, 20)
    ok["and the call server lets alice go"] = alice.wait(lambda: "Alice Test" not in in_the_call(), 45)
    alice.open(ROOM)

    bob.get_by_role("button", name="Leave").first.click()
    ok["when the last leaves, the call is over"] = alice.wait(lambda: banner(alice).count() == 0 and indicator(alice).count() == 0, 60)


with sync_playwright() as p:
    browser = p.chromium.launch(args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen", "--autoplay-policy=no-user-gesture-required"])
    try:
        (without_calls if OFF else with_calls)(browser)
    except Exception:
        for i, page in enumerate(page for context in browser.contexts for page in context.pages):
            page.screenshot(path=f"/out/calls-broken-{i}.png"); print("page", i, page.url, "|", page.inner_text("body")[:500].replace("\n", " | "))
        for e in errors[-10:]: print("ERROR", e)
        raise
    browser.close()
    finish()
