#!/usr/bin/env python3
"""Hermes' konbi account (groups mail and files) and its data/.env, config.yaml. Idempotent: an
existing password and API key are kept. Run on the server: python3 -I ~/konbi/hermes/setup.py"""
import base64, json, os, secrets, shutil, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
STACK = os.path.join(HERE, "..", "stack")
DATA = os.path.join(HERE, "data")
sys.path.insert(0, os.path.join(STACK, "scripts"))
seed = __import__("seed-lldap")

def sieve(owner):
    """Hermes obeys its mail, so only what `owner` sent signed in as themselves stays in its inbox.
    Stalwart refuses an authenticated sender another's envelope address, and adds Authentication-Results
    to everything that comes in without a sign-in; a From line alone proves nothing."""
    return f'''require ["envelope", "fileinto", "mailbox"];
if not allof (envelope :is "from" "{owner}", address :is "from" "{owner}",
              not exists "Authentication-Results") {{
    fileinto :create "Junk Mail";
    stop;
}}
'''

def install_sieve(password, me, owner):
    ip = subprocess.check_output(["docker", "inspect", "-f", '{{(index .NetworkSettings.Networks "konbi_default").IPAddress}}',
                                  "konbi-stalwart-1"], text=True).strip()
    base = f"http://{ip}:8080"
    auth = "Basic " + base64.b64encode(f"{me}:{password}".encode()).decode()
    def http(path, body=None, kind="application/json"):
        r = urllib.request.Request(base + path, body, {"Authorization": auth, "Content-Type": kind})
        return json.load(urllib.request.urlopen(r, timeout=30))
    account = http("/.well-known/jmap")["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    def call(method, args):
        using = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:sieve"]
        out = http("/jmap/", json.dumps({"using": using, "methodCalls": [[method, {"accountId": account, **args}, "0"]]}).encode())
        name, result, _ = out["methodResponses"][0]
        if name == "error" or result.get("notCreated") or result.get("notUpdated"): sys.exit(f"sieve: {result}")
        return result
    blob = http(f"/jmap/upload/{account}/", sieve(owner).encode(), "application/sieve")["blobId"]
    old = [s["id"] for s in call("SieveScript/get", {})["list"] if s.get("name") == "owner-only"]
    change = {"update": {old[0]: {"blobId": blob}}} if old else {"create": {"s": {"name": "owner-only", "blobId": blob}}}
    change["onSuccessActivateScript"] = old[0] if old else "#s"
    call("SieveScript/set", change)

def main():
    env = seed.read_env()
    mail, admin = env["MAIL_DOMAIN"], env["ADMIN_USER"]
    os.makedirs(DATA, mode=0o700, exist_ok=True)
    dotenv = os.path.join(DATA, ".env")
    have = dict(l.rstrip("\n").split("=", 1) for l in open(dotenv) if "=" in l and l[0] != "#") if os.path.exists(dotenv) else {}
    password = have.get("EMAIL_PASSWORD") or secrets.token_urlsafe(30)

    token = seed.http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    def gql(query, **v):
        r = seed.http("/api/graphql", {"query": query, "variables": v}, token)
        if r.get("errors"): raise RuntimeError(json.dumps(r["errors"]))
        return r["data"]
    if "hermes" not in {u["id"] for u in gql("{ users { id } }")["users"]}:
        gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }",
            u={"id": "hermes", "email": f"hermes@{mail}", "displayName": "Hermes"})
    groups = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
    mine = {g["displayName"] for g in gql('{ user(userId: "hermes") { groups { displayName } } }')["user"]["groups"]}
    for name in {"mail", "files"} - mine:
        gql("mutation($g: Int!) { addUserToGroup(userId: \"hermes\", groupId: $g) { ok } }", g=groups[name])
    subprocess.run(["docker", "compose", "exec", "-T", "lldap", "/app/lldap_set_password",
                    "--base-url", "http://localhost:17170", "--admin-username", "admin",
                    "--admin-password", env["LLDAP_ADMIN_PASSWORD"], "--username", "hermes",
                    "--password", password], check=True, cwd=STACK, stdout=subprocess.DEVNULL)

    host = f"mail.{env['BASE_DOMAIN']}"
    have.update({
        "EMAIL_ADDRESS": f"hermes@{mail}", "EMAIL_PASSWORD": password,
        "EMAIL_IMAP_HOST": host, "EMAIL_IMAP_PORT": "993",
        "EMAIL_SMTP_HOST": host, "EMAIL_SMTP_PORT": "465",
        "EMAIL_ALLOWED_USERS": f"{admin}@{mail}", "EMAIL_HOME_ADDRESS": f"{admin}@{mail}",
    })
    # Stalwart writes no Authentication-Results on mail between its own accounts, which Hermes' own
    # check needs: the Sieve script does that job, and must be in place before this is set.
    install_sieve(password, f"hermes@{mail}", f"{admin}@{mail}")
    have.pop("EMAIL_AUTHSERV_ID", None)
    have["EMAIL_TRUST_FROM_HEADER"] = "true"
    with open(os.open(dotenv, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.writelines(f"{k}={v}\n" for k, v in have.items())
    if not os.path.exists(os.path.join(DATA, "config.yaml")):
        shutil.copy(os.path.join(HERE, "config.yaml"), DATA)
    print(f"hermes@{mail}: ready; only {admin}@{mail} may write to it")

if __name__ == "__main__":
    main()
