"""A server's first settings: asks for them, writes ../.env (secrets generated), keeps the logo
in ../brand. Run once, before scripts/up.sh:  python3 -I scripts/configure.py
Unattended: give the values as environment variables of the same names (BRAND_LOGO: a path to
an .svg or .png). An .env already set up is never changed."""
import getpass, os, re, shutil, socket, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
HOSTS = ("mail", "stalwart", "auth", "ldap", "files", "dav", "photos", "text", "draw")
RESERVED = {"mail", "files", "admin", "changeme", "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync",
            "group-albums", "mailer", "konbi-backups", "backup-reader", "postmaster", "webmaster", "info"}
DOMAIN = r"(?=.{4,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}"

def domain(v): return v.lower() if re.fullmatch(DOMAIN, v.lower()) and v.lower() != "example.com" else None
def brand(v): return v if 0 < len(v) <= 40 and not re.search(r'["$`\\\x00-\x1f]', v) else None
def team(v): return v if re.fullmatch(r"[a-z][a-z0-9-]{1,31}", v) and v not in RESERVED else None
def color(v): return v.lower() if re.fullmatch(r"#[0-9a-fA-F]{6}", v) else None
def logo(v): return v if not v or (v.lower().endswith((".svg", ".png")) and os.path.isfile(v)) else None
def directory(v): return v.lower() if v.lower() in ("open", "private") else None
def token(v): return v if re.fullmatch(r"[A-Za-z0-9_-]*", v) else None
def user(taken):
    return lambda v: v if re.fullmatch(r"[a-z][a-z0-9._-]{1,31}", v) and v not in RESERVED | {taken} else None

def ask(env, tty, key, question, check, default=None, secret=False):
    """The value of `key`: from the environment, else asked until it passes `check`."""
    if key in env or not tty:
        raw = env.get(key, default)
        if raw is None: sys.exit(f"{key}: not set (no terminal to ask on)")
        value = check(raw.strip())
        if value is None: sys.exit(f"{key}: not accepted" + ("" if secret else f": {raw}"))
        return value
    while True:
        shown = f" [{default}]" if default else ""
        raw = (getpass.getpass if secret else input)(f"{question}{shown}: ").strip() or (default or "")
        value = check(raw)
        if value is not None: return value
        print("  not accepted, try again")

def settings(env, tty):
    """What to write in .env, and the logo's path ('' for none)."""
    s = {}
    s["BASE_DOMAIN"] = ask(env, tty, "BASE_DOMAIN", "Domain of the apps (mail., files., ... under it)", domain)
    s["MAIL_DOMAIN"] = ask(env, tty, "MAIL_DOMAIN", "Domain of the mail addresses", domain, s["BASE_DOMAIN"])
    s["BRAND_NAME"] = ask(env, tty, "BRAND_NAME", "Your brand: the name people see", brand)
    s["TEAM_NAME"] = ask(env, tty, "TEAM_NAME", "Everyone's group and shared address (<name>@)", team, "team")
    s["DIRECTORY"] = ask(env, tty, "DIRECTORY", "Directory: open (everyone sees everyone) or private (only people sharing a group)", directory, "open")
    s["ADMIN_USER"] = ask(env, tty, "ADMIN_USER", "Your username (the first administrator)", user(s["TEAM_NAME"]))
    s["BRAND_COLOR"] = ask(env, tty, "BRAND_COLOR", "Brand color (dark: launch screen and icon ground)", color, "#0f172a")
    path = ask(env, tty, "BRAND_LOGO", "Logo, a square .svg or .png (empty: the name's first letter)", logo, "")
    s["CLOUDFLARE_API_TOKEN"] = ask(env, tty, "CLOUDFLARE_API_TOKEN", "Cloudflare token for automatic DNS records (empty: by hand)", token, "", secret=True)
    s["LDAP_BASE_DN"] = ",".join(f"dc={part}" for part in s["MAIL_DOMAIN"].split("."))
    s["ICONS_DIR"] = "./brand/icons"
    return s, path

def render(template, s):
    """.env.example with these settings in place of its lines."""
    out = template
    for key, value in s.items():
        if key in ("BRAND_NAME", "BRAND_COLOR"): value = f'"{value}"'
        if not value: continue
        line = re.compile(rf"^(# )?{key}=.*$", re.M)
        out, n = line.subn(lambda m: f"{key}={value}", out, count=1)
        if not n: out = out.rstrip("\n") + f"\n{key}={value}\n"
    return out

def configured(path):
    if not os.path.exists(path): return False
    with open(path) as f: m = re.findall(r"^BASE_DOMAIN=([^#\s]*)", f.read(), re.M)
    return bool(m) and m[-1] not in ("", "example.com")

def missing_names(base):
    out = []
    for host in HOSTS:
        try: socket.getaddrinfo(f"{host}.{base}", 443)
        except OSError: out.append(f"{host}.{base}")
    return out

def main():
    path = os.path.join(ROOT, ".env")
    if configured(path): sys.exit(".env is already set up: change it by hand (README, \"Install\")")
    s, logo_path = settings(os.environ, sys.stdin.isatty())
    with open(os.path.join(ROOT, ".env.example")) as f: text = render(f.read(), s)
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: f.write(text)
    os.chmod(path, 0o600)
    if logo_path:
        os.makedirs(os.path.join(ROOT, "brand"), exist_ok=True)
        ext = logo_path.lower().rsplit(".", 1)[1]
        for old in ("svg", "png"):
            if os.path.exists(os.path.join(ROOT, "brand", f"logo.{old}")): os.remove(os.path.join(ROOT, "brand", f"logo.{old}"))
        shutil.copyfile(logo_path, os.path.join(ROOT, "brand", f"logo.{ext}"))
    subprocess.run(["sh", os.path.join(HERE, "gen-secrets.sh")], check=True)
    missing = missing_names(s["BASE_DOMAIN"])
    if missing: print("\nThese names don't resolve yet (point them at this server): " + ", ".join(missing))
    print(f"""
.env is written (it holds every password: keep it private, and back it up).
  {s['ADMIN_USER']}: first password in ADMIN_INITIAL_PASSWORD
  Admin pages of LLDAP (user admin): LLDAP_ADMIN_PASSWORD
  Admin pages of SFTPGo (user admin): SFTPGO_ADMIN_PASSWORD
  Webmail dashboard (/admin): BULWARK_ADMIN_PASSWORD
  Show one:  grep '^ADMIN_INITIAL_PASSWORD=' .env
Next: ./scripts/up.sh""")

if __name__ == "__main__":
    main()
