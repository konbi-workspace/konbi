import os, sys, unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "sftpgo-hooks"))
ENV = {"SITE_FOLDERS": "lip/Documentation, claude/Blog ,bad,/x,claude/"}


class Sites(unittest.TestCase):
    def setUp(self):
        fake = {"places": mock.Mock(), "shares": mock.Mock()}
        fake["places"].normal = lambda p: "/" + p.strip("/") if p.strip("/") else "/"
        fake["shares"].load.return_value = {"abc": {"owner": "claude", "path": "/Blog"}}
        fake["places"].shared.return_value = [{"path": "/Projets/Blog", "id": "abc"}, {"path": "/other", "id": "zzz"}]
        patch = mock.patch.dict(sys.modules, fake)
        patch.start()
        self.addCleanup(patch.stop)
        sys.modules.pop("sites", None)
        import sites
        self.sites, self.places = sites, fake["places"]

    def test_own_and_received(self):
        with mock.patch.dict(os.environ, ENV):
            self.assertEqual(self.sites.paths("lip"), {"paths": ["/Documentation", "/Projets/Blog"]})

    def test_the_owner_sees_their_own_path(self):
        with mock.patch.dict(os.environ, ENV):
            self.assertEqual(self.sites.paths("claude"), {"paths": ["/Blog"]})

    def test_nothing_configured_asks_nothing(self):
        with mock.patch.dict(os.environ, {"SITE_FOLDERS": ""}):
            self.assertEqual(self.sites.paths("lip"), {"paths": []})
        self.places.shared.assert_not_called()


if __name__ == "__main__":
    unittest.main()
