#!/bin/bash
# Point a node at another address of the oracle, without a new image. A node keeps the address it posts to as LIFE_API
# in /data/life-node/env, and the oracle cannot change it over the air (life-config leaves out whatever could cut the
# link). So when the oracle moves, as it did to lifeoracle.org on 9 December 2026, each node built before the move is
# told once, on its cable, its WiFi or at a visit:
#
#     sudo bash node/set-oracle.sh                                   # https://lifeoracle.org/api/v1
#     sudo bash node/set-oracle.sh https://life.example.org/api/v1   # another instance
#
# Nothing changes unless the new address answers from this node first. The old settings stay beside the new ones as
# env.before-oracle-<time>; the same command with the old address goes back. The device tokens stay as they are, so
# the new address must be the same oracle or one that knows them. What posts over the cable or the WiFi (life-live)
# is restarted and uses the new address at once; everything else reads the file at its next run.
set -euo pipefail
NEW=${1:-https://lifeoracle.org/api/v1}
NEW=${NEW%/}
ENVF=${LIFE_ENV:-/data/life-node/env}
TEST=${LIFE_SET_ORACLE_TEST:-}   # the tests' own switch: no root, no network, no systemd
say() { echo "set-oracle: $*"; }

[[ $NEW =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/api/v1$ ]] || { echo "not an oracle address: $NEW (https://<host>/api/v1)"; exit 1; }
[ -n "$TEST" ] || [ "$(id -u)" = 0 ] || { echo "run it with sudo"; exit 1; }
[ -f "$ENVF" ] || { echo "no $ENVF: is this a Life node?"; exit 1; }

cur=$(sed -n 's/^LIFE_API=//p' "$ENVF" | tail -n 1 | sed 's/[[:space:]]*#.*$//; s/[[:space:]]*$//')
cur=${cur%/}
if [ "$cur" = "$NEW" ]; then say "this node already posts to $NEW; nothing changed"; exit 0; fi

# the new address must answer from here, over whatever link the node has now, or the node would go silent
if [ -z "$TEST" ]; then
  curl -fsS -m 30 -o /dev/null "${NEW%/api/v1}/api/health" || { echo "$NEW does not answer from this node; nothing changed"; exit 1; }
fi

cp -p "$ENVF" "$ENVF.before-oracle-$(date +%Y%m%d-%H%M%S)"
if grep -q '^LIFE_API=' "$ENVF"; then
  sed -i "s#^LIFE_API=.*#LIFE_API=$NEW#" "$ENVF"
else
  printf 'LIFE_API=%s\n' "$NEW" >> "$ENVF"
fi
[ -n "$cur" ] || cur="not set"
say "LIFE_API was $cur, is now $NEW"

if [ -z "$TEST" ] && systemctl is-active --quiet life-live.service 2>/dev/null; then
  systemctl restart life-live.service && say "life-live restarted: on a cable or WiFi the node's page shows it live within a minute"
fi
say "the hourly post, the soil readings and the clips use it from their next run"
