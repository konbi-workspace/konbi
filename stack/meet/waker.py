"""TALK's meetings start when someone comes (README, "TALK", wiki decision 291).

Jitsi's two heavy parts (meet-jicofo, meet-jvb: Java, about 330 MB) run only while meetings are
held. Caddy asks this service before it shows a meeting's page (forward_auth, GET /wake): the
visit is noted in /wake/want; while both parts are ready the answer is 204 and Jitsi's page
follows, otherwise a page that says the meeting is starting and comes back every few seconds.
Every 30 seconds, a meeting under way (jicofo's /stats) is noted too. meet-switch, which alone
reaches Docker and has no network, starts the two parts when the note is fresh and stops them
15 minutes after it.

No secrets, no Docker, nothing kept but the time of the note.
"""
import json
import os
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WANT = "/wake/want"
JICOFO = "http://meet-jicofo:8888"
JVB = "http://meet-jvb:8080"

TEXT = {
    "fr": ("Démarrage de la visio…", "La réunion démarre, quelques secondes."),
    "de": ("Videokonferenz startet…", "Die Besprechung startet, einige Sekunden."),
    "en": ("Starting the meeting…", "The meeting is starting, a few seconds."),
}

PAGE = """<!DOCTYPE html>
<html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="3">
<title>{title}</title>
<style>
html,body{{height:100%;margin:0}}
body{{display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;
font:16px system-ui,-apple-system,"Segoe UI",sans-serif}}
main{{text-align:center;padding:24px}}
.spin{{width:36px;height:36px;margin:0 auto 20px;border:3px solid #334155;border-top-color:#60a5fa;
border-radius:50%;animation:s 1s linear infinite}}
@keyframes s{{to{{transform:rotate(360deg)}}}}
h1{{font-size:18px;font-weight:600;margin:0 0 6px}}
p{{margin:0;color:#94a3b8;font-size:14px}}
</style></head>
<body><main><div class="spin"></div><h1>{title}</h1><p>{line}</p></main></body></html>
"""


def note():
    """Mark now as a time the meetings are wanted."""
    try:
        with open(WANT, "a"):
            pass
        os.utime(WANT)
    except OSError:
        pass


def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=2) as r:
            return r.status, r.read()
    except Exception:
        return None, b""


def ready():
    """Both parts up and the bridge known to jicofo."""
    status, body = fetch(JICOFO + "/stats")
    if status != 200 or fetch(JVB + "/about/health")[0] != 200:
        return False
    try:
        bridges = json.loads(body).get("bridge_selector", {})
        return int(bridges.get("operational_bridge_count", 0)) > 0
    except (ValueError, AttributeError, TypeError):
        return False


def in_use():
    status, body = fetch(JICOFO + "/stats")
    if status != 200:
        return False
    try:
        stats = json.loads(body)
        return int(stats.get("conferences", 0)) > 0 or int(stats.get("participants", 0)) > 0
    except (ValueError, AttributeError, TypeError):
        return False


def watch():
    while True:
        if in_use():
            note()
        time.sleep(30)


def language(header):
    for part in (header or "").split(","):
        code = part.strip()[:2].lower()
        if code in TEXT:
            return code
    return "en"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/healthz":
            return self.reply(200, b"ok", "text/plain")
        if not self.path.startswith("/wake"):
            return self.reply(404, b"", "text/plain")
        note()
        if ready():
            return self.reply(204, b"", "text/plain")
        lang = language(self.headers.get("Accept-Language"))
        title, line = TEXT[lang]
        page = PAGE.format(lang=lang, title=title, line=line).encode()
        self.reply(503, page, "text/html; charset=utf-8")

    def reply(self, code, body, kind):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        if code == 503:
            self.send_header("Retry-After", "3")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=watch, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", 8010), Handler).serve_forever()
