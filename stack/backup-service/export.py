"""A person's mail, contacts and calendars, as files in their staging folder (backup-service).

Read from Stalwart as the person, with the backup-reader account's `impersonate` permission:
mail by JMAP (one .eml per message, in its mailbox's folder), contacts and calendars by
CardDAV/CalDAV (.vcf, .ics). Only what is new is fetched; what is gone is removed here (the
backups keep their history).
"""
import base64, json, os, re, shutil, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

BATCH = 200


def safe(name, length=80):
    """A name usable as a file or folder name, never "." or ".."."""
    cleaned = re.sub(r'[\x00-\x1f/\\:*?"<>|]+', " ", str(name or "")).strip(" .")
    return cleaned.encode()[:length].decode(errors="ignore").strip(" .") or "_"


class Mailserver:
    def __init__(self, url, reader, password):
        self.url, self.reader, self.password = url.rstrip("/"), reader, password

    def request(self, who, method, path, body=None, headers=None):
        """path: of this server; an absolute address the server gave is brought back to it."""
        parts = urllib.parse.urlsplit(path)
        url = self.url + urllib.parse.urlunsplit(("", "", parts.path, parts.query, ""))
        token = base64.b64encode(f"{who}%{self.reader}:{self.password}".encode()).decode()
        req = urllib.request.Request(url, data=body, method=method, headers={"Authorization": "Basic " + token, **(headers or {})})
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()


def _jmap(server, who, session, calls):
    body = json.dumps({"using": ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"], "methodCalls": calls}).encode()
    out = json.loads(server.request(who, "POST", session["apiUrl"], body, {"Content-Type": "application/json"}))["methodResponses"]
    if any(r[0] == "error" for r in out): raise RuntimeError(f"jmap: {out[0][1].get('type')}")
    return [r[1] for r in out]


def _folders(boxes):
    """mailbox id → its path, parents first."""
    by_id = {m["id"]: m for m in boxes}
    def path(i, seen=()):
        m = by_id[i]
        up = m.get("parentId")
        name = safe(m.get("name"))
        return os.path.join(path(up, (*seen, i)), name) if up in by_id and up not in seen else name
    return {i: path(i) for i in by_id}


def _have(root):
    """message id → where its file is."""
    found = {}
    for here, _, files in os.walk(root):
        for f in files:
            m = re.search(r"\[([A-Za-z0-9_-]+)\]\.eml$", f)
            if m: found[m.group(1)] = os.path.join(here, f)
            else: os.remove(os.path.join(here, f))           # a download cut short
    return found


def mail(server, who, root):
    session = json.loads(server.request(who, "GET", "/jmap/session"))
    account = session["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    folders = _folders(_jmap(server, who, session, [["Mailbox/get", {"accountId": account}, "0"]])[0]["list"])
    os.makedirs(root, mode=0o700, exist_ok=True)
    have, wanted, position = _have(root), set(), 0
    while True:
        ids = _jmap(server, who, session, [["Email/query", {"accountId": account, "position": position, "limit": BATCH,
                                                             "sort": [{"property": "receivedAt", "isAscending": True}]}, "0"]])[0]["ids"]
        if not ids: break
        position += len(ids)
        for m in _jmap(server, who, session, [["Email/get", {"accountId": account, "ids": ids,
                       "properties": ["id", "blobId", "mailboxIds", "receivedAt", "subject"]}, "0"]])[0]["list"]:
            if not re.fullmatch(r"[A-Za-z0-9_-]+", m["id"]): continue
            folder = min((folders[b] for b in m["mailboxIds"] if b in folders), default="_")
            name = f"{safe(m.get('receivedAt', '')[:16].replace('T', ' ').replace(':', 'h'), 20)} {safe(m.get('subject'))} [{m['id']}].eml"
            target = os.path.join(root, folder, name)
            wanted.add(m["id"])
            os.makedirs(os.path.dirname(target), mode=0o700, exist_ok=True)
            if m["id"] in have:
                if have[m["id"]] != target: os.replace(have[m["id"]], target)
                continue
            link = (session["downloadUrl"].replace("{accountId}", account).replace("{blobId}", m["blobId"])
                    .replace("{name}", "message.eml").replace("{type}", "message/rfc822"))
            data = server.request(who, "GET", link)
            with open(target + ".part", "wb") as f: f.write(data)
            os.replace(target + ".part", target)
    for i, path in have.items():
        if i not in wanted and os.path.exists(path): os.remove(path)
    for here, _, _ in os.walk(root, topdown=False):
        if here != root and not os.listdir(here): os.rmdir(here)
    return len(wanted)


PROPFIND = b'<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><displayname/></prop></propfind>'


def _list(server, who, path):
    """(href, is a collection, display name) of what is directly in `path`."""
    xml = ET.fromstring(server.request(who, "PROPFIND", path, PROPFIND, {"Depth": "1", "Content-Type": "application/xml"}))
    out = []
    for r in xml.findall("{DAV:}response"):
        href = urllib.parse.urlsplit(r.findtext("{DAV:}href", "")).path
        if urllib.parse.unquote(href).rstrip("/") == urllib.parse.unquote(path).rstrip("/"): continue
        out.append((href, r.find(".//{DAV:}collection") is not None, r.findtext(".//{DAV:}displayname")))
    return out


def dav(server, who, kind, ext, root):
    """The person's own address books ("card", "vcf") or calendars ("cal", "ics"); not the shared ones."""
    home = f"/dav/{kind}/{urllib.parse.quote(who, safe='')}/"
    fresh, count = root + ".new", 0
    shutil.rmtree(fresh, ignore_errors=True)
    os.makedirs(fresh, mode=0o700)
    for href, collection, display in _list(server, who, home):
        if not collection or not urllib.parse.unquote(href).startswith(urllib.parse.unquote(home)): continue
        folder = os.path.join(fresh, safe(display or urllib.parse.unquote(href.rstrip("/").rsplit("/", 1)[-1])))
        os.makedirs(folder, mode=0o700, exist_ok=True)
        for item, is_folder, _ in _list(server, who, href):
            if is_folder: continue
            name = safe(urllib.parse.unquote(item.rsplit("/", 1)[-1]), 150)
            if not name.lower().endswith("." + ext): name += "." + ext
            with open(os.path.join(folder, name), "wb") as f: f.write(server.request(who, "GET", item))
            count += 1
    shutil.rmtree(root, ignore_errors=True)
    os.replace(fresh, root)
    return count


def person(server, address, folder):
    """Everything of `address` into folder/{mail,contacts,calendars}; the failures, by name."""
    failed = []
    os.makedirs(folder, mode=0o700, exist_ok=True)
    for name, work in (("mail", lambda p: mail(server, address, p)),
                       ("contacts", lambda p: dav(server, address, "card", "vcf", p)),
                       ("calendars", lambda p: dav(server, address, "cal", "ics", p))):
        try:
            work(os.path.join(folder, name))
        except Exception as e:                              # the other kinds are still saved
            print(f"backups: {name} of one person not read: {type(e).__name__} {str(e)[:120]}", flush=True)
            failed.append(name)
    return failed
