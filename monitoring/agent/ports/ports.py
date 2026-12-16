#!/usr/bin/python3
"""One JSON line: new connections from the Internet over the last 24 h, per port and per country, from the counters of
the nftables table konbi_watch (install.sh; it only counts). Run every 5 minutes; the line goes to journald."""
import collections as C, json, os, subprocess, time
STATE = "/var/lib/konbi/ports.json"
def read_sets():
    out = {}
    d = json.loads(subprocess.check_output(["nft", "-j", "list", "table", "inet", "konbi_watch"]))
    for x in d["nftables"]:
        s = x.get("set")
        if not s: continue
        out[s["name"]] = {str(e["elem"]["val"]): e["elem"]["counter"]["packets"] for e in s.get("elem", []) if isinstance(e, dict) and "elem" in e}
    return out
def listening(flag):
    out = set()
    for line in subprocess.check_output(["ss", "-H", "-ln" + flag], text=True).splitlines():
        addr = line.split()[3]; host, _, port = addr.rpartition(":")
        if not host.startswith(("127.", "[::1]")) and port.isdigit(): out.add(port)
    return out
now = int(time.time())
try: st = json.load(open(STATE))
except Exception: st = {"since": now, "last": {}, "hours": {}}
cur = read_sets()
h = st["hours"].setdefault(str(now // 3600), {"tcp": {}, "udp": {}, "src": {}})
for name, key in (("tcp_ports", "tcp"), ("udp_ports", "udp"), ("src4", "src")):
    before = st["last"].get(name, {})
    for k, v in cur.get(name, {}).items():
        dlt = v - before.get(k, 0)
        if dlt < 0: dlt = v                                   # the table was reloaded
        if dlt: h[key][k] = h[key].get(k, 0) + dlt
st["last"] = cur
st["hours"] = {k: v for k, v in st["hours"].items() if int(k) > now // 3600 - 24}
os.makedirs("/var/lib/konbi", exist_ok=True)
json.dump(st, open(STATE + ".new", "w")); os.replace(STATE + ".new", STATE)
tot = {"tcp": C.Counter(), "udp": C.Counter(), "src": C.Counter()}
for b in st["hours"].values():
    for k in tot: tot[k].update(b[k])
try:
    import maxminddb
    db = maxminddb.open_database("/var/lib/konbi/dbip-country.mmdb")
except Exception: db = None
def country(ip):
    try: return (db.get(ip) or {}).get("country", {}).get("iso_code") or "??"
    except Exception: return "??"
cc = C.Counter()
for ip, n in tot["src"].items(): cc[country(ip)] += n
op = {"tcp": listening("t"), "udp": listening("u")}
ports = [[p, int(k), n, k in op[p]] for p in ("tcp", "udp") for k, n in tot[p].items()]
ports.sort(key=lambda r: -r[2])
opened = sum(r[2] for r in ports if r[3]); total = sum(r[2] for r in ports)
print(json.dumps({"ports24": 1, "since": st["since"], "total": total, "open": opened, "closed": total - opened,
    "n_ports": len(ports), "n_ips": len(tot["src"]), "top": ports[:25], "countries": cc.most_common(20)}, separators=(",", ":")))
