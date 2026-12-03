#!/usr/bin/env bash
# Fetch a few CMU ARCTIC test utterances (audio, phone labels, prompts) into data/arctic/.
# CMU ARCTIC is free to use and redistribute under its own licence (data/arctic/<voice>/COPYING).
# http://festvox.org/cmu_arctic/
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=http://festvox.org/cmu_arctic/cmu_arctic
VOICES=${VOICES:-"bdl slt"}
IDS=${IDS:-"arctic_a0001 arctic_a0002 arctic_a0008 arctic_a0015"}
for v in $VOICES; do
  d="data/arctic/$v"
  mkdir -p "$d"
  [ -f "$d/COPYING" ] || curl -fsS "$BASE/cmu_us_${v}_arctic/COPYING" -o "$d/COPYING"
  [ -f "$d/txt.done.data" ] || curl -fsS "$BASE/cmu_us_${v}_arctic/etc/txt.done.data" -o "$d/txt.done.data"
  for id in $IDS; do
    [ -f "$d/$id.wav" ] || curl -fsS "$BASE/cmu_us_${v}_arctic/wav/$id.wav" -o "$d/$id.wav"
    [ -f "$d/$id.lab" ] || curl -fsS "$BASE/cmu_us_${v}_arctic/lab/$id.lab" -o "$d/$id.lab"
  done
done
ls -la data/arctic/*
