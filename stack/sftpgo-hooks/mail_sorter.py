"""Puts an AI label on each new email in every mailbox (wiki decision 52).
Signs in to Stalwart over IMAP as "<user>%sorter" (the mail-sorter account may act for
users: Stalwart permission "impersonate"), looks at INBOX messages that arrived since
sorting started for that person and have no "$konbi-sorted" keyword yet, and adds
"$label:<category>" plus "$konbi-sorted". People who turned sorting off are skipped.
Nothing about the emails is logged."""
import email, email.policy, os, time
import ai_sort, mail_access

EVERY = int(os.environ.get("SORT_SECONDS", "60"))
PER_ROUND = 20                                    # per person per round: the CPU is shared
DONE = "$konbi-sorted"
SWITCH = mail_access.Switch("mail-sort.json")
enabled, set_enabled = SWITCH.enabled, SWITCH.set

def sort_user(uid):
    m = mail_access.connect(uid)
    n = 0
    try:
        m.select("INBOX")
        since = SWITCH.since(uid).strftime("%d-%b-%Y")
        typ, data = m.uid("SEARCH", None, f"(SINCE {since} UNKEYWORD {DONE} UNDELETED)")
        for u in (data[0].split() if typ == "OK" and data and data[0] else [])[-PER_ROUND:]:
            typ, got = m.uid("FETCH", u, "(BODY.PEEK[])")
            raw = next((x[1] for x in got if isinstance(x, tuple)), None)
            if not raw: continue
            msg = email.message_from_bytes(raw[:200_000], policy=email.policy.default)
            cat = ai_sort.classify({"subject": str(msg["subject"] or ""), "from": str(msg["from"] or ""),
                                    "text": mail_access.text(msg), "list_unsubscribe": bool(msg["list-unsubscribe"])})
            flags = f"({DONE} $label:{cat})" if cat else f"({DONE})"
            m.uid("STORE", u, "+FLAGS.SILENT", flags); n += 1
    finally:
        mail_access.close(m)
    return n

def loop():
    time.sleep(20)
    while True:
        try:
            for uid in mail_access.mail_users():
                if not enabled(uid): continue
                try:
                    n = sort_user(uid)
                    if n: print(f"mail sorter: {n} sorted for {uid}", flush=True)
                except Exception as e: print(f"mail sorter: {uid}: {type(e).__name__}", flush=True)
        except Exception as e: print("mail sorter:", e, flush=True)
        time.sleep(EVERY)
