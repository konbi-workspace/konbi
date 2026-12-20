"""fetch.sh and upstream.lock, with a fake docker: which image is pulled, from where."""
import os, shutil, subprocess, tempfile, unittest
from pathlib import Path

FETCH = Path(__file__).resolve().parent.parent / "scripts/fetch.sh"
A, B, ID = "sha256:" + "a" * 64, "sha256:" + "b" * 64, "sha256:" + "c" * 64
FORGE = f"forge.konbi.cc/konbi/upstream/docker.io/library/caddy@{A}"
UPSTREAM = f"docker.io/library/caddy@{A}"
FAKE = """#!/bin/sh
echo "$*" >> "$LOG"
case "$1 $2" in
  "image inspect") [ -n "$LOCAL_ID" ] || exit 1; echo "$LOCAL_ID" ;;
  "pull -q") case " $DOWN " in *" ${3%%/*} "*) exit 1 ;; esac ;;
esac
"""


@unittest.skipUnless(os.uname().machine == "x86_64", "upstream.lock is amd64")
class Fetch(unittest.TestCase):
    def run_fetch(self, local="", down="", image="caddy:2.11.9", compose="caddy:2.11.9"):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "scripts").mkdir()
            (d / "bin").mkdir()
            shutil.copy(FETCH, d / "scripts")
            (d / "bin/docker").write_text(FAKE)
            (d / "bin/docker").chmod(0o755)
            (d / "release.lock").write_text("")
            (d / "compose.yaml").write_text(f"services:\n  web:\n    image: {compose}\n")
            (d / "upstream.lock").write_text(f"# comment\n{image} {UPSTREAM} {ID}\n")
            log = d / "log"
            log.touch()
            r = subprocess.run(["sh", str(d / "scripts/fetch.sh")], capture_output=True, text=True,
                               env={"PATH": f"{d}/bin:{os.environ['PATH']}", "LOG": str(log),
                                    "LOCAL_ID": local, "DOWN": down})
            self.assertEqual(r.returncode, 0, r.stderr)
            calls = [l for l in log.read_text().splitlines() if l.startswith(("pull", "tag"))]
            return calls, r.stderr

    def test_from_the_forge(self):
        self.assertEqual(self.run_fetch()[0], [f"pull -q {FORGE}", f"tag {FORGE} caddy:2.11.9"])

    def test_forge_down_takes_the_publisher(self):
        self.assertEqual(self.run_fetch(down="forge.konbi.cc")[0],
                         [f"pull -q {FORGE}", f"pull -q {UPSTREAM}", f"tag {UPSTREAM} caddy:2.11.9"])

    def test_both_down_warns_and_goes_on(self):
        calls, err = self.run_fetch(down="forge.konbi.cc docker.io")
        self.assertFalse([c for c in calls if c.startswith("tag")])
        self.assertIn("warning: image caddy:2.11.9", err)

    def test_already_the_pinned_image(self):
        self.assertEqual(self.run_fetch(local=ID)[0], [])

    def test_already_there_containerd_store(self):
        self.assertEqual(self.run_fetch(local=A)[0], [])

    def test_tag_republished_is_replaced(self):
        self.assertEqual(self.run_fetch(local=B)[0], [f"pull -q {FORGE}", f"tag {FORGE} caddy:2.11.9"])

    def test_version_no_longer_used(self):
        self.assertEqual(self.run_fetch(compose="caddy:2.12.0")[0], [])

    def test_default_of_a_variable(self):
        self.assertEqual(len(self.run_fetch(compose="caddy:${TRY:-2.11.9}")[0]), 2)

    def test_pinned_by_compose_itself(self):
        self.assertEqual(self.run_fetch(image=f"caddy@{A}", compose=f"caddy@{A}")[0], [])


if __name__ == "__main__":
    unittest.main()
