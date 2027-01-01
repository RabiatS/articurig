"""
A grid of characters talking, each seen from the front and from the side, as one video with the
actors' recordings. Two layouts:

  python3 tools/grid-video.py people [out/video/people.mp4]   six Rocketbox people, two voices
  python3 tools/grid-video.py styles [out/video/styles.mp4]   CHIMERA and five looks, one voice

Needs the frames first (frame f is f/30 s into its recording in every folder), from
tools/blender-talk.py at --size 480x600 into out/blender/cast/<name>-front and -side (the job list
is in docs/status.md, 4 Dec 2026), and CHIMERA's from tools/chimera-frames.ts (with and without
--side). When a layout has two lines they take turns: the cells on the first line talk, then the
cells on the second, each holding still while the other voice speaks.
"""
import json, os, subprocess, sys, tempfile

FF = os.environ.get("FFMPEG", "/Users/rabiats/.venvs/ml/bin/ffmpeg")
B, R = "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf"
BG = "0x2e3339"
VW, VH, LAB, TOP, FOOT, COLS = 320, 400, 58, 90, 34, 3  # one view; a cell is two views side by side
LEAD, GAP, TAIL, FPS = 0.4, 0.5, 0.8, 30
C = "out/blender/cast/"


def cell(title, sub, name, line, alpha=False, front=None, side=None):
    return dict(title=title, sub=sub, line=line, alpha=alpha, front=front or f"{C}{name}-front", side=side or f"{C}{name}-side")


LAYOUTS = {
    "people": dict(
        title="Six more people, front and side",
        cells=[
            cell("Female_Party_02", "realistic, 15 of its 52 ARKit shapes", "party02", "slt_a0002"),
            cell("Female_Adult_03", "realistic, 15 of its 52 ARKit shapes", "female03", "slt_a0002"),
            cell("Female_Adult_06", "realistic, 15 of its 52 ARKit shapes", "female06", "slt_a0002"),
            cell("Male_Adult_04", "realistic, 15 of its 52 ARKit shapes", "male04", "bdl_a0001"),
            cell("Male_Adult_19", "realistic, 15 of its 52 ARKit shapes", "male19", "bdl_a0001"),
            cell("Male_Child_02", "realistic, 15 of its 52 ARKit shapes", "child02", "bdl_a0001"),
        ],
        credit="Characters: Microsoft Rocketbox avatars, MIT   |   Recordings: CMU ARCTIC, speakers SLT (top row) and BDL (bottom row)",
    ),
    "styles": dict(
        title="One line, six looks, front and side",
        cells=[
            cell("CHIMERA: the source", "its simulated vocal tract", None, "slt_a0002",
                 front="out/blender/frames-chimera", side="out/blender/frames-chimera-side"),
            cell("Anime", "VRM sample inked, its own 5 mouth shapes", "anime", "slt_a0002", alpha=True),
            cell("3D animated film", "Rain, ArticuRig's face bones", "rain", "slt_a0002"),
            cell("2D cartoon", "Rain in flat fills and ink lines", "cartoon", "slt_a0002", alpha=True),
            cell("Stop motion", "Female_Adult_06 in clay, on twos", "clay", "slt_a0002"),
            cell("Realistic", "Female_Party_02, 15 ARKit shapes", "party02", "slt_a0002"),
        ],
        credit="CHIMERA vocal tract model, MIT   |   Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0   |   VRM1 sample (c) pixiv, VRM Public License   |   Rocketbox (c) Microsoft, MIT   |   CMU ARCTIC, speaker SLT",
    ),
}


def main():
    kind = sys.argv[1] if len(sys.argv) > 1 else "styles"
    out = sys.argv[2] if len(sys.argv) > 2 else f"out/video/{kind}.mp4"
    lay = LAYOUTS[kind]
    cells = lay["cells"]
    lines = list(dict.fromkeys(c["line"] for c in cells))  # in order of first use
    frames = {}
    for c in cells:
        for v in ("front", "side"):
            if not os.path.exists(f"{c[v]}/0000.png"):
                sys.exit(f"missing {c[v]} (see the header)")
            frames[c[v]] = len([f for f in os.listdir(c[v]) if f.endswith(".png")])
    # each line's turn: when it starts and how long its frames run
    start, t = {}, LEAD
    dur = {}
    for l in lines:
        dur[l] = max(frames[c[v]] for c in cells if c["line"] == l for v in ("front", "side")) / FPS
        start[l] = t
        t += dur[l] + GAP
    total = round(t - GAP + TAIL, 3)

    tmp = tempfile.mkdtemp()
    def text(name, s):
        p = os.path.join(tmp, name)
        open(p, "w").write(s)
        return p
    def dt(font, path, size, color, x, y):
        return f"drawtext=fontfile='{font}':textfile='{path}':fontsize={size}:fontcolor={color}:x={x}:y={y}"

    args, g, views = [], [], []
    for i, c in enumerate(cells):
        for v in ("front", "side"):
            k = len(args) // 4
            args += ["-framerate", str(FPS), "-i", f"{c[v]}/%04d.png"]
            n, s = frames[c[v]] / FPS, start[c["line"]]
            src = f"[{k}]"
            if c["alpha"]:  # rendered without a background: put it on the others' colour
                g.append(f"color=c={BG}:s=480x600:r={FPS}[bg{k}];[bg{k}]{src}overlay=shortest=1:format=auto[o{k}]")
                src = f"[o{k}]"
            g.append(f"{src}format=rgb24,scale={VW}:{VH}:flags=lanczos,setsar=1,"
                     f"tpad=start_mode=clone:start_duration={s:.3f}:stop_mode=clone:stop_duration={total - s - n:.3f}[v{k}]")
            views.append((f"[v{k}]", i, v))
    nv = len(args) // 4
    for j, l in enumerate(lines):
        args += ["-i", f"out/aligned/{l}/actor.wav"]
    layout = "|".join(f"{(i % COLS) * 2 * VW + (VW if v == 'side' else 0)}_{(i // COLS) * (VH + LAB)}" for _, i, v in views)
    W, rows = COLS * 2 * VW, (len(cells) + COLS - 1) // COLS
    H = TOP + rows * (VH + LAB) + FOOT
    lab = []
    for i, c in enumerate(cells):
        x, y = (i % COLS) * 2 * VW, TOP + (i // COLS) * (VH + LAB) + VH
        lab.append(dt(B, text(f"t{i}", c["title"]), 22, "white", f"{x}+({2 * VW}-text_w)/2", y + 6))
        lab.append(dt(R, text(f"s{i}", c["sub"]), 17, "0xb8c0cc", f"{x}+({2 * VW}-text_w)/2", y + 34))
    said = "   then   ".join(f"\"{json.load(open(f'out/aligned/{l}/line.json'))['text']}\"" for l in lines)
    g.append("".join(v for v, _, _ in views) + f"xstack=inputs={len(views)}:layout={layout}:fill=0x22262e,"
             f"pad={W}:{H}:0:{TOP}:color=0x22262e,"
             # the gaps between cells
             + "".join(f"drawbox=x={col * 2 * VW - 1}:y={TOP}:w=2:h={rows * (VH + LAB)}:color=0x22262e:t=fill," for col in range(1, COLS))
             + ",".join([dt(B, text("title", lay["title"]), 32, "white", "(w-text_w)/2", 14),
                         dt(R, text("line", said), 19, "0xb8c0cc", "(w-text_w)/2", 56)] + lab
                        + [dt(R, text("credit", lay["credit"]), 13, "0x7d8590", "(w-text_w)/2", H - 24)])
             + ",format=yuv420p[v]")
    a = []
    for j, l in enumerate(lines):
        ms = round(start[l] * 1000)
        a.append(f"[{nv + j}:a]aresample=48000,aformat=channel_layouts=mono,adelay={ms}:all=1[a{j}]")
    g += a
    g.append("".join(f"[a{j}]" for j in range(len(lines))) + f"amix=inputs={len(lines)}:normalize=0,apad=whole_dur={total},atrim=0:{total}[a]")
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    subprocess.run([FF, "-y", "-nostdin", "-loglevel", "error", *args, "-filter_complex", ";".join(g), "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-c:a", "aac", "-b:a", "160k", "-t", str(total),
                    "-movflags", "+faststart", out], check=True)
    print(f"wrote {out} ({W}x{H}, {total} s)")


main()
