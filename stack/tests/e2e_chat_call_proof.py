"""Chat milestone M0, proof 5 (bulwark-chatto): an end-to-end encrypted call between a
Bulwark page (alice) and Chatto's own web app (bob), with the stack and compose.chat-proof.yaml running and
the call proof image of Bulwark. Each side must decode the other's sound and video; with a
wrong key, neither may. Media is Chromium's fake microphone and camera.
Needs BASE_DOMAIN, TEST_USER_PASSWORD, and the two Chat passwords kept by chat-service
(CHAT_ALICE_PASSWORD, CHAT_BOB_PASSWORD); run with tests/run_chat_call_proof.sh."""
import json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D

CHAT = f"https://chat.{D}:8443"
ROOM = "general"
ok, errors = {}, []

# Every peer connection of a page, kept so that its statistics can be read.
KEEP_PEERS = """
(() => { const Real = window.RTCPeerConnection; if (!Real) return; window.__peers = [];
  window.RTCPeerConnection = class extends Real { constructor(...a) { super(...a); window.__peers.push(this); } }; })();
"""
# What a page has decoded from the others, per received track.
RECEIVED = """async () => { const out = [];
  for (const pc of window.__peers || []) { if (pc.connectionState === 'closed') continue;
    (await pc.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') out.push({ id: s.ssrc, kind: s.kind,
      packets: s.packetsReceived || 0, frames: s.framesDecoded || 0, energy: s.totalAudioEnergy || 0 }); }); }
  return out; }"""

def rpc(method, body, token=None, path=None):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request("http://chatto:4000" + (path or f"/api/connect/chatto.api.v1.{method}"), json.dumps(body).encode(), headers)
    with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)

def until(page, check, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if check(): return True
        except Exception: pass
        page.wait_for_timeout(500)
    return False

def decoding(page, seconds=6):
    """{'audio': n, 'video': n}: received tracks whose sound or picture advanced meanwhile.
    Also 'packets': whether anything at all arrived in that time."""
    before = {s["id"]: s for s in page.evaluate(RECEIVED)}
    page.wait_for_timeout(seconds * 1000)
    out = {"audio": 0, "video": 0, "packets": 0}
    for s in page.evaluate(RECEIVED):
        was = before.get(s["id"], {"packets": 0, "frames": 0, "energy": 0})
        if s["packets"] > was["packets"]: out["packets"] += 1
        if s["kind"] == "audio" and s["energy"] - was["energy"] > 1e-4: out["audio"] += 1
        if s["kind"] == "video" and s["frames"] - was["frames"] > 5: out["video"] += 1
    return out

def watch(page, who):
    page.on("pageerror", lambda e: errors.append(f"{who}: {str(e)[:300]}"))
    page.on("console", lambda m: m.type == "error" and errors.append(f"{who} console: {m.text[:300]}"))

with sync_playwright() as p:
    browser = p.chromium.launch(args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen", "--autoplay-policy=no-user-gesture-required"])

    # bob: Chatto's own web app
    bob_context = browser.new_context(viewport={"width": 1400, "height": 900})
    bob_context.add_init_script(KEEP_PEERS)
    bob = bob_context.new_page(); watch(bob, "bob")
    try:
        bob.goto(f"{CHAT}/login", wait_until="networkidle")
        password = bob.locator("input[autocomplete=current-password]")
        if password.count() == 0:
            bob.get_by_role("link", name="Continue with password").click()
        bob.locator("input:visible:not([type=password])").first.fill("bob")
        password.fill(os.environ["CHAT_BOB_PASSWORD"])
        bob.get_by_role("button", name="Sign In", exact=True).click()
        bob.wait_for_url("**/chat/**", timeout=30000)
        bob.get_by_role("link", name=f"# {ROOM}").first.click()
        bob.locator("button[aria-label=Call]:visible").first.click()
        bob.get_by_test_id("call-join-button").click()
        ok["bob starts the call in Chatto's app"] = until(bob, lambda: bob.get_by_role("button", name="Leave call").count() > 0
                                                           or bob.get_by_role("button", name="Leave").count() > 0)
        for name in ("Microphone", "Camera"):
            button = bob.get_by_role("button", name=name, exact=True).first
            if button.get_attribute("aria-pressed") != "true": button.click()
            bob.wait_for_timeout(1500)
    except Exception:
        bob.screenshot(path="/out/call-bob-broken.png")
        print("BOB FAILED at", bob.url, "|", bob.inner_text("body")[:800].replace("\n", " | "))
        print("buttons:", [b.get_attribute("aria-label") or b.inner_text()[:30] for b in bob.locator("button:visible").all()][:40])
        for e in errors[-10:]: print("ERROR", e)
        raise

    # alice: the call page in Bulwark, with a token and key from Chatto's API
    token = rpc(None, {"login": "alice", "password": os.environ["CHAT_ALICE_PASSWORD"]}, path="/auth/login")["token"]
    rooms = rpc("RoomDirectoryService/ListRooms", {}, token)
    def find(node):
        if isinstance(node, dict):
            if node.get("name") == ROOM and node.get("id"): return node["id"]
            node = list(node.values())
        if isinstance(node, list):
            return next((found for found in map(find, node) if found), None)
    room = find(rooms)
    rpc("VoiceCallService/JoinCall", {"roomId": room}, token)
    call = rpc("VoiceCallService/CreateCallToken", {"roomId": room}, token)

    e2e_plugin.USER = "alice"
    alice_context = browser.new_context(viewport={"width": 1200, "height": 900})
    alice_context.add_init_script(KEEP_PEERS)
    alice = alice_context.new_page(); watch(alice, "alice")
    sign_in(alice); alice.wait_for_timeout(1500)
    answer = alice.goto(f"https://mail.{D}/en/call-proof", wait_until="load")
    ok["Bulwark serves the call page"] = answer.status == 200
    policy = answer.all_headers().get("permissions-policy", "")
    ok["camera and microphone allowed for the mail pages"] = "camera=(self)" in policy and "microphone=(self)" in policy
    status = alice.get_by_test_id("call-status")
    def join(key):
        alice.get_by_test_id("call-token").fill(call["token"]); alice.get_by_test_id("call-key").fill(key)
        alice.get_by_test_id("call-join").click()
        return until(alice, lambda: status.inner_text() == "joined")
    ok["alice joins from Bulwark"] = join(call["e2eeKey"])
    if ok["alice joins from Bulwark"]:
        for what in ("microphone", "camera"):
            alice.get_by_test_id(f"call-{what}").click()
            ok[f"alice publishes: {what}"] = until(alice, lambda: f"{what}: done" in alice.get_by_test_id("call-log").inner_text(), 15)
        alice.wait_for_timeout(4000)
        heard = decoding(alice); print("alice decodes", heard)
        ok["alice hears Chatto's app"] = heard["audio"] >= 1
        ok["alice sees Chatto's camera"] = heard["video"] >= 1
        heard = decoding(bob); print("bob decodes", heard)
        ok["Chatto's app hears Bulwark"] = heard["audio"] >= 1
        ok["Chatto's app sees Bulwark's camera"] = heard["video"] >= 1
        people = alice.get_by_test_id("call-people").inner_text(); print("people:", people.replace("\n", " | "))
        ok["both are marked encrypted"] = people.count(": encrypted") == 2

        alice.get_by_test_id("call-screen").click()
        ok["alice shares a screen"] = until(alice, lambda: "screen: done" in alice.get_by_test_id("call-log").inner_text(), 20)
        alice.wait_for_timeout(4000)
        heard = decoding(bob); print("bob decodes with screen", heard)
        ok["Chatto's app receives camera and screen"] = heard["video"] >= 2
        alice.screenshot(path="/out/call-alice.png"); bob.screenshot(path="/out/call-bob.png")

        # With a wrong key, media still arrives but nothing can be decoded: encryption is on.
        alice.get_by_test_id("call-leave").click(); alice.wait_for_timeout(3000)
        ok["alice joins with a wrong key"] = join("not-the-call-key")
        for what in ("microphone", "camera"):
            alice.get_by_test_id(f"call-{what}").click(); alice.wait_for_timeout(1500)
        alice.wait_for_timeout(4000)
        heard = decoding(alice); print("alice decodes with a wrong key", heard)
        ok["wrong key: media arrives"] = heard["packets"] >= 1
        ok["wrong key: alice decodes nothing"] = heard["audio"] == 0 and heard["video"] == 0
        heard = decoding(bob); print("bob decodes wrong-key media", heard)
        ok["wrong key: Chatto's app decodes nothing"] = heard["audio"] == 0 and heard["video"] == 0
        alice.get_by_test_id("call-leave").click()
    else:
        alice.screenshot(path="/out/call-alice-broken.png"); print("alice:", alice.inner_text("body")[:600].replace("\n", " | "))
    rpc("VoiceCallService/LeaveCall", {"roomId": room}, token)
    browser.close()

for e in errors[:15]: print("ERROR", e)
for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", bool(ok) and all(ok.values()))
sys.exit(not (ok and all(ok.values())))
