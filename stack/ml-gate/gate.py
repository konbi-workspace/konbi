"""Wakes Immich's machine learning when Immich calls it (README, "On demand").

Immich's server is told that its machine learning is at http://ml-gate:3003. Every call but /ping
(answered here, so Immich always sees the service as there) notes the time in /wake/want, waits
until immich-machine-learning answers (the switch starts it, and stops it 10 minutes after the
last note), then passes the call on and returns the answer. A long run of jobs keeps it up; a
search by content wakes it for the few seconds the first model load takes.

No secrets, no Docker, nothing kept but the time of the note.
"""
import http.client
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WANT = os.environ.get("ML_WAKE", "/wake/want")
UPSTREAM = os.environ.get("ML_UPSTREAM", "immich-machine-learning:3003")
WAIT = int(os.environ.get("ML_WAIT", "150"))      # seconds a call waits for the service to start
HOP = {"connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer"}


def note():
    try:
        with open(WANT, "a"):
            pass
        os.utime(WANT)
    except OSError:
        pass


def up():
    try:
        c = http.client.HTTPConnection(UPSTREAM, timeout=3)
        c.request("GET", "/ping")
        ok = c.getresponse().status == 200
        c.close()
        return ok
    except OSError:
        return False


class Gate(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body=b"", headers=()):
        self.send_response(status)
        for k, v in headers:
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/ping":
            return self.reply(200, b"pong", [("Content-Type", "text/plain")])
        self.forward()

    def forward(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        deadline = time.time() + WAIT
        while True:
            note()
            if up():
                break
            if time.time() > deadline:
                return self.reply(503, b"machine learning is not up yet")
            time.sleep(2)
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP | {"host"}}
        try:
            c = http.client.HTTPConnection(UPSTREAM, timeout=600)
            c.request(self.command, self.path, body=body, headers=headers)
            r = c.getresponse()
            data = r.read()
            c.close()
        except OSError:
            return self.reply(502, b"machine learning did not answer")
        note()
        self.reply(r.status, data, [(k, v) for k, v in r.getheaders()
                                    if k.lower() not in HOP | {"content-length"}])


Gate.do_POST = Gate.do_PUT = Gate.do_DELETE = lambda self: self.forward()


class Server(ThreadingHTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    Server(("0.0.0.0", 3003), Gate).serve_forever()
