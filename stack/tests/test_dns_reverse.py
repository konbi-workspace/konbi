"""scripts/dns-reverse.py: what it says for each answer. python3 tests/test_dns_reverse.py"""
import importlib.util
import os
import unittest

spec = importlib.util.spec_from_file_location("r", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "dns-reverse.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class Reverse(unittest.TestCase):
    def say(self, names):
        return m.message("203.0.113.10", "stalwart.example.org", lookup=lambda ip: names)

    def test_right(self):
        self.assertIn("banane", self.say(["stalwart.example.org"]))

    def test_the_hosts_default(self):
        out = self.say(["vps123.host.example"])
        self.assertIn("to   stalwart.example.org", out)
        self.assertIn("today: vps123.host.example", out)

    def test_none(self):
        self.assertIn("today: nothing", self.say([]))

    def test_unknown(self):
        def down(ip):
            raise OSError("no network")
        self.assertIn("could not check", m.message("203.0.113.10", "x", lookup=down))


if __name__ == "__main__":
    unittest.main()
