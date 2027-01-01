"""
Open an ArticuRig .glb in Blender, the way an animator would (File > Import > glTF), and render its
talking line: a face camera on the character's head bone, three lights, frames as PNGs.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender-talk.py -- \
    --glb out/rigged/rain-slt_a0001.glb --out out/blender/rain [--frames 0,40] [--height 0.5] [--up 0.06] \
    [--look standard|agx] [--size 640x800] [--transparent] [--turn 90] [--forward 0.03] \
    [--style clay|cel] [--gain 1.7] [--sat 0.7] [--step 2] [--samples 64]

--turn swings the camera (and its lights) round the head by that many degrees: 90 is the character's
left side, the face looking left in the frame; -90 the right side, looking right as CHIMERA's profile
does. --forward moves the aim that far towards the face (a
profile sits in front of the head bone). --style restyles every material the way a studio would:
clay (stop motion: colour in broad patches, no normal maps, matte, a little subsurface, thumbprint
bumps) or cel (2D look: flat colour fills, two tones of light, ink lines drawn by Freestyle). A
cel fill shows a texture's colour unlit, so a texture painted as true albedo (darker than it renders
under lights) needs --gain (and --sat, as lights wash colour out) to come out at the colour the
character is seen in; toon textures don't. --step 2 holds each pose for two frames,
animation on twos, with a little light and camera boil between poses, as a stop-motion shoot has.

Prints what the import gave (actions, shape keys, frame range) so a broken import shows up here.
"""
import bpy, sys, math, re, random
from mathutils import Vector, Matrix

opts = [a for a in sys.argv[sys.argv.index("--") + 1:] if a != "--transparent"]  # the one flag without a value
args = dict(zip(opts[::2], opts[1::2]))
glb, out = args["--glb"], args["--out"]
height, up = float(args.get("--height", 0.5)), float(args.get("--up", 0.06))
w, h = (int(v) for v in args.get("--size", "640x800").split("x"))
turn = Matrix.Rotation(math.radians(float(args.get("--turn", 0))), 3, "Z")
forward, style, step = float(args.get("--forward", 0)), args.get("--style"), int(args.get("--step", 1))
gain, sat = float(args.get("--gain", 1)), float(args.get("--sat", 1))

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
# aim at the middle of the head itself, not the bone (a biped's head pivot can sit off to one side):
# the skin from the bone's height up, its left-right middle and, for a profile, a fixed share of the
# frame behind the nose (the middle of the hair would push a big hairdo's face out of the frame)
dg = bpy.context.evaluated_depsgraph_get()
near = []
for o in [o for o in bpy.data.objects if o.type == "MESH"]:
    me = o.evaluated_get(dg).to_mesh()
    near += [q for q in (o.matrix_world @ v.co for v in me.vertices) if p.z - 0.04 < q.z < p.z + 0.2 and abs(q.x - p.x) < 0.16 and abs(q.y - p.y) < 0.2]
    o.evaluated_get(dg).to_mesh_clear()
mid = Vector(((min(q.x for q in near) + max(q.x for q in near)) / 2, min(q.y for q in near) + 0.27 * height, p.z)) if near else p
target = Vector((mid.x, mid.y - forward, p.z + up))  # glTF's forward (+Z) is Blender's -Y

cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
sc.collection.objects.link(cam)
cam.data.sensor_fit, cam.data.sensor_height, cam.data.lens = "VERTICAL", 24, 85
d = height * 85 / 24
cam.location = target + turn @ Vector((0, -d, 0.02 * d))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
sc.camera = cam

def light(name, kind, energy, at, size=1.0, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, kind)
    l.energy, l.color = energy, color
    if kind == "AREA": l.size = size
    o = bpy.data.objects.new(name, l)
    sc.collection.objects.link(o)
    o.location = target + turn @ Vector(at)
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
sc.eevee.taa_render_samples = int(args.get("--samples", 64))
sc.render.image_settings.file_format = "PNG"
# --transparent: no background in the frames (RGBA), so panels rendered with different looks can share one
sc.render.film_transparent = "--transparent" in sys.argv
if sc.render.film_transparent:
    sc.render.image_settings.color_mode = "RGBA"


def restyle(kind):
    """every material rebuilt in one look, keeping what colours it (its Base Color input) and its alpha"""
    blended = {m.name for m in bpy.data.materials if getattr(m, "surface_render_method", "") == "BLENDED"}
    for m in [m for m in bpy.data.materials if m.use_nodes]:
        nt = m.node_tree
        p = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if not p or not out:
            continue
        L = nt.links.new
        col = p.inputs["Base Color"].links[0].from_socket if p.inputs["Base Color"].is_linked else None
        alpha = p.inputs["Alpha"].links[0].from_socket if p.inputs["Alpha"].is_linked else None
        # painted clay or a 2D fill, not a photo: the colour maps shrunk so only broad patches are left
        for n in nt.nodes:
            px = 192 if kind == "clay" else 320  # clay is painted coarser than a 2D fill
            if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB" and n.image.size[0] > px:
                n.image.scale(px, px)
        if kind == "clay":
            for s in ("Normal", "Coat Normal"):
                for l in list(p.inputs[s].links):
                    nt.links.remove(l)
            p.inputs["Roughness"].default_value = 0.72
            p.inputs["Specular IOR Level"].default_value = 0.3
            p.inputs["Subsurface Weight"].default_value = 0.25
            p.inputs["Subsurface Radius"].default_value = (0.004, 0.002, 0.0015)
            co = nt.nodes.new("ShaderNodeTexCoord")
            noise = nt.nodes.new("ShaderNodeTexNoise")  # fine thumbprint marks, metres in object space
            noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 120.0, 2.0
            dents = nt.nodes.new("ShaderNodeTexVoronoi")  # broad pressed-in dents
            dents.inputs["Scale"].default_value = 45.0
            mix = nt.nodes.new("ShaderNodeMath")
            mix.operation = "MULTIPLY_ADD"
            mix.inputs[1].default_value = 0.6
            L(co.outputs["Object"], noise.inputs["Vector"]); L(co.outputs["Object"], dents.inputs["Vector"])
            L(noise.outputs["Fac"], mix.inputs[0]); L(dents.outputs["Distance"], mix.inputs[2])
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 1.0, 0.0012
            L(mix.outputs[0], bump.inputs["Height"]); L(bump.outputs["Normal"], p.inputs["Normal"])
        else:  # cel: light in two flat tones times the colour, unlit
            dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
            rgb = nt.nodes.new("ShaderNodeShaderToRGB")
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            ramp.color_ramp.interpolation = "CONSTANT"
            els = ramp.color_ramp.elements
            els[0].position, els[0].color = 0.0, (0.6, 0.56, 0.7, 1)  # a cool shadow tone, as a colourist picks
            els[1].position, els[1].color = 0.3, (1, 1, 1, 1)
            mul = nt.nodes.new("ShaderNodeMix")
            mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
            mul.inputs["Factor"].default_value = 1.0
            emit = nt.nodes.new("ShaderNodeEmission")
            emit.inputs["Strength"].default_value = gain
            L(dif.outputs[0], rgb.inputs[0]); L(rgb.outputs["Color"], ramp.inputs["Fac"])
            L(ramp.outputs["Color"], mul.inputs["A"])
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.inputs["Saturation"].default_value = sat
            if col: L(col, hsv.inputs["Color"])
            else: hsv.inputs["Color"].default_value = p.inputs["Base Color"].default_value
            L(hsv.outputs["Color"], mul.inputs["B"])
            L(mul.outputs["Result"], emit.inputs["Color"])
            shader = emit.outputs[0]
            if alpha:
                tr, mx = nt.nodes.new("ShaderNodeBsdfTransparent"), nt.nodes.new("ShaderNodeMixShader")
                L(alpha, mx.inputs["Fac"]); L(tr.outputs[0], mx.inputs[1]); L(shader, mx.inputs[2])
                shader = mx.outputs[0]
            L(shader, out.inputs["Surface"])
    if kind == "cel":  # ink: silhouettes and creases, not the edges of hair cards
        sc.render.use_freestyle = True
        sc.render.line_thickness_mode = "ABSOLUTE"
        sc.render.line_thickness = 1.6 * h / 800
        ls = bpy.context.view_layer.freestyle_settings.linesets[0]
        ls.select_silhouette, ls.select_crease, ls.select_border = True, True, False
        bpy.context.view_layer.freestyle_settings.crease_angle = math.radians(115)
        # no ink on alpha-blended cards (hair, lashes): every card's outline would be drawn
        cards = bpy.data.collections.new("Cards")
        for o in bpy.data.objects:
            if o.type == "MESH" and any(m and m.name in blended for m in o.data.materials):
                cards.objects.link(o)
        ls.select_by_collection, ls.collection, ls.collection_negation = True, cards, "EXCLUSIVE"
        ls.linestyle = ls.linestyle or bpy.data.linestyles.new("Ink")
        ls.linestyle.color = (0.05, 0.04, 0.06)


if style in ("clay", "cel"):
    restyle(style)
lights = [(o, o.data.energy) for o in bpy.data.objects if o.type == "LIGHT"]
cam0 = cam.location.copy()

frames = [int(f) for f in args["--frames"].split(",")] if "--frames" in args else list(range(sc.frame_start, sc.frame_end + 1))
for f in frames:
    pose = sc.frame_start + (f - sc.frame_start) // step * step
    if step > 1:  # a new pose: the puppet's set moves a hair, the lights breathe
        rnd = random.Random(pose)
        cam.location = cam0 + Vector([rnd.uniform(-1, 1) * 0.0004 for _ in range(3)])
        for o, e in lights:
            o.data.energy = e * rnd.uniform(0.96, 1.04)
    sc.frame_set(pose)
    sc.render.filepath = f"{out}/{f - sc.frame_start:04d}.png"
    bpy.ops.render.render(write_still=True)
print("RENDERED", len(frames), "frames to", out)
