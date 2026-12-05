"""
An FBX character into .glb through Blender, the way an animator would hand one to a glTF tool: its
textures found beside it and embedded, its skeleton and blend shapes kept, no clips.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender-fbx2glb.py -- \
    data/avatars/rocketbox-female01/Female_Adult_01_facial.fbx out/avatars/rocketbox-female01.glb

The rigger reads FBX itself, but a dropped FBX comes without the texture files kept beside it; through
Blender they come along. Prints each material's textures, so a missing one shows up here.
"""
import bpy, sys

src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
for m in bpy.data.materials:
    imgs = [n.image for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image] if m.use_nodes else []
    print("MAT", m.name, [(i.name, i.size[0] > 0) for i in imgs])
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_skins=True, export_morph=True, export_morph_normal=True,
                          export_animations=False, export_yup=True)
print("EXPORTED", dst)
