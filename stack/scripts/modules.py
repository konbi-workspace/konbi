"""Turn the optional parts of the stack on or off (README, "Optional parts"). Off: the part's
containers are removed and its app is switched off in the webmail; Chat's call ports close.
Volumes, settings in .env and the code stay, so "on" brings a part back as it was. Safe to
repeat. Restarts the services of the stack that the part changes (the webmail for Chat).
Usage: python3 -I scripts/modules.py status
       python3 -I scripts/modules.py on|off ai|projects|tasks|chat|news [...]"""
import http.cookiejar, json, os, pathlib, re, subprocess, sys, time, urllib.error, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))   # -I leaves it out
import calendar_tasks

HERE = pathlib.Path(__file__).resolve().parent.parent
ENV = HERE / ".env"
CALLS = "compose.calls.yaml"                       # Chat's: with it when CALLS_PUBLIC_IP is set
PARTS = {name: f"compose.{name}.yaml" for name in ("ai", "projects", "tasks", "chat", "news")}   # id = the plugin's
NEEDS = {"projects": "tasks"}                      # each project has a task list
HOOKS, CHAT = "http://sftpgo-hooks:8003/provision", "http://chat-service:8003/provision"
# What the webmail needs for a part's app, added to compose.yaml's own through .env:
# the addresses its plugin may call, and who hands out its keys.
WEBMAIL = {
    "ai": ([], {"ai/service": HOOKS}),
    "projects": ([], {"projects/service": HOOKS}),
    "tasks": (["http://vikunja:3456"], {"tasks/vikunja": HOOKS, "tasks/caldav": HOOKS}),
    "chat": (["http://chatto:4000", "http://chat-service:8005"], {"chat/api": CHAT, "chat/tickets": CHAT}),
}

def settings():
    return dict(re.findall(r"(?m)^([A-Z_][A-Z0-9_]*)=([^#\s]*)", ENV.read_text()))

def files_for(listed, parts, env):
    """COMPOSE_FILE with these parts on, keeping any other file already listed."""
    ours = {*PARTS.values(), CALLS}
    out = [f for f in listed if f not in ours]
    out += [f for name, f in PARTS.items() if name in parts]
    if "chat" in parts and env.get("CALLS_PUBLIC_IP"): out.append(CALLS)
    return out

def compose(files, *args, capture=False):
    """docker compose with exactly these files, whatever .env or the shell name."""
    env = {k: v for k, v in os.environ.items() if k != "COMPOSE_FILE"}
    env.update(webmail_values(files))
    cmd = ["docker", "compose", *(a for f in files for a in ("-f", f)), *args]
    done = subprocess.run(cmd, cwd=HERE, env=env, text=True, stdout=subprocess.PIPE if capture else None)
    if done.returncode: sys.exit(f"failed: {' '.join(cmd)}")
    return done.stdout

def config(files):
    return json.loads(compose(files, "config", "--format", "json", capture=True))

def webmail_values(files):
    """PART_ORIGINS and PART_PROVISION for the parts these files switch on. Each starts with a
    comma: it continues a list in compose.yaml."""
    on = [name for name, file in PARTS.items() if file in files and name in WEBMAIL]
    origins = "".join("," + origin for name in on for origin in WEBMAIL[name][0])
    keys = "".join(f',"{kind}":"{url}"' for name in on for kind, url in WEBMAIL[name][1].items())
    return {"PART_ORIGINS": origins, "PART_PROVISION": keys}

def remember(files):
    """In .env, what a plain `docker compose` uses from now on: the compose files, and what
    the webmail may call for them."""
    text = ENV.read_text()
    values = {"COMPOSE_FILE": ":".join(files), **{k: f"'{v}'" if v else "" for k, v in webmail_values(files).items()}}
    for key, value in values.items():
        line = f"{key}={value}"
        text, found = re.subn(rf"(?m)^{key}=.*$", lambda m: line, text)
        if not found: text = text.rstrip("\n") + "\n" + line + "\n"
    ENV.write_text(text)

class Busy(Exception):
    pass

class Webmail:
    def __init__(self, env):
        self.url = f"https://mail.{env['BASE_DOMAIN']}"
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.wait()
        try: self.call("POST", "/api/admin/auth", {"password": env["BULWARK_ADMIN_PASSWORD"]})
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            minutes = -(-int(e.headers.get("Retry-After") or 900) // 60)
            raise Busy(f"the webmail allows 5 administrator sign-ins in 15 minutes: try again in {minutes} min")

    def wait(self):
        for _ in range(60):
            try: return self.call("GET", "/api/health")
            except (urllib.error.URLError, OSError): time.sleep(2)
        sys.exit("the webmail doesn't answer: run this again once it does")

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        headers = {"Origin": self.url, **({"Content-Type": "application/json"} if data else {})}
        with self.opener.open(urllib.request.Request(self.url + path, data, headers, method=method), timeout=30) as r:
            raw = r.read()
        return json.loads(raw) if raw else None

    def plugins(self):
        found = self.call("GET", "/api/admin/plugins") or []
        return {p["id"]: p for p in (found if isinstance(found, list) else found.get("plugins", []))}

    def switch(self, part, on):
        """Never forced, so each person may switch a part's app off for themselves; except Tasks,
        without which they would have no tasks at all."""
        if part not in self.plugins():
            if on: print(f"the {part} plugin isn't installed: python3 -I scripts/install-plugins.py <its zip>")
            return
        self.call("PATCH", "/api/admin/plugins", {"id": part, "enabled": on, "forceEnabled": on and part == "tasks"})
        print(f"{part} app in the webmail: {'on' if on else 'off'}")

    def calendar_tasks(self, tasks_app):
        policy = self.call("GET", "/api/admin/policy")
        policy = policy.get("policy", policy)
        changed = calendar_tasks.apply(policy, tasks_app)
        if changed: self.call("PUT", "/api/admin/policy", policy)
        print(f"the calendar's own tasks: {'off' if tasks_app else 'on'}")

def status(env, listed):
    everything = files_for(listed, set(PARTS), env)
    base = config(files_for(listed, set(), env))["services"]
    running = compose(everything, "ps", "--status", "running", "--services", capture=True).split()
    try: plugins = Webmail(env).plugins()
    except Busy as e: plugins = None; print(e)
    for name, file in PARTS.items():
        part = config(files_for(listed, {name}, env))["services"]
        own = sorted(n for n in set(part) - set(base) if part[n].get("restart") != "no")   # not one-off jobs
        app = "?" if plugins is None else "not installed" if name not in plugins else "on" if plugins[name].get("enabled") else "off"
        up = [s for s in own if s in running]
        print(f"{name:9} {'on ' if file in listed else 'off'}  app {app}"
              + (f"; {len(up)} of {len(own)} containers running" if own else "")
              + (f"; calls {'open' if CALLS in listed else 'closed'}" if name == "chat" else ""))

def switch(env, listed, wanted, parts):
    now = {name for name, file in PARTS.items() if file in listed}
    then = now | set(parts) if wanted == "on" else now - set(parts)
    for part, other in NEEDS.items():
        if part in then and other not in then:
            sys.exit(f"{part} needs {other}: python3 -I scripts/modules.py {wanted} {part} {other}"
                     if set(parts) & {part, other} else f"{part} is on without {other}: switch it off, or {other} on")
    new = files_for(listed, then, env)
    full = files_for(listed, set(PARTS), env)
    everything, plain, target = config(full), config(files_for(listed, set(), env)), config(new)
    if "chat" in then - now: subprocess.run(["sh", "scripts/gen-chat-secrets.sh"], cwd=HERE, check=True)
    try: webmail = Webmail(env)                    # signed in first: refused, nothing is changed
    except Busy as e: sys.exit(str(e))
    gone = sorted(set(everything["services"]) - set(target["services"]))
    if wanted == "off" and gone: compose(full, "rm", "--stop", "--force", *gone)
    remember(new)
    # the services of parts that are on, and those of the stack that any part changes
    ours = sorted(n for n, s in target["services"].items() if s != plain["services"].get(n)
                  or everything["services"].get(n) != plain["services"].get(n))
    if ours: compose(new, "up", "-d", *ours)    # never --no-deps: compose would restart them next time
    if "chat" not in then:                                                  # fails if never made
        subprocess.run(["docker", "network", "rm", f"{everything['name']}_calls"], capture_output=True)
    webmail.wait()                                 # it may just have been restarted
    for part in parts: webmail.switch(part, wanted == "on")
    if "tasks" in parts: webmail.calendar_tasks(wanted == "on")
    if wanted == "on" and "ai" in parts:
        model = target["services"]["sftpgo-hooks"]["environment"]["AI_MODEL"]
        print(f"AI needs its model once: docker compose exec ollama ollama pull {model}")
    if wanted == "off": print("Off. Volumes and settings are kept.")

def main(argv):
    wanted, parts = argv[0] if argv else "", argv[1:]
    if not (wanted == "status" and not parts or wanted in ("on", "off") and parts and set(parts) <= set(PARTS)):
        sys.exit(__doc__)
    env = settings()
    listed = [f for f in env.get("COMPOSE_FILE", "").split(":") if f] or ["compose.yaml"]
    if wanted == "status": status(env, listed)
    else: switch(env, listed, wanted, parts)

if __name__ == "__main__":
    main(sys.argv[1:])
