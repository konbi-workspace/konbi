"""scripts/dns-mail.py: what is written for MX and DMARC, and what is left alone. python3 tests/test_dns_mail.py"""
import importlib.util
import os
import unittest

spec = importlib.util.spec_from_file_location("dns_mail", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "dns-mail.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class MailRecords(unittest.TestCase):
    def go(self, mx=(), dmarc=(), yes=False, fail=False, provider="ovh", zone="example.org"):
        written = []

        def lookup(name, kind):
            if fail:
                raise OSError("no network")
            return list(mx if kind == "MX" else dmarc)

        m.run("img", zone, "example.org", "stalwart.example.org", provider, lookup=lookup, confirm=lambda q: yes,
              write=lambda a: written.append(a[0]) or True, say=lambda s: None)
        return written

    def test_empty_domain_gets_both(self):
        self.assertEqual(self.go(), ["--mx", "--txt"])

    def test_mail_elsewhere_stays_without_a_yes(self):
        self.assertEqual(self.go(mx=["1 smtp.google.com."]), ["--txt"])

    def test_mail_elsewhere_moves_on_a_yes(self):
        self.assertEqual(self.go(mx=["1 smtp.google.com."], yes=True), ["--mx", "--txt"])

    def test_our_mx_is_not_rewritten(self):
        self.assertEqual(self.go(mx=["10 stalwart.example.org."]), ["--txt"])

    def test_dmarc_is_never_touched(self):
        self.assertEqual(self.go(dmarc=['"v=DMARC1; p=none"'], yes=True), ["--mx"])

    def test_unknown_means_nothing(self):
        self.assertEqual(self.go(fail=True, yes=True), [])

    def test_no_provider_means_nothing(self):
        self.assertEqual(self.go(provider="none"), [])

    def test_other_zone_means_nothing(self):
        self.assertEqual(self.go(zone="example.net"), [])


if __name__ == "__main__":
    unittest.main()
