"""Calls as someone outside the Docker network reaches them (compose.calls.yaml): public name,
public address. What answers and what doesn't, then two browsers that hear and see each other
three ways: straight over UDP 7882, over TCP 7881 only, and through TURN (3478) only.
tests/run_calls_public.sh runs it. Needs BASE_DOMAIN, CALLS_PUBLIC_IP and the call server's
key and secret (never shown). It runs on this server, in the host's own network, so that
packets pass Docker's address translation as an outside caller's do. The browser could
there also reach the containers' private addresses, so in the two direct ways those offered
by the server are taken out, as no outside caller could reach them. A firewall in front of
the server is not tested: for that, call from another network."""
import base64, hashlib, hmac, json, os, socket, struct, sys, time, urllib.error, urllib.request
from playwright.sync_api import sync_playwright

D, IP = os.environ["BASE_DOMAIN"], os.environ["CALLS_PUBLIC_IP"]
HOST, ROOM = f"calls.{D}", "konbi-public-check"
ok = {}

def token(identity, grant):
    enc = lambda data: base64.urlsafe_b64encode(data).rstrip(b"=").decode()
    now = int(time.time())
    claims = {"iss": os.environ["CHAT_LIVEKIT_API_KEY"], "sub": identity, "nbf": now - 30, "exp": now + 300, "video": grant}
    head = f'{enc(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())}.{enc(json.dumps(claims).encode())}'
    return f'{head}.{enc(hmac.new(os.environ["CHAT_LIVEKIT_API_SECRET"].encode(), head.encode(), hashlib.sha256).digest())}'

def status(path, data=None, bearer=None):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {bearer}"} if bearer else {})}
    try:
        with urllib.request.urlopen(urllib.request.Request(f"https://{HOST}{path}", data, headers), timeout=20) as r: return r.status
    except urllib.error.HTTPError as e: return e.code

def closed(port):
    with socket.socket() as s:
        s.settimeout(5)
        return s.connect_ex((IP, port)) != 0

def turn_without_password():
    """The TURN error code for an allocation with no credentials."""
    request = struct.pack("!HHI", 0x0003, 8, 0x2112A442) + os.urandom(12) + struct.pack("!HHBxxx", 0x0019, 4, 17)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(5); s.sendto(request, (IP, 3478)); answer = s.recv(2048)
    at = 20
    while at + 4 <= len(answer):
        kind, size = struct.unpack("!HH", answer[at:at + 4])
        if kind == 0x0009: return answer[at + 6] * 100 + answer[at + 7]
        at += 4 + (size + 3) // 4 * 4
    return None

ok["the name leads to the public address"] = IP in {a[4][0] for a in socket.getaddrinfo(HOST, 443, socket.AF_INET)}
ok["signalling answers, and wants a token"] = status("/rtc/validate") == 401
admin = token("check", {"roomList": True})
ok["the server's API is not found from outside, even with the key"] = status("/twirp/livekit.RoomService/ListRooms", b"{}", admin) == 404
ok["nothing else is there"] = status("/") == 404 and status("/metrics") == 404
ok["port 7880 is closed"] = closed(7880)
ok["TCP 7881 is open"] = not closed(7881)
ok["TURN refuses without a password"] = turn_without_password() == 401

def turn_permissions(user, password, peers):
    """With a participant's password: {address: True if TURN lets them send there, else the error}."""
    def message(kind, attributes, key=None):
        body = b"".join(struct.pack("!HH", k, len(v)) + v + b"\0" * (-len(v) % 4) for k, v in attributes)
        head = lambda size: struct.pack("!HHI", kind, size, 0x2112A442) + txid
        txid = os.urandom(12)
        if key: body += struct.pack("!HH", 0x0008, 20) + hmac.new(key, head(len(body) + 24) + body, hashlib.sha1).digest()
        return head(len(body)) + body
    def ask(s, data):
        s.sendto(data, (IP, 3478)); answer = s.recv(2048); found, at = {}, 20
        while at + 4 <= len(answer):
            k, size = struct.unpack("!HH", answer[at:at + 4]); found[k] = answer[at + 4:at + 4 + size]; at += 4 + (size + 3) // 4 * 4
        error = found[0x0009][2] * 100 + found[0x0009][3] if 0x0009 in found else None
        return error, found
    out = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(5)
        udp = (0x0019, struct.pack("!Bxxx", 17))
        _, first = ask(s, message(0x0003, [udp]))
        known = [(0x0006, user.encode()), (0x0014, first[0x0014]), (0x0015, first[0x0015])]
        key = hashlib.md5(f"{user}:{first[0x0014].decode()}:{password}".encode()).digest()
        error, _ = ask(s, message(0x0003, [udp, *known], key))
        if error: return {"allocation": error}
        for peer in peers:
            address = struct.pack("!I", struct.unpack("!I", socket.inet_aton(peer))[0] ^ 0x2112A442)
            error, _ = ask(s, message(0x0008, [(0x0012, struct.pack("!xBH", 1, 9 ^ 0x2112) + address), *known], key))
            out[peer] = error or True
    return out

PEERS = """(() => { const Real = window.RTCPeerConnection; window.__pcs = []; window.__ice = [];
  window.RTCPeerConnection = class extends Real {
    constructor(c, ...r) { super(c, ...r); window.__pcs.push(this); this.#keep(c); }
    setConfiguration(c) { this.#keep(c); return super.setConfiguration(c); }
    #keep(c) { for (const s of c?.iceServers ?? []) { window.__ice.push(...[s.urls].flat()); window.__turn = [s.username, s.credential]; } } }; })()"""
JOIN = """async ([url, token, policy, publish]) => {
  const room = new LivekitClient.Room(); window.__room = room;
  room.on('trackSubscribed', (track) => { const e = track.attach(); document.body.appendChild(e); });
  await room.connect(url, token, { rtcConfig: { iceTransportPolicy: policy } });
  if (publish) { await room.localParticipant.setMicrophoneEnabled(true); await room.localParticipant.setCameraEnabled(true); } }"""
# What an outside caller can't reach: any address of the server but the public one.
OUTSIDE = """(ip) => { const R = window.RTCPeerConnection;
  const sdp = (t) => t.split('\\r\\n').filter((l) => !l.startsWith('a=candidate:') || l.split(' ')[4] === ip).join('\\r\\n');
  window.RTCPeerConnection = class extends R {
    addIceCandidate(c, ...r) { return c?.candidate && c.candidate.split(' ')[4] !== ip ? Promise.resolve() : super.addIceCandidate(c, ...r); }
    setRemoteDescription(d, ...r) { return super.setRemoteDescription({ type: d.type, sdp: sdp(d.sdp) }, ...r); } }; }"""
STATS = """async () => { const out = { audio: 0, frames: 0, pairs: [] };
  for (const pc of window.__pcs) { const all = await pc.getStats();
    all.forEach((s) => { if (s.type === 'inbound-rtp') { if (s.kind === 'audio') out.audio += s.totalAudioEnergy || 0; else out.frames += s.framesDecoded || 0; }
      if (s.type === 'transport' && s.selectedCandidatePairId) { const p = all.get(s.selectedCandidatePairId);
        const l = all.get(p.localCandidateId), r = all.get(p.remoteCandidateId);
        out.pairs.push({ protocol: r.protocol, local: l.candidateType, relay: l.relayProtocol ?? null, address: r.address, port: r.port }); } }); }
  return out; }"""

def person(browser, name, policy, publish):
    context = browser.new_context(permissions=["microphone", "camera"])
    context.add_init_script(PEERS)
    if policy == "all": context.add_init_script(f"({OUTSIDE})({json.dumps(IP)})")
    page = context.new_page(); page.goto(f"https://{HOST}/")
    page.add_script_tag(path="/livekit/livekit-client.umd.js")
    page.evaluate(JOIN, [f"wss://{HOST}", token(name, {"roomJoin": True, "room": ROOM}), policy, publish])
    return page

WAYS = [("over UDP", [], "all", lambda p: p["protocol"] == "udp" and p["local"] != "relay" and p["port"] == 7882),
        ("over TCP only", ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"], "all", lambda p: p["protocol"] == "tcp" and p["port"] == 7881),
        ("through TURN only", [], "relay", lambda p: p["relay"] == "udp" and p["port"] == 7882)]
with sync_playwright() as p:
    for way, flags, policy, expected in WAYS:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", *flags])
        try:
            sender = person(browser, "sender", policy, True)
            listener = person(browser, "listener", policy, False)
            end, got = time.time() + 40, {}
            while time.time() < end:
                got = listener.evaluate(STATS)
                if got["audio"] > 1e-4 and got["frames"] > 20: break
                listener.wait_for_timeout(1000)
            ok[f"{way}: sound and picture arrive"] = got["audio"] > 1e-4 and got["frames"] > 20
            pairs = got["pairs"] + sender.evaluate(STATS)["pairs"]
            # Chrome leaves the address out when it learned it from the packets themselves.
            ok[f"{way}: and went that way"] = bool(pairs) and all(expected(x) and (policy == "relay" or x["address"] in (IP, "", None)) for x in pairs)
            if not ok[f"{way}: and went that way"]: print(way, pairs)
            servers = listener.evaluate("window.__ice")
            ok[f"{way}: clients are given only this server to ask"] = bool(servers) and all(IP in s for s in servers)
            if not ok[f"{way}: clients are given only this server to ask"]: print(way, servers)
            if policy == "relay":                         # what a participant's TURN password opens
                own, closed_to = os.environ["CALLS_ADDRESS"], os.environ["PRIVATE_PEERS"].split()
                got = turn_permissions(*listener.evaluate("window.__turn"), [own, *closed_to])
                ok["TURN reaches the media server"] = got.get(own) is True
                ok["TURN reaches no other private address (containers, gateway, loopback)"] = all(got.get(x) == 403 for x in closed_to)
                if not (ok["TURN reaches the media server"] and ok["TURN reaches no other private address (containers, gateway, loopback)"]): print(got)
            for page in (sender, listener): page.evaluate("window.__room.disconnect()")
        except Exception as e:
            ok[f"{way}: connects"] = False; print(way, str(e)[:400])
        browser.close()

for k, v in ok.items(): print("PASS" if v else "FAIL", k)
print("ok:", all(ok.values()))
sys.exit(not all(ok.values()))
