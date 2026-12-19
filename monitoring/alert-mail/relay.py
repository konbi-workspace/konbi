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

def signed(text, why):
    """(text, HTML) with konbi's signature « ligne et marque » (Penpot, signatures de service)."""
    plain = f"{text.rstrip()}\n\n-- \nkonbi · {why}\nMessage automatique · mail.konbi.cc\n"
    page = ('<div style="font:14px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;color:#4c4f69">'
            f'<div style="white-space:pre-wrap">{html.escape(text.rstrip())}</div>'
            '<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px;width:100%;max-width:520px;border-top:1px solid #ccd0da">'
            '<tr><td style="width:40px;padding-top:12px;vertical-align:top"><div style="width:28px;height:28px;line-height:28px;border-radius:7px;background:#8839ef;color:#ffffff;font-weight:700;font-size:17px;text-align:center">k</div></td>'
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
