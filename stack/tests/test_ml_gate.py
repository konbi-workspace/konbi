"""ml-gate answers /ping alone, and a call waits for machine learning, notes the wake, then passes on."""
import http.server, os, sys, tempfile, threading, time, unittest, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ml-gate"))


class Up(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.send_header("Content-Length", "4"); self.end_headers(); self.wfile.write(b"pong")
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200); self.send_header("Content-Length", str(len(body) + 3)); self.end_headers(); self.wfile.write(b"ok:" + body)


class Gate(unittest.TestCase):
    def test_wake_and_forward(self):
        d = tempfile.mkdtemp()
        os.environ["ML_WAKE"] = os.path.join(d, "want")
        os.environ["ML_UPSTREAM"] = "127.0.0.1:38999"
        import gate
        srv = gate.Server(("127.0.0.1", 38003), gate.Gate)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:38003"
        self.assertEqual(urllib.request.urlopen(base + "/ping", timeout=5).read(), b"pong")
        self.assertFalse(os.path.exists(gate.WANT), "/ping must not wake machine learning")
        up = http.server.ThreadingHTTPServer(("127.0.0.1", 38999), Up)   # comes up after the call began
        threading.Timer(2.5, lambda: threading.Thread(target=up.serve_forever, daemon=True).start()).start()
        r = urllib.request.urlopen(urllib.request.Request(base + "/predict", data=b"hello"), timeout=20)
        self.assertEqual(r.read(), b"ok:hello")
        self.assertTrue(os.path.exists(gate.WANT))
        up.shutdown(); srv.shutdown()


if __name__ == "__main__":
    unittest.main()
