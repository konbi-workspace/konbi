#!/usr/bin/env python3
"""What a konbi server says about its own security, as JSON. Reads only, changes nothing.
Installed as /usr/local/sbin/konbi-audit and run by root (see install.sh)."""
import glob, json, os, pwd, re, shutil, subprocess, time


def run(*cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None


def updates():
    out = run("apt-get", "-s", "-o", "Debug::NoLocking=1", "upgrade")
    if out is None: return None
    inst = [l for l in out.splitlines() if l.startswith("Inst ")]
    stamp = "/var/lib/apt/periodic/update-success-stamp"
    lists = stamp if os.path.exists(stamp) else "/var/lib/apt/lists"
    return {"all": len(inst), "security": sorted(l.split()[1] for l in inst if "security" in l.lower()),
            "lists_age_days": int((time.time() - os.path.getmtime(lists)) / 86400)}


def kernel():
    found = sorted((p.split("vmlinuz-")[1] for p in glob.glob("/boot/vmlinuz-*")),
                   key=lambda v: [int(n) for n in re.findall(r"\d+", v)])
    now = os.uname().release
    return {"running": now, "reboot": os.path.exists("/run/reboot-required") or bool(found and found[-1] != now)}


def ports():
    """What listens beyond this machine itself."""
    seen = set()
    for proto, flag in (("tcp", "-tlnpH"), ("udp", "-ulnpH")):
        for line in (run("ss", flag) or "").splitlines():
            f = line.split()
            addr, port = f[3].rsplit(":", 1)
            if addr.startswith(("127.", "[::1]", "[fe80")) or "%lo" in addr: continue
            name = re.search(r'\(\("([^"]+)"', line)
            name = name.group(1) if name else "?"
            if proto == "udp" and name != "docker-proxy" and int(port) >= 32768: continue  # a client's passing port
            seen.add(f"{port}/{proto} {name}")
    return sorted(seen, key=lambda s: (int(s.split("/")[0]), s))


def ssh():
    conf = dict(l.split(" ", 1) for l in (run("sshd", "-T") or "").splitlines() if " " in l)
    return {k: conf.get(k) for k in ("passwordauthentication", "permitrootlogin", "kbdinteractiveauthentication")}


def accounts():
    shells, keys = [], []
    for u in pwd.getpwall():
        if u.pw_shell.endswith(("nologin", "false", "sync")): continue
        shells.append(u.pw_name + (" (uid 0)" if u.pw_uid == 0 else ""))
        path = os.path.join(u.pw_dir, ".ssh", "authorized_keys")
        if not os.path.isfile(path): continue
        with open(path, errors="replace") as f:
            for line in f:
                if not line.strip() or line.startswith("#"): continue
                out = subprocess.run(["ssh-keygen", "-lf", "-"], input=line, capture_output=True, text=True).stdout.split()
                if len(out) > 1:
                    keys.append(f"{u.pw_name} {out[1]} {' '.join(out[2:-1])}" + (" [commande imposée]" if 'command="' in line else ""))
    return sorted(shells), sorted(keys)


def containers():
    ids = (run("docker", "ps", "-aq") or "").split()
    if not ids: return []
    out = []
    for c in json.loads(run("docker", "inspect", *ids) or "[]"):
        state, host = c["State"], c["HostConfig"]
        out.append({"name": c["Name"].lstrip("/"), "image": c["Config"]["Image"], "status": state["Status"],
                    "health": (state.get("Health") or {}).get("Status"), "restart": host["RestartPolicy"]["Name"],
                    "privileged": host["Privileged"],
                    "socket": any(m.get("Source", "").endswith("docker.sock") for m in c.get("Mounts", []))})
    return sorted(out, key=lambda c: c["name"])


def open_secrets():
    """Files of secrets that any account on the machine can read (their names only)."""
    found = []
    for root in ("/opt", "/home", "/srv"):
        for pattern in ("*/.env", "*/*/.env", "*/*/*/.env", "*/*.env", "*/*/*.env"):
            for p in glob.glob(f"{root}/{pattern}"):
                if os.path.isfile(p) and os.stat(p).st_mode & 0o004: found.append(p)
    return sorted(set(found))


def main():
    shells, keys = accounts()
    disk = shutil.disk_usage("/")
    jails = run("fail2ban-client", "status") or ""
    m = re.search(r"Jail list:\s*(.*)", jails)
    print(json.dumps({
        "os": next((l.split("=", 1)[1].strip().strip('"') for l in open("/etc/os-release") if l.startswith("PRETTY_NAME=")), "?"),
        "updates": updates(), "kernel": kernel(), "ports": ports(), "ssh": ssh(), "shells": shells, "keys": keys,
        "failed_units": [l.split()[0] for l in (run("systemctl", "--failed", "--plain", "--no-legend") or "").splitlines()],
        "containers": containers(), "open_secrets": open_secrets(),
        "disk_percent": round(100 * disk.used / disk.total), "jails": [j.strip() for j in m.group(1).split(",") if j.strip()] if m else [],
    }))


if __name__ == "__main__":
    main()
