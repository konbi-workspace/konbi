#!/usr/bin/env python3
"""Hermes' account in Chat (Chatto), a direct message with the owner, and the settings of the
chatto-platform plugin. Run it again after connect.py:
once Hermes is in a group, chat-service manages the account and its password is the one to use.
Idempotent. Run on the server, the relay up: python3 -I ~/konbi/hermes/chat.py"""
import json, os, secrets, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
STACK = os.path.join(HERE, "..", "stack")
DOTENV = os.path.join(HERE, "data", ".env")

# Runs inside chat-service, which holds Chatto's operator socket.
REMOTE = """
import json, sys, accounts, chatto
q = json.load(sys.stdin)
def call(path, body, token=None):
    status, d = chatto.api(path, body, token)
    if status != 200: sys.exit(f"{path}: {status} {d.get('message')}")
    return d
owner = accounts.record(q["owner"]) or sys.exit("the owner has no Chat account yet")
# In a group of people (connect.py makes one), Hermes has Chat as they do: chat-service then owns the
# account and its password, and setting another here would be undone, then break the sign-in.
kept = accounts.record("hermes")
if kept: q["password"] = kept["password"]
user = chatto.find_user("hermes")
if not user:
    user = chatto.operator("CreateUser", {"login": "hermes", "displayName": "Hermes", "password": q["password"]})["member"]["user"]
if not kept: chatto.operator("SetUserPassword", {"userId": user["id"], "password": q["password"]})
token = call("/auth/login", {"login": "hermes", "password": q["password"]})["token"]
room = call("/api/connect/chatto.api.v1.RoomService/StartDM", {"participantIds": [owner["id"]]}, token)["room"]
print(json.dumps({"owner": owner["id"], "room": room["id"], "password": q["password"]}))
"""

def main():
    sys.path.insert(0, os.path.join(STACK, "scripts"))
    owner = __import__("seed-lldap").read_env()["ADMIN_USER"]
    have = dict(l.rstrip("\n").split("=", 1) for l in open(DOTENV) if "=" in l and l[0] != "#")
    password = have.get("CHATTO_PASSWORD") or secrets.token_urlsafe(30)
    out = subprocess.run(["docker", "compose", "exec", "-T", "-w", "/app", "chat-service", "python", "-c", REMOTE], cwd=STACK,
                         input=json.dumps({"owner": owner, "password": password}), text=True, check=True,
                         stdout=subprocess.PIPE).stdout
    ids = json.loads(out.strip().splitlines()[-1])
    have.update({"CHATTO_URL": "http://chatto-gate:4000", "CHATTO_LOGIN": "hermes", "CHATTO_PASSWORD": ids["password"],
                 "CHATTO_ALLOWED_USERS": ids["owner"],          # an account ID: names can be changed
                 "CHATTO_CHANNELS": ids["room"], "CHATTO_HOME_CHANNEL": ids["room"]})
    with open(DOTENV, "w") as f:
        f.writelines(f"{k}={v}\n" for k, v in have.items())
    print(f"Chat: hermes ready, obeys {owner} only, in their direct message")

if __name__ == "__main__":
    main()
