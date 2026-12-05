"""
Open an ArticuRig .glb in Blender, the way an animator would (File > Import > glTF), and render its
talking line: a face camera on the character's head bone, three lights, frames as PNGs.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender-talk.py -- \
    --glb out/rigged/rain-slt_a0001.glb --out out/blender/rain [--frames 0,40] [--height 0.5] [--up 0.06] \
    [--look standard|agx] [--size 640x800] [--transparent]

Prints what the import gave (actions, shape keys, frame range) so a broken import shows up here.
"""
import bpy, sys, math, re
from mathutils import Vector

opts = [a for a in sys.argv[sys.argv.index("--") + 1:] if a != "--transparent"]  # the one flag without a value
args = dict(zip(opts[::2], opts[1::2]))
glb, out = args["--glb"], args["--out"]
height, up = float(args.get("--height", 0.5)), float(args.get("--up", 0.06))
w, h = (int(v) for v in args.get("--size", "640x800").split("x"))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = 30  # before the import, so the 30 fps keys land on whole frames
bpy.ops.import_scene.gltf(filepath=glb)

# what came in
acts = [(a.name, tuple(round(f, 2) for f in a.frame_range)) for a in bpy.data.actions]
print("ACTIONS", acts)
for o in bpy.data.objects:
    ad = o.animation_data
    sk = o.data.shape_keys if o.type == "MESH" else None
    if (ad and ad.action) or (sk and sk.animation_data and sk.animation_data.action):
        print("ANIMATED", o.name, "obj:", ad.action.name if ad and ad.action else None, "shapes:", sk.animation_data.action.name if sk and sk.animation_data and sk.animation_data.action else None)
lo = min(a.frame_range[0] for a in bpy.data.actions) if bpy.data.actions else 0
hi = max(a.frame_range[1] for a in bpy.data.actions) if bpy.data.actions else 0
sc.frame_start, sc.frame_end = int(round(lo)), int(round(hi))
print("FRAMES", sc.frame_start, sc.frame_end)

# the head bone: where the camera looks
arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
head = None
for a in arms:
    for b in a.data.bones:
        n = re.sub(r"^mixamorig", "", b.name)
        if re.search(r"(^|[^a-z])head([^a-z]|$)", n, re.I) and not re.search(r"end|top|nub|tip", n, re.I):
            head = (a, b)
            break
    if head: break
if not head: raise SystemExit("no head bone")
a, b = head
p = a.matrix_world @ b.head_local
print("HEAD", b.name, tuple(round(c, 3) for c in p))
target = p + Vector((0, 0, up))

cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
sc.collection.objects.link(cam)
cam.data.sensor_fit, cam.data.sensor_height, cam.data.lens = "VERTICAL", 24, 85
d = height * 85 / 24
cam.location = target + Vector((0, -d, 0.02 * d))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
sc.camera = cam

def light(name, kind, energy, at, size=1.0, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, kind)
    l.energy, l.color = energy, color
    if kind == "AREA": l.size = size
    o = bpy.data.objects.new(name, l)
    sc.collection.objects.link(o)
    o.location = target + Vector(at)
    o.rotation_euler = (target - o.location).to_track_quat("-Z", "Y").to_euler()
light("Key", "AREA", 120 * height / 0.5, (-0.9 * d / 2, -0.9 * d / 2, 0.6 * d / 2), 1.2, (1.0, 0.96, 0.9))
light("Fill", "AREA", 40 * height / 0.5, (0.9 * d / 2, -0.7 * d / 2, 0.0), 1.5, (0.9, 0.95, 1.0))
light("Rim", "AREA", 90 * height / 0.5, (0.3 * d / 2, 0.9 * d / 2, 0.7 * d / 2), 0.8)

world = bpy.data.worlds.new("World")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.035, 0.04, 0.05, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0

for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        sc.render.engine = engine
        break
    except TypeError:
        pass
sc.view_settings.view_transform = "Standard" if args.get("--look") == "standard" else "AgX"
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
sc.render.image_settings.file_format = "PNG"
# --transparent: no background in the frames (RGBA), so panels rendered with different looks can share one
sc.render.film_transparent = "--transparent" in sys.argv
if sc.render.film_transparent:
    sc.render.image_settings.color_mode = "RGBA"

frames = [int(f) for f in args["--frames"].split(",")] if "--frames" in args else list(range(sc.frame_start, sc.frame_end + 1))
for f in frames:
    sc.frame_set(f)
    sc.render.filepath = f"{out}/{f - sc.frame_start:04d}.png"
    bpy.ops.render.render(write_still=True)
print("RENDERED", len(frames), "frames to", out)
