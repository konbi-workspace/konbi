#!/usr/bin/env python3
"""Hermes' soul (data/SOUL.md, replaced) and picture, in the directory (webmail) and in Chat. Run on
the server after setup.py and chat.py: python3 -I ~/konbi/hermes/persona.py"""
import base64, json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
STACK = os.path.join(HERE, "..", "stack")

REMOTE = """
import json, sys, accounts, chatto
q = json.load(sys.stdin)
def call(path, body, token=None):
    status, d = chatto.api(path, body, token)
    if status != 200: sys.exit(f"{path}: {status} {d.get('message')}")
    return d
token = call("/auth/login", {"login": "hermes", "password": q["password"]})["token"]
user = chatto.find_user("hermes")
call("/api/connect/chatto.api.v1.UserService/UploadAvatar",
     {"userId": user["id"], "image": {"image": q["png"], "filename": "hermes.png", "contentType": "image/png"}}, token)
"""

def picture(name):
    return base64.b64encode(open(os.path.join(HERE, name), "rb").read()).decode()

def main():
    shutil.copy(os.path.join(HERE, "SOUL.md"), os.path.join(HERE, "data", "SOUL.md"))
    sys.path.insert(0, os.path.join(STACK, "scripts"))
    seed = __import__("seed-lldap")
    env = seed.read_env()
    token = seed.http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    r = seed.http("/api/graphql", {"query": "mutation($u: UpdateUserInput!) { updateUser(user: $u) { ok } }",
                  "variables": {"u": {"id": "hermes", "insertAttributes": [{"name": "avatar", "value": [picture("avatar.jpg")]}]}}}, token)
    if r.get("errors"): sys.exit(json.dumps(r["errors"]))
    have = dict(l.rstrip("\n").split("=", 1) for l in open(os.path.join(HERE, "data", ".env")) if "=" in l and l[0] != "#")
    subprocess.run(["docker", "compose", "exec", "-T", "-w", "/app", "chat-service", "python", "-c", REMOTE], cwd=STACK,
                   input=json.dumps({"password": have["CHATTO_PASSWORD"], "png": picture("avatar.png")}), text=True, check=True)
    print("Hermes: soul and picture in place")

if __name__ == "__main__":
    main()
