"""Groups for the Admin service (bulwark-admin, SPEC "Groups"): create, rename, delete,
members and the group's addresses.

A group's name is also its shared folder (SFTPGo folder "group-<name>") and its album in
Photos. The files never move: a renamed group gets a folder object on the same directory;
a deleted group's directory is kept under a "retired-..." folder object, so that a later
group of that name starts empty (hooks.free_path)."""
import re, time, urllib.parse

import admin_store as store, brand
from admin_lldap import Error

ADMIN_GROUP = "lldap_admin"
ACCESS = ("mail", "files")                       # what a person may use: no rename, delete or address
HIDDEN = ("lldap_password_manager", "lldap_strict_readonly")
NAME_RE = re.compile(r"^[^\W_][\w .'&()-]{0,63}$")
TEAM_ADDRESSES = ("postmaster", "webmaster", "info")

def protected(name): return name in ACCESS or name == brand.TEAM or name.lower().startswith("lldap_")

class Shares:
    """The shared folder and the album of a group. Tests replace it."""
    def _folder(self, name): return f"/api/v2/folders/{urllib.parse.quote('group-' + name, safe='')}"

    def folder(self, name):
        """The group's SFTPGo folder, or None."""
        import connect
        code, found = connect.sftpgo("GET", self._folder(name))
        if code == 404: return None
        if code != 200: raise Error("upstream", 502)
        return found

    def _make(self, name, path, description):
        import connect
        code, _ = connect.sftpgo("POST", "/api/v2/folders", {"name": name, "mapped_path": path, "description": description})
        if code not in (200, 201): raise Error("upstream", 502)

    def copy_folder(self, old, new):
        """A folder for `new` on `old`'s directory (nothing to do where `old` has none)."""
        found = self.folder(old)
        if found: self._make(f"group-{new}", found["mapped_path"], f"Shared folder of the LLDAP group {new}")

    def drop_folder(self, name):
        """Remove the folder object; SFTPGo leaves the files."""
        import connect
        code, _ = connect.sftpgo("DELETE", self._folder(name))
        if code not in (200, 404): raise Error("upstream", 502)

    def retire_folder(self, name):
        found = self.folder(name)
        if not found: return
        self._make(f"retired-{name}-{time.strftime('%Y%m%d%H%M%S', time.gmtime())}", found["mapped_path"], f"Files of the deleted group {name}")
        self.drop_folder(name)

    def _album(self, name):
        import group_albums
        key = group_albums.service_key()
        return group_albums.albums(key).get(name), key

    def has_album(self, name): return bool(self._album(name)[0])

    def _patch(self, album, key, body):
        from immich_connect import immich
        status, _ = immich("PATCH", f"/albums/{album['id']}", body, key=key)
        if status != 200: raise Error("upstream", 502)

    def rename_album(self, old, new):
        import group_albums
        album, key = self._album(old)
        if album: self._patch(album, key, {"albumName": new, "description": f"Shared with everyone in {new} {group_albums.MARK}"})

    def retire_album(self, name):
        """Without the mark it is an ordinary album: a later group of this name gets its own."""
        album, key = self._album(name)
        if album: self._patch(album, key, {"description": f"Was shared with the group {name}"})

def taken_addresses(people, groups, but_group=None, but_person=None):
    """Every address in use, a person's or a group's."""
    out = {a for p in people if p["uid"] != but_person for a in (p["mail"], *p["aliases"])}
    out |= {a for g in groups if g["id"] != but_group for a in (g.get("mail") or "", *g.get("aliases", [])) if a}
    return {a.lower() for a in out}

class Groups:
    """Mixed into admin_service.Admin, whose ldap, shares, domain, steps and update() it uses."""
    def _group(self, gid):
        g = next((g for g in self.ldap.groups() if g["id"] == gid), None)
        if not g or g["name"] in HIDDEN: raise Error("not found", 404)
        return g

    def groups(self):
        people = {p["uid"] for p in self.ldap.people() if not self.is_service(p)}
        out = []
        for g in self.ldap.groups():
            uids = sorted(u for u in g["members"] if u in people)
            out.append({"id": g["id"], "name": g["name"], "members": len(uids), "uids": uids, "mail": g.get("mail") or "",
                        "aliases": g.get("aliases", []), "system": g["name"] in HIDDEN,
                        "protected": protected(g["name"]), "team": g["name"] == brand.TEAM})
        return sorted(out, key=lambda g: g["name"].lower())

    def _free_name(self, value, but=None):
        name = " ".join(str(value or "").split())
        if not NAME_RE.match(name) or protected(name): raise Error("bad group name")
        if any(g["name"].lower() == name.lower() and g["id"] != but for g in self.ldap.groups()): raise Error("group exists", 409)
        return name

    def _unused(self, name):
        """A name no folder or album is left under: a new group must not open an old one's files."""
        if self.shares.folder(name) or self.shares.has_album(name): raise Error("name used before", 409)

    def create_group(self, who, f):
        name = self._free_name(f.get("name"))
        self._unused(name)
        store.journal_add(who, "group", name, "group created")
        self.ldap.create_group(name)
        return self.groups()

    def rename_group(self, who, gid, value):
        g = self._group(gid)
        old = g["name"]
        if protected(old): raise Error("protected group", 409)
        new = self._free_name(value, but=gid)
        if new == old: return
        if new.lower() == old.lower(): raise Error("bad group name")          # folder names would clash
        self._unused(new)
        store.journal_add(who, "group", old, f"renamed to {new}")
        self.shares.copy_folder(old, new)                                     # before anyone is in "new"
        try:
            self.shares.rename_album(old, new)
            try: self.ldap.rename_group(gid, new)
            except Exception:
                self.shares.rename_album(new, old); raise
        except Exception:
            self.shares.drop_folder(new); raise
        store.rename_group(old, new)
        try: self.shares.drop_folder(old)
        except Exception as e: store.journal_add(who, "failure", new, f"old shared folder entry not removed: {str(e)[:120]}")

    def delete_group(self, who, gid, confirm):
        g = self._group(gid)
        name = g["name"]
        if protected(name): raise Error("protected group", 409)
        if confirm != name: raise Error("type the group name")
        store.journal_add(who, "group", name, "group deleted; its shared files and album are kept")
        self.ldap.delete_group(gid)
        store.rename_group(name, None)
        for what, retire in (("shared folder", self.shares.retire_folder), ("album", self.shares.retire_album)):
            try: retire(name)
            except Exception as e: store.journal_add(who, "failure", name, f"{what} not set aside: {str(e)[:120]}")
        return self.groups()

    def set_addresses(self, who, gid, f):
        g = self._group(gid)
        if g["name"] in ACCESS or g["name"].lower().startswith("lldap_"): raise Error("protected group", 409)
        had = [a.lower() for a in (g.get("mail") or "", *g.get("aliases", [])) if a]
        taken = taken_addresses(self.ldap.people(), self.ldap.groups(), but_group=gid)
        team = g["name"] == brand.TEAM

        def address(value):
            a = str(value).strip().lower()
            if not a: return ""
            if "@" not in a: a = f"{a}@{self.domain}"
            local, _, host = a.partition("@")
            if host != self.domain or not re.fullmatch(r"[a-z0-9._-]{1,64}", local): raise Error("bad address")
            if local in self.reserved and a not in had and not (team and local in TEAM_ADDRESSES): raise Error("bad address")
            if a in taken: raise Error("address taken", 409)
            return a

        mail = address(f.get("mail", g.get("mail") or ""))
        if team and mail != (g.get("mail") or "").lower(): raise Error("team address is fixed", 409)
        aliases = []
        for v in f.get("aliases", g.get("aliases", [])):
            a = address(v)
            if a and a != mail and a not in aliases: aliases.append(a)
        if len(aliases) > 5: raise Error("too many addresses")
        if aliases and not mail: raise Error("address needed")
        store.journal_add(who, "group", g["name"], "addresses: " + (", ".join([mail, *aliases]) if mail else "none"))
        self.ldap.set_group_addresses(gid, mail, aliases, len(g.get("aliases", [])))
        for a in [mail, *aliases]:
            if a and a not in had:
                try: self.steps.mailbox(g["name"], a)                        # the mail server learns it now
                except Exception as e: store.journal_add(who, "failure", g["name"], f"{a}: {str(e)[:120]}")

    def change_group(self, who, gid, f):
        if "mail" in f or "aliases" in f: self.set_addresses(who, gid, f)
        if "name" in f: self.rename_group(who, gid, f["name"])
        return self.groups()

    def set_members(self, who, gid, f):
        g = self._group(gid)
        add, remove = [[str(u) for u in f.get(k) or []][:500] for k in ("add", "remove")]
        people = {p["uid"]: p for p in self.ldap.people() if not self.is_service(p)}
        if any(u not in people for u in add + remove): raise Error("not found", 404)
        if any(store.meta(u).get("state") == "disabled" for u in add): raise Error("person disabled", 409)
        if g["name"] == ADMIN_GROUP and remove:
            admins = {u for u, p in people.items() if ADMIN_GROUP in p["groups"]}
            if not (admins | set(add)) - set(remove): raise Error("last administrator", 409)
        for uid in dict.fromkeys(add + remove):
            now = set(people[uid]["groups"])
            want = (now | {g["name"]}) if uid in add else (now - {g["name"]})
            if want != now: self.update(who, uid, {"groups": sorted(want)})
        self._seen.clear()
        return self.groups()
