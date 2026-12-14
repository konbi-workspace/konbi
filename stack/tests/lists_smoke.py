"""Lists (lists-service) against a running container: tests/lists_smoke.sh starts one and runs this."""
import base64, hashlib, hmac, json, sys, time, urllib.error, urllib.request

BASE, SECRET = sys.argv[1], b"p" * 40

def call(path, body, headers=None, method="POST"):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def key(name, secret=SECRET):
    body = {"ts": int(time.time()), "pluginId": "lists", "credentialId": "service", "username": name}
    return call("/provision", body, {"X-Provision-Signature": hmac.new(secret, json.dumps(body).encode(), hashlib.sha256).hexdigest()})

def op(k, what, /, **more):
    day, clock = time.strftime("%Y-%m-%d"), "23:45"
    return call("/konbi", {"op": what, "day": day, "time": clock, **more}, {"Authorization": f"Bearer {k}"})

assert key("boss", b"x" * 40)[0] == 401, "a wrong signature"
boss, noa, other = (key(n)[1]["secret"] for n in ("boss", "noa@x.test", "other"))
assert op(boss + "0", "view")[0] == 401, "a wrong key"
for path in ("/api/collections/runs/records", "/_/", "/api/collections/_superusers/auth-with-password"):
    assert call(path, None, method="GET")[0] == 404, path
assert op(noa, "place.add", name="X")[0] == 403
status, made = op(boss, "place.add", name="Halles", starter=True); assert status == 200, made
here = made["id"]
there = op(boss, "place.add", name="Port")[1]["id"]
assert op(boss, "member.set", place=here, email="noa@x.test", role="staff")[0] == 200
view = op(noa, "view")[1]
assert [p["name"] for p in view["places"]] == ["Halles"] and view["me"]["admin"] is False
lists = {l["name"]: l for l in view["places"][0]["lists"]}
assert lists["Fermeture"]["state"] == "late", lists["Fermeture"]
close = lists["Fermeture"]
answers = {i["id"]: (True if i["type"] == "check" else 7) for i in close["items"]}
photo = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8photo").decode()
status, said = op(noa, "submit", list=close["id"], answers=answers, note="Le frigo ferme mal", photo=photo); assert status == 200, said
assert said["issues"] == ["Frigo : 7 °C", "Congélateur : 7 °C"], said
assert op(other, "submit", list=close["id"], answers={})[0] == 403, "not a member"
assert op(noa, "submit", list=lists["Livraison"]["id"], answers={})[0] == 400, "a required text"
run = {l["name"]: l for l in op(noa, "view")[1]["places"][0]["lists"]}["Fermeture"]
assert run["state"] == "alert" and run["run"]["by"] == "noa" and run["run"]["photo"], run
assert op(noa, "photo", run=run["run"]["id"])[1]["data"] == photo
assert op(noa, "follow")[1]["places"] == [] and op(other, "view")[1]["places"] == []
assert op(noa, "list.remove", id=close["id"])[0] == 403
follow = op(boss, "follow")[1]
assert {p["name"] for p in follow["places"]} == {"Halles", "Port"} and len(follow["places"][0]["week"]) == 7
incident = {l["name"]: l for l in op(boss, "view")[1]["places"][0]["lists"]}["Panne ou incident"]
assert op(noa, "submit", list=incident["id"], answers={incident["items"][0]["id"]: "Friteuse en panne"})[0] == 200
opened = op(boss, "follow")[1]["places"][0]["open"]; assert opened[0]["said"] == "Friteuse en panne" and opened[0]["at"], opened
assert op(noa, "close", run=opened[0]["id"])[0] == 403
assert op(boss, "close", run=opened[0]["id"], note="Réparée")[0] == 200
assert op(boss, "close", run=opened[0]["id"])[0] == 409 and op(boss, "follow")[1]["places"][0]["open"] == []
assert op(noa, "sheet.save", sheet={"name": "x"})[0] == 403
assert op(boss, "sheet.save", sheet={"name": "Riz", "allergens": ["lait"], "body": "- riz"})[0] == 200
assert op(noa, "sheets")[1]["sheets"][0]["allergens"] == ["lait"] and op(other, "sheets")[1]["sheets"] == []
rows = op(boss, "export")[1]["rows"]; assert len(rows) == 3 and rows[1][5] == "Frigo : 7 °C ; Congélateur : 7 °C", rows
found = op(boss, "templates")[1]; assert len(found["templates"]) == 10
assert op(boss, "list.save", list={**found["templates"][4], "place": there, "id": ""})[0] == 200
assert op(noa, "team", place=here)[0] == 403
assert op(boss, "team", place=here)[1]["members"] == [{"email": "noa@x.test", "role": "staff"}]
assert op(boss, "place.remove", id=here)[0] == 200
assert [p["name"] for p in op(boss, "view")[1]["places"]] == ["Port"]
assert op(boss, "constructor")[0] == 400
print("lists: all checks passed")
