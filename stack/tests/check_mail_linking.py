"""Live check of the mail linker on the dev stack (SPEC P3): alice's new emails join her
project by reference, contact and reply (sent mail too); other mail doesn't; one taken out
stays out; turning it off stops it. Sends test mail to alice and bob; removes the project.
  docker compose exec -T -e P="$TEST_USER_PASSWORD" sftpgo-hooks python3 - < tests/check_mail_linking.py"""
import imaplib, json, os, smtplib, ssl, sys, time, urllib.request
from email.message import EmailMessage
from email.utils import make_msgid
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, hooks, mail_access, mail_linker as ml, projects as pr, vikunja_connect as vc

STAMP = int(time.time()); REF = f"CHK-{STAMP}"; NAME = f"Check linking {STAMP}"
KEY = ct.issue_for("projects")("alice", hooks.lookup("alice"))
ok = {}

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r: return json.load(r)

def send(user, to, subject, **headers):
    m = EmailMessage(); m["From"] = f"{user}@konbi.test"; m["To"] = to; m["Subject"] = f"{subject} [{STAMP}]"
    m["Message-ID"] = headers.pop("mid", None) or make_msgid(domain="konbi.test")
    for k, v in headers.items(): m[k.replace("_", "-")] = v
    m.set_content("test")
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with smtplib.SMTP_SSL("stalwart", 465, context=ctx, timeout=30) as s:
        s.login(user, os.environ["P"]); s.send_message(m)
    return m

def flags(subject, folder="INBOX"):
    """Flags of alice's message with this subject, or None."""
    m = mail_access.connect("alice")
    try:
        m.select(ml.quoted(folder))
        found = ml.search(m, f'(SUBJECT "{subject} [{STAMP}]")')
        if not found: return None
        return m.uid("FETCH", found[-1], "(FLAGS)")[1][0].decode()
    finally: mail_access.close(m)

def looked_at(subject, folder="INBOX", seconds=150):
    for _ in range(seconds // 3):
        f = flags(subject, folder)
        if f and ml.DONE in f: return f
        time.sleep(3)
    return ""

was_on = ml.SWITCH.enabled("alice")
p = None
try:
    api("PUT", "/linking", {"on": True})
    p = api("POST", "/projects", {"name": NAME, "ref": REF, "members": []})
    tag = f"$label:{p['tag']}"
    api("PUT", f"/projects/{p['slug']}/contacts", {"contacts": [{"email": "bob@konbi.test", "name": "Bob"}]})
    send("alice", "alice@konbi.test", f"Quote {REF}", mid=f"<ref-{STAMP}@konbi.test>")
    f = looked_at(f"Quote {REF}"); ok["by reference"] = tag in f and ml.AUTO in f
    send("bob", "alice@konbi.test", "From a contact"); ok["by contact"] = tag in looked_at("From a contact")
    send("bob", "alice@konbi.test", "Contact newsletter", List_Unsubscribe="<mailto:no@konbi.test>")
    f = looked_at("Contact newsletter"); ok["bulk mail left out"] = bool(f) and tag not in f
    send("alice", "alice@konbi.test", "A reply", In_Reply_To=f"<ref-{STAMP}@konbi.test>"); ok["by reply"] = tag in looked_at("A reply")
    send("alice", "alice@konbi.test", "Unrelated"); f = looked_at("Unrelated"); ok["unrelated left out"] = bool(f) and tag not in f
    # sent mail: appended as the mail app does it
    m = mail_access.connect("alice")
    sent = next(n for n, is_sent in ml.folders(m) if is_sent)
    out = EmailMessage(); out["From"] = "alice@konbi.test"; out["To"] = "bob@konbi.test"; out["Subject"] = f"To a contact [{STAMP}]"; out.set_content("x")
    m.append(ml.quoted(sent), "(\\Seen)", imaplib.Time2Internaldate(time.time()), out.as_bytes()); mail_access.close(m)
    ok["sent to a contact"] = tag in looked_at("To a contact", sent)
    # taken out: stays out
    m = mail_access.connect("alice"); m.select("INBOX")
    u = ml.search(m, f'(SUBJECT "From a contact [{STAMP}]")')[-1]
    m.uid("STORE", u, "-FLAGS.SILENT", f"({tag} {ml.AUTO})"); mail_access.close(m)
    time.sleep(ml.EVERY + 15); ok["stays out"] = tag not in flags("From a contact")
    api("PUT", "/linking", {"on": False}); ok["switch off"] = api("GET", "/linking") == {"on": False}
    send("bob", "alice@konbi.test", "While off"); time.sleep(ml.EVERY + 15)
    f = flags("While off"); ok["nothing while off"] = f is not None and tag not in f and ml.DONE not in f
finally:
    api("PUT", "/linking", {"on": was_on})
    if p:
        g = next((x for x in pr.all_projects() if x["slug"] == p["slug"]), None)
        if g:
            if g.get("tasks"): vc.vk("DELETE", f"/projects/{g['tasks']}", token=vc.service_jwt(vc.load()))
            pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=g["id"])
            time.sleep(70)
            connect.sftpgo("DELETE", "/api/v2/folders/" + __import__("urllib.parse").parse.quote(f"group-{NAME}"))
print(ok); print("mail linking ok:", bool(ok) and all(ok.values()))
sys.exit(0 if ok and all(ok.values()) else 1)
