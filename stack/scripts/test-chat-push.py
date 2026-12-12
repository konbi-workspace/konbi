#!/usr/bin/env python3
"""Sends the Chat signal to someone's notification subscriptions, through the push relay the
webmail already uses for mail. By hand, to check a device: chat-service asks for it by itself (chat-service/signals.py).
It carries no content.
Usage, on the server, in the stack's folder: scripts/test-chat-push.py <mail address> [times]"""
import json, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

RELAY = "https://notifications.relay.bulwarkmail.org"
if len(sys.argv) < 2: sys.exit(__doc__)
person, times = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1
env = dict(line.split("=", 1) for line in open(".env").read().splitlines() if "=" in line and not line.startswith("#"))
value = lambda name: env[name].split("#")[0].strip()
# The webmail's sign-in account opens the person's subscriptions, inside the stack.
login = f"{person}%webmail@{value('MAIL_DOMAIN')}:{value('WEBMAIL_SIGN_IN_PASSWORD')}"
ask = """import base64, json, sys, urllib.request
auth = "Basic " + base64.b64encode(sys.stdin.read().encode()).decode()
body = {"using": ["urn:ietf:params:jmap:core"], "methodCalls": [["PushSubscription/get", {"ids": None}, "0"]]}
r = urllib.request.Request("http://stalwart:8080/jmap/", json.dumps(body).encode(), {"Authorization": auth, "Content-Type": "application/json"})
print(json.dumps([s["deviceClientId"] for s in json.load(urllib.request.urlopen(r, timeout=20))["methodResponses"][0][1]["list"]]))
"""
found = subprocess.run(["docker", "compose", "exec", "-T", "backup-service", "python", "-c", ask], input=login,
                       capture_output=True, text=True)
if found.returncode: sys.exit("the subscriptions couldn't be read: " + found.stderr.strip().splitlines()[-1])
devices = json.loads(found.stdout)
print(f"{len(devices)} subscription(s)")
signal = json.dumps({"@type": "StateChange", "changed": {"chat": {"ChatMessage": "1"}}}).encode()
for turn in range(times):
    if turn: time.sleep(25)                     # the relay takes one every 20 s once its burst is spent
    for device in devices:
        request = urllib.request.Request(f"{RELAY}/api/push/jmap/{urllib.parse.quote(device, safe='')}", signal,
                                         {"Content-Type": "application/json", "User-Agent": "konbi"})
        try:
            with urllib.request.urlopen(request, timeout=20) as r: said = f"{r.status} {r.read(200).decode()}"
        except urllib.error.HTTPError as e:
            said = f"{e.code} {e.read(200).decode()}"
        print(f"{turn + 1}/{times} device …{device[-4:]}: {said}")
