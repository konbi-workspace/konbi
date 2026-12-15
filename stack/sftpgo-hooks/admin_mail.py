"""The mail server's settings, as Home > Administration > Mail server shows them (bulwark-admin).

Stalwart's management API is JMAP (urn:stalwart:jmap, methods x:<Object>/get|set|query), asked
as the service account mail-admin, which holds only the sys* permissions this needs
(scripts/setup-stalwart.sh). Only what a small team's administrator needs is read or changed:
the domain (read: Stalwart publishes its DNS records and renews its certificates itself), the
outgoing queue, the spam filter's thresholds, automatic banning and the blocked or allowed
addresses, the DMARC and TLS reports other servers send. Nothing of the Enterprise edition
(tenants, AI, alerts, metrics, archiving) is asked for, and no other setting can be written:
every change goes through a list of fields and bounds below.
"""
import base64, ipaddress, json, os, time, urllib.error, urllib.request

STALWART = os.environ.get("STALWART_URL", "http://stalwart:8080").rstrip("/")
ACCOUNT = "mail-admin"
USING = ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"]
DAY = 86400000                                    # Stalwart's durations are in ms
MOST = 200                                        # rows of a list read at once

class Error(Exception):
    def __init__(self, code, status=400):
        super().__init__(code); self.code, self.status = code, status

def iso(ms_from_now=0):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + ms_from_now / 1000))

class Stalwart:
    def __init__(self, password=None, url=STALWART, opener=urllib.request.urlopen):
        password = password if password is not None else os.environ.get("MAIL_ADMIN_PASSWORD", "")
        if not password: raise Error("mail server not set up", 503)
        self.auth = "Basic " + base64.b64encode(f"{ACCOUNT}:{password}".encode()).decode()
        self.url, self.opener = url, opener

    def calls(self, calls):
        """[(method, args)] -> their results, in order; one failing raises."""
        body = {"using": USING, "methodCalls": [[m, a, str(i)] for i, (m, a) in enumerate(calls)]}
        req = urllib.request.Request(self.url + "/jmap/", json.dumps(body).encode(),
                                     {"Content-Type": "application/json", "Authorization": self.auth})
        try:
            with self.opener(req, timeout=20) as r: answer = json.load(r)
        except urllib.error.HTTPError as e:
            raise Error("mail server refused" if e.code in (401, 403) else "mail server", 502)
        out = []
        for name, result, _ in answer.get("methodResponses", []):
            if name == "error": raise Error(result.get("type") or "mail server", 502)
            out.append(result)
        return out

    def one(self, method, args): return self.calls([(method, args)])[0]

    def every(self, kind, properties=None, sort=None):
        """The objects of a kind (at most MOST), newest first where `sort` says so."""
        q = {"limit": MOST, **({"sort": sort} if sort else {})}
        ids = self.one(f"x:{kind}/query", q).get("ids", [])
        if not ids: return []
        args = {"ids": ids, **({"properties": properties} if properties else {})}
        return self.one(f"x:{kind}/get", args).get("list", [])

    def singleton(self, kind, properties=None):
        got = self.one(f"x:{kind}/get", {"ids": ["singleton"], **({"properties": properties} if properties else {})}).get("list", [])
        return got[0] if got else {}

    def update(self, kind, oid, patch):
        r = self.one(f"x:{kind}/set", {"update": {oid: patch}})
        if r.get("notUpdated"): raise Error(_reason(r["notUpdated"]))

    def create(self, kind, value):
        r = self.one(f"x:{kind}/set", {"create": {"n": value}})
        if r.get("notCreated"): raise Error(_reason(r["notCreated"]))
        return (r.get("created") or {}).get("n", {}).get("id")

    def destroy(self, kind, oid):
        r = self.one(f"x:{kind}/set", {"destroy": [oid]})
        if r.get("notDestroyed"): raise Error(_reason(r["notDestroyed"]), 404)

def _reason(failed):
    first = next(iter(failed.values()), {}) if isinstance(failed, dict) else {}
    return str(first.get("type") or "refused")[:60]

def _names(s): return sorted(s) if isinstance(s, dict) else list(s or [])

# ---- the views ------------------------------------------------------------------------------

def overview(sw):
    """The hostname, the domains (what Stalwart manages for them), the certificates, and counts."""
    host = sw.singleton("SystemSettings", ["defaultHostname"]).get("defaultHostname", "")
    domains = [{"id": d.get("id"), "name": d.get("name"), "enabled": d.get("enable", True),
                "dns": (d.get("dnsManagement") or {}).get("@type") == "Automatic",
                "dkim": (d.get("dkimManagement") or {}).get("@type") == "Automatic",
                "certificates": (d.get("certificateManagement") or {}).get("@type") == "Automatic",
                "catchAll": d.get("catchAllAddress"), "subAddressing": (d.get("subAddressing") or {}).get("@type") == "Enabled",
                "zone": d.get("dnsZoneFile") or ""}
               for d in sw.every("Domain", ["name", "enable", "dnsManagement", "dkimManagement", "certificateManagement",
                                            "catchAllAddress", "subAddressing", "dnsZoneFile"])]
    certs = sorted(({"names": _names(c.get("subjectAlternativeNames")), "issuer": c.get("issuer", ""), "expires": c.get("notValidAfter")}
                    for c in sw.every("Certificate", ["subjectAlternativeNames", "issuer", "notValidAfter"])), key=lambda c: c["expires"] or "")
    counts = {k: len(sw.one(f"x:{k}/query", {"limit": MOST}).get("ids", [])) for k in ("QueuedMessage", "BlockedIp", "DmarcExternalReport", "TlsExternalReport")}
    return {"hostname": host, "domains": domains, "certificates": certs,
            "counts": {"queue": counts["QueuedMessage"], "blocked": counts["BlockedIp"], "reports": counts["DmarcExternalReport"] + counts["TlsExternalReport"]}}

def _recipient(address, r):
    r = r if isinstance(r, dict) else {}
    status = r.get("status")
    kind = status.get("@type") if isinstance(status, dict) else status
    detail = ""
    if isinstance(status, dict):
        for k in ("message", "reason", "response", "details", "error"):
            v = status.get(k)
            if isinstance(v, str) and v: detail = v; break
            if isinstance(v, dict):
                detail = str(v.get("message") or v.get("reason") or v.get("response") or "")
                if detail: break
    return {"address": address, "status": str(kind or "scheduled"), "detail": detail[:300], "retries": r.get("retryCount") or r.get("retries") or 0}

def queue(sw):
    out = []
    for m in sw.every("QueuedMessage", ["returnPath", "recipients", "createdAt", "nextRetry", "size", "flags"]):
        rcpt = m.get("recipients") or {}
        out.append({"id": m.get("id"), "from": m.get("returnPath") or "", "created": m.get("createdAt"), "nextRetry": m.get("nextRetry"),
                    "size": m.get("size") or 0, "to": [_recipient(a, r) for a, r in sorted(rcpt.items())] if isinstance(rcpt, dict) else []})
    return sorted(out, key=lambda m: m["created"] or "")

def retry(sw, mid): sw.update("QueuedMessage", mid, {"nextRetry": iso()})
def cancel(sw, mid): sw.destroy("QueuedMessage", mid)

SPAM_FIELDS = ("enable", "scoreSpam", "scoreReject", "greylistFor", "trustContacts", "trustReplies")
def spam(sw):
    s = sw.singleton("SpamSettings", list(SPAM_FIELDS))
    c = sw.singleton("SpamClassifier", ["learnHamFromReply", "learnHamFromCard", "learnSpamFromTraps"])
    return {"enabled": s.get("enable", True), "spamScore": s.get("scoreSpam", 5.0), "rejectScore": s.get("scoreReject", 0.0),
            "greylist": bool(s.get("greylistFor")), "trustContacts": s.get("trustContacts", True), "trustReplies": s.get("trustReplies", True),
            "learn": bool(c.get("learnHamFromReply", True) and c.get("learnHamFromCard", True))}

def _bool(body, key):
    v = body.get(key)
    if not isinstance(v, bool): raise Error(f"bad {key}")
    return v

def _number(body, key, low, high):
    v = body.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high: raise Error(f"bad {key}")
    return float(v)

def set_spam(sw, body):
    """Only these: on or off, the spam and reject scores, greylisting (30 min or none), trusting
    one's contacts and replies, learning from replies and the address book."""
    patch, learn = {}, None
    if "enabled" in body: patch["enable"] = _bool(body, "enabled")
    if "spamScore" in body: patch["scoreSpam"] = _number(body, "spamScore", 1, 20)
    if "rejectScore" in body:
        r = _number(body, "rejectScore", 0, 50)
        if r and r <= patch.get("scoreSpam", sw.singleton("SpamSettings", ["scoreSpam"]).get("scoreSpam", 5.0)): raise Error("reject below spam")
        patch["scoreReject"] = r
    if "greylist" in body: patch["greylistFor"] = 30 * 60 * 1000 if _bool(body, "greylist") else None
    for k in ("trustContacts", "trustReplies"):
        if k in body: patch[k] = _bool(body, k)
    if "learn" in body: learn = _bool(body, "learn")
    if not patch and learn is None: raise Error("nothing to change")
    if patch: sw.update("SpamSettings", "singleton", patch)
    if learn is not None: sw.update("SpamClassifier", "singleton", {"learnHamFromReply": learn, "learnHamFromCard": learn})
    return spam(sw)

def update_rules(sw):
    """The latest spam filter rules, downloaded by the server in the background."""
    return {"task": sw.create("Task", {"@type": "SpamFilterMaintenance", "maintenanceType": "updateRules"})}

# Automatic banning: how many failures a day before an address is banned; never for ever unless asked.
BANS = {"auth": "authBanRate", "abuse": "abuseBanRate", "scan": "scanBanRate"}
def security(sw):
    s = sw.singleton("Security", list(BANS.values()) + ["authBanPeriod"])
    rates = {k: ((s.get(v) or {}).get("count") if s.get(v) else 0) for k, v in BANS.items()}
    period = s.get("authBanPeriod")
    blocked = [{"id": b.get("id"), "address": b.get("address"), "reason": b.get("reason") or "other", "since": b.get("createdAt"), "until": b.get("expiresAt")}
               for b in sw.every("BlockedIp", ["address", "reason", "createdAt", "expiresAt"])]
    allowed = [{"id": a.get("id"), "address": a.get("address")} for a in sw.every("AllowedIp", ["address"])]
    return {"bans": rates, "banDays": round(period / DAY) if period else 0,
            "blocked": sorted(blocked, key=lambda b: b["since"] or "", reverse=True), "allowed": allowed}

def set_security(sw, body):
    """{auth|abuse|scan: failures a day (0: never), banDays: 0 for ever, else 1-90}."""
    patch = {}
    for k, field in BANS.items():
        if k in body:
            n = int(_number(body, k, 0, 10000))
            patch[field] = {"count": n, "period": DAY} if n else None
    if "banDays" in body:
        d = int(_number(body, "banDays", 0, 90))
        for f in ("authBanPeriod", "abuseBanPeriod", "scanBanPeriod", "loiterBanPeriod"): patch[f] = d * DAY if d else None
    if not patch: raise Error("nothing to change")
    sw.update("Security", "singleton", patch)
    return security(sw)

def _network(text):
    try: return str(ipaddress.ip_network(str(text).strip(), strict=False))
    except ValueError: raise Error("bad address")

def block(sw, body):
    address = _network(body.get("address"))
    days = body.get("days")
    value = {"address": address, "reason": "manual"}
    if days:
        value["expiresAt"] = iso(int(_number(body, "days", 1, 365)) * DAY)
    oid = sw.create("BlockedIp", value)
    sw.create("Action", {"@type": "ReloadBlockedIps"})
    return {"id": oid}

def unblock(sw, oid):
    sw.destroy("BlockedIp", oid)
    sw.create("Action", {"@type": "ReloadBlockedIps"})

def allow(sw, body):
    oid = sw.create("AllowedIp", {"address": _network(body.get("address"))})
    sw.create("Action", {"@type": "ReloadBlockedIps"})
    return {"id": oid}

def unallow(sw, oid):
    sw.destroy("AllowedIp", oid)
    sw.create("Action", {"@type": "ReloadBlockedIps"})

def reports(sw):
    """What other servers say of our mail: DMARC (was it signed and sent from us) and TLS."""
    out = []
    for r in sw.every("DmarcExternalReport", ["report", "from", "receivedAt"]):
        rep = r.get("report") or {}
        records = list((rep.get("records") or {}).values())
        total = sum(int(x.get("count") or 0) for x in records)
        failed = sum(int(x.get("count") or 0) for x in records if x.get("evaluatedDkim") != "pass" and x.get("evaluatedSpf") != "pass")
        out.append({"id": r.get("id"), "kind": "dmarc", "from": rep.get("orgName") or r.get("from"), "domain": rep.get("policyDomain"),
                    "start": rep.get("dateRangeStart"), "end": rep.get("dateRangeEnd"), "received": r.get("receivedAt"),
                    "messages": total, "failed": failed, "policy": rep.get("policyDisposition")})
    for r in sw.every("TlsExternalReport", ["report", "from", "receivedAt"]):
        rep = r.get("report") or {}
        pols = list((rep.get("policies") or {}).values())
        out.append({"id": r.get("id"), "kind": "tls", "from": rep.get("organizationName") or r.get("from"),
                    "domain": next((p.get("policyDomain") for p in pols if p.get("policyDomain")), ""),
                    "start": rep.get("dateRangeStart"), "end": rep.get("dateRangeEnd"), "received": r.get("receivedAt"),
                    "messages": sum(int(p.get("totalSuccessfulSessions") or 0) + int(p.get("totalFailedSessions") or 0) for p in pols),
                    "failed": sum(int(p.get("totalFailedSessions") or 0) for p in pols), "policy": None})
    return sorted(out, key=lambda r: r["received"] or "", reverse=True)

def route(m, p, body, sw=None):
    """admin_service's /admin/mail/<p...>: (status, answer)."""
    sw = sw or Stalwart()
    if any(not x.replace("-", "").isalnum() or len(x) > 64 for x in p): raise Error("not found", 404)
    if m == "GET" and p == []: return overview(sw)
    if m == "GET" and p == ["queue"]: return queue(sw)
    if m == "POST" and len(p) == 3 and p[0] == "queue" and p[2] == "retry": retry(sw, p[1]); return {"ok": True}
    if m == "DELETE" and len(p) == 2 and p[0] == "queue": cancel(sw, p[1]); return {"ok": True}
    if m == "GET" and p == ["spam"]: return spam(sw)
    if m == "PUT" and p == ["spam"]: return set_spam(sw, body())
    if m == "POST" and p == ["spam", "update-rules"]: return update_rules(sw)
    if m == "GET" and p == ["security"]: return security(sw)
    if m == "PUT" and p == ["security"]: return set_security(sw, body())
    if m == "POST" and p == ["blocked"]: return block(sw, body())
    if m == "DELETE" and len(p) == 2 and p[0] == "blocked": unblock(sw, p[1]); return {"ok": True}
    if m == "POST" and p == ["allowed"]: return allow(sw, body())
    if m == "DELETE" and len(p) == 2 and p[0] == "allowed": unallow(sw, p[1]); return {"ok": True}
    if m == "GET" and p == ["reports"]: return reports(sw)
    raise Error("not found", 404)
