"""Chat's signal to one person's devices (chat-service/signals.py asks for it).

It lives here because this service may already open a person's mail account
(backup-reader): no other one gets that right for Chat. The signal goes through the push
relay the webmail uses for mail, and carries nothing."""
import base64, json, urllib.error, urllib.parse, urllib.request

RELAY = "https://notifications.relay.bulwarkmail.org"

def devices(stalwart, login, password):
    auth = "Basic " + base64.b64encode(f"{login}:{password}".encode()).decode()
    body = {"using": ["urn:ietf:params:jmap:core"], "methodCalls": [["PushSubscription/get", {"ids": None}, "0"]]}
    request = urllib.request.Request(stalwart + "/jmap/", json.dumps(body).encode(),
                                     {"Authorization": auth, "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=20) as r:
        return [s["deviceClientId"] for s in json.load(r)["methodResponses"][0][1]["list"]]

def send(device):
    signal = json.dumps({"@type": "StateChange", "changed": {"chat": {"ChatMessage": "1"}}}).encode()
    request = urllib.request.Request(f"{RELAY}/api/push/jmap/{urllib.parse.quote(device, safe='')}", signal,
                                     {"Content-Type": "application/json", "User-Agent": "konbi"})
    try:
        with urllib.request.urlopen(request, timeout=10) as r: return r.status == 200
    except (urllib.error.URLError, TimeoutError): return False

def signal(stalwart, mail, reader, password):
    """(devices subscribed, signals the relay took) for this mail address."""
    found = devices(stalwart, f"{mail}%{reader}", password)
    return len(found), sum(send(d) for d in found[:8])
