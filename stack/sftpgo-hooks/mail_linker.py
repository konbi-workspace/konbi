"""Adds new emails to projects by fixed rules, without AI (bulwark-projects SPEC P3, wiki
decision 56). In the inbox and sent mail of each person who has a project, an email joins one
of their active projects when, in this order:
  1. it answers an email already in the project;
  2. the project's reference is in its subject or text;
  3. its sender (for sent mail, a recipient) is one of the project's contacts, and the email
     isn't bulk mail.
The first rule that matches decides, and only when it points to a single project. Only labels:
"$label:p-<slug>" with "$konbi-autolinked"; every email looked at gets "$konbi-linked", so one
taken out of a project is never put back. Each person can turn it off. Nothing about the
emails is logged."""
import email, email.policy, email.utils, os, re, time
import mail_access, projects as pr

EVERY = int(os.environ.get("LINK_SECONDS", "60"))
PER_ROUND = 30                                    # per person and folder
INDEXED = 300                                     # emails per project and folder searched for replies
DONE, AUTO = "$konbi-linked", "$konbi-autolinked"
SWITCH = mail_access.Switch("mail-link.json")

# ── Rules (tested in tests/test_projects.py) ─────────────────────────
def has_ref(content, ref):
    """Is the project's reference in the text, as a word? A short or bare number such as
    "2026" is too common to count."""
    ref = (ref or "").strip()
    if len(ref) < 4 or not any(c.isdigit() for c in ref) or re.fullmatch(r"\d{1,4}", ref): return False
    return re.search(rf"(?<![\w-]){re.escape(ref)}(?![\w-])", content, re.I) is not None

def pick(mail, projects, thread):
    """The one project an email belongs to, or None. `thread`: tags of the emails it answers."""
    rules = (
        lambda p: f"p-{p['slug']}" in thread,
        lambda p: has_ref(mail["content"], p["ref"]),
        lambda p: not mail["bulk"] and bool(mail["people"] & {c["email"] for c in p["contacts"]}))
    for rule in rules:
        hits = [p for p in projects if rule(p)]
        if hits: return hits[0] if len(hits) == 1 else None
    return None

def ids(header):
    """The message ids in a Message-ID, In-Reply-To or References header."""
    return re.findall(r"<([^<>\s]+)>", str(header or ""))

def parse(raw, sent):
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    fields = ("to", "cc") if sent else ("from",)
    people = {a.lower() for _, a in email.utils.getaddresses([str(v) for f in fields for v in msg.get_all(f, [])]) if a}
    date = email.utils.parsedate_tz(str(msg["date"] or ""))
    return {"id": next(iter(ids(msg["message-id"])), None), "refs": ids(msg["in-reply-to"]) + ids(msg["references"]),
            "content": f"{msg['subject'] or ''}\n{mail_access.text(msg, 20000)}", "people": people,
            "bulk": bool(msg["list-unsubscribe"]), "time": email.utils.mktime_tz(date) if date else 0}

# ── IMAP ────────────────────────────────────────────────────────────
def quoted(folder):
    return '"' + folder.replace("\\", "\\\\").replace('"', '\\"') + '"'

def folders(m):
    """My own folders that can hold project mail: [(name, is the sent folder)]."""
    out = []
    for line in m.list()[1] or []:
        found = re.match(r'\((?P<flags>[^)]*)\) "." "?(?P<name>.*?)"?$', line.decode(errors="replace"))
        if not found: continue
        flags, name = found["flags"].lower(), found["name"]
        if any(f in flags for f in ("\\noselect", "\\junk", "\\trash", "\\drafts")) or name.startswith("Shared Folders/"): continue
        out.append((name, "\\sent" in flags))
    return out

def search(m, query):
    typ, data = m.uid("SEARCH", None, query)
    return data[0].split() if typ == "OK" and data and data[0] else []

def tagged_ids(m, all_folders, tags):
    """{message id: tags} of the emails already in my projects."""
    out = {}
    for name, _ in all_folders:
        if m.select(quoted(name), readonly=True)[0] != "OK": continue
        for tag in tags:
            found = search(m, f"(KEYWORD $label:{tag})")[-INDEXED:]
            if not found: continue
            for item in m.uid("FETCH", b",".join(found), "(BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])")[1]:
                if isinstance(item, tuple):
                    for i in ids(item[1].decode(errors="replace")): out.setdefault(i, set()).add(tag)
    return out

def link_user(uid, mine):
    """Looks at uid's new emails; returns how many joined a project."""
    m = mail_access.connect(uid)
    try:
        all_folders = folders(m)
        since = SWITCH.since(uid).strftime("%d-%b-%Y")
        tags = [f"p-{p['slug']}" for p in mine]
        new = []                                  # (folder, uid, mail or None when already in a project)
        for name, sent in all_folders:
            if not (sent or name.upper() == "INBOX") or m.select(quoted(name))[0] != "OK": continue
            for u in search(m, f"(SINCE {since} UNKEYWORD {DONE} UNDELETED)")[-PER_ROUND:]:
                got = m.uid("FETCH", u, "(FLAGS BODY.PEEK[])")[1]
                item = next((x for x in got if isinstance(x, tuple)), None)
                if not item: continue
                flags = b" ".join(x[0] if isinstance(x, tuple) else x for x in got)
                new.append((name, u, None if b"$label:p-" in flags else parse(item[1][:200_000], sent)))
        if not new: return 0
        index = tagged_ids(m, all_folders, tags) if any(mail and mail["refs"] for _, _, mail in new) else {}
        linked, store = 0, {}
        for name, u, mail in sorted(new, key=lambda n: n[2]["time"] if n[2] else 0):   # oldest first: replies follow
            project = pick(mail, mine, set().union(*(index.get(i, set()) for i in mail["refs"]))) if mail else None
            flags = [DONE]
            if project:
                tag = f"p-{project['slug']}"; flags += [f"$label:{tag}", AUTO]; linked += 1
                if mail["id"]: index.setdefault(mail["id"], set()).add(tag)
            store.setdefault(name, []).append((u, flags))
        for name, changes in store.items():
            m.select(quoted(name))
            for u, flags in changes: m.uid("STORE", u, "+FLAGS.SILENT", f"({' '.join(flags)})")
        return linked
    finally:
        mail_access.close(m)

def loop():
    time.sleep(25)
    while True:
        try:
            active = [p for p in pr.all_projects() if p["status"] == "active"]
            for uid in mail_access.mail_users():
                mine = [p for p in active if uid in p["members"]]
                if not mine or not SWITCH.enabled(uid): continue
                try:
                    n = link_user(uid, mine)
                    if n: print(f"mail linker: {n} added to projects for {uid}", flush=True)
                except Exception as e: print(f"mail linker: {uid}: {type(e).__name__}", flush=True)
        except Exception as e: print("mail linker:", str(e)[:200], flush=True)
        time.sleep(EVERY)
