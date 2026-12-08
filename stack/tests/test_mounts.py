"""A person's network folders (sftpgo-hooks mounts.py), against stand-ins:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_mounts.py"""
import sys, unittest
from unittest import mock
sys.path.insert(0, "/app")
import connect, hooks, key_routes, mounts

ASK = {"name": "Zion", "host": "nas.example.org", "port": "2022", "username": "ada", "password": "secret", "remote": "photos/../docs"}

class Asking(unittest.TestCase):
    def test_the_request_is_tidied(self):
        w = mounts.wanted(ASK)
        self.assertEqual((w["port"], w["remote"], w["private_key"]), (2022, "/docs", ""))

    def test_what_is_refused(self):
        for bad in ({"name": "a/b"}, {"name": ".x"}, {"name": ""}, {"host": "a b"}, {"host": "-oProxy"}, {"port": "70000"}, {"port": "x"},
                    {"username": ""}, {"password": ""}, {"private_key": "-----BEGIN PRIVATE KEY-----"}, {"password": "", "private_key": "nonsense"}):
            with self.assertRaises(mounts.Error, msg=bad): mounts.wanted({**ASK, **bad})

    def test_only_public_addresses(self):
        for ip in ("127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.1.5", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "100.64.0.1", "0.0.0.0", "224.0.0.1"):
            self.assertFalse(mounts.public(ip), ip)
        for ip in ("8.8.8.8", "2001:4860:4860::8888"): self.assertTrue(mounts.public(ip), ip)

    def test_a_name_with_one_private_address_is_refused_unless_allowed(self):
        found = [(2, 1, 6, "", ("8.8.8.8", 22)), (2, 1, 6, "", ("10.0.0.1", 22))]
        with mock.patch("socket.getaddrinfo", lambda *a, **k: found):
            with self.assertRaises(mounts.Error) as e: mounts.address("x.example", 22)
            self.assertEqual(e.exception.code, "private address")
            with mock.patch.object(mounts, "ALLOWED", {"x.example:22"}): self.assertEqual(mounts.address("x.example", 22), "8.8.8.8")

    def test_drive_s_key_opens_the_routes(self):
        for method, path in (("GET", "/drive/mounts"), ("POST", "/drive/mounts"), ("DELETE", "/drive/mounts/net-ada-0a1b2c3d")):
            self.assertTrue(key_routes.allowed("drive-projects", method, path))
        self.assertFalse(key_routes.allowed("drive-projects", "DELETE", "/drive/shared"))

    def test_only_one_s_own_can_be_removed(self):
        user = {"virtual_folders": [{"name": "hdd", "virtual_path": "/hdd"}, {"name": "net-bob-0a1b2c3d", "virtual_path": "/b"}]}
        with mock.patch.object(mounts, "_user", lambda uid: user):
            for folder in ("hdd", "net-bob-0a1b2c3d", "net-ada-0a1b2c3d", "group-x"):
                with self.assertRaises(mounts.Error, msg=folder): mounts.remove("ada", folder)

    def test_the_sign_in_hooks_keep_them(self):
        user = {"virtual_folders": [{"name": "hdd", "virtual_path": "/zion", "quota_size": -1, "quota_files": -1}, {"name": "group-old", "virtual_path": "/old"}],
                "permissions": {"/": ["*"], "/zion": ["list"]}}
        with mock.patch.object(connect, "sftpgo", lambda *a, **k: (200, user)):
            made = hooks.user_object("ada", "a@x")
        self.assertEqual([f["name"] for f in made["virtual_folders"]], ["hdd"])
        self.assertEqual(made["permissions"], {"/": ["*"], "/zion": ["list"]})
        # counted apart whatever it was: -1 would add the whole remote disk to the person's quota
        self.assertEqual([(f["quota_size"], f["quota_files"]) for f in made["virtual_folders"]], [(0, 0)])
        with mock.patch.object(connect, "sftpgo", lambda *a, **k: (500, None)):
            with self.assertRaises(RuntimeError): hooks.user_object("ada", "a@x")

    def test_a_busy_file_server_does_not_drop_a_folder(self):
        user = {"virtual_folders": [{"name": "hdd", "virtual_path": "/zion"}]}
        folder = {"filesystem": {"provider": mounts.SFTP}}
        answers = iter([(500, None), (200, folder)])
        with mock.patch.object(mounts, "_user", lambda uid: user), mock.patch.object(connect, "sftpgo", lambda *a, **k: next(answers)), mock.patch.object(mounts.time, "sleep", lambda s: None):
            self.assertEqual([m["path"] for m in mounts.listing("ada")], ["/zion"])
        with mock.patch.object(mounts, "_user", lambda uid: user), mock.patch.object(connect, "sftpgo", lambda *a, **k: (500, None)), mock.patch.object(mounts.time, "sleep", lambda s: None):
            with self.assertRaises(mounts.Error): mounts.listing("ada")

    def test_a_group_of_the_same_name_goes_beside(self):
        import places
        with mock.patch.object(places, "load", lambda: {}):
            made = places.entries("ada", ["Zion", "Compta"], ["/zion", "/Zion (2)"])
        self.assertEqual([f["virtual_path"] for f in made], ["/Zion (3)", "/Compta"])

if __name__ == "__main__":
    unittest.main()
