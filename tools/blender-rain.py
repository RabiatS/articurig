"""
Blender Studio's Rain (CC-BY, "Rain Rig (c) Blender Foundation | cloud.blender.org") made ready for the
rigger: her meshes at rest as one plain .glb, and the rigger's points placed from her own rig.

  /Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec --factory-startup \
    "data/avatars/rain/Rain v3.3/rain_v3.2.blend" --python tools/blender-rain.py -- \
    out/avatars/rain.glb out/avatars/rain.clicks.json

then rig her as any head with clicks:

  bun tools/rig-head.ts --head out/avatars/rain.glb --clicks out/avatars/rain.clicks.json --line slt_a0002 \
    --body female --roles '{"GEO-rain-scarf":"rigid","GEO-rain-top":"rigid","GEO-rain-jeans":"rigid",
    "GEO-rain-shoes_1":"rigid","GEO-rain-shoes_2":"rigid","GEO-rain-shoes_3":"rigid","GEO-rain-shoes_4":"rigid"}'

Her face moves through 392 deform bones and sculpted shapes of her own (not ARKit), so she is rigged
with ArticuRig's face bones instead of driven through shapes. --disable-autoexec keeps the file's own
scripts (CloudRig's UI, her shading) from running; nothing here needs them.

What a glTF export of her needs, found the hard way (docs/status.md, 4 Dec 2026):
- her subdivision level is driven by the rig's "Quality" setting (0 by default): the driver comes off;
- glTF holds a texture or a colour in Base Color, nothing between: her mixed and ramped materials are
  rebuilt as one Principled BSDF in the colour the artist set for the viewport, and her eyes (placed by
  object coordinates, not UVs) are baked to their UVs with Cycles;
- the cornea is a refraction shell glTF would make opaque: left out.
"""
import bpy, json, os, sys
from mathutils import Vector

out_glb, out_clicks = sys.argv[sys.argv.index("--") + 1:][:2]
arm = bpy.data.objects["RIG-rain"]
arm.data.pose_position = "REST"
bpy.context.preferences.system.use_gpu_subdivision = False  # else the evaluated mesh is the bare cage
skip = {"GEO-rain-eye_cornea", "GEO-rain-eye_dots"}
keep = [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("GEO-") and not o.hide_render and o.name not in skip]
for o in keep:
    for m in o.modifiers:
        if m.type == "SUBSURF":
            o.driver_remove(f'modifiers["{m.name}"].levels')
            m.levels = 1
bpy.context.view_layer.update()

# --- the rigger's points, glTF world coordinates (x, z, -y in Blender's), metres
g = lambda v: [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]
dg = bpy.context.evaluated_depsgraph_get()


def verts(name):
    o = bpy.data.objects[name].evaluated_get(dg)
    me = o.to_mesh()
    out = [(o.matrix_world @ v.co, (o.matrix_world.to_3x3() @ v.normal).normalized()) for v in me.vertices]
    o.to_mesh_clear()
    return out


bone = lambda n: arm.matrix_world @ arm.data.bones[n].head_local
head = verts("GEO-rain-head")


def front(at, r=0.006):
    """the front-most midline skin point at a lip bone's height"""
    c = [p for p, n in head if abs(p.x) < 0.0015 and abs(p.z - at.z) < r]
    return max(c, key=lambda p: -p.y) if c else at


upperLip, lowerLip = front(bone("DEF-Lip_Top_Across.M")), front(bone("DEF-Lip_Bot_Across.M"))
# the mouth corners: the furthest-out points of the mouth's inside (normals facing into the head) at
# lip height, where the lips join. Not the skin in front of them: her upper lip overhangs, so that is
# the upper lip, and the corners would ride it (the fit was 1.5 mm worse).
band = [(p, n) for p, n in head if lowerLip.z - 0.004 < p.z < upperLip.z + 0.002 and -p.y > -upperLip.y - 0.03]
inner = [p for p, n in band if n.y > 0.3]
cornerL, cornerR = max(inner, key=lambda p: p.x), min(inner, key=lambda p: p.x)
chin = max([p for p, n in head if abs(p.x) < 0.0015 and lowerLip.z - 0.06 < p.z < lowerLip.z - 0.02], key=lambda p: -p.y)
# her scarf covers the front of the neck: the larynx point goes on whichever is in front
neck = [p for p, n in verts("GEO-rain-scarf") + verts("GEO-rain-body") if abs(p.x) < 0.02 and chin.z - 0.07 < p.z < chin.z - 0.03]
larynx = max(neck, key=lambda p: -p.y) if neck else Vector((0, -0.06, chin.z - 0.05))
tongue = [p for p, n in verts("GEO-rain-tongue") if abs(p.x) < 0.003]
tip = max(tongue, key=lambda p: -p.y)
topZ = sorted(p.z for p in tongue)[len(tongue) * 3 // 4]
back = min([p for p in tongue if p.z >= topZ], key=lambda p: -p.y)
clicks = {"upperLip": g(upperLip), "lowerLip": g(lowerLip), "cornerL": g(cornerL), "cornerR": g(cornerR), "chin": g(chin),
          "tmj": g(bone("DEF-Jaw")), "larynx": g(larynx), "tongueTip": g(tip), "tongueBack": g(back)}
json.dump(clicks, open(out_clicks, "w"), indent=1)
print("CLICKS", json.dumps(clicks))
print("mouth width mm", round((cornerL - cornerR).length * 1000, 1))

# --- materials glTF can hold


def bsdf_of(m):
    out = [n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output]
    n = out[0].inputs[0].links[0].from_node if out and out[0].inputs[0].links else None
    return n if n and n.type == "BSDF_PRINCIPLED" else None


def fresh(m, color, rough=0.5, image=None, spec=0.5):
    """the material rebuilt as one Principled BSDF: a colour or a texture"""
    nt = m.node_tree
    nt.nodes.clear()
    out, b = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs["Base Color"].default_value = color
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if image:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])


flat, bake = [], []
for m in {m for o in keep for m in o.data.materials if m}:
    b = bsdf_of(m)
    base = b.inputs["Base Color"] if b else None
    if m.name.startswith("MAT-rain.body") or (base and base.is_linked and base.links[0].from_node.type == "TEX_IMAGE"):
        continue  # her skin and jeans: a texture straight in, which the exporter takes as it is
    (bake if m.name == "MAT-rain.eyes" else flat).append(m)
if bake:
    eyes = bpy.data.objects["GEO-rain-eyes"]
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples, sc.cycles.device = 8, "CPU"
    img = bpy.data.images.new("TEX-rain_eyes_baked", 1024, 1024)
    for m in bake:
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        m.node_tree.nodes.active = node
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    eyes.hide_set(False)
    eyes.select_set(True)
    bpy.context.view_layer.objects.active = eyes
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, margin=4)
    img.filepath_raw = os.path.abspath(os.path.join(os.path.dirname(out_glb), "rain-eyes-baked.png"))
    img.file_format = "PNG"
    img.save()
    for m in bake:
        fresh(m, (1, 1, 1, 1), 0.15, img)
ROUGH = {"MAT-rain.hair": 0.7, "MAT-rain.eyebrows": 0.85, "MAT-rain.eyelashes": 0.85, "MAT-rain.teeth": 0.25,
         "MAT-rain.tongue": 0.35, "MAT-rain.gums": 0.35, "MAT-rain.metal": 0.3}
DULL = {"MAT-rain.hair", "MAT-rain.eyebrows", "MAT-rain.eyelashes"}  # dark, under a key light: less shine or they read grey
for m in flat:
    fresh(m, tuple(m.diffuse_color), ROUGH.get(m.name, 0.6), spec=0.2 if m.name in DULL else 0.5)

# --- the file
for o in bpy.context.view_layer.objects:
    o.select_set(False)
for o in keep:
    o.hide_set(False)
    o.select_set(True)
bpy.context.view_layer.objects.active = keep[0]
bpy.ops.export_scene.gltf(filepath=out_glb, export_format="GLB", use_selection=True, export_apply=True, export_skins=False,
                          export_animations=False, export_morph=False, export_yup=True, export_vertex_color="NONE")
print("EXPORTED", out_glb, [o.name for o in keep])
