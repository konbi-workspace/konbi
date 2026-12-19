# konbi: the forge's webhook. A signed call only touches /data/trigger; systemd then runs the mirror.
# The payload is not read: the mirror asks the forge itself.
import hashlib, hmac, http.server, pathlib

SECRET = pathlib.Path("/data/secret").read_bytes().strip()

class Hook(http.server.BaseHTTPRequestHandler):
    timeout = 10

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        ok = 0 < size <= 1_000_000 and hmac.compare_digest(
            hmac.new(SECRET, self.rfile.read(size), hashlib.sha256).hexdigest().encode(),
            (self.headers.get("X-Forgejo-Signature") or "").encode())
        if ok:
            pathlib.Path("/data/trigger").write_text("x")
        self.send_response(204 if ok else 403)
        self.end_headers()

http.server.ThreadingHTTPServer(("", 8000), Hook).serve_forever()
