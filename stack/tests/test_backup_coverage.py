"""Every volume of compose.yaml is either backed up or listed, on purpose, as not: a new app can't be forgotten."""
import re, unittest
from pathlib import Path

STACK = Path(__file__).resolve().parent.parent


class Coverage(unittest.TestCase):
    def test_every_volume_is_decided(self):
        compose = (STACK / "compose.yaml").read_text().split("\nvolumes:\n", 1)[1]
        declared = set(re.findall(r"^  ([a-z0-9-]+):", compose, re.M))
        script = (STACK / "scripts/backup.sh").read_text()
        copied = set(re.search(r'^SMALL="([^"]*)"', script, re.M).group(1).split())
        other = set()
        for names in re.findall(r"^#   (?:saved another way|nothing to keep): +(.+)$", script, re.M):
            other |= set(names.split())
        self.assertGreater(len(declared), 30)
        self.assertEqual(sorted(declared - copied - other), [], "new volume: add it to scripts/backup.sh")
        self.assertEqual(sorted((copied | other) - declared), [], "no longer in compose.yaml: remove it")
        self.assertEqual(sorted(copied & other), [])


if __name__ == "__main__":
    unittest.main()
