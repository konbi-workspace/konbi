"""Calls to Chatto: its operator socket (root over accounts) and its public API."""
import http.client, json, os, socket, urllib.error, urllib.request

URL = os.environ.get("CHAT_URL", "http://chatto:4000").rstrip("/")
SOCKET = os.environ.get("CHAT_OPERATOR_SOCKET", "/run/chat-op/operator.sock")
TIMEOUT = 20

class Error(Exception):
    """`status` is what the service answers to its own caller."""
    def __init__(self, message, status=502, code=""):
        super().__init__(message); self.status = status; self.code = code

class _Unix(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX); self.sock.settimeout(TIMEOUT); self.sock.connect(SOCKET)

def parse(raw):
    try: return json.loads(raw or b"{}")
    except ValueError: return {}

def operator(method, body):
    c = _Unix("localhost", timeout=TIMEOUT)
    try:
        c.request("POST", f"/api/connect/chatto.operator.v1.OperatorUserService/{method}", json.dumps(body),
                  {"Content-Type": "application/json", "Connect-Protocol-Version": "1"})
        r = c.getresponse(); data = parse(r.read())
    finally: c.close()
    if r.status != 200:
        raise Error(f"operator {method}: {r.status} {data.get('code')} {data.get('message')}", code=data.get("code", ""))
    return data

def api(path, body, token=None):
    """(status, answer) of a call to the public API."""
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request(URL + path, json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r: return r.status, parse(r.read())
    except urllib.error.HTTPError as e: return e.code, parse(e.read())

def get_user(user_id):
    """The account, or None when Chatto has none of this id."""
    try: return operator("GetUser", {"userId": user_id})["member"]["user"]
    except Error as e:
        if e.code == "not_found": return None
        raise

def exists(user_id):
    return get_user(user_id) is not None

def find_user(login):
    found = operator("ListUsers", {"search": login}).get("users") or []
    return next((m["user"] for m in found if m.get("user", {}).get("login", "").lower() == login.lower()), None)
