#!/usr/bin/env python3
"""Copy the other projects' images konbi runs to the public forge, and pin them in upstream.lock.

Usage: python3 -I scripts/mirror.py [--from <ssh host>]

An image already in upstream.lock keeps its digest. A new one (a version raised in compose.yaml) is
pinned to what <ssh host> has under that name, when given (what was tried there), else to what its
tag is now. Only linux/amd64 is copied, byte for byte: the digest is the same at the publisher and
on the forge. Safe to re-run. Commit upstream.lock: scripts/fetch.sh follows it.
Token: FORGE_TOKEN, or token= in ~/.config/konbi/forge-credentials. Needs Docker (skopeo runs in it).
"""
import base64, json, os, re, subprocess, sys, tempfile
from pathlib import Path

STACK = Path(__file__).resolve().parent.parent
LOCK = STACK / "upstream.lock"
FORGE = os.environ.get("FORGE", "forge.konbi.cc")
OWNER = os.environ.get("FORGE_OWNER", "konbi")
USER = os.environ.get("FORGE_USER", "claude")
SKOPEO = "quay.io/skopeo/stable"
# Images that scripts run with `docker run`, outside compose.yaml.
EXTRA = {"scripts/setup-stalwart.sh": ["stalwartlabs/cli", "curlimages/curl"],
         "scripts/vault-admin-hash.sh": ["alpine"]}


def wanted():
    compose = re.sub(r"\$\{\w+:-([^}]*)\}", r"\1", (STACK / "compose.yaml").read_text())
    refs = [r for r in re.findall(r"^    image:\s*(\S+)", compose, re.M)
            if not r.startswith(("konbi-", "${"))]
    for script, names in EXTRA.items():
        for name in names:
            m = re.search(rf"(?<![\w/.-]){re.escape(name)}:[\w.-]+", (STACK / script).read_text())
            if not m:
                sys.exit(f"{name} not found in {script}: update EXTRA in mirror.py")
            refs.append(m.group(0))
    return list(dict.fromkeys(refs))


def split(ref):
    """caddy:2.11.9 -> ('docker.io/library/caddy', '2.11.9', None)"""
    name, _, digest = ref.partition("@")
    tag = None
    if ":" in name.rsplit("/", 1)[-1]:
        name, tag = name.rsplit(":", 1)
    first = name.split("/")[0]
    if "/" not in name:
        name = "docker.io/library/" + name
    elif "." not in first:
        name = "docker.io/" + name
    return name, tag, digest or None


def skopeo(*args, auth=None):
    cmd = ["docker", "run", "--rm"]
    if auth:
        cmd += ["-v", f"{auth}:/auth.json:ro"]
    return subprocess.check_output(cmd + [SKOPEO, *args])


def raw(ref):
    return json.loads(skopeo("inspect", "--raw", f"docker://{ref}"))


def on_host(host):
    out = subprocess.check_output(["ssh", host,
        "docker images -q | sort -u | xargs docker image inspect -f '{{json .RepoDigests}}'"], text=True)
    found = {}
    for ref in re.findall(r'[^"\[\],\s]+@sha256:[0-9a-f]{64}', out):
        repo, _, digest = split(ref)
        found.setdefault(repo, set()).add(digest)
    return found


def resolve(ref, host):
    repo, tag, digest = split(ref)
    if not digest:
        there = host.get(repo, set())
        digest = next(iter(there)) if len(there) == 1 else None
    source = f"{repo}@{digest}" if digest else f"{repo}:{tag}"
    manifest = raw(source)
    if "manifests" in manifest:
        digest = next(m["digest"] for m in manifest["manifests"]
                      if m["platform"]["os"] == "linux" and m["platform"]["architecture"] == "amd64")
        manifest = raw(f"{repo}@{digest}")
    elif not digest:
        sys.exit(f"{ref}: its tag is a single manifest, pin it by digest first")
    return f"{repo}@{digest}", manifest["config"]["digest"]


def main():
    host = on_host(sys.argv[2]) if sys.argv[1:2] == ["--from"] and len(sys.argv) == 3 else {}
    if sys.argv[1:] and not host:
        sys.exit(__doc__)
    token = os.environ.get("FORGE_TOKEN")
    cred = Path.home() / ".config/konbi/forge-credentials"
    if not token and cred.exists():
        token = next((l[6:] for l in cred.read_text().splitlines() if l.startswith("token=")), None)
    if not token:
        sys.exit("no token: set FORGE_TOKEN")

    old = {}
    if LOCK.exists():
        for line in LOCK.read_text().splitlines():
            if line and not line.startswith("#"):
                ref, pinned, config = line.split()
                old[ref] = (pinned, config)

    lines = ["# The other projects' images, pinned: scripts/fetch.sh takes them from the forge's copy, else",
             "# from their publisher. Written by scripts/mirror.py: do not edit.",
             "# <name in compose.yaml or a script> <publisher's repository@linux/amd64 digest> <image id>"]
    with tempfile.TemporaryDirectory() as tmp:
        auth = Path(tmp) / "auth.json"
        secret = base64.b64encode(f"{USER}:{token}".encode()).decode()
        auth.write_text(json.dumps({"auths": {FORGE: {"auth": secret}}}))
        Path(tmp).chmod(0o755)
        auth.chmod(0o644)   # read by skopeo's user in the container; gone with tmp
        for ref in wanted():
            pinned, config = old.get(ref) or resolve(ref, host)
            digest = pinned.split("@")[1]
            dest = f"docker://{FORGE}/{OWNER}/upstream/{pinned.split('@')[0]}"
            print(f"{ref}: ", end="", flush=True)
            skopeo("copy", "--quiet", "--preserve-digests", "--retry-times", "3", "--dest-authfile", "/auth.json",
                   f"docker://{pinned}", f"{dest}:sha256-{digest[7:19]}", auth=auth)
            print(digest[:19], flush=True)
            lines.append(f"{ref} {pinned} {config}")
    LOCK.write_text("\n".join(lines) + "\n")
    print("upstream.lock written: commit it")


if __name__ == "__main__":
    main()
