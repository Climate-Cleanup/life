"""Tests for node/set-bird-models.sh: the config edit that sets the bird models on models.enabled and every bird source.

    python3 -B -m unittest discover -s node/tests -v
"""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "set-bird-models.sh"
CONFIG = """models:
    enabled:
        - birdnet
        - perch_v2
        - bat
        - birdnet_plus_v3.0
realtime:
    audio:
        sources:
            - name: I2S microphone
              device: ":0,0"
              models:
                - birdnet
                - perch_v2
                - birdnet_plus_v3.0
              quietHours:
                enabled: false
            - name: I2S witness
              device: ":0,0"
              models:
                - birdnet
            - name: Bat microphone
              device: ":1,0"
              models:
                - bat
"""


class Edit(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        src = SCRIPT.read_text()
        self.code = root / "edit.py"
        self.code.write_text(src[src.index("<<'PY'\n") + 6:src.index("\nPY\n")])
        self.cfg = root / "config.yaml"
        self.cfg.write_text(CONFIG)

    def tearDown(self):
        self.tmp.cleanup()

    def edit(self, *want: str) -> str:
        r = subprocess.run([sys.executable, "-I", str(self.code), str(self.cfg), *want], capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.strip()

    def models_of(self, name: str) -> list[str]:
        lines, out = self.cfg.read_text().split("\n"), []
        k = lines.index(f"            - name: {name}")
        j = lines.index("              models:", k) + 1
        while lines[j].startswith("                - "):
            out.append(lines[j].strip()[2:]); j += 1
        return out

    def enabled(self) -> list[str]:
        lines, out = self.cfg.read_text().split("\n"), []
        j = lines.index("    enabled:") + 1
        while lines[j].startswith("        - "):
            out.append(lines[j].strip()[2:]); j += 1
        return out

    def test_v3_alone_keeps_the_bat_model_and_the_rest(self):
        self.edit("birdnet_plus_v3.0")
        self.assertEqual(self.enabled(), ["birdnet_plus_v3.0", "bat"])
        self.assertEqual(self.models_of("I2S microphone"), ["birdnet_plus_v3.0"])
        self.assertEqual(self.models_of("I2S witness"), ["birdnet_plus_v3.0"])
        self.assertEqual(self.models_of("Bat microphone"), ["bat"])
        self.assertIn("quietHours:\n                enabled: false", self.cfg.read_text())

    def test_back_to_three_and_a_second_run_changes_nothing(self):
        self.edit("birdnet_plus_v3.0")
        self.edit("birdnet", "birdnet_plus_v3.0", "perch_v2")
        self.assertEqual(self.enabled(), ["birdnet", "birdnet_plus_v3.0", "perch_v2", "bat"])
        self.assertEqual(self.edit("birdnet", "birdnet_plus_v3.0", "perch_v2"), "already set")


if __name__ == "__main__":
    unittest.main()
