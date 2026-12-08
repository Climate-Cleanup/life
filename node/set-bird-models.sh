#!/bin/bash
# Choose which bird models a node runs, without a new image. The default is BirdNET+ V3.0 alone: on node 1's own clips
# (24 November 2026) it named the most birds and as few impossible ones as Perch v2, and BirdNET v2.4 gave the false
# Spotted Crakes; the models' files stay installed, so going back is the same command with other names.
#
#     sudo bash node/set-bird-models.sh                                  # BirdNET+ V3.0 alone
#     sudo bash node/set-bird-models.sh birdnet birdnet_plus_v3.0 perch_v2   # the three of apply-models.sh again
#
# Model ids as BirdNET-Go's models.enabled takes them: birdnet (v2.4), birdnet_plus_v3.0, perch_v2. Every model named
# must be installed (apply-models.sh puts V3.0 and Perch in place). Since BirdNET-Go 20260924 models.enabled is the
# whole enabled set, so v2.4 is off when it is not named. The bat model is not a bird model: it stays as it is, and
# life-mic keeps switching it with the sun. What this writes: models.enabled, and the model list of every source that
# listens for birds (the I2S microphone, the AudioMoth, the I2S witness); the bat microphone keeps the bat model alone.
# life-mic then rewrites its own sources from models.enabled and restarts BirdNET-Go. The config lives on /data, so
# the change holds after a reboot. The old config is kept beside it as config.yaml.before-bird-models-<time>.
set -euo pipefail
API=${BIRDNET_API:-http://127.0.0.1:8080/api/v2}
CONFIG=${BIRDNET_CONFIG:-/data/birdnet-go/config.yaml}
[ $# -gt 0 ] || set -- birdnet_plus_v3.0
for m in "$@"; do case $m in birdnet|birdnet_plus_v3.0|perch_v2|birdnet_v3.0) ;; *) echo "unknown bird model $m (birdnet, birdnet_plus_v3.0, perch_v2)"; exit 1 ;; esac; done
[ "$(id -u)" = 0 ] || { echo "run it with sudo"; exit 1; }
[ -f "$CONFIG" ] || { echo "no $CONFIG: is this a Life node with BirdNET-Go?"; exit 1; }
say() { echo "set-bird-models: $*"; }

# every named model must be installed, or BirdNET-Go would start without it and the node would hear no birds
inst=$(curl -fsS "$API/models/installed" 2>/dev/null || true)
for m in "$@"; do
  case $m in
    birdnet) ;;   # built into BirdNET-Go
    birdnet_plus_v3.0) grep -q "birdnet-plus-v3.0\|birdnet_plus_v3.0" <<<"$inst" || { echo "BirdNET+ V3.0 is not installed: run apply-models.sh first; nothing changed"; exit 1; } ;;
    perch_v2) grep -q "perch-v2\|perch_v2" <<<"$inst" || { echo "Perch v2 is not installed: run apply-models.sh first; nothing changed"; exit 1; } ;;
  esac
done

cp -p "$CONFIG" "$CONFIG.before-bird-models-$(date +%Y%m%d-%H%M%S)"
python3 - "$CONFIG" "$@" <<'PY'
import re, sys, pathlib
BIRD = {"birdnet", "birdnet_plus_v3.0", "perch_v2", "birdnet_v3.0"}
p, want = pathlib.Path(sys.argv[1]), sys.argv[2:]
lines = p.read_text().split("\n")
out, did = [], []
i = 0
while i < len(lines):
    line = lines[i]
    out.append(line)
    top = line == "models:"
    sub = re.match(r"^(\s+)models:\s*$", line)
    if not (top or sub):
        i += 1
        continue
    j = i + 1
    if top:  # models.enabled
        if j < len(lines) and re.match(r"^\s+enabled:\s*$", lines[j]):
            out.append(lines[j]); j += 1
        else:
            i += 1
            continue
    items = []
    while j < len(lines) and re.match(r"^\s+- \S", lines[j]) and (top or len(lines[j]) - len(lines[j].lstrip()) > len(sub.group(1))):
        items.append(lines[j]); j += 1
    names = [x.strip()[2:].strip().strip("'\"") for x in items]
    source = None if top else next((re.sub(r"^\s*- name:\s*", "", lines[k]).strip() for k in range(i, -1, -1) if re.match(r"^\s*- name:", lines[k])), None)
    if items and (top or any(n in BIRD for n in names)):
        pad = items[0][:len(items[0]) - len(items[0].lstrip())]
        rest = [n for n in names if n not in BIRD]   # the bat model, and anything else that is not a bird model
        new = want + rest
        if new != names:
            items = [f"{pad}- {n}" for n in new]
            did.append(f"{'models.enabled' if top else source}: {' '.join(names)} -> {' '.join(new)}")
    out += items
    i = j
if did:
    p.write_text("\n".join(out))
print("; ".join(did) or "already set")
PY

if command -v life-mic >/dev/null; then life-mic sync || true; fi
systemctl restart birdnet-go.service
for i in $(seq 1 24); do curl -fsS -o /dev/null "$API/app/config" 2>/dev/null && break; [ "$i" = 24 ] && { echo "BirdNET-Go did not come back within two minutes; see journalctl -u birdnet-go. The old config is beside it"; exit 1; }; sleep 5; done
say "BirdNET-Go is back. Enabled models, as it reports them:"
curl -fsS "$API/models" 2>/dev/null | python3 -c '
import sys, json
d = json.load(sys.stdin)
rows = d if isinstance(d, list) else d.get("models") or d.get("data") or []
for m in rows: print("  ", m.get("id"), "|", m.get("name"), "|", m.get("status") or m.get("state") or "")
' || echo "   (could not read $API/models)"
life-mic status 2>/dev/null | grep -E "^(mode|plugged|sources):" || true
