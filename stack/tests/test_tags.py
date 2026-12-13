"""Drive's tags (sftpgo-hooks/tags.py). No stack needed beyond the image:
  docker run --rm -e SFTPGO_ADMIN_PASSWORD=x -e PUBLIC_ORIGIN=x -v "$PWD/sftpgo-hooks:/app:ro" -v "$PWD/tests:/tests:ro" konbi-sftpgo-hooks python3 -B /tests/test_tags.py"""
import os, shutil, sys, tempfile, unittest
sys.path.insert(0, "/app")
for key in ("LDAP_BASE_DN", "LDAP_BIND_DN", "LDAP_BIND_PASSWORD"): os.environ.setdefault(key, "x")
import hooks, key_routes, tags

def write(path, text="x"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.write(text)

class Tags(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory(); self.addCleanup(root.cleanup)
        self.root = os.path.realpath(root.name)
        hooks.HOME_ROOT = f"{self.root}/sftpgo/data"
        tags.DB = f"{self.root}/tags.db"
        self.alice, self.bob = f"{hooks.HOME_ROOT}/alice", f"{hooks.HOME_ROOT}/bob"
        self.team = f"{self.root}/sftpgo/groups/team"
        for f in (f"{self.alice}/a.txt", f"{self.alice}/dir/b.txt", f"{self.bob}/c.txt", f"{self.team}/plan.txt"): write(f)
        folders = [{"virtual_path": "/team", "mapped_path": self.team}]
        user = lambda home, mounts, perms=None: {"home_dir": home, "virtual_folders": mounts, "permissions": perms or {"/": ["*"]}}
        self.a = tags.Who("alice", ["team"], user(self.alice, folders))
        self.b = tags.Who("bob", ["team"], user(self.bob, folders))
        self.c = tags.Who("carol", [], user(f"{hooks.HOME_ROOT}/carol", []))

    def tag(self, person, name="Client", group=None):
        return tags.create(person, {"name": name, "color": "#2563eb", "group": group})["id"]

    def paths(self, person, ident): return [i["path"] for i in tags.items(person, ident)["items"]]

    def refused(self, code, call, *args):
        with self.assertRaises(tags.Error) as e: call(*args)
        self.assertEqual(e.exception.code, code)

    def test_personal_is_private_and_group_is_for_members(self):
        mine, ours = self.tag(self.a), self.tag(self.a, "Projet", "team")
        self.assertEqual([t["name"] for t in tags.listing(self.b)["tags"]], ["Projet"])
        self.assertEqual(tags.listing(self.c)["tags"], [])
        self.refused("no tag", tags.items, self.b, mine)
        self.refused("no tag", tags.items, self.c, ours)
        self.refused("not your group", tags.create, self.c, {"name": "x", "color": "#000000", "group": "team"})
        self.refused("exists", tags.create, self.a, {"name": "client", "color": "#000000"})

    def test_a_tag_gives_no_access(self):
        ours = self.tag(self.a, "Projet", "team")
        tags.apply(self.a, {"paths": ["/a.txt", "/team/plan.txt"], "add": [ours]})
        self.assertEqual(self.paths(self.a, ours), ["/a.txt", "/team/plan.txt"])
        self.assertEqual(self.paths(self.b, ours), ["/team/plan.txt"])              # Alice's own file is hers
        self.assertEqual(tags.listing(self.b)["tags"][0]["count"], 1)
        self.refused("not found", tags.apply, self.b, {"paths": ["/a.txt"], "add": [ours]})
        self.refused("bad path", tags.apply, self.b, {"paths": ["/../alice/a.txt/.."], "add": [ours]})
        os.symlink(f"{self.alice}/a.txt", f"{self.bob}/link")
        self.refused("not found", tags.apply, self.b, {"paths": ["/link"], "add": [ours]})

    def test_permissions_and_network_folders(self):
        closed = tags.Who("alice", [], {"home_dir": self.alice, "permissions": {"/": ["*"], "/dir": []},
                                        "virtual_folders": [{"virtual_path": "/net", "mapped_path": "/x", "filesystem": {"provider": 5}}]})
        mine = self.tag(self.a)
        tags.apply(self.a, {"paths": ["/dir/b.txt"], "add": [mine]})
        self.assertEqual(self.paths(closed, mine), [])
        self.refused("not taggable", tags.apply, closed, {"paths": ["/net/f"], "add": [mine]})

    def test_listing_of_a_folder_and_removing(self):
        mine = self.tag(self.a)
        tags.apply(self.a, {"paths": ["/a.txt", "/dir"], "add": [mine]})
        self.assertEqual(tags.in_folder(self.a, "/")["items"], {"a.txt": [mine], "dir": [mine]})
        tags.apply(self.a, {"paths": ["/a.txt"], "remove": [mine]})
        self.assertEqual(self.paths(self.a, mine), ["/dir"])
        tags.delete(self.a, mine)
        self.assertEqual(tags.listing(self.a)["tags"], [])
        self.assertTrue(os.path.exists(f"{self.alice}/dir/b.txt"))

    def test_follows_renamed_replaced_trashed_and_missing(self):
        mine = self.tag(self.a)
        tags.apply(self.a, {"paths": ["/a.txt"], "add": [mine]})
        os.rename(f"{self.alice}/a.txt", f"{self.alice}/dir/a.txt")               # by SFTP or WebDAV
        self.assertEqual(self.paths(self.a, mine), ["/dir/a.txt"])
        write(f"{self.alice}/dir/new", "replaced, longer")                        # saved by replacing
        os.replace(f"{self.alice}/dir/new", f"{self.alice}/dir/a.txt")
        self.assertEqual(self.paths(self.a, mine), ["/dir/a.txt"])
        os.makedirs(f"{self.alice}/.konbi-trash/1")
        os.rename(f"{self.alice}/dir/a.txt", f"{self.alice}/.konbi-trash/1/a.txt")
        self.assertEqual(self.paths(self.a, mine), [])
        os.rename(f"{self.alice}/.konbi-trash/1/a.txt", f"{self.alice}/a.txt")
        self.assertEqual(self.paths(self.a, mine), ["/a.txt"])
        os.remove(f"{self.alice}/a.txt")
        self.assertEqual(self.paths(self.a, mine), [])
        with tags.db() as con:
            tags.follow(con, con.execute("SELECT * FROM links").fetchall(), now=10**10)
            self.assertEqual(con.execute("SELECT COUNT(*) FROM links").fetchone()[0], 0)

    def test_drive_reports_its_moves(self):
        mine = self.tag(self.a)
        tags.apply(self.a, {"paths": ["/dir", "/dir/b.txt"], "add": [mine]})
        shutil.copytree(f"{self.alice}/dir", f"{self.team}/dir"); shutil.rmtree(f"{self.alice}/dir")   # across folders: copy, delete
        tags.moved(self.a, {"from": "/dir", "to": "/team/dir"})
        self.assertEqual(self.paths(self.a, mine), ["/team/dir", "/team/dir/b.txt"])
        self.refused("not moved", tags.moved, self.a, {"from": "/a.txt", "to": "/team/plan.txt"})

    def test_limits_and_keys(self):
        ids = [self.tag(self.a, f"t{n}") for n in range(tags.MOST_PER_ITEM)]
        tags.apply(self.a, {"paths": ["/a.txt"], "add": ids})
        self.refused("too many", tags.apply, self.a, {"paths": ["/a.txt"], "add": [self.tag(self.a, "one more")]})
        self.refused("bad name", tags.create, self.a, {"name": " ", "color": "#000000"})
        self.refused("bad color", tags.create, self.a, {"name": "x", "color": "red"})
        for method, path in (("GET", "/drive/tags"), ("POST", "/drive/tags/apply"), ("DELETE", "/drive/tags/0123456789ab")):
            self.assertTrue(key_routes.allowed("drive-projects", method, path), path)

if __name__ == "__main__": unittest.main()
