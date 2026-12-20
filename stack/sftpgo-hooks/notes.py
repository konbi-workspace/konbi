"""What goes wrong quietly, said once in a while in the container's log (docker compose logs sftpgo-hooks).
A failure that is allowed to pass (a missing file, a service that is starting) still leaves a line, so a
list that comes back empty can be told from one that really is."""
import json, os, shutil, time

_said = {}
EVERY = 600                                  # seconds before the same thing is said again

def note(key, message, every=EVERY):
    now = time.time()
    if now - _said.get(key, 0) < every: return
    _said[key] = now
    print(message, flush=True)

def read_json(path, default):
    """The JSON in a state file. Missing: `default`, silently (first start). Unreadable or not JSON: `default`
    too, but said in the log, and a broken file is kept as <path>.corrupt before anything writes over it."""
    try:
        with open(path, encoding="utf-8") as f: return json.load(f)
    except FileNotFoundError: return default
    except ValueError as e:
        note(("corrupt", path), f"{path}: not valid JSON ({e}); kept as {path}.corrupt, starting from {default!r}")
        if not os.path.exists(path + ".corrupt"):
            try: shutil.copyfile(path, path + ".corrupt")
            except OSError: pass
        return default
    except OSError as e:
        note(("read", path), f"{path}: cannot be read ({e})")
        return default
