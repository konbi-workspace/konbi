"""Puts an AI label on each new email in every mailbox (wiki decision 52).
Signs in to Stalwart over IMAP as "<user>%sorter" (the mail-sorter account may act for
users: Stalwart permission "impersonate"), looks at INBOX messages that arrived since
sorting started for that person and have no "$konbi-sorted" keyword yet, and adds
"$label:<category>" plus "$konbi-sorted". People who turned sorting off are skipped.
Nothing about the emails is logged."""
import datetime as dt, email, email.policy, imaplib, json, os, ssl, threading, time
from ldap3 import Connection, Server, SUBTREE
import hooks, ai_sort

HOST = os.environ.get("SORTER_IMAP_HOST", "stalwart")
USER = os.environ.get("MAIL_SORTER_USER", "sorter")
PASSWORD = os.environ.get("MAIL_SORTER_PASSWORD", "")
EVERY = int(os.environ.get("SORT_SECONDS", "60"))
PER_ROUND = 20                                    # per person per round: the CPU is shared
STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "mail-sort.json")
SKIP = {"tasks-mail", "mail-sorter"}
DONE = "$konbi-sorted"
_lock = threading.Lock()

def _load():
    try: return json.load(open(STATE))
    except (OSError, ValueError): return {}

def _save(d):
    tmp = STATE + ".tmp"; json.dump(d, open(tmp, "w")); os.replace(tmp, STATE)

def enabled(uid):
    return not _load().get(uid, {}).get("off")

def set_enabled(uid, on):
    with _lock:
        d = _load(); e = d.setdefault(uid, {})
        e["off"] = not on
        if on: e["since"] = dt.date.today().isoformat()     # only mail from now on
        _save(d)

def _since(uid):
    with _lock:
        d = _load(); e = d.setdefault(uid, {})
        if "since" not in e: e["since"] = (dt.date.today() - dt.timedelta(days=1)).isoformat(); _save(d)
        return dt.date.fromisoformat(e["since"])

def mail_users():
    c = Connection(Server(hooks.LDAP_URL), hooks.BIND_DN, hooks.BIND_PW, auto_bind=True)
    c.search(hooks.BASE_DN, f"(&(objectClass=person)(memberOf=cn=mail,ou=groups,{hooks.BASE_DN}))", SUBTREE, attributes=["uid"])
    return sorted({str(e.uid) for e in c.entries} - SKIP)

def _text(msg):
    part = msg.get_body(preferencelist=("plain", "html"))
    if not part: return ""
    try: body = part.get_content()
    except Exception: return ""
    if part.get_content_type() == "text/html":
        import re; body = re.sub(r"<[^>]+>", " ", body)
    return body[:4000]

def sort_user(uid):
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # internal network
    m = imaplib.IMAP4_SSL(HOST, 993, ssl_context=ctx)
    n = 0
    try:
        m.login(f"{uid}%{USER}", PASSWORD)
        m.select("INBOX")
        since = _since(uid).strftime("%d-%b-%Y")
        typ, data = m.uid("SEARCH", None, f"(SINCE {since} UNKEYWORD {DONE} UNDELETED)")
        for u in (data[0].split() if typ == "OK" and data and data[0] else [])[-PER_ROUND:]:
            typ, got = m.uid("FETCH", u, "(BODY.PEEK[])")
            raw = next((x[1] for x in got if isinstance(x, tuple)), None)
            if not raw: continue
            msg = email.message_from_bytes(raw[:200_000], policy=email.policy.default)
            cat = ai_sort.classify({"subject": str(msg["subject"] or ""), "from": str(msg["from"] or ""),
                                    "text": _text(msg), "list_unsubscribe": bool(msg["list-unsubscribe"])})
            flags = f"({DONE} $label:{cat})" if cat else f"({DONE})"
            m.uid("STORE", u, "+FLAGS.SILENT", flags); n += 1
    finally:
        try: m.logout()
        except Exception: pass
    return n

def loop():
    time.sleep(20)
    while True:
        try:
            for uid in mail_users():
                if not enabled(uid): continue
                try:
                    n = sort_user(uid)
                    if n: print(f"mail sorter: {n} sorted for {uid}", flush=True)
                except Exception as e: print(f"mail sorter: {uid}: {type(e).__name__}", flush=True)
        except Exception as e: print("mail sorter:", e, flush=True)
        time.sleep(EVERY)
