"""Folders of Drive that feed a website, so that Drive shows them with their own icon.

SITE_FOLDERS names them, "owner/folder" separated by commas (stack README). Each person is
told only the ones in their Drive: their own, or one shared with them, at the path they see."""
import os, posixpath

import places, shares

def configured():
    """{(owner, "/folder")} from SITE_FOLDERS; entries that are not "owner/folder" are left out."""
    out = set()
    for entry in os.environ.get("SITE_FOLDERS", "").split(","):
        owner, _, rest = entry.strip().partition("/")
        path = places.normal(rest) if rest else None
        if owner and path and path != "/": out.add((owner, path))
    return out

def paths(uid):
    """{paths: [...]}: where this person sees the folders that feed a website."""
    wanted = configured()
    if not wanted: return {"paths": []}
    out = {path for owner, path in wanted if owner == uid}
    others = {(s["owner"], s["path"]): sid for sid, s in shares.load().items() if s["owner"] != uid}
    ids = {others[w] for w in wanted if w in others}
    if ids:                      # SFTPGo is asked only when one of them was shared
        out |= {f["path"] for f in places.shared(uid) if f.get("id") in ids}
    return {"paths": sorted(out)}
