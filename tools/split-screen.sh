#!/usr/bin/env bash
# One line, four panels side by side: CHIMERA's see-through head (the source) and the three free
# characters rendered in Blender, with the actor's recording. 2560x980, 30 fps.
#
#   tools/split-screen.sh [line] [out.mp4]      (defaults: slt_a0002, out/video/four-panels.mp4)
#
# Needs the frames first (frame f is f/30 s into the actor's recording in every folder):
#   bun tools/chimera-frames.ts --line slt_a0002                 -> out/blender/frames-chimera
#   Blender + tools/blender-talk.py on each character's .glb:
#     out/rigged/vrm-sample-slt_a0002.glb   --transparent        -> out/blender/frames-vrm-sample-alpha
#     out/rigged/rocketbox-female01-...glb                       -> out/blender/frames-rocketbox-female01
#     out/rigged/rain-slt_a0002.glb                              -> out/blender/frames-rain
# The VRM sample is rendered on a transparent background and put on the others' colour here
# (its Standard view transform shows the world colour lighter than the AgX panels).
set -euo pipefail
cd "$(dirname "$0")/.."
LINE=${1:-slt_a0002}
OUT=${2:-out/video/four-panels.mp4}
FF=${FFMPEG:-/Users/rabiats/.venvs/ml/bin/ffmpeg}
F=out/blender
WAV=out/aligned/$LINE/actor.wav
for d in frames-chimera frames-vrm-sample-alpha frames-rocketbox-female01 frames-rain; do
  [ -f "$F/$d/0000.png" ] || { echo "missing $F/$d (see the header)" >&2; exit 1; }
done
[ -f "$WAV" ] || { echo "missing $WAV" >&2; exit 1; }

# drawtext reads its words from files: no quoting trouble with commas and apostrophes
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
TEXT=$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(d['text'])" "out/aligned/$LINE/line.json")
SPEAKER=$(echo "$LINE" | cut -d_ -f1 | tr a-z A-Z)
echo "One line, four views: CHIMERA's vocal tract and three free characters" > "$T/title"
echo "\"$TEXT\"   (CMU ARCTIC, speaker $SPEAKER)" > "$T/line"
echo "CHIMERA: the source" > "$T/p1"; echo "its simulated tract, aligned to the voice" > "$T/s1"
echo "Anime: VRM sample" > "$T/p2"; echo "its own 5 VRoid mouth shapes" > "$T/s2"
echo "Realistic: Microsoft Rocketbox" > "$T/p3"; echo "15 of its own 52 ARKit shapes" > "$T/s3"
echo "Disney-style: Rain" > "$T/p4"; echo "ArticuRig's face bones, 9 points" > "$T/s4"
echo "CHIMERA vocal tract model, MIT   |   Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0   |   Rocketbox (c) Microsoft, MIT   |   VRM1 sample (c) pixiv, VRM Public License" > "$T/credit"

B="/System/Library/Fonts/Supplemental/Arial Bold.ttf"
R="/System/Library/Fonts/Supplemental/Arial.ttf"
dt() { echo "drawtext=fontfile='$1':textfile='$T/$2':fontsize=$3:fontcolor=$4:x=$5:y=$6"; }
lab() { # panel n (0-3): name and how it moves, under the panel
  local x=$(( $1 * 640 ))
  echo "$(dt "$B" "p$(( $1 + 1 ))" 26 white "$x+(640-text_w)/2" 900),$(dt "$R" "s$(( $1 + 1 ))" 20 0xb8c0cc "$x+(640-text_w)/2" 934)"
}
DUR=$(python3 -c "import wave,sys;w=wave.open(sys.argv[1]);print(w.getnframes()/w.getframerate())" "$WAV")
TOTAL=$(python3 -c "print(round($DUR + 0.4 + 0.85, 2))")

G="color=c=0x2e3339:s=640x800:r=30[bg];[bg][1]overlay=shortest=1:format=auto,format=rgb24[vrm];"
G+="[0]format=rgb24[chim];[2]format=rgb24[rb];[3]format=rgb24[rain];"
G+="[chim][vrm][rb][rain]hstack=4,pad=2560:980:0:90:color=0x22262e,"
G+="drawbox=x=639:y=90:w=2:h=800:color=0x22262e:t=fill,"
G+="$(dt "$B" title 34 white '(w-text_w)/2' 18),$(dt "$R" line 22 0xb8c0cc '(w-text_w)/2' 60),"
G+="$(lab 0),$(lab 1),$(lab 2),$(lab 3),$(dt "$R" credit 14 0x7d8590 '(w-text_w)/2' 962),"
G+="tpad=start_mode=clone:start_duration=0.4:stop_mode=clone:stop_duration=0.85,format=yuv420p[v];"
G+="[4]aresample=48000,adelay=400:all=1,apad=whole_dur=$TOTAL,atrim=0:$TOTAL[a]"

mkdir -p "$(dirname "$OUT")"
"$FF" -y -nostdin -loglevel error \
  -framerate 30 -i "$F/frames-chimera/%04d.png" -framerate 30 -i "$F/frames-vrm-sample-alpha/%04d.png" \
  -framerate 30 -i "$F/frames-rocketbox-female01/%04d.png" -framerate 30 -i "$F/frames-rain/%04d.png" -i "$WAV" \
  -filter_complex "$G" -map "[v]" -map "[a]" -c:v libx264 -crf 18 -preset slow -c:a aac -b:a 160k -t "$TOTAL" \
  -movflags +faststart "$OUT"
echo "wrote $OUT ($TOTAL s)"
