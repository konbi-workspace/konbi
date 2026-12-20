"""The PDF shrinker itself (README, "Shrinking PDFs"): Ghostscript behind one route, in a
container of its own, because it reads whatever file a person hands it. No secrets, no way
out: it sits on a network where only sftpgo-hooks (shrink.py) is.

POST /shrink?level=light|medium|strong   body: a PDF   -> 200 the rewritten PDF
                                                          422 {error: damaged|timeout}
One at a time. Ghostscript (AGPL-3.0, Debian's package) is run as a program, unchanged."""
import json, os, shutil, subprocess, tempfile, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

# Ghostscript's own presets: pictures down to about 300, 150 and 72 dots per inch.
LEVELS = {"light": "/printer", "medium": "/ebook", "strong": "/screen"}
LIMIT = 200 * 1024 * 1024
SECONDS = int(os.environ.get("SHRINK_SECONDS", "240"))
_one = threading.Lock()

class Failed(Exception):
    pass

def run(args):
    try: return subprocess.run(["gs", "-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", *args], capture_output=True, timeout=SECONDS)
    except subprocess.TimeoutExpired: raise Failed("timeout")

def pages(path):
    """How many pages Ghostscript reads in the file."""
    done = run(["-dNODISPLAY", f"--permit-file-read={path}", "-c", f"({path}) (r) file runpdfbegin pdfpagecount = quit"])
    last = done.stdout.split()[-1:] or [b""]
    if done.returncode or not last[0].isdigit() or not int(last[0]): raise Failed("damaged")
    return int(last[0])

def shrink(source, result, level):
    """Rewrite `source` as `result`. A result that lost pages, or a file that can't be read
    (damaged, or locked with a password), fails."""
    before = pages(source)
    done = run(["-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6", f"-dPDFSETTINGS={LEVELS[level]}",
                "-dDetectDuplicateImages=true", "-dAutoRotatePages=/None", f"-sOutputFile={result}", source])
    if done.returncode or not os.path.isfile(result) or pages(result) != before: raise Failed("damaged")

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-shrink"
    timeout = 120

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": super().log_request(code, size)

    def refuse(self, code, error):
        raw = json.dumps({"error": error}).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        self.refuse(200 if self.path == "/healthz" else 404, "")

    def do_POST(self):
        url = urlsplit(self.path)
        level = parse_qs(url.query).get("level", [""])[0]
        size = int(self.headers.get("Content-Length") or 0)
        if url.path != "/shrink" or level not in LEVELS or size <= 0: return self.refuse(400, "bad request")
        if size > LIMIT: return self.refuse(413, "too large")
        with _one, tempfile.TemporaryDirectory() as folder:
            source, result = folder + "/in.pdf", folder + "/out.pdf"
            with open(source, "wb") as f:
                left = size
                while left:
                    piece = self.rfile.read(min(left, 1 << 20))
                    if not piece: return
                    f.write(piece); left -= len(piece)
            try: shrink(source, result, level)
            except Failed as e: return self.refuse(422, str(e))
            self.send_response(200); self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Length", str(os.path.getsize(result))); self.end_headers()
            with open(result, "rb") as f: shutil.copyfileobj(f, self.wfile)

if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8007), Handler).serve_forever()
