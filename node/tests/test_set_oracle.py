"""Tests for node/set-oracle.sh: the one line of /data/life-node/env that says where a node posts.

    python3 -B -m unittest discover -s node/tests -v
"""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "set-oracle.sh"
ENV = """NODE_HOSTNAME=life-node-9
LIFE_API=https://life.oncra.org/api/v1
LIFE_DEVICE_TOKEN=lo_dev_abc
SCHEDULE=season
"""


class SetOracle(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = Path(self.tmp.name) / "env"
        self.env.write_text(ENV)

    def tearDown(self):
        self.tmp.cleanup()

    def run_it(self, *args):
        return subprocess.run(["bash", str(SCRIPT), *args], capture_output=True, text=True,
                              env={**os.environ, "LIFE_ENV": str(self.env), "LIFE_SET_ORACLE_TEST": "1"})

    def backups(self):
        return sorted(p.name for p in Path(self.tmp.name).glob("env.before-oracle-*"))

    def test_default_is_lifeoracle_and_only_that_line_changes(self):
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.env.read_text(), ENV.replace("https://life.oncra.org/api/v1", "https://lifeoracle.org/api/v1"))
        self.assertIn("was https://life.oncra.org/api/v1, is now https://lifeoracle.org/api/v1", r.stdout)

    def test_the_old_settings_are_kept_beside_the_new(self):
        self.run_it()
        kept = self.backups()
        self.assertEqual(len(kept), 1)
        self.assertEqual((Path(self.tmp.name) / kept[0]).read_text(), ENV)

    def test_a_second_run_changes_nothing(self):
        self.run_it()
        before = self.env.read_text()
        r = self.run_it()
        self.assertEqual(r.returncode, 0)
        self.assertIn("already posts to https://lifeoracle.org/api/v1", r.stdout)
        self.assertEqual(self.env.read_text(), before)
        self.assertEqual(len(self.backups()), 1)

    def test_going_back_is_the_same_command(self):
        self.run_it()
        r = self.run_it("https://life.oncra.org/api/v1/")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("LIFE_API=https://life.oncra.org/api/v1\n", self.env.read_text())

    def test_a_node_without_the_line_gets_one(self):
        self.env.write_text("NODE_HOSTNAME=life-node-9\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.env.read_text(), "NODE_HOSTNAME=life-node-9\nLIFE_API=https://lifeoracle.org/api/v1\n")

    def test_a_comment_after_the_address_is_not_part_of_it(self):
        self.env.write_text("LIFE_API=https://lifeoracle.org/api/v1   # the oracle\n")
        r = self.run_it()
        self.assertIn("already posts", r.stdout)

    def test_what_is_not_an_oracle_address_is_refused(self):
        for bad in ("http://lifeoracle.org/api/v1", "https://lifeoracle.org", "lifeoracle.org", "https://x/api/v1; reboot"):
            r = self.run_it(bad)
            self.assertNotEqual(r.returncode, 0, bad)
            self.assertEqual(self.env.read_text(), ENV)
        self.assertEqual(self.backups(), [])

    def test_no_env_file_no_change(self):
        self.env.unlink()
        r = self.run_it()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("is this a Life node?", r.stdout)


if __name__ == "__main__":
    unittest.main()
