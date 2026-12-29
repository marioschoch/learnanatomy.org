"""Builds the structures Z-Anatomy leaves out or mislabels (ARCHITECTURE.md §4.7):

  1. parts of BodyParts3D, the source body of Z-Anatomy, warped onto it with the bones and organs both contain
  2. bowel segments cut out of meshes that Z-Anatomy names as one ("Ascending colon" holds the caecum, …)
  3. parts no open data set has, modelled here on the atlas's own surfaces

Run by `npm run assets:extras` after the export (Blender headless, CPU only):
    blender -b --factory-startup -P pipeline/blender/extras.py
Reads data/export/raw/*.glb + scene.json, writes data/export/extras/<system>.glb and extras.json. The Node steps
merge them into the export (pipeline/lib/io.mjs loadExport, process.mjs)."""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import shading  # noqa: E402
from atlas_geo import compact, merge, normals, orient_outward, read_glb, read_obj, volume, weld  # noqa: E402
from export import GlbWriter  # noqa: E402

RAW = os.path.join(ROOT, "data", "export", "raw")
OUT = os.path.join(ROOT, "data", "export", "extras")
BP3D = os.path.join(ROOT, "data", "raw", "bodyparts3d")
CONF = json.load(open(os.path.join(ROOT, "pipeline", "config", "extras.json"), encoding="utf-8"))


def log(m):
    print(f"[extras] {m}", flush=True)


def lin(h):
    return [
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (int(h[i : i + 2], 16) / 255 for i in (1, 3, 5))
    ]


_glb = {}


def atlas(system, name):
    if system not in _glb:
        _glb[system] = read_glb(os.path.join(RAW, f"{system}.glb"))
    g = _glb[system][name]
    if "w" not in g:
        p, f, _ = weld(g["pos"], g["idx"])
        g["w"] = (p, f)
    return g["w"]


# ------------------------------------------------------------------------------------------------ output
records, geos, removed = [], {}, []


def put(name, system, parent, la, color, regions, pos, idx, definition=None, hidden=False, source="own", curve=False,
        extras=None):
    pos, idx = compact(*weld(pos, idx)[:2])
    geos.setdefault(system, []).append((name, pos, idx, lin(color), extras))
    base = name[:-2] if name.endswith((".l", ".r")) else name
    records.append(
        {
            "name": name, "type": "MESH", "system": system, "parent": parent, "collections": [],
            "regionCollections": regions, "kind": "structure", "isCurve": curve, "color": color,
            "colorMethod": "extras", "source": source, "la": la, "base": base,
            **({"definition": definition} if definition else {}), **({"defaultHidden": True} if hidden else {}),
        }
    )
    log(f"{system:14} {name:52} {len(idx):6} tris  {pos.min(0).round(3)} {pos.max(0).round(3)}")


def put_pair(name, system, parent, la, color, regions, pos, idx, parent_sided=False, **k):
    """Left side given; the right side is its mirror image."""
    for s in ("l", "r"):
        p = pos * ([-1, 1, 1] if s == "r" else [1, 1, 1])
        f = idx[:, ::-1] if s == "r" else idx
        put(f"{name}.{s}", system, f"{parent}.{s}" if parent_sided else parent, la, color, regions, p, f, **k)


# ------------------------------------------------------------------------------------------------ mesh tools
def to_mesh(pos, idx, name="tmp"):
    me = bpy.data.meshes.new(name)
    me.from_pydata(pos.tolist(), [], idx.tolist())
    me.update()
    return me


def from_bm(bm):
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.verts.index_update()
    p = np.array([v.co for v in bm.verts], dtype=np.float64).reshape(-1, 3)
    f = np.array([[v.index for v in x.verts] for x in bm.faces], dtype=np.int64).reshape(-1, 3)
    bm.free()
    return p, f


def with_modifier(pos, idx, kind, **props):
    me = to_mesh(pos, idx)
    o = bpy.data.objects.new("tmp", me)
    bpy.context.scene.collection.objects.link(o)
    m = o.modifiers.new("m", kind)
    for k, v in props.items():
        setattr(m, k, v)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new()
    bm.from_mesh(e.to_mesh())
    e.to_mesh_clear()
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    return from_bm(bm)


def decimate(pos, idx, ratio):
    return with_modifier(pos, idx, "DECIMATE", ratio=ratio)


def remesh(pos, idx, voxel):
    return with_modifier(pos, idx, "REMESH", mode="VOXEL", voxel_size=voxel)


def smooth(pos, idx, n=6, f=0.5):
    return with_modifier(pos, idx, "SMOOTH", iterations=n, factor=f)


def shell(pos, idx, offset, voxel, n=12):
    """Closed smooth surface `offset` outside the given (possibly several, overlapping) closed meshes."""
    nrm = normals(pos, idx)
    p, f = remesh(pos + nrm * offset, idx, voxel)
    p, f = smooth(p, f, n)
    return p, orient_outward(p, f)


def cut(pos, idx, point, normal):
    """(part on the side of `normal`, other part), each closed with a cap."""
    out = []
    for flip in (1, -1):
        bm = bmesh.new()
        bm.from_mesh(to_mesh(pos, idx))
        n = Vector(normal) * flip
        r = bmesh.ops.bisect_plane(
            bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(point), plane_no=n, clear_inner=True
        )
        edges = [g for g in r["geom_cut"] if isinstance(g, bmesh.types.BMEdge) and g.is_boundary]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges)
        out.append(from_bm(bm))
    return out


def spline(points, step=0.002):
    p = np.array(points, dtype=np.float64)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(q) - 2):
        n = max(2, int(np.linalg.norm(q[i + 1] - q[i]) / step))
        t = (np.arange(n) / n)[:, None]
        a, b, c, d = q[i - 1], q[i], q[i + 1], q[i + 2]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    out.append(p[-1:])
    return np.concatenate(out)


def tube(points, radius, sides=8, flat=1.0, wide_dir=None, step=0.002, taper=True):
    """Tube along a smooth curve. radius: number or one per control point; flat < 1 makes a strap whose broad side
    faces perpendicular to wide_dir."""
    c = spline(points, step)
    r = np.asarray(radius, dtype=np.float64)
    if r.ndim:
        r = np.interp(np.linspace(0, len(r) - 1, len(c)), np.arange(len(r)), r)
    else:
        r = np.full(len(c), float(r))
    t = np.gradient(c, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    u = np.array(wide_dir if wide_dir is not None else ([1, 0, 0] if abs(t[0][0]) < 0.8 else [0, 1, 0]), dtype=np.float64)
    ang = np.arange(sides) * 2 * math.pi / sides
    rings = []
    for i in range(len(c)):
        u = u - t[i] * (u @ t[i])
        u /= np.linalg.norm(u)
        v = np.cross(t[i], u)
        rings.append(c[i] + r[i] * (np.cos(ang)[:, None] * u + flat * np.sin(ang)[:, None] * v))
    pos = np.concatenate(rings + [c[:1], c[-1:]])
    f = []
    n = len(c)
    for i in range(n - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            f += [[a, b, b + sides], [a, b + sides, a + sides]]
    for k in range(sides):
        f += [[n * sides, (k + 1) % sides, k], [n * sides + 1, (n - 1) * sides + k, (n - 1) * sides + (k + 1) % sides]]
    f = np.array(f)
    return pos, orient_outward(pos, f)


def ellipsoid(center, radii, seg=20, rings=12, axis=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    p, f = from_bm(bm)
    p = p * np.array(radii)
    if axis is not None:
        q = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized()).to_matrix()
        p = p @ np.array(q).T
    p = p + np.array(center)
    return p, orient_outward(p, f)


def nodules(center, spread, r, n, seed, project=None):
    """Cluster of small bumps (lymphoid tissue)."""
    rng = np.random.default_rng(seed)
    parts = []
    for _ in range(n):
        o = rng.normal(size=3)
        o = o / np.linalg.norm(o) * rng.random() ** 0.5
        c = np.array(center) + o * np.array(spread)
        if project:
            c = project(c)
        parts.append(ellipsoid(c, [r * rng.uniform(0.7, 1.2)] * 3, 10, 6))
    p, f = remesh(*merge(parts), r * 0.35)
    return smooth(p, f, 3)


def bvh(pos, idx):
    return BVHTree.FromPolygons(pos.tolist(), idx.tolist())


def ray(tree, o, d, far=1.0):
    h = tree.ray_cast(Vector(o), Vector(d).normalized(), far)
    return None if h[0] is None else np.array(h[0])


def nearest(tree, p):
    h = tree.find_nearest(Vector(p))
    return np.array(h[0]), np.array(h[1])


def skin():
    """The body surface without hair, lashes and nails."""
    if "skin" not in _cache:
        reg = read_glb(os.path.join(RAW, "regions.glb"))
        skip = ("hair", "eye", "nail", "perionyx")
        _cache["skin"] = bvh(*merge([weld(g["pos"], g["idx"])[:2] for n, g in reg.items() if not any(k in n.lower() for k in skip)]))
    return _cache["skin"]


_cache = {}


def tuck(p, depth=0.0015, spread=0.006):
    """Head and neck: pulls whatever lies outside the skin (or less than `depth` below it) under it; the neighbourhood
    moves along. Seen from the middle of the neck or head, the last surface a ray meets is the outside of the body."""
    t, q = skin(), p.copy()
    for _ in range(5):
        c = np.stack([np.zeros(len(q)), q[:, 1], np.full(len(q), -0.015)], 1)
        push = np.zeros_like(q)
        for i, v in enumerate(q):
            r = np.linalg.norm(v - c[i])
            k = (v - c[i]) / max(r, 1e-9)
            h = ray(t, c[i] + k * 0.3, -k, 0.3)
            if h is not None:
                push[i] = -k * max(0.0, r + depth - np.linalg.norm(h - c[i]))
        bad = np.linalg.norm(push, axis=1) > 1e-5
        if not bad.any():
            break
        w = np.exp(-((q[:, None] - q[bad][None]) ** 2).sum(2) / (2 * spread**2))
        q += (w[..., None] * push[bad][None]).sum(1) / np.maximum(w.sum(1), 1e-9)[:, None] * w.max(1)[:, None]
    log(f"tucked under the skin: moved by up to {np.linalg.norm(q - p, axis=1).max() * 1000:.1f} mm")
    return q


def at_height(pos, y, tol=0.004, sel=None):
    m = np.abs(pos[:, 1] - y) < tol
    if sel is not None:
        m &= sel
    return pos[m].mean(0)


# ------------------------------------------------------------------------------------------------ 1. BodyParts3D
def bp(fid):
    v, f = read_obj(os.path.join(BP3D, f"{fid}.obj"))
    v = v / 1000.0
    p = np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
    p, f, _ = weld(p, f)
    return p, f


def anchors():
    src, dst = [], []
    for fid, name, system in CONF["anchors"]:
        a = atlas(system, name)[0]
        b = bp(fid)[0]
        src.append((b.min(0), b.max(0)))
        dst.append((a.min(0), a.max(0)))
    s, d = np.array(src), np.array(dst)
    ext_s, ext_d = s[:, 1] - s[:, 0], d[:, 1] - d[:, 0]
    # parts that were re-modelled (very different size) are no use as anchors
    ratio = ext_d / np.maximum(ext_s, 1e-4)
    ok = (ratio > 0.8).all(1) & (ratio < 1.25).all(1)
    log(f"anchors: {ok.sum()} of {len(ok)} usable")
    return s[ok], d[ok]


def warp(p, src, dst, k=6):
    """Blend of the k nearest anchors' offsets (box centre + relative position in the box)."""
    lo, hi = src[:, 0], src[:, 1]
    out = np.empty_like(p)
    c_s, c_d = (lo + hi) / 2, (dst[:, 0] + dst[:, 1]) / 2
    sc = (dst[:, 1] - dst[:, 0]) / np.maximum(hi - lo, 1e-4)
    for i in range(0, len(p), 4000):
        q = p[i : i + 4000]
        gap = np.maximum(np.maximum(lo[None] - q[:, None], q[:, None] - hi[None]), 0)
        dist = np.linalg.norm(gap, axis=2) + 0.15 * np.linalg.norm(q[:, None] - c_s[None], axis=2)
        near = np.argsort(dist, axis=1)[:, :k]
        dn = np.take_along_axis(dist, near, 1)
        w = 1 / (dn + 0.004) ** 3
        # fade to zero at the k-th anchor, so the blend stays continuous
        w *= np.clip(1 - dn / (dn[:, -1:] * 1.0001), 0, 1) + 1e-6
        w /= w.sum(1, keepdims=True)
        rel = np.clip(q[:, None] - c_s[near], -0.06, 0.06)
        off = (c_d - c_s)[near] + rel * (sc[near] - 1)
        out[i : i + 4000] = q + (off * w[..., None]).sum(1)
    return out


def bodyparts():
    s, d = anchors()
    for part in CONF["parts"]:
        k = dict(definition=part.get("definition"), hidden=part.get("defaultHidden", False), source="bodyparts3d",
                 curve=part["system"] == "nervous" and "nerve" in part["name"].lower())
        geo = {}
        for side in ("files", "l", "r"):
            if side in part:
                p, f = merge([bp(x) for x in part[side]])
                if part.get("decimate"):
                    p, f = decimate(p, f, part["decimate"])
                p = warp(p, s, d)
                geo[side] = (tuck(p) if part.get("tuck") else p, f)
        if part.get("joins"):  # Z-Anatomy re-drew the bile duct: lead this duct from its upper end into it
            p = geo["files"][0]
            if part.get("from"):  # start at the upper end of an atlas structure instead (gallbladder neck)
                p = atlas(part["system"], part["from"])[0]
            top = p[p[:, 1] > p[:, 1].max() - 0.003].mean(0)
            q = atlas(part["system"], part["joins"])[0]
            end = at_height(q, q[:, 1].max() - 0.014)
            geo["files"] = tube([top, top * 0.6 + end * 0.4 + [0, 0, 0.001], end], part.get("radius", 0.0026), 12)
        args = (part["system"], part["parent"], part["la"], part["color"], part["regions"])
        if "files" in geo:
            put(part["name"], *args, *geo["files"], **k)
        elif "l" in geo and "r" in geo:
            for side in ("l", "r"):
                par = f"{part['parent']}.{side}" if part.get("parentSided") else part["parent"]
                put(f"{part['name']}.{side}", part["system"], par, *args[2:], *geo[side], **k)
        else:
            p, f = geo["l"]
            put_pair(part["name"], *args, p, f, parent_sided=part.get("parentSided", False), **k)


# ------------------------------------------------------------------------------------------------ 2. bowel
GUT = "#e78c8c"


def bowel():
    ab, pv = ["Abdomen", "Trunk"], ["Pelvis", "Trunk"]
    # ileum: the last three fifths of the coil (the source is one bevelled curve, its rings are in order)
    g = read_glb(os.path.join(RAW, "visceral.glb"), {"Jejunum"})["Jejunum"]
    pos, idx = g["pos"], g["idx"]
    p, f, _ = weld(pos, idx)
    # geodesic distance from the duodenal end over the mesh edges
    duo = atlas("visceral", "Duodenum")[0]
    from mathutils.kdtree import KDTree

    kd = KDTree(len(duo))
    for i, v in enumerate(duo):
        kd.insert(v, i)
    kd.balance()
    start = int(np.argmin([kd.find(v)[2] for v in p]))
    dist = dijkstra(p, f, start)
    dist = np.where(np.isfinite(dist), dist, np.nanmax(np.where(np.isfinite(dist), dist, np.nan)))
    lim = dist.max() * 0.4
    tri = dist[f].mean(1)
    jej, ile = f[tri <= lim], f[tri > lim]
    rep = dict(source="z-anatomy", curve=True)
    par = "Small intestine.g"
    removed.append("Jejunum")
    put("Jejunum", "visceral", par, None, GUT, ab, *close(p, jej), **rep)
    put("Ileum", "visceral", par, "Ileum", "#dd9a86", ab, *close(p, ile), **rep,
        definition="Last and longest part of the small intestine (about three fifths of the jejunum and ileum), mostly in "
        "the right lower abdomen. It ends at the ileal orifice of the caecum and absorbs vitamin B12 and bile acids.")
    end = p[np.argmax(dist)]
    log(f"ileum ends at {end.round(3)}")

    rep = dict(source="z-anatomy")
    p, f = atlas("visceral", "Ascending colon")
    y = 0.968  # level of the ileal orifice, a groove between two haustra
    up, low = cut(p, f, (0, y, 0), (0, 1, 0))
    removed.append("Ascending colon")
    put("Ascending colon", "visceral", "Colon.g", None, GUT, ab, *up, **rep)
    put("Caecum", "visceral", "Large intestine.g", "Caecum", "#e0846f", ab, *low, **rep,
        definition="Blind pouch at the start of the large intestine in the right iliac fossa, below the opening of the "
        "ileum. The vermiform appendix arises from it.")

    p, f = atlas("visceral", "Descending colon")
    up, low = cut(p, f, (0.09, 0.957, 0), (0.35, 0.94, 0))
    removed.append("Descending colon")
    put("Descending colon", "visceral", "Colon.g", None, GUT, ab, *up, **rep)
    p2, f2 = atlas("visceral", "Sigmoid colon")
    rec, anal = cut(p2, f2, (0, 0.8365, -0.055), (0, 0.92, 0.39))
    removed.append("Sigmoid colon")
    put("Sigmoid colon", "visceral", "Colon.g", None, "#e27d78", ab + ["Pelvis"], *low, **rep)
    put("Rectum", "visceral", "Large intestine.g", "Rectum", "#d8716c", pv, *rec, **rep,
        definition="Part of the large intestine between the sigmoid colon and the anal canal, in front of the sacrum. It "
        "begins at the level of the third sacral vertebra; its ampulla stores the stool.")
    put("Anal canal", "visceral", "Large intestine.g", "Canalis analis", "#b9584f", pv, *anal, **rep,
        definition="Last three to four centimetres of the digestive canal, from the anorectal junction to the anus, "
        "surrounded by the internal and external anal sphincters.")


def dijkstra(p, f, start):
    import heapq

    nb = {}
    for a, b, c in f.tolist():
        nb.setdefault(a, set()).update((b, c))
        nb.setdefault(b, set()).update((a, c))
        nb.setdefault(c, set()).update((a, b))
    d = np.full(len(p), np.inf)
    d[start] = 0
    q = [(0.0, start)]
    while q:
        x, i = heapq.heappop(q)
        if x > d[i]:
            continue
        for j in nb.get(i, ()):
            y = x + float(np.linalg.norm(p[i] - p[j]))
            if y < d[j]:
                d[j] = y
                heapq.heappush(q, (y, j))
    return d


def close(p, f):
    bm = bmesh.new()
    bm.from_mesh(to_mesh(*compact(p, f)))
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary])
    return from_bm(bm)


# ------------------------------------------------------------------------------------------------ 3. modelled parts
def modelled():
    nk, th, ab, pv, hd = ["Neck"], ["Thorax", "Trunk"], ["Abdomen", "Trunk"], ["Pelvis", "Trunk"], ["Head"]
    vert = merge([atlas("skeletal", n) for n in _glb["skeletal"] if n.startswith("Vertebra ") or n.startswith("Axis")])
    spine = bvh(*vert)

    def front(x, y, gap):
        h = ray(spine, (x, y, 0.2), (0, 0, -1))
        return h[2] + gap if h is not None else None

    def on_spine(xs, ys, gap):
        z = np.array([np.nan if (v := front(x, y, gap)) is None else v for x, y in zip(xs, ys)])
        i = np.arange(len(z))
        z = np.interp(i, i[~np.isnan(z)], z[~np.isnan(z)])
        q = np.pad(z, 2, "edge")  # stay in front of the discs and vertebral edges
        z = np.max([q[k : k + len(z)] for k in range(5)], axis=0)
        z = np.convolve(np.pad(z, 1, "edge"), [0.25, 0.5, 0.25], "valid")
        return np.stack([xs, ys, z], 1)

    # -- lymphatic trunks: cisterna chyli (L2-L1), thoracic duct up to the left venous angle, right lymphatic duct
    lymph = "#cfe6b8"
    ys = np.linspace(1.128, 1.43, 40)
    xs = np.interp(ys, [1.128, 1.30, 1.345, 1.39, 1.43], [-0.004, -0.004, 0.0, 0.012, 0.016])
    trunk = on_spine(xs, ys, 0.0028)
    ijv = atlas("cardiovascular", "Internal jugular vein.l")[0]
    va = ijv[ijv[:, 1] < ijv[:, 1].min() + 0.012].mean(0)  # venous angle
    arch = [trunk[-1] + [0.006, 0.014, 0.004], (trunk[-1] + va) / 2 + [0.004, 0.022, 0.002], va + [0.002, 0.012, -0.004], va]
    put("Thoracic duct", "lymphoid", "Secondary lymphoid organs.g", "Ductus thoracicus", lymph, th + nk,
        *tube(np.vstack([trunk, arch]), 0.0016), curve=True,
        definition="Largest lymphatic vessel. It begins at the cisterna chyli, passes the aortic hiatus, ascends between the "
        "aorta and the azygos vein and opens into the left venous angle. It drains the whole body except the right upper quarter.")
    ys = np.linspace(1.078, 1.128, 6)
    put("Cisterna chyli", "lymphoid", "Secondary lymphoid organs.g", "Cisterna chyli", lymph, ab,
        *tube(on_spine(np.full(6, -0.004), ys, 0.0045), [0.0018, 0.0036, 0.0045, 0.0042, 0.0028, 0.0017], 12),
        definition="Dilated start of the thoracic duct in front of the first two lumbar vertebrae, where the lumbar and "
        "intestinal lymph trunks meet.")
    vr = va * [-1, 1, 1]
    ijr = atlas("cardiovascular", "Internal jugular vein.r")[0]
    vr = ijr[ijr[:, 1] < ijr[:, 1].min() + 0.012].mean(0)
    put("Right lymphatic duct", "lymphoid", "Secondary lymphoid organs.g", "Ductus lymphaticus dexter", lymph, nk,
        *tube([vr + [-0.004, 0.026, -0.008], vr + [-0.001, 0.016, -0.007], vr + [0.001, 0.006, -0.004], vr], 0.0014),
        definition="Short trunk that drains the right side of the head, neck and thorax and the right upper limb into the "
        "right venous angle.")

    # -- tonsils
    naso = bvh(*atlas("visceral", "Nasopharynx"))
    ton = "#d98f8a"
    ring = "Pharyngeal lymphoid ring.g"
    p, f = nodules([0, 1.583, 0.0165], [0.008, 0.007, 0.003], 0.0026, 26, 3)
    put("Pharyngeal tonsil", "lymphoid", ring, "Tonsilla pharyngea", ton, hd, p, f,
        definition="Lymphoid tissue in the roof and posterior wall of the nasopharynx. When enlarged in children (adenoids) it "
        "can block the nasal airway and the auditory tube.")
    tb = atlas("nervous", "Auditory tube.l")[0]
    q = tb[np.argmin(tb[:, 0])]
    p, f = nodules(q + [-0.001, 0, 0.001], [0.002, 0.003, 0.003], 0.0013, 12, 5)
    put_pair("Tubal tonsil", "lymphoid", ring, "Tonsilla tubaria", ton, hd, p, f,
             definition="Lymphoid tissue around the pharyngeal opening of the auditory tube.")
    tong = atlas("visceral", "Tongue")
    tt = bvh(*tong)

    def on_tongue(c):
        h = ray(tt, (c[0], 1.60, c[2]), (0, -1, 0))
        return c if h is None else h - [0, 0.0004, 0]

    back = tong[0][:, 2].min()
    p, f = nodules([0, 1.52, back + 0.011], [0.0115, 0, 0.008], 0.0019, 46, 7, on_tongue)
    put("Lingual tonsil", "lymphoid", ring, "Tonsilla lingualis", ton, hd, p, f,
        definition="Lymphoid nodules on the root of the tongue, behind the terminal sulcus.")

    # -- nerves
    nv = "#f2e27a"
    st = atlas("nervous", "Sympathetic trunk.l")[0]
    co = atlas("cardiovascular", "Coeliac trunk")[0].mean(0)
    gang = co + [0.0125, 0.001, -0.004]
    p, f = shell(*merge([ellipsoid(gang, [0.0035, 0.0065, 0.0022]), ellipsoid(gang + [0.003, -0.006, -0.001], [0.0025, 0.004, 0.0018])]), 0, 0.0007, 4)
    put_pair("Coeliac ganglion", "nervous", "Ganglia.g", "Ganglion coeliacum", "#d9b94c", ab, p, f,
             definition="Largest prevertebral sympathetic ganglion, beside the origin of the coeliac trunk. The greater "
             "splanchnic nerve ends here; its fibres supply the upper abdominal organs.")

    def splanchnic(levels, end, r):
        path_y = np.linspace(levels[-1] - 0.02, end[1] + 0.014, 5)
        main = []
        for i, y in enumerate(path_y):
            a = i / 4
            x = 0.019 * (1 - a) + 0.0125 * a
            z = front(x, y, 0.002)
            main.append([x, y, (z if z is not None else end[2]) * (1 - a**3) + end[2] * a**3])
        main.append(end)
        parts = []
        for y in levels:
            g0 = at_height(st, y)
            z = front(0.019, y - 0.02, 0.002)
            parts.append(tube([g0, (g0 + [0.019, y - 0.02, z if z is not None else g0[2]]) / 2, [0.0195, y - 0.02, z if z is not None else g0[2]], main[0]], r * 0.75, 6))
        parts.append(tube(main, r, 8))
        return merge(parts)

    p, f = splanchnic([1.332, 1.300, 1.270, 1.240], gang + [0, 0.004, 0], 0.0011)
    put_pair("Greater splanchnic nerve", "nervous", "Thoracolumbar part of autonomic division.g",
             "Nervus splanchnicus major", nv, th + ab, p, f, curve=True,
             definition="Preganglionic sympathetic fibres from the ganglia T5 to T9. It pierces the crus of the diaphragm and "
             "ends in the coeliac ganglion.")
    p, f = splanchnic([1.208, 1.186], gang + [0.003, -0.008, -0.002], 0.0008)
    put_pair("Lesser splanchnic nerve", "nervous", "Thoracolumbar part of autonomic division.g",
             "Nervus splanchnicus minor", nv, th + ab, p, f, curve=True,
             definition="Preganglionic sympathetic fibres from the ganglia T10 and T11 to the aorticorenal ganglion.")
    skull = bvh(*atlas("skeletal", "Occipital bone"))
    pts = [[0.017, 1.527, -0.032], [0.021, 1.512, -0.047], [0.019, 1.522, -0.064]]
    for x, y in ((0.020, 1.552), (0.025, 1.578), (0.030, 1.602), (0.034, 1.626), (0.037, 1.648)):
        h = ray(skull, (x, y, -0.3), (0, 0, 1))
        pts.append((h if h is not None else np.array([x, y, pts[-1][2] + 0.004])) + [0, 0, -0.0045 if h is not None else 0])
    p, f = tube(pts, [0.0013] * 5 + [0.0011, 0.0009, 0.0007])
    p = tuck(p)
    put_pair("Greater occipital nerve", "nervous", "Cervical nerves.g", "Nervus occipitalis major", nv, nk + hd, p, f,
             curve=True, definition="Medial branch of the posterior ramus of C2. It turns around the obliquus inferior capitis, "
             "pierces the semispinalis capitis and supplies the skin of the back of the head up to the vertex.")
    tn = atlas("nervous", "Trigeminal nerve (V).l")[0]
    q = tn[tn[:, 2] > tn[:, 2].max() - 0.003].mean(0)
    p, f = shell(*ellipsoid(q, [0.0075, 0.0042, 0.0026], axis=[0.25, 0.35, 1]), 0, 0.0007, 3)
    put_pair("Trigeminal ganglion", "nervous", "Trigeminal nerve (V)", "Ganglion trigeminale", "#d9b94c", hd, p, f,
             parent_sided=True, definition="Sensory ganglion of the trigeminal nerve in a dural pouch on the apex of the petrous "
             "bone. The ophthalmic, maxillary and mandibular nerves leave its front edge.")
    sc = atlas("nervous", "Sciatic nerve.l")[0]
    gm = bvh(*atlas("muscular", "Gluteus maximus muscle.l"))
    s0 = at_height(sc, 0.912, 0.006)
    root = s0 + [-0.006, 0.004, -0.004]
    parts = [tube([s0 + [-0.012, 0.016, 0.004], root, root + [0.004, -0.012, -0.008]], 0.0016)]
    hub = root + [0.004, -0.012, -0.008]
    for dx, dy in ((0.004, 0.034), (0.030, 0.022), (0.040, -0.004), (0.026, -0.032), (0.004, -0.030)):
        h = ray(gm, (hub[0] + dx, hub[1] + dy, 0.02), (0, 0, -1))
        e = h + [0, 0, -0.003] if h is not None else hub + [dx, dy, -0.012]
        parts.append(tube([hub, (hub * 0.55 + e * 0.45) + [0, 0, 0.002], e], [0.0013, 0.001, 0.0007], 6))
    p, f = merge(parts)
    put_pair("Inferior gluteal nerve", "nervous", "Sacral plexus.g", "Nervus gluteus inferior", nv, pv, p, f, curve=True,
             definition="Branch of the sacral plexus (L5 to S2) that leaves the pelvis below the piriformis and supplies the "
             "gluteus maximus muscle.")
    # external acoustic meatus: from the concha to the tympanic membrane
    tm = atlas("nervous", "Tympanic membrane.l")[0]
    c = tm.mean(0)
    p, f = tube([c + [0.0005, 0, 0], c + [0.008, 0.0015, 0.0015], c + [0.016, 0.0005, 0.0005], c + [0.024, 0.0, -0.0015]],
                [0.0042, 0.0036, 0.004, 0.0046], 16)
    put_pair("External acoustic meatus", "nervous", "External ear.g", "Meatus acusticus externus", "#d9a58d", hd, p, f,
             definition="Canal of about 2.5 cm from the concha of the auricle to the tympanic membrane; cartilaginous outside, "
             "bony inside.")

    # -- small muscles
    mus = "#b5483f"
    mal, sta = atlas("skeletal", "Malleus.l")[0], atlas("skeletal", "Stapes.l")[0]
    m0 = mal[mal[:, 1] < np.percentile(mal[:, 1], 45)]
    m0 = m0[np.argmin(m0[:, 0])]
    tub = tb.mean(0)
    add_muscle_pair("Tensor tympani muscle", "Muscles of auditory ossicles.g", "Musculus tensor tympani", hd,
                    *tube([tub + [0, 0.003, 0.002], tub * 0.6 + m0 * 0.4 + [0, 0.0032, 0], tub * 0.2 + m0 * 0.8 + [0, 0.0026, 0], m0],
                          [0.0009, 0.0015, 0.0011, 0.0004], step=0.001),
                    "Lies in a bony canal above the auditory tube and pulls the malleus inwards, which tenses the tympanic "
                    "membrane and damps loud sounds. Nerve: mandibular nerve (V3).")
    s1 = sta[np.argmin(np.abs(sta[:, 0] - sta[:, 0].max()) + 0.5 * np.abs(sta[:, 2] - sta[:, 2].min()))]
    add_muscle_pair("Stapedius muscle", "Muscles of auditory ossicles.g", "Musculus stapedius", hd,
                    *tube([s1 + [0.0012, -0.0055, -0.0065], s1 + [0.0008, -0.0025, -0.0055], s1 + [0.0003, -0.0004, -0.0026], s1],
                          [0.0008, 0.0012, 0.0006, 0.0003], step=0.0007),
                    "Smallest skeletal muscle. It tilts the stapes and protects the inner ear from loud sounds. Nerve: facial nerve.")

    # -- perineum: the two bulb muscles wrap the erectile bodies, so they are built on them
    per = "Perineal muscles.g"
    cp, cf = atlas("visceral", "Corpus cavernosum of penis")
    sel = (cp[cf][:, :, 2].mean(1) < 0.018) & (cp[cf][:, :, 0].mean(1) > 0.006)
    add_muscle_pair("Ischiocavernosus muscle", per, "Musculus ischiocavernosus", pv, *skin_of(cp, cf[sel], 0.0032, 0.0014),
                    "Covers the crus of the corpus cavernosum. It presses blood forward and helps to maintain erection. Nerve: "
                    "pudendal nerve.", voxel_ok=True)
    sp, sf = atlas("visceral", "Corpus spongiosum of penis")
    sel = sp[sf][:, :, 2].mean(1) < 0.022
    p, f = skin_of(sp, sf[sel], 0.0032, 0.0014)
    half = cut(p, f, (0.0003, 0, 0), (1, 0, 0))[0]
    add_muscle_pair("Bulbospongiosus muscle", per, "Musculus bulbospongiosus", pv, *half,
                    "Surrounds the bulb of the penis. It empties the urethra and supports erection and ejaculation. Nerve: "
                    "pudendal nerve.")
    hip = atlas("skeletal", "Hip bone.l")
    hb = bvh(*hip)
    esc = atlas("muscular", "External anal sphincter.l")[0]
    body = np.array([0.0, sp[:, 1][sp[:, 2] < -0.012].mean(), sp[:, 2].min() - 0.007])  # perineal body
    ten = ray(hb, body + [0.001, 0.004, -0.004], (1, 0, 0))
    ten = (ten if ten is not None else nearest(hb, [0.047, body[1] + 0.004, body[2] - 0.006])[0]) - [0.001, 0, 0]
    add_muscle_pair("Superficial transverse perineal muscle", per, "Musculus transversus perinei superficialis", pv,
                    *tube([ten, ten * 0.5 + (body + [0.001, 0, 0]) * 0.5 + [0, -0.001, 0], body + [0.0008, 0, 0]],
                          [0.0042, 0.0034, 0.0028], 10, 0.5, [0, 0, 1]),
                    "Runs from the ischial tuberosity to the perineal body and steadies it. Nerve: pudendal nerve.")
    top = sp[:, 1][sp[:, 2] < 0.0].max() + 0.0032
    rows = []
    for t in np.linspace(0, 1, 9):
        z = body[2] + 0.002 + t * 0.034
        y = top + t * 0.006
        h = ray(hb, (0.0, y, z), (1, 0, 0))
        rows.append((z, y, min(0.044, h[0] if h is not None else 0.03)))
    n = 10
    grid = np.array([[[0.0006 + (x1 - 0.0006) * k / (n - 1), y, z] for k in range(n)] for z, y, x1 in rows])
    add_muscle_pair("Deep transverse perineal muscle", per, "Musculus transversus perinei profundus", pv,
                    *plate(grid, 0.0032, [0, 1, 0]),
                    "Flat muscle between the ischiopubic rami above the bulb of the penis. It supports the pelvic floor and "
                    "surrounds the membranous urethra. Nerve: pudendal nerve.")

    # -- male genital parts
    ur = atlas("visceral", "Urethra")[0]
    u0 = ur[(ur[:, 2] < ur[:, 2].min() + 0.004)].mean(0)
    put_pair("Bulbo-urethral gland", "visceral", "Male internal genitalia.g", "Glandula bulbourethralis", "#d9a077", pv,
             *ellipsoid([0.0085, top + 0.0006, u0[2] - 0.003], [0.0042, 0.0036, 0.0042]),
             definition="Pea-sized gland beside the membranous urethra. Its clear secretion lubricates the urethra before "
             "ejaculation.")
    tparts = [atlas("visceral", f"{n}.{s}") for n in ("Testis", "Epididymis") for s in "lr"]
    p, f = shell(*merge(tparts), 0.0065, 0.0022, 26)
    bridge = ellipsoid([0, p[:, 1].mean() + 0.008, p[:, 2].mean() - 0.002], [0.017, 0.021, 0.015])
    root = np.array([0, 0.792, 0.030])
    neck = [ellipsoid(root * (1 - t) + np.array(bridge[0].mean(0)) * t + [0, 0, 0.003 * t], [0.013 + 0.008 * t, 0.014, 0.010 + 0.004 * t]) for t in (0.0, 0.33, 0.66)]
    p, f = shell(*merge([(p, f), bridge, *neck]), 0.0005, 0.0022, 24)
    sep = np.exp(-((p[:, 0] / 0.004) ** 2))  # raphe
    c = p.mean(0)
    p = p - (p - c) * (sep * 0.07)[:, None]
    put("Scrotum", "visceral", "Male external genitalia.g", "Scrotum", "#c98a72", pv, p, f, hidden=True,
        definition="Skin and muscle pouch that holds the testes, epididymides and lower spermatic cords and keeps them below "
        "body temperature.")
    dd = atlas("visceral", "Ductus deferens.l")[0]
    ys = np.linspace(0.768, 0.872, 9)
    line = [at_height(dd, y, 0.005, dd[:, 2] > 0.0) for y in ys]
    put_pair("Spermatic cord", "visceral", "Male external genitalia.g", "Funiculus spermaticus", "#d8b08c", pv,
             *tube(line, [0.005, 0.0058, 0.006, 0.006, 0.006, 0.006, 0.0058, 0.0054, 0.0045], 14), hidden=True,
             definition="Bundle from the deep inguinal ring to the testis with the ductus deferens, testicular artery, "
             "pampiniform plexus, nerves and lymph vessels, covered by fasciae and the cremaster muscle.")

    # -- liver ligaments
    liv = atlas("visceral", "Liver")
    lt = bvh(*liv)
    navel = np.array([0.0, 1.022, 0.0985])
    x0 = 0.004
    low = min((h for y in np.linspace(1.10, 1.20, 30) if (h := ray(lt, (x0, y, 0.25), (0, 0, -1))) is not None), key=lambda h: h[1])
    put("Round ligament of liver", "visceral", "Peritoneal structures.g", "Ligamentum teres hepatis", "#d9c9a0", ab,
        *tube([navel, [0.001, 1.055, 0.103], [0.003, low[1] - 0.012, max(low[2] + 0.004, 0.09)], low + [0, 0.004, -0.003], low + [0, 0.014, -0.02]], 0.0024),
        definition="Remnant of the umbilical vein in the free edge of the falciform ligament, from the umbilicus to the left "
        "branch of the portal vein.")
    rows = []
    for y in np.linspace(low[1] + 0.002, liv[0][:, 1].max() - 0.004, 16):
        h = ray(lt, (x0, y, 0.25), (0, 0, -1))
        if h is not None:
            rows.append([h + [0, 0, -0.001], h + [-0.001, 0, 0.005], h + [-0.002, 0, 0.011]])
    put("Falciform ligament", "visceral", "Peritoneal structures.g", "Ligamentum falciforme hepatis", "#e3cfa6", ab,
        *plate(np.array(rows), 0.0012, [1, 0, 0]),
        definition="Sickle-shaped fold of peritoneum that connects the liver with the anterior abdominal wall and the diaphragm "
        "and marks the border between its right and left anatomical lobes.")

    heart()


def skin_of(p, f, thick, voxel):
    """Muscle layer of the given thickness lying on an open patch of surface."""
    p, f = compact(p, f)
    n = normals(p, f)
    q = with_modifier(p + n * 0.0002, f, "SOLIDIFY", thickness=thick, offset=1.0)
    a, b = remesh(*q, voxel)
    a, b = smooth(a, b, 5)
    return a, orient_outward(a, b)


def plate(grid, thick, d):
    """Closed plate from a grid of points [rows][columns] with thickness along d."""
    r, c = grid.shape[:2]
    d = np.array(d, dtype=np.float64) * thick / 2
    pos = np.concatenate([(grid + d).reshape(-1, 3), (grid - d).reshape(-1, 3)])
    f, k = [], r * c
    for i in range(r - 1):
        for j in range(c - 1):
            a, b, e, g = i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j
            f += [[a, b, e], [a, e, g], [k + a, k + e, k + b], [k + a, k + g, k + e]]
    rim = [j for j in range(c)] + [i * c + c - 1 for i in range(1, r)] + [(r - 1) * c + j for j in range(c - 2, -1, -1)] + [i * c for i in range(r - 2, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        f += [[b, a, k + a], [b, k + a, k + b]]
    f = np.array(f)
    return pos, orient_outward(pos, f)


def add_muscle_pair(name, parent, la, regions, p, f, definition, voxel_ok=False):
    put_pair(name, "muscular", parent, la, "#b5483f", regions, p, orient_outward(p, f), definition=definition)


# ------------------------------------------------------------------------------------------------ heart
def heart():
    th = ["Thorax", "Trunk"]
    names = ["Left atrium", "Right atrium", "Left ventricle", "Right ventricle"]
    ch = {n: atlas("cardiovascular", n) for n in names}
    p, f = shell(*merge(list(ch.values())), 0.0042, 0.0032, 22)
    put("Pericardium", "cardiovascular", "Heart.g", "Pericardium", "#e2c9a4", th, p, f, hidden=True,
        definition="Double-walled sac around the heart and the roots of the great vessels. The outer fibrous layer is attached to "
        "the diaphragm; a thin film of fluid between the serous layers lets the heart glide.")
    node = "#f3d34a"
    ra = bvh(*ch["Right atrium"])
    svc = atlas("cardiovascular", "Superior vena cava")[0]
    j = svc[svc[:, 1] < svc[:, 1].min() + 0.006].mean(0)
    s = nearest(ra, j + [-0.012, -0.004, 0.012])
    put("Sinu-atrial node", "cardiovascular", "Heart.g", "Nodus sinuatrialis", node, th,
        *ellipsoid(s[0] + s[1] * 0.0006, [0.0024, 0.0072, 0.0018], axis=s[1]),
        definition="Pacemaker of the heart in the wall of the right atrium at the opening of the superior vena cava. It fires "
        "about 60 to 80 times per minute at rest.")
    # interventricular septum: points half-way between the two ventricles' facing walls
    lv, rv = ch["Left ventricle"], ch["Right ventricle"]
    lt, rt = bvh(*lv), bvh(*rv)
    near = []
    for v in rv[0][::2]:
        h = lt.find_nearest(Vector(v))
        if h[3] < 0.007:
            near.append((np.array(v) + np.array(h[0])) / 2)
    sep = np.array(near)
    ax = ch["Left ventricle"][0]
    apex = ax[np.argmax((ax - ch["Right atrium"][0].mean(0)) @ np.array([0.62, -0.5, 0.6]))]
    base = ch["Right atrium"][0].mean(0) * 0.5 + ch["Left atrium"][0].mean(0) * 0.5
    d = apex - base
    ln = np.linalg.norm(d)
    d /= ln
    t = (sep - base) @ d
    mid = [sep[np.abs(t - x) < 0.008].mean(0) for x in np.linspace(t.min() + 0.006, t.max() - 0.006, 7)]
    cs = atlas("cardiovascular", "Coronary sinus")[0]
    c = ch["Right atrium"][0].mean(0)
    os_ = cs[np.argsort(np.linalg.norm(cs - c, axis=1))[:12]].mean(0)  # its opening into the right atrium
    av = os_ * 0.6 + mid[1] * 0.4
    put("Atrioventricular node", "cardiovascular", "Heart.g", "Nodus atrioventricularis", node, th,
        *ellipsoid(av, [0.0022, 0.0022, 0.0036], axis=d),
        definition="Lies in the lower interatrial septum near the opening of the coronary sinus. It delays the impulse so that "
        "the atria empty before the ventricles contract.")
    to_l = np.array(lt.find_nearest(Vector(mid[3]))[0]) - np.array(rt.find_nearest(Vector(mid[3]))[0])
    to_l = to_l / max(np.linalg.norm(to_l), 1e-6) if np.linalg.norm(to_l) > 1e-5 else np.array([1.0, 0, 0])
    put("Atrioventricular bundle", "cardiovascular", "Heart.g", "Fasciculus atrioventricularis", node, th,
        *tube([av, (av + mid[1]) / 2 + [0, 0.002, 0], mid[1]], 0.0011), curve=True,
        definition="Bundle of His: the only electrical connection between the atria and the ventricles. It divides into a right "
        "and a left bundle branch on the interventricular septum.")
    for side, s, la, txt in (("Left", 1, "sinistrum", "left"), ("Right", -1, "dextrum", "right")):
        w = [m + to_l * s * 0.0028 for m in mid[2:]]
        parts = [tube([mid[1], *w], [0.001] * 4 + [0.0007, 0.0005], 6)]
        side_v = np.cross(d, to_l)
        for k, e in ((1, 0.016), (1, -0.016), (2, 0.013), (2, -0.013), (3, 0.009), (3, -0.009)):
            tip = w[k] + d * 0.014 + side_v * e
            tip = np.array((lt if s > 0 else rt).find_nearest(Vector(tip))[0])
            parts.append(tube([w[k], (w[k] + tip) / 2 + d * 0.002, tip], [0.0007, 0.0005, 0.0003], 5))
        put(f"{side} bundle branch", "cardiovascular", "Heart.g", f"Crus {la} fasciculi atrioventricularis", node, th,
            *merge(parts), curve=True,
            definition=f"Carries the impulse from the atrioventricular bundle along the septum to the {txt} ventricle.")


# ------------------------------------------------------------------------------------------------ write
def write():
    os.makedirs(OUT, exist_ok=True)
    for system, items in geos.items():
        w = GlbWriter()
        for name, p, f, color, extras in items:
            if p.shape[0] == 0:
                raise SystemExit(f"{name}: empty")
            g = {"pos": p.astype(np.float32), "nrm": normals(p, f).astype(np.float32), "idx": f.astype(np.uint32)}
            if system in ("muscular", "skeletal"):
                g["tissue"] = np.zeros((len(p), 4), np.uint8)
            if system == "muscular" and extras is None:
                ends = shading.fibre_ends(g["pos"], np.zeros(len(p)))
                if ends is not None:
                    extras = {"fibre": [round(float(v), 6) for v in (*ends[0], *ends[1])]}
            w.add(name, g, color, extras)
        w.write(os.path.join(OUT, f"{system}.glb"))
    with open(os.path.join(OUT, "extras.json"), "w", encoding="utf-8") as fh:
        json.dump({"records": records, "replaces": removed, "reparent": CONF["reparent"]}, fh, ensure_ascii=False, indent=1)
    log(f"{len(records)} structures in {len(geos)} systems")


if __name__ == "__main__":
    for s in ("skeletal", "visceral", "nervous", "cardiovascular", "muscular", "joints", "lymphoid"):
        _glb[s] = read_glb(os.path.join(RAW, f"{s}.glb"))
    log("raw export read")
    bodyparts()
    bowel()
    modelled()
    write()
