#!/usr/bin/python3
"""One JSON line about the failed SSH sign-ins of the last 7 days: how many, when, from which countries and addresses,
on which account names. Run by konbi-ssh-attempts.timer; the line goes to journald and from there to the monitoring page.
Countries come from a local DB-IP Lite file (CC BY 4.0, https://db-ip.com): no address leaves the machine."""
import collections as C, json, re, subprocess, time
now = time.time()
pat = re.compile(r"(?:Invalid user (\S*) from (\S+)|Failed password for (?!invalid user)(\S+) from (\S+)|Connection (?:closed|reset) by authenticating user (\S+) (\S+))")
ips, users = C.Counter(), C.Counter(); days, hours = [0] * 7, [0] * 24
p = subprocess.Popen(["journalctl", "-t", "sshd", "-t", "sshd-session", "-o", "json", "--output-fields=MESSAGE", "--since", "7 days ago", "--no-pager", "-q"], stdout=subprocess.PIPE)
for line in p.stdout:
    try: d = json.loads(line)
    except ValueError: continue
    m = d.get("MESSAGE"); m = pat.match(m) if isinstance(m, str) else None
    if not m: continue
    g = m.groups(); user, ip = next((g[i], g[i + 1]) for i in (0, 2, 4) if g[i + 1])
    age = now - int(d["__REALTIME_TIMESTAMP"]) / 1e6
    ips[ip] += 1; users[(user or "(vide)")[:32]] += 1
    days[6 - min(6, int(age // 86400))] += 1
    if age < 86400: hours[23 - int(age // 3600)] += 1
p.wait()
try:
    import maxminddb
    db = maxminddb.open_database("/var/lib/konbi/dbip-country.mmdb")
except Exception: db = None
def country(ip):
    try: return (db.get(ip) or {}).get("country", {}).get("iso_code") or "??"
    except Exception: return "??"
countries = C.Counter()
for ip, n in ips.items(): countries[country(ip)] += n
print(json.dumps({"ssh": 1, "d7": sum(days), "h24": sum(hours), "n_ips": len(ips), "days": days, "hours": hours,
    "countries": countries.most_common(40), "users": users.most_common(15),
    "top": [[ip, country(ip), n] for ip, n in ips.most_common(15)]}, separators=(",", ":")))
