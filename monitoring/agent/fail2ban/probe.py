#!/usr/bin/python3
"""Writes fail2ban's state as one JSON line on stdout; run each minute by konbi-fail2ban.timer, so it lands in journald."""
import json, re, subprocess
def run(*a): return subprocess.run(["fail2ban-client", *a], capture_output=True, text=True, timeout=20)
out = {"f2b": 1, "active": False, "jails": []}
r = run("status")
if r.returncode == 0:
    out["active"] = True
    m = re.search(r"Jail list:\s*(.*)", r.stdout)
    for name in filter(None, (x.strip() for x in (m[1] if m else "").split(","))):
        s = run("status", name).stdout
        num = lambda label: int((re.search(label + r":\s*(\d+)", s) or [0, 0])[1])
        ips = (re.search(r"Banned IP list:\s*(.*)", s) or ["", ""])[1].split()
        out["jails"].append({"name": name, "failed": num("Total failed"), "banned": num("Currently banned"),
                             "total": num("Total banned"), "ips": ips[:40]})
print(json.dumps(out))
