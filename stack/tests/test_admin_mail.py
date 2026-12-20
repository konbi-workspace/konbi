"""Home > Administration > Mail server (sftpgo-hooks admin_mail.py), with Stalwart faked:
  docker run --rm -v "$PWD/sftpgo-hooks:/app:ro" -v "$PWD/tests:/tests:ro" python:3-alpine python3 -I /tests/test_admin_mail.py"""
import io, json, sys, unittest
sys.path.insert(0, "/app")
import admin_mail as mail

class FakeStalwart:
    """Answers x:<Kind>/get|query|set from `objects`, and records every call."""
    def __init__(self, objects):
        self.objects, self.seen = objects, []
    def __call__(self, req, timeout=None):
        body = json.loads(req.data)
        assert body["using"] == mail.USING and req.headers["Authorization"].startswith("Basic ")
        out = []
        for method, args, cid in body["methodCalls"]:
            self.seen.append((method, args))
            kind, op = method[2:].split("/")
            store = self.objects.setdefault(kind, {})
            if op == "query": out.append([method, {"ids": list(store)}, cid])
            elif op == "get": out.append([method, {"list": [{"id": i, **store[i]} for i in args["ids"] if i in store]}, cid])
            elif op == "set":
                r = {}
                for i, patch in args.get("update", {}).items():
                    if i in store: store[i].update(patch)
                    else: r.setdefault("notUpdated", {})[i] = {"type": "notFound"}
                for n, value in args.get("create", {}).items():
                    new = f"id{len(store) + 1}"; store[new] = value; r.setdefault("created", {})[n] = {"id": new}
                for i in args.get("destroy", []):
                    if store.pop(i, None) is None: r.setdefault("notDestroyed", {})[i] = {"type": "notFound"}
                out.append([method, r, cid])
        return io.BytesIO(json.dumps({"methodResponses": out}).encode())

def server(**objects):
    fake = FakeStalwart({"SpamSettings": {"singleton": {"enable": True, "scoreSpam": 5.0, "scoreReject": 0.0, "greylistFor": None, "trustContacts": True, "trustReplies": True}},
                         "SpamClassifier": {"singleton": {"learnHamFromReply": True, "learnHamFromCard": True}},
                         "Security": {"singleton": {"authBanRate": {"count": 100, "period": 86400000}, "abuseBanRate": None, "scanBanRate": {"count": 30, "period": 86400000}, "authBanPeriod": None}},
                         "SystemSettings": {"singleton": {"defaultHostname": "stalwart.konbi.test"}}, **objects})
    return mail.Stalwart("pw", url="http://stalwart", opener=fake), fake

class MailTest(unittest.TestCase):
    def test_no_password_no_service(self):
        with self.assertRaises(mail.Error) as e: mail.Stalwart("")
        self.assertEqual(e.exception.status, 503)

    def test_overview_counts_and_domain(self):
        sw, _ = server(Domain={"b": {"name": "konbi.test", "enable": True, "dnsManagement": {"@type": "Automatic"}, "dkimManagement": {"@type": "Automatic"},
                                     "certificateManagement": {"@type": "Manual"}, "subAddressing": {"@type": "Enabled"}, "dnsZoneFile": "x IN TXT y"}},
                       Certificate={"c2": {"subjectAlternativeNames": {"b.konbi.test": True}, "notValidAfter": "2027-03-03T00:00:00Z"},
                                    "c1": {"subjectAlternativeNames": {"a.konbi.test": True}, "notValidAfter": "2027-01-01T00:00:00Z"}},
                       BlockedIp={"x": {"address": "1.2.3.4"}}, DmarcExternalReport={"r": {}}, TlsExternalReport={"t": {}})
        o = mail.overview(sw)
        self.assertEqual(o["hostname"], "stalwart.konbi.test")
        self.assertEqual(o["domains"][0], {"id": "b", "name": "konbi.test", "enabled": True, "dns": True, "dkim": True, "certificates": False,
                                           "catchAll": None, "subAddressing": True, "zone": "x IN TXT y"})
        self.assertEqual([c["names"] for c in o["certificates"]], [["a.konbi.test"], ["b.konbi.test"]])   # soonest to expire first
        self.assertEqual(o["counts"], {"queue": 0, "blocked": 1, "reports": 2})

    def test_spam_changes_only_allowed_fields(self):
        sw, fake = server()
        s = mail.set_spam(sw, {"spamScore": 7, "greylist": True, "learn": False, "scoreDiscard": 1})
        self.assertEqual((s["spamScore"], s["greylist"], s["learn"]), (7.0, True, False))
        self.assertEqual(fake.objects["SpamSettings"]["singleton"]["greylistFor"], 1800000)
        self.assertNotIn("scoreDiscard", fake.objects["SpamSettings"]["singleton"])
        for bad in ({"spamScore": 0}, {"spamScore": "7"}, {"greylist": "yes"}, {"rejectScore": 6}, {}):
            with self.assertRaises(mail.Error): mail.set_spam(sw, bad)          # 6 is under the spam score 7

    def test_security_bans_and_periods(self):
        sw, fake = server(BlockedIp={"b1": {"address": "45.91.64.10", "reason": "portScanning", "createdAt": "2026-12-14T18:49:58Z"}})
        s = mail.security(sw)
        self.assertEqual((s["bans"], s["banDays"]), ({"auth": 100, "abuse": 0, "scan": 30}, 0))
        self.assertEqual(s["blocked"][0]["address"], "45.91.64.10")
        s = mail.set_security(sw, {"auth": 20, "scan": 0, "banDays": 7})
        sec = fake.objects["Security"]["singleton"]
        self.assertEqual((sec["authBanRate"], sec["scanBanRate"], sec["authBanPeriod"]), ({"count": 20, "period": 86400000}, None, 7 * 86400000))
        with self.assertRaises(mail.Error): mail.set_security(sw, {"banDays": 400})

    def test_block_and_allow_reload_the_lists(self):
        sw, fake = server()
        with self.assertRaises(mail.Error): mail.block(sw, {"address": "not an ip"})
        oid = mail.block(sw, {"address": "203.0.113.7", "days": 3})["id"]
        self.assertEqual(fake.objects["BlockedIp"][oid]["address"], "203.0.113.7/32")
        self.assertIn("expiresAt", fake.objects["BlockedIp"][oid])
        self.assertEqual(fake.seen[-1], ("x:Action/set", {"create": {"n": {"@type": "ReloadBlockedIps"}}}))
        mail.unblock(sw, oid)
        self.assertNotIn(oid, fake.objects["BlockedIp"])
        aid = mail.allow(sw, {"address": "192.168.1.0/24"})["id"]
        self.assertEqual(fake.objects["AllowedIp"][aid]["address"], "192.168.1.0/24")

    def test_queue_retry_and_cancel(self):
        sw, fake = server(QueuedMessage={"q1": {"returnPath": "lip@konbi.test", "createdAt": "2026-12-15T05:00:00Z",
                                                "recipients": {"x@far.example": {"status": {"@type": "TemporaryFailure", "response": {"message": "421 busy"}}, "retryCount": 2}}}})
        q = mail.queue(sw)
        self.assertEqual(q[0]["to"], [{"address": "x@far.example", "status": "TemporaryFailure", "detail": "421 busy", "retries": 2}])
        mail.retry(sw, "q1")
        self.assertIn("nextRetry", fake.objects["QueuedMessage"]["q1"])
        mail.route("DELETE", ["queue", "q1"], dict, sw)
        self.assertEqual(fake.objects["QueuedMessage"], {})
        with self.assertRaises(mail.Error): mail.route("DELETE", ["queue", "q1"], dict, sw)

    def test_reports_summed(self):
        sw, _ = server(DmarcExternalReport={"d": {"receivedAt": "2026-12-08T10:00:00Z", "report": {"orgName": "google.com", "policyDomain": "konbi.test", "policyDisposition": "none",
                       "records": {"0": {"count": 3, "evaluatedDkim": "pass", "evaluatedSpf": "fail"}, "1": {"count": 1, "evaluatedDkim": "fail", "evaluatedSpf": "fail"}}}}},
                       TlsExternalReport={"t": {"receivedAt": "2026-12-09T10:00:00Z", "report": {"organizationName": "Google Inc.",
                       "policies": {"0": {"policyDomain": "konbi.test", "totalSuccessfulSessions": 4, "totalFailedSessions": 1}}}}})
        r = mail.reports(sw)
        self.assertEqual([(x["kind"], x["messages"], x["failed"]) for x in r], [("tls", 5, 1), ("dmarc", 4, 1)])

    def test_route_refuses_odd_paths(self):
        sw, _ = server()
        for m, p in (("GET", ["nothing"]), ("DELETE", ["queue", "../x"]), ("PUT", ["queue"])):
            with self.assertRaises(mail.Error): mail.route(m, p, dict, sw)

if __name__ == "__main__":
    unittest.main(verbosity=2)
