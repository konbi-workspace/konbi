"""Drive's search by name (sftpgo-hooks search.py), on a folder that stands for SFTPGo's
data; no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_search.py"""
import os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, "/app")
import connect, hooks, search

class Search(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        self.data = folder.name + "/srv"
        for path in ("data/alice/Work/Invoices", "data/alice/.konbi-trash/1/files", "data/alice/Design", "data/alice/secret",
                     "data/bob", "folders/design/Logos", "outside"):
            os.makedirs(f"{self.data}/{path}")
        for path in ("data/alice/Work/Invoices/Invoice 2026.pdf", "data/alice/.konbi-trash/1/files/invoice old.pdf",
                     "data/alice/Design/invoice hidden by the mount.txt", "data/alice/secret/invoice.txt", "data/bob/invoice bob.pdf",
                     "folders/design/Logos/invoice-logo.png", "outside/invoice.txt"):
            with open(f"{self.data}/{path}", "w") as f: f.write("x")
        os.symlink(f"{self.data}/data/bob", f"{self.data}/data/alice/bobs")
        self.user = {"username": "alice", "home_dir": f"{self.data}/data/alice", "permissions": {"/": ["*"], "/secret": ["upload"]},
                     "virtual_folders": [{"name": "group-design", "virtual_path": "/Design", "mapped_path": f"{self.data}/folders/design"},
                                         {"name": "net-1", "virtual_path": "/NAS", "mapped_path": f"{self.data}/outside", "filesystem": {"provider": 5}},
                                         {"name": "odd", "virtual_path": "/Odd", "mapped_path": folder.name}]}
        for patch in (mock.patch.object(hooks, "HOME_ROOT", self.data + "/data"),
                      mock.patch.object(connect, "sftpgo", lambda method, path, *a, **k: (200, self.user))):
            patch.start(); self.addCleanup(patch.stop)

    def paths(self, q): return [r["path"] for r in search.search("alice", q)["results"]]

    def test_finds_own_and_shared_files_and_nothing_else(self):
        # not the trash, another's files through a link, a folder one may not list,
        # what a mount hides, a network folder, or a folder outside SFTPGo's data
        self.assertEqual(sorted(self.paths("INVOICE")), ["/Design/Logos/invoice-logo.png", "/Work/Invoices", "/Work/Invoices/Invoice 2026.pdf"])

    def test_syncthing_s_own_files_are_not_found(self):
        os.makedirs(f"{self.data}/data/alice/Work/.stversions")
        for name in ("Work/.stversions/invoice~old.pdf", "Work/.syncthing.invoice.pdf.tmp", "Work/.stfolder-invoice"):
            with open(f"{self.data}/data/alice/{name}", "w") as f: f.write("x")
        self.assertEqual(sorted(self.paths("invoice")), ["/Design/Logos/invoice-logo.png", "/Work/.stfolder-invoice", "/Work/Invoices", "/Work/Invoices/Invoice 2026.pdf"])

    def test_every_word_counts(self):
        self.assertEqual(self.paths("2026 invoice"), ["/Work/Invoices/Invoice 2026.pdf"])

    def test_a_shared_folder_is_found_by_its_name(self):
        self.assertEqual(self.paths("desig"), ["/Design"])

    def test_stops_and_says_so(self):
        found, more = search.walk(self.user, ["invoice"], most=1)
        self.assertEqual((len(found), more), (1, True))
        ticks = iter([0, 10, 20])
        self.assertEqual(search.walk(self.user, ["invoice"], clock=lambda: next(ticks))[1], True)

    def test_refuses_a_short_or_odd_question(self):
        for q in ("a", "", "x" * 101, "a\nb"):
            with self.assertRaises(search.Error): search.search("alice", q)

if __name__ == "__main__": unittest.main()
