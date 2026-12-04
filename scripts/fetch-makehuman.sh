#!/usr/bin/env bash
# Fetch MakeHuman's base mesh (CC0: see data/makehuman/LICENSE.ASSETS.md) from a pinned commit into
# data/makehuman/. The base mesh carries helper geometry for the teeth and tongue, which the test
# head uses. Same source and commit as CHIMERA's body rig (vendor/chimera/tools/rig/gen-body.ts).
set -euo pipefail
cd "$(dirname "$0")/.."
COMMIT=a8bc2d54ff0ac92e78ff71431b1023eda42bf482
BASE=https://raw.githubusercontent.com/makehumancommunity/makehuman/$COMMIT
d=data/makehuman
mkdir -p "$d"
[ -f "$d/LICENSE.ASSETS.md" ] || curl -fsS "$BASE/LICENSE.ASSETS.md" -o "$d/LICENSE.ASSETS.md"
[ -f "$d/base.obj" ] || curl -fsS "$BASE/makehuman/data/3dobjs/base.obj" -o "$d/base.obj"
# male and female young adults of each race (the female head is one of the rigger's test heads)
for t in macrodetails/{african,asian,caucasian}-{male,female}-young; do
  f="$d/targets/$t.target"
  mkdir -p "$(dirname "$f")"
  [ -f "$f" ] || curl -fsS "$BASE/makehuman/data/targets/$t.target" -o "$f"
done
# the smile target, to find the lip corners (the vertices it moves most)
f="$d/targets/expression/mouth-corner-puller.target"
mkdir -p "$(dirname "$f")"
[ -f "$f" ] || curl -fsS "$BASE/makehuman/data/targets/expression/units/caucasian/mouth-corner-puller.target" -o "$f"
ls -la "$d"
