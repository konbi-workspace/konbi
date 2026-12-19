#!/usr/bin/env python3
"""The weekly security report of konbi: the news that concerns the stack, and an audit of the
servers, mailed to the person in charge. Runs on the build server (systemd timer).

  report.py            make the report and mail it
  report.py --print    make it and print it; nothing is mailed or remembered
"""
import json, os, re, subprocess, sys, urllib.request, xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.expanduser("~/.local/state/konbi-veille")
CONFIG = os.path.expanduser("~/.config/konbi/veille.json")   # {"hosts": {name: [ssh args] or null}, "mail": [command]}
AGENT = {"User-Agent": "veille/1.0"}

# The stack's parts: what their releases are read from, and the image their version is read in.
PARTS = {
    "Stalwart": ("github.com/stalwartlabs/stalwart", "stalwart"), "Authelia": ("github.com/authelia/authelia", "authelia"),
    "Caddy": ("github.com/caddyserver/caddy", "caddy"), "LLDAP": ("github.com/lldap/lldap", "lldap"),
    "SFTPGo": ("github.com/drakkan/sftpgo", "sftpgo"), "Immich": ("github.com/immich-app/immich", "immich-server"),
    "Vaultwarden": ("github.com/dani-garcia/vaultwarden", "vaultwarden"), "Memos": ("github.com/usememos/memos", "memos"),
    "Miniflux": ("github.com/miniflux/v2", "miniflux"), "Zerobyte": ("github.com/nicotsx/zerobyte", "zerobyte"),
    "WG Portal": ("github.com/h44z/wg-portal", "wg-portal"), "Forgejo": ("codeberg.org/forgejo/forgejo", "forgejo"),
    "Gatus": ("github.com/TwiN/gatus", "gatus"), "Beszel": ("github.com/henrygd/beszel", "beszel"),
    "Bulwark (amont)": ("github.com/bulwarkmail/webmail", None),
}
WORDS = re.compile(r"\b(stalwart|authelia|caddy|lldap|sftpgo|immich|vaultwarden|forgejo|wireguard|miniflux|jitsi|debian|"
                   r"noyau linux|linux kernel|openssh|openssl|docker|containerd|runc|postgresql|redis|valkey|next\.js|node\.js)\b", re.I)


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40) as r:
        return r.read(8_000_000)


def feed(data, since):
    """[(title, link, text)] of an RSS or Atom feed, newer than `since`."""
    out = []
    for item in ET.fromstring(data).iter():
        if item.tag.split("}")[-1] not in ("item", "entry"): continue
        f = {}
        for c in item:
            name = c.tag.split("}")[-1]
            f[name] = c.get("href") if name == "link" and c.get("href") else "".join(c.itertext())
        date = f.get("pubDate") or f.get("updated") or f.get("published")
        if not date: continue
        when = parsedate_to_datetime(date) if "," in date else datetime.fromisoformat(date.replace("Z", "+00:00"))
        if when >= since:
            out.append((f.get("title", "").strip(), f.get("link", "").strip(), f.get("content") or f.get("description") or ""))
    return out


def watch(since, get=fetch):
    out, failed = {"exploited": [], "certfr": [], "releases": []}, []
    try:
        kev = json.loads(get("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"))
        for v in kev["vulnerabilities"]:
            if v["dateAdded"] >= since.date().isoformat():
                name = f"{v['vendorProject']} {v['product']}"
                out["exploited"].append((v["cveID"], name, v["vulnerabilityName"], bool(WORDS.search(name))))
    except Exception:
        failed.append("CISA (failles exploitées)")
    for kind in ("alerte", "avis"):
        try:
            for title, link, _ in feed(get(f"https://www.cert.ssi.gouv.fr/{kind}/feed/"), since):
                if kind == "alerte" or WORDS.search(title): out["certfr"].append((kind, title, link))
        except Exception:
            failed.append(f"CERT-FR ({kind})")
    for name, (repo, _) in PARTS.items():
        try:
            ext = "atom" if repo.startswith("github") else "rss"
            for title, link, text in feed(get(f"https://{repo}/releases.{ext}"), since):
                if re.search(r"-(rc|beta|alpha|dev)", title, re.I): continue
                out["releases"].append((name, title, link, bool(re.search(r"\b(security|CVE-\d|GHSA-)", text, re.I))))
        except Exception:
            failed.append(f"versions de {name}")
    return out, failed


def audit(args):
    """One server's facts: `args` are ssh's, null is this machine."""
    cmd = ["sudo", "-n", "/usr/local/sbin/konbi-audit"] if args is None else ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", *args]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=240, check=True)
    return json.loads(r.stdout)


def scan(image):
    """(critical, high) that have a fix, by Grype; None if the image cannot be read from here."""
    local = subprocess.run(["docker", "image", "inspect", image], capture_output=True).returncode == 0
    cmd = ["docker", "run", "--rm", "-v", "grype-db:/db", "-e", "GRYPE_DB_CACHE_DIR=/db"]
    if local: cmd += ["-v", "/var/run/docker.sock:/var/run/docker.sock"]
    cmd += ["anchore/grype:latest", ("docker:" if local else "registry:") + image, "-o", "json", "-q"]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=600, check=True)
        found = {(m["vulnerability"]["id"], m["artifact"]["name"]): m["vulnerability"]["severity"]
                 for m in json.loads(r.stdout)["matches"] if m["vulnerability"].get("fix", {}).get("state") == "fixed"}
    except Exception:
        return None
    return sum(s == "Critical" for s in found.values()), sum(s == "High" for s in found.values())


def image_lines(hosts, scanner=scan):
    images = sorted({c["image"] for h in hosts.values() for c in h.get("containers", []) if c["status"] == "running"})
    found = {i: scanner(i) for i in images}
    worst = sorted(((c, h, i) for i, r in found.items() if r for c, h in [r] if c), reverse=True)
    unread = [i.split("@")[0] for i, r in found.items() if r is None]
    out = ["", "IMAGES EN SERVICE (failles qui ont un correctif)", "",
           f"{len(images) - len(unread)} analysées, {len(worst)} avec des failles critiques."]
    out += [f"  {c:4} critiques {h:5} hautes  {i.split('@')[0]}" for c, h, i in worst[:12]]
    if unread: out.append(f"  NON analysées (construites sur un serveur) : {', '.join(unread)}")
    return out


def findings(h):
    """(to do, to watch) for one server."""
    todo, note = [], []
    u = h.get("updates")
    if u is None: note.append("mises à jour : impossible à lire")
    else:
        if u["security"]: todo.append(f"{len(u['security'])} mise(s) à jour de sécurité : {', '.join(u['security'][:8])}")
        if u["lists_age_days"] > 7: todo.append(f"liste des paquets vieille de {u['lists_age_days']} jours")
        if u["all"] > len(u["security"]): note.append(f"{u['all'] - len(u['security'])} autre(s) mise(s) à jour")
    if h["kernel"]["reboot"]: todo.append(f"redémarrage nécessaire (noyau en service {h['kernel']['running']})")
    s = h["ssh"]
    if s.get("passwordauthentication") == "yes": todo.append("SSH accepte les mots de passe")
    if s.get("permitrootlogin") == "yes": todo.append("SSH accepte root avec un mot de passe")
    if h["failed_units"]: todo.append("services système en échec : " + ", ".join(h["failed_units"]))
    bad = [c["name"] for c in h["containers"] if c["status"] == "restarting"
           or (c["status"] == "running" and c["health"] == "unhealthy")]
    if bad: todo.append("conteneurs en panne : " + ", ".join(bad))
    off = [c["name"] for c in h["containers"] if c["status"] == "exited" and c["restart"] in ("always", "unless-stopped")]
    if off: note.append("conteneurs arrêtés (à la demande, ou tombés) : " + ", ".join(off))
    if h["open_secrets"]: todo.append("fichiers de secrets lisibles par tous : " + ", ".join(h["open_secrets"]))
    if h["disk_percent"] >= 80: todo.append(f"disque rempli à {h['disk_percent']} %")
    if not h["jails"]: todo.append("fail2ban ne surveille rien")
    priv = [c["name"] for c in h["containers"] if c["privileged"] and c["status"] == "running"]
    if priv: note.append("conteneurs avec tous les droits : " + ", ".join(priv))
    sock = [c["name"] for c in h["containers"] if c["socket"] and c["status"] == "running"]
    if sock: note.append("conteneurs qui atteignent Docker : " + ", ".join(sock))
    return todo, note


def changes(before, now):
    """What appeared or went since last week: the sign of something nobody did."""
    out = []
    for key, what in (("ports", "port ouvert"), ("keys", "clé SSH"), ("shells", "compte avec terminal")):
        old, new = set(before.get(key, [])), set(now.get(key, []))
        out += [f"+ {what} : {x}" for x in sorted(new - old)] + [f"- {what} : {x}" for x in sorted(old - new)]
    return out


def running(hosts):
    """{image's short name: version} of the containers that run."""
    out = {}
    for h in hosts.values():
        for c in h.get("containers", []):
            image = c["image"].split("@")[0]
            name, _, tag = image.rpartition(":") if ":" in image.split("/")[-1] else (image, "", "")
            if c["status"] == "running": out[name.split("/")[-1]] = tag or "?"
    return out


def render(hosts, errors, before, news, failed, today, images=()):
    lines, total = [], 0
    for name, h in hosts.items():
        todo, note = findings(h)
        total += len(todo)
        lines += [f"", f"== {name} — {h['os']}, disque {h['disk_percent']} %"]
        lines += [f"  À FAIRE  {x}" for x in todo] or ["  Rien à faire."]
        lines += [f"  à noter  {x}" for x in note]
        if name not in before: lines.append("  Premier passage : sert de référence pour la semaine prochaine.")
        else: lines += [f"  CHANGÉ   {x}" for x in changes(before[name], h)] or ["  Ports, clés et comptes : rien n'a changé."]
    for name, why in errors.items():
        lines += ["", f"== {name}", f"  NON AUDITÉ : {why}"]
    head = [f"Rapport de sécurité konbi, {today:%d/%m/%Y}", "",
            f"{total} point(s) à traiter, {len(hosts)} serveur(s) audité(s)" + (f", {len(errors)} NON audité(s)" if errors else "") + "."]
    out = head + lines + ["", "", "VEILLE (7 derniers jours)", ""]
    mine = [v for v in news["exploited"] if v[3]]
    out.append(f"Failles exploitées dans la nature (CISA) : {len(news['exploited'])} ajoutées, {len(mine)} touchant nos briques.")
    out += [f"  ! {v[0]} {v[1]} — {v[2]}" for v in mine]
    out += ["", "CERT-FR (alertes, et avis sur nos briques) :"]
    out += [f"  [{k}] {t}\n      {l}" for k, t, l in news["certfr"][:15]] or ["  Rien."]
    if len(news["certfr"]) > 15: out.append(f"  … et {len(news['certfr']) - 15} autres.")
    versions = running(hosts)
    out += ["", "Nouvelles versions de nos briques (! = parle de sécurité) :"]
    out += [f"  {'!' if sec else ' '} {n} : {t} (en service : {versions.get(PARTS[n][1], '?')})\n      {l}"
            for n, t, l, sec in news["releases"]] or ["  Aucune."]
    if failed: out += ["", "SOURCES NON LUES : " + ", ".join(failed) + ". Leur absence ne veut pas dire « rien »."]
    out += images
    out += ["", "Limites : audit de configuration depuis l'intérieur, pas un test d'intrusion ; les failles",
            "atteignables dans les images ne sont pas distinguées des autres."]
    return f"Sécurité : {total} point(s) à traiter" + (" + serveur non audité" if errors else ""), "\n".join(out) + "\n"


def main():
    with open(CONFIG) as f: config = json.load(f)
    hosts, errors = {}, {}
    for name, args in config["hosts"].items():
        try: hosts[name] = audit(args)
        except Exception as e: errors[name] = f"{type(e).__name__} {getattr(e, 'stderr', '') or ''}".strip()[:300]
    last = os.path.join(STATE, "last.json")
    try:
        with open(last) as f: before = json.load(f)
    except (OSError, ValueError):
        before = {}
    today = datetime.now(timezone.utc)
    news, failed = watch(today - timedelta(days=7))
    subject, text = render(hosts, errors, before, news, failed, today, image_lines(hosts))
    if "--print" in sys.argv: return print(subject, text, sep="\n\n")
    subprocess.run([*config["mail"], "send", subject, "--signature", "Veille de sécurité"], input=text, text=True, check=True, timeout=180)
    os.makedirs(STATE, mode=0o700, exist_ok=True)
    with open(last, "w") as f: json.dump({**before, **hosts}, f)
    with open(os.path.join(STATE, f"{today:%Y-%m-%d}.txt"), "w") as f: f.write(text)


if __name__ == "__main__":
    main()
