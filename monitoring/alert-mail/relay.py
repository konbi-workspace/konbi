#!/usr/bin/env python3
"""Mail relay for monitoring alerts. Gatus and Beszel post {"title","message"} here; it sends one
mail through the mail server's JMAP API (HTTPS), because the forge's host blocks SMTP ports 25/465.
No port is published: only the compose network reaches it. Settings (.env): SMTP_HOST (the mail
server), SMTP_USER, SMTP_PASSWORD (a mailbox that may send), MAIL_TO."""
import base64, html, json, os, sys, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

HOST, USER, PASS, TO = (os.environ[k] for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_TO"))
AUTH = "Basic " + base64.b64encode(f"{USER}:{PASS}".encode()).decode()

def call(url, data=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data else None,
                                 headers={"Authorization": AUTH, "Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=30).read())

FUJI = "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"   # stack/icons/icon-192.png

def fuji(upload_url, account):
    """The logo, put on the mail server, as an inline part of the mail."""
    req = urllib.request.Request(upload_url.replace("{accountId}", account), data=base64.b64decode(FUJI),
                                 headers={"Authorization": AUTH, "Content-Type": "image/png"})
    blob = json.loads(urllib.request.urlopen(req, timeout=30).read())["blobId"]
    return [{"blobId": blob, "type": "image/png", "name": "konbi.png", "disposition": "inline", "cid": "fuji@konbi"}]

def signed(text, why):
    """(text, HTML) with konbi's signature « ligne et marque » (Penpot, signatures de service)."""
    plain = f"{text.rstrip()}\n\n-- \nkonbi · {why}\nMessage automatique · mail.konbi.cc\n"
    page = ('<div style="font:14px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;color:#4c4f69">'
            f'<div style="white-space:pre-wrap">{html.escape(text.rstrip())}</div>'
            '<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;max-width:520px;border-top:1px solid #ccd0da">'
            '<tr><td style="width:40px;padding-top:12px;vertical-align:top"><img src="cid:fuji@konbi" width="32" height="32" alt="konbi" style="display:block"></td>'
            f'<td style="padding-top:10px;font-size:13px;line-height:1.5"><b>konbi · {html.escape(why)}</b><br>'
            '<span style="color:#7c7f93;font-size:12px">Message automatique · <a href="https://mail.konbi.cc" style="color:#7c7f93">mail.konbi.cc</a></span></td></tr></table></div>')
    return plain, page

def send(subject, body):
    plain, page = signed(body, "Supervision")
    sess = call(f"https://{HOST}/.well-known/jmap")
    acc = sess["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    use = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"]
    r = call(sess["apiUrl"], {"using": use, "methodCalls": [
        ["Mailbox/query", {"accountId": acc, "filter": {"role": "drafts"}}, "m"],
        ["Identity/get", {"accountId": acc}, "i"]]})
    drafts = r["methodResponses"][0][1]["ids"][0]; ident = r["methodResponses"][1][1]["list"][0]["id"]
    r = call(sess["apiUrl"], {"using": use, "methodCalls": [
        ["Email/set", {"accountId": acc, "create": {"d": {"mailboxIds": {drafts: True}, "keywords": {"$draft": True},
            "from": [{"email": USER}], "to": [{"email": TO}], "subject": subject,
            "bodyValues": {"b": {"value": plain}, "h": {"value": page}},
            "attachments": fuji(sess["uploadUrl"].replace("{type}", "image/png"), acc),
            "textBody": [{"partId": "b", "type": "text/plain"}], "htmlBody": [{"partId": "h", "type": "text/html"}]}}}, "e"],
        ["EmailSubmission/set", {"accountId": acc, "create": {"s": {"identityId": ident, "emailId": "#d"}},
                                 "onSuccessDestroyEmail": ["#s"]}, "s"]]})
    if "s" not in (r["methodResponses"][1][1].get("created") or {}):
        raise RuntimeError(f"not sent: {r['methodResponses'][1][1].get('notCreated')}")

class H(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            d = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            send("[konbi] " + str(d.get("title", "alert"))[:150], str(d.get("message", "")) + "\n\nhttps://status.konbi.cc  ·  https://monitor.konbi.cc\n")
            self.send_response(200)
        except Exception as e:
            print("send failed:", e, file=sys.stderr, flush=True); self.send_response(502)
        self.end_headers()
    def do_GET(self):  # health check
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")
    def log_message(self, *a): pass

HTTPServer(("0.0.0.0", 8000), H).serve_forever()
