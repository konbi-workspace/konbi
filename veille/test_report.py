import unittest
from datetime import datetime, timezone

import report

HOST = {"os": "Debian", "updates": {"all": 2, "security": ["openssl"], "lists_age_days": 1}, "kernel": {"running": "6.1", "reboot": False},
        "ports": ["22/tcp sshd"], "ssh": {"passwordauthentication": "no"}, "shells": ["root (uid 0)"], "keys": [], "failed_units": [],
        "containers": [{"name": "c", "image": "caddy:2.9", "status": "running", "health": "healthy", "restart": "always",
                        "privileged": False, "socket": False}], "open_secrets": [], "disk_percent": 40, "jails": ["sshd"]}
NONE = {"exploited": [], "certfr": [], "releases": []}


class Report(unittest.TestCase):
    def test_security_update_is_to_do(self):
        self.assertEqual(report.findings(HOST)[0], ["1 mise(s) à jour de sécurité : openssl"])

    def test_a_new_port_shows(self):
        after = {**HOST, "ports": ["22/tcp sshd", "4444/tcp nc"]}
        self.assertEqual(report.changes(HOST, after), ["+ port ouvert : 4444/tcp nc"])

    def test_an_unreached_server_and_an_unread_source_are_said(self):
        subject, text = report.render({"mail": HOST}, {"forge": "timeout"}, {}, NONE, ["CERT-FR (avis)"], datetime.now(timezone.utc))
        self.assertIn("non audité", subject)
        self.assertIn("NON AUDITÉ : timeout", text)
        self.assertIn("SOURCES NON LUES : CERT-FR (avis)", text)

    def test_feed_keeps_only_the_new(self):
        rss = b"<rss><channel><item><title>old</title><pubDate>Mon, 01 Jan 2024 00:00:00 +0000</pubDate></item>" \
              b"<item><title>new</title><link>u</link><pubDate>Fri, 18 Dec 2026 00:00:00 +0000</pubDate></item></channel></rss>"
        self.assertEqual([t for t, _, _ in report.feed(rss, datetime(2026, 12, 12, tzinfo=timezone.utc))], ["new"])

    def test_images_that_cannot_be_read_are_said(self):
        self.assertIn("NON analysées", "\n".join(report.image_lines({"m": HOST}, lambda i: None)))
        self.assertIn("3 critiques", "\n".join(report.image_lines({"m": HOST}, lambda i: (3, 1))))

    def test_running_version(self):
        self.assertEqual(report.running({"m": HOST}), {"caddy": "2.9"})


if __name__ == "__main__":
    unittest.main()
