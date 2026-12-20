#!/bin/sh
# Create the release page of the version now in compose.yaml, on https://forge.konbi.cc/konbi/konbi/releases:
# a tag on the product repository, a title, what is new, the install command and the pinned versions
# (from release.lock). The zips and images are not attached: they are in the forge's packages, and
# a server takes them through release.lock. Run it after publish.sh, once release.lock is pushed.
# Usage: scripts/release.sh ["what is new, one line per change"]     Token: FORGE_TOKEN or ~/.config/konbi/forge-credentials
set -eu
cd "$(dirname "$0")/.."
FORGE=${FORGE:-forge.konbi.cc}
TOKEN=${FORGE_TOKEN:-$(sed -n 's/^token=//p' "${KONBI_CREDENTIALS:-$HOME/.config/konbi/forge-credentials}" 2>/dev/null)}
[ -n "$TOKEN" ] || { echo "no token: set FORGE_TOKEN" >&2; exit 1; }
NEWS=${1:-}
version=$(sed -n 's/.*image: .*konbi-bulwark:\([^}]*\)}.*/\1/p' compose.yaml | head -1)
[ -n "$version" ] || { echo "no webmail version in compose.yaml" >&2; exit 1; }
tag=${RELEASE_TAG:-v$version}   # RELEASE_TAG=v1.0.0-rc1 names a release candidate by its own number
FORGE=$FORGE TAG=$tag VERSION=$version NEWS=$NEWS TOKEN=$TOKEN python3 -I - <<'PY'
import json, os, urllib.request, urllib.error
f, tag, ver, news, tok = (os.environ[k] for k in ("FORGE", "TAG", "VERSION", "NEWS", "TOKEN"))
plugins, images = [], []
for l in open("release.lock"):
    p = l.split()
    if len(p) >= 3 and p[0] == "plugin": plugins.append((p[1], p[2]))
    if len(p) >= 3 and p[0] == "image": images.append(p[1])
body = f"""## konbi {tag.lstrip("v") if "rc" in tag else ver}

{news or "See the commits of the repository for the details."}

### Install or update

On a Debian 13 server, as your own user:

```sh
curl -fsSL https://{f}/konbi/konbi/raw/branch/main/install.sh | sh
```

The same command updates a server already installed. The guide: https://docs.konbi.cc/installation/

### What this version installs

Images (from {f}): {", ".join(f"`{i}`" for i in images)}.

Plugins: {", ".join(f"{n} {v}" for n, v in plugins)}.

The exact checksums are in [`release.lock`](https://{f}/konbi/konbi/src/branch/main/stack/release.lock). The images and zips are in the [packages](https://{f}/konbi/-/packages), not attached here.
"""
data = json.dumps({"tag_name": tag, "target_commitish": "main", "name": f"konbi {tag.lstrip('v')}" if "rc" in tag else f"konbi {ver}", "prerelease": "rc" in tag or "beta" in tag, "body": body}).encode()
r = urllib.request.Request(f"https://{f}/api/v1/repos/konbi/konbi/releases", data, {"Authorization": "token " + tok, "Content-Type": "application/json"})
try:
    d = json.load(urllib.request.urlopen(r)); print("release:", d["html_url"])
except urllib.error.HTTPError as e:
    print("refused:", e.code, e.read()[:200].decode()); raise SystemExit(1)
PY
