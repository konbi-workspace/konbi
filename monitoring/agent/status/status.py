#!/usr/bin/python3
"""One JSON line about this machine for the monitoring page: last backup, what happened in the last 24 h (sign-ins,
bans, restarts) and what may need doing. Run every minute; the line goes to journald and from there to the page."""
import collections as C, datetime as D, glob, json, os, re, shutil, subprocess, time
now = time.time()
def run(*a):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=25).stdout
    except Exception: return ""
out = {"st1": 1}

# Backup: what the nightly job wrote ("ok <date>" or "failed: why").
out["backup"] = None
for p in ("/srv/backup/ram/STATUS", "/srv/backup/STATUS"):
    if os.path.isfile(p):
        s = open(p).read().strip(); b = {"ok": s.startswith("ok"), "at": int(os.path.getmtime(p)), "why": ""}
        if not b["ok"]: b["why"] = s.removeprefix("failed:").strip()[:200]
        out["backup"] = b; break

# Successful SSH sign-ins, grouped; failed ones of the last hour (for the map).
logins, recent = {}, []
p = subprocess.Popen(["journalctl", "-t", "sshd", "-t", "sshd-session", "-o", "json", "--output-fields=MESSAGE", "--since", "24 hours ago", "--no-pager", "-q"], stdout=subprocess.PIPE)
ok = re.compile(r"Accepted (\S+) for (\S+) from (\S+)")
ko = re.compile(r"(?:Invalid user \S* from (\S+)|Failed password for (?!invalid user)\S+ from (\S+)|Connection (?:closed|reset) by authenticating user \S+ (\S+))")
for line in p.stdout:
    try: d = json.loads(line)
    except ValueError: continue
    m = d.get("MESSAGE")
    if not isinstance(m, str): continue
    t = int(d["__REALTIME_TIMESTAMP"]) // 1000000
    a = ok.match(m)
    if a:
        k = (a[2], a[3], "clé" if a[1] == "publickey" else "mot de passe")
        e = logins.setdefault(k, {"user": k[0], "ip": k[1], "how": k[2], "n": 0, "at": t}); e["n"] += 1; e["at"] = max(e["at"], t)
    elif now - t < 3600:
        f = ko.match(m)
        if f: recent.append(next(x for x in f.groups() if x))
p.wait()
out["logins"] = sorted(logins.values(), key=lambda e: -e["at"])[:40]
try:
    import maxminddb
    db = maxminddb.open_database("/var/lib/konbi/dbip-country.mmdb"); cc = C.Counter()
    for ip, n in C.Counter(recent).items():
        cc[(db.get(ip) or {}).get("country", {}).get("iso_code") or "??"] += n
    out["hour"] = cc.most_common(30)
except Exception: out["hour"] = []

# Addresses fail2ban blocked.
bans = []
if os.path.isfile("/var/log/fail2ban.log"):
    for line in open("/var/log/fail2ban.log", errors="replace"):
        m = re.match(r"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d),.* NOTICE\s+\[\S+\] Ban (\S+)", line)
        if m:
            t = int(time.mktime(time.strptime(m[1], "%Y-%m-%d %H:%M:%S")))
            if now - t < 86400 and m[2] != "203.0.113.99": bans.append({"ip": m[2], "at": t})
out["bans"] = bans[-40:]

# Containers started in the last 24 h.
starts = []
ids = run("docker", "ps", "-q").split()
if ids:
    for line in run("docker", "inspect", "-f", "{{.Name}} {{.State.StartedAt}}", *ids).splitlines():
        name, _, ts = line.partition(" ")
        try: t = int(D.datetime.fromisoformat(ts[:19] + "+00:00").timestamp())
        except ValueError: continue
        if now - t < 86400: starts.append({"name": name.lstrip("/"), "at": t})
out["starts"] = sorted(starts, key=lambda e: -e["at"])
out["boot"] = int(now - float(open("/proc/uptime").read().split()[0]))

# What may need doing.
def ver(s): return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", s)]
run_k = os.uname().release
flavour = "-cloud-amd64" if "cloud" in run_k else "-amd64"
kernels = [k for k in (f[len("/boot/vmlinuz-"):] for f in glob.glob("/boot/vmlinuz-*")) if k.endswith(flavour) and ("cloud" in k) == ("cloud" in run_k)]
newest = max(kernels, key=ver, default=run_k)
out["reboot"] = newest if ver(newest) > ver(run_k) else ("oui" if os.path.exists("/run/reboot-required") else "")
cache = "/var/lib/konbi/security-updates"
if not os.path.exists(cache) or now - os.path.getmtime(cache) > 3600:
    sim = run("apt-get", "-s", "upgrade")
    os.makedirs("/var/lib/konbi", exist_ok=True)
    open(cache, "w").write(str(sum(1 for l in sim.splitlines() if l.startswith("Inst") and "ecurity" in l)))
out["updates"] = int(open(cache).read() or 0)
du = shutil.disk_usage("/"); out["disk"] = round(du.used / du.total * 100)
out["failed"] = [l.split()[0] for l in run("systemctl", "--failed", "--no-legend", "--plain").splitlines() if l.strip()][:10]
print(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
