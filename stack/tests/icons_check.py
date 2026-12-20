"""Run by test_icons.sh, inside the stack's network."""
import hashlib, http.client, json, os, re, socket, ssl, sys, time
from urllib.parse import urljoin, urlsplit

class Site(http.client.HTTPSConnection):
    """A request for host.icons.test, sent to the test's Caddy."""
    def connect(self):
        sock = socket.create_connection((os.environ["PROXY"], 443), self.timeout)
        self.sock = ssl._create_unverified_context().wrap_socket(sock, server_hostname=self.host)

def get(host, path, follow=0):
    c = Site(host + ".icons.test", timeout=15)
    c.request("GET", path)
    r = c.getresponse()
    body, status, location = r.read(), r.status, r.headers.get("Location")
    c.close()
    if follow and status in (301, 302, 307, 308):
        return get(host, urlsplit(urljoin(path, location)).path, follow - 1)
    return status, body, path

for attempt in range(30):
    try:
        get("auth", "/favicon.ico"); break
    except OSError:
        time.sleep(1)

routes, site = [], None
for line in open("/Caddyfile"):
    if m := re.match(r"^([a-z]+)\.\{\$BASE_DOMAIN\} \{", line):
        site = m[1]
    elif m := re.match(r"\s+import icon (\S+) (\S+)", line):
        routes.append((site, m[1], m[2]))
failed = []
for host, path, name in routes:
    status, body, _ = get(host, path)
    if status != 200 or body != open("/icons/" + name, "rb").read():
        failed.append(f"{host}{path}: {status}, not icons/{name}")
print(f"{len(routes) - len(failed)} of {len(routes)} icon paths serve konbi's file")

# What the apps themselves name: their start pages' icon links and manifests (LLDAP's is behind
# the sign-in and names none).
known = {(h, p) for h, p, _ in routes}
for host, start in (("auth", "/"), ("mail", "/en/login"), ("stalwart", "/admin/"), ("stalwart", "/account/"), ("docs", "/"),
                    ("draw", "/"), ("photos", "/auth/login"), ("files", "/web/client/pubshares/none/browse")):
    status, body, path = get(host, start, follow=3)
    named = []
    for tag in re.findall(r"<link\b[^>]*>", body.decode(errors="replace")):
        rel, href = re.search(r'rel=["\']([^"\']+)', tag), re.search(r'href=["\']([^"\']+)', tag)
        if rel and href and re.search(r"icon|manifest", rel[1]):
            url = urlsplit(urljoin(path, href[1])).path
            if rel[1] != "manifest":
                named.append(url); continue
            s, data, _ = get(host, url)
            if s == 200:
                d = json.loads(data)
                icons = d.get("icons", []) + [i for x in d.get("shortcuts", []) for i in x.get("icons", [])]
                named += [urlsplit(urljoin(url, i["src"])).path for i in icons]
    missed = sorted({u for u in named if (host, u) not in known})
    print(f"{host}{start}: {status}, names {len(set(named))} icons" + (f", NOT konbi's: {missed}" if missed else ""))
    failed += [f"{host}{u} is the app's own icon" for u in missed]
sys.exit("\n".join(failed) if failed else 0)
