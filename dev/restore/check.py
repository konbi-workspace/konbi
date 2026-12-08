import html
import base64, hashlib, json, os, ssl, sys, urllib.request, urllib.error
env = {}
for line in open("/stack/.env"):
    line = line.split("#")[0].strip()
    if "=" in line: k, v = line.split("=", 1); env[k.strip()] = v.strip()
D = env["BASE_DOMAIN"]; USER = env["ADMIN_USER"]; PW = open("/out/testpw").read().strip()          # set in the restored copy only
ctx = ssl.create_default_context(cafile="/ca/root.crt")
def call(url, method="GET", data=None, headers=None, user=None, pw=None, raw=False, tls=True):
    h = dict(headers or {})
    if user: h["Authorization"] = "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode()
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30, context=ctx if url.startswith("https") else None) as r: b = r.read(); return r.status, (b if raw else b.decode("utf-8", "replace"))
    except urllib.error.HTTPError as e: return e.code, e.read().decode("utf-8", "replace")
    except Exception as e: return 0, f"{type(e).__name__}: {e}"
ok = True
def say(name, good, detail=""):
    global ok; ok &= bool(good); print(("ok   " if good else "FAIL ") + name + (f"  [{detail}]" if detail else ""), flush=True)

# --- LLDAP: people and groups
s, b = call("http://lldap:17170/auth/simple/login", "POST", json.dumps({"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]}).encode(), {"Content-Type": "application/json"})
tok = json.loads(b)["token"] if s == 200 else None
say("lldap: admin sign-in", tok)
if tok:
    s, b = call("http://lldap:17170/api/graphql", "POST", json.dumps({"query": "{ users { id email groups { displayName } } groups { displayName users { id } } }"}).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {tok}"})
    d = json.loads(b)["data"]
    say("lldap: people and groups", len(d["users"]) > 0, f"{len(d['users'])} people, groups: " + ", ".join(f"{g['displayName']}({len(g['users'])})" for g in d["groups"]))
    print("     people:", ", ".join(sorted(u["id"] for u in d["users"])))

# --- Authelia: up, and a first-factor sign-in
s, b = call("http://authelia:9091/api/health"); say("authelia: health", s == 200 and "OK" in b, b[:30])
s, b = call(f"https://auth.{D}/api/firstfactor", "POST", json.dumps({"username": USER, "password": PW, "keepMeLoggedIn": False}).encode(), {"Content-Type": "application/json"})
say(f"authelia: first factor of {USER}", s == 200, f"{s}")

# --- Stalwart: sign-in through the directory, mailbox
s, b = call(f"https://stalwart.{D}/jmap/session", user=USER, pw=PW)
say(f"stalwart: {USER} signs in by the directory", s == 200, f"{s}")
if s == 200:
    sess = json.loads(b); API = sess["apiUrl"]; acc = sess["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    req = {"using": ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"], "methodCalls": [["Mailbox/get", {"accountId": acc, "properties": ["name", "totalEmails"]}, "0"], ["Email/query", {"accountId": acc, "calculateTotal": True, "limit": 1}, "1"]]}
    s, b = call(API, "POST", json.dumps(req).encode(), {"Content-Type": "application/json"}, USER, PW)
    if "methodResponses" not in b: print("     jmap:", s, b[:400])
    r = json.loads(b)["methodResponses"]
    boxes = {m["name"]: m["totalEmails"] for m in r[0][1]["list"]}
    say("stalwart: mailbox", r[1][1]["total"] > 0, f"{r[1][1]['total']} messages: {boxes}")
    q = {"using": req["using"], "methodCalls": [["Email/query", {"accountId": acc, "limit": 1, "sort": [{"property": "receivedAt", "isAscending": False}]}, "0"], ["Email/get", {"accountId": acc, "#ids": {"resultOf": "0", "name": "Email/query", "path": "/ids"}, "properties": ["subject", "receivedAt", "bodyValues", "textBody"], "fetchTextBodyValues": True}, "1"]]}
    s, b = call(API, "POST", json.dumps(q).encode(), {"Content-Type": "application/json"}, USER, PW)
    em = json.loads(b)["methodResponses"][1][1]["list"]
    if em:
        body = "".join(v["value"] for v in em[0]["bodyValues"].values())
        say("stalwart: newest message read in full", len(body) > 0, f"{em[0]['receivedAt']}, {len(body)} characters")

# --- SFTPGo (WebDAV as the person): the files
s, b = call("http://sftpgo:10080/", "PROPFIND", None, {"Depth": "1"}, USER, PW)
say("webdav: listing of the person's files", s == 207, f"{s}")
import re
hrefs = re.findall(r"<D:href>([^<]+)</D:href>", b) or re.findall(r"<d:href>([^<]+)</d:href>", b, re.I)
print("     top level:", ", ".join(h for h in hrefs[:12]))
# every file of the person: read it all, hash it
def walk(path, out, depth=0):
    s, b = call("http://sftpgo:10080" + urllib.request.quote(path), "PROPFIND", None, {"Depth": "1"}, USER, PW)
    if s != 207: unreadable.append(path)
    for h in re.findall(r"<[dD]:href>([^<]+)</[dD]:href>", b):
        h = html.unescape(urllib.request.unquote(h))
        if h.rstrip("/") == path.rstrip("/"): continue
        if h.endswith("/"): walk(h, out, depth + 1)
        else: out.append(h)
files = []; unreadable = []; walk("/", files)
total = 0; bad = 0; digest = hashlib.sha256()
sums = {}
for f in sorted(files):
    s, data = call("http://sftpgo:10080" + urllib.request.quote(f), raw=True, user=USER, pw=PW)
    if s != 200: bad += 1; continue
    total += len(data); h = hashlib.sha256(data).hexdigest(); sums[f] = h
say("webdav: every file read through SFTPGo", files and not bad, f"{len(files)} files, {total/1e6:.0f} MB, {bad} unreadable, folders not listed: {unreadable}")
json.dump(sums, open("/out/files.sha.json", "w"))

# --- Immich: API, every original against its stored checksum
s, b = call("http://immich-server:2283/api/server/ping"); say("immich: ping", s == 200 and "pong" in b, b[:30])
key = {"x-api-key": env["IMMICH_ADMIN_API_KEY"]}
email = open("/out/immich_admin").read().strip()
s, b = call("http://immich-server:2283/api/auth/login", "POST", json.dumps({"email": email, "password": env["IMMICH_ADMIN_PASSWORD"]}).encode(), {"Content-Type": "application/json"})
say("immich: the administrator signs in (restored database)", s in (200, 201), f"{s}")
if s in (200, 201):
    t = {"Authorization": "Bearer " + json.loads(b)["accessToken"]}
    s, b = call("http://immich-server:2283/api/server/statistics", headers=t); st = json.loads(b) if s == 200 else {}
    say("immich: statistics", s == 200 and st.get("photos", 0) + st.get("videos", 0) > 0, f"{st.get('photos')} photos, {st.get('videos')} videos, {st.get('usage', 0)/1e6:.0f} MB")
rows = json.load(open("/out/assets.json"))
good = bad = missing = 0
for aid, chk, path in rows:
    try: data = open("/immich" + path.replace("/data", "", 1), "rb").read()
    except OSError: missing += 1; continue
    if base64.b64encode(hashlib.sha1(data).digest()).decode() == chk: good += 1
    else: bad += 1
say("immich: originals on disk match the checksums in the database", rows and not bad and not missing, f"{good} of {len(rows)} ({missing} missing, {bad} differ)")
print("RESULT", "all ok" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
