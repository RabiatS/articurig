"""
Make a character .glb small enough to load from the website, without changing how it rigs:

  python3 tools/slim-glb.py in.glb out.glb [--px 1024] [--arkit]

Textures are shrunk (JPEG, or PNG where the material uses their alpha) and normal and roughness maps
dropped; blend shapes keep their positions only, stored sparse; --arkit keeps only the ARKit ones.
Needs numpy and Pillow (the ml venv has both). Only for the samples: see samples/README.md.
"""
import io, json, struct, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1:3]
px = int(sys.argv[sys.argv.index("--px") + 1]) if "--px" in sys.argv else 1024
ARKIT = set("""browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft
cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft
eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft
jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft
mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower
mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight
mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut""".lower().split())
data = open(src, "rb").read()
n = struct.unpack("<I", data[12:16])[0]
g = json.loads(data[20:20 + n])
blob = data[20 + n + 8:]
TYPE = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read(i):
    a = g["accessors"][i]
    w, t = WIDTH[a["type"]], np.dtype(TYPE[a["componentType"]])
    def view(ref, count, w, t):
        v = g["bufferViews"][ref["bufferView"]]
        at, step = v.get("byteOffset", 0) + ref.get("byteOffset", 0), v.get("byteStride") or w * t.itemsize
        raw = np.frombuffer(blob, "u1", step * (count - 1) + w * t.itemsize, at)
        return np.lib.stride_tricks.as_strided(raw, (count, w * t.itemsize), (step, 1)).copy().view(t).reshape(count, w)
    out = view(a, a["count"], w, t) if "bufferView" in a else np.zeros((a["count"], w), t)
    if s := a.get("sparse"):
        out[view(s["indices"], s["count"], 1, np.dtype(TYPE[s["indices"]["componentType"]]))[:, 0]] = view(s["values"], s["count"], w, t)
    return out


views, accessors, chunks, size = [], [], [], 0
def put(b, **extra):
    global size
    views.append({"buffer": 0, "byteOffset": size, "byteLength": len(b), **extra})
    b += b"\0" * (-len(b) % 4)
    chunks.append(b)
    size += len(b)
    return len(views) - 1

done = {}
def keep(i, **view):
    if i not in done:
        a = {k: v for k, v in g["accessors"][i].items() if k not in ("bufferView", "byteOffset", "sparse")}
        arr = read(i)
        if arr.dtype.itemsize * arr.shape[1] % 4 and view.get("target") == 34962:  # vertex data sits on 4-byte steps
            pad = -arr.dtype.itemsize * arr.shape[1] % 4 // arr.dtype.itemsize
            view["byteStride"] = (arr.shape[1] + pad) * arr.dtype.itemsize
            arr = np.pad(arr, ((0, 0), (0, pad)))
        a["bufferView"] = put(arr.tobytes(), **view)
        accessors.append(a)
        done[i] = len(accessors) - 1
    return done[i]

def sparse(i):
    """a blend shape's offsets, only where it moves something (over 0.01 mm)"""
    d = read(i).astype("<f4")
    scale = np.abs(d).max() or 1
    at = np.nonzero(np.abs(d).max(axis=1) > scale * 1e-4)[0]
    d[np.setdiff1d(np.arange(len(d)), at)] = 0
    a = {"componentType": 5126, "count": len(d), "type": "VEC3", "min": d.min(0).tolist(), "max": d.max(0).tolist()}
    if len(at):
        if len(at) * 14 < len(d) * 12:
            a["sparse"] = {"count": len(at), "indices": {"bufferView": put(at.astype("<u2" if len(d) < 65536 else "<u4").tobytes()), "componentType": 5123 if len(d) < 65536 else 5125}, "values": {"bufferView": put(d[at].tobytes())}}
        else:
            a["bufferView"] = put(d.tobytes(), target=34962)
    accessors.append(a)
    return len(accessors) - 1

for m in g["meshes"]:
    names = (m.get("extras") or {}).get("targetNames")
    want = [k for k, name in enumerate(names) if "--arkit" not in sys.argv or any(name.lower().replace("_", "").endswith(x) for x in ARKIT)] if names else None
    for p in m["primitives"]:
        p["attributes"] = {k: keep(v, target=34962) for k, v in p["attributes"].items() if k in ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")}
        p["indices"] = keep(p["indices"], target=34963)
        if want is not None and "targets" in p:
            p["targets"] = [{"POSITION": sparse(p["targets"][k]["POSITION"])} for k in want]
    if want is not None:
        m["extras"]["targetNames"] = [names[k] for k in want]
        if "weights" in m: m["weights"] = [0] * len(want)
for s in g.get("skins", []):
    s["inverseBindMatrices"] = keep(s["inverseBindMatrices"])
g.pop("animations", None)

tex = {}
def texture(ref, alpha):
    image = g["images"][g["textures"][ref["index"]]["source"]]
    v = g["bufferViews"][image["bufferView"]]
    key = (image["bufferView"], alpha)
    if key not in tex:
        im = Image.open(io.BytesIO(blob[v.get("byteOffset", 0):][:v["byteLength"]]))
        im = im.convert("RGBA" if alpha else "RGB")
        im.info.pop("icc_profile", None), im.info.pop("gamma", None)
        im.thumbnail((px // 2 if alpha else px,) * 2, Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, "PNG", optimize=True) if alpha else im.save(out, "JPEG", quality=84)
        images.append({"name": image.get("name", "image"), "mimeType": "image/png" if alpha else "image/jpeg", "bufferView": put(out.getvalue())})
        textures.append({"source": len(images) - 1, "sampler": 0})
        tex[key] = len(textures) - 1
    return {"index": tex[key]}

images, textures = [], []
for m in g.get("materials", []):
    r = m.get("pbrMetallicRoughness", {})
    for k in ("normalTexture", "occlusionTexture", "emissiveTexture"): m.pop(k, None)
    if r.pop("metallicRoughnessTexture", None): r["roughnessFactor"], r["metallicFactor"] = 0.75, 0
    if "baseColorTexture" in r: r["baseColorTexture"] = texture(r["baseColorTexture"], m.get("alphaMode", "OPAQUE") != "OPAQUE")
    m.pop("extensions", None)
g.pop("extensionsUsed", None); g.pop("extensionsRequired", None)
g.update(bufferViews=views, accessors=accessors, buffers=[{"byteLength": size}])
for k, v in (("images", images), ("textures", textures), ("samplers", [{"magFilter": 9729, "minFilter": 9987}] if textures else [])):
    g.pop(k, None)
    if v: g[k] = v
j = json.dumps(g, separators=(",", ":")).encode()
j += b" " * (-len(j) % 4)
open(dst, "wb").write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + size) + struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", size, b"BIN\0") + b"".join(chunks))
print(f"{dst}: {len(data) / 1e6:.1f} MB to {(28 + len(j) + size) / 1e6:.1f} MB")
