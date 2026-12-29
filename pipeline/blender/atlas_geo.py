"""Small numpy geometry helpers for the extra parts and the female body (no bpy needed): GLB / OBJ reading,
nearest-point search, triangle clean-up. Body space everywhere: metres, +X = patient's left, +Y up, +Z anterior."""

import json
import struct

import numpy as np

_CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def _node_matrix(n):
    if "matrix" in n:
        return np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
    m = np.eye(4)
    if "rotation" in n:
        x, y, z, w = n["rotation"]
        m[:3, :3] = [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    m[:3, :3] = m[:3, :3] * np.array(n.get("scale", [1, 1, 1]), dtype=np.float64)
    m[:3, 3] = n.get("translation", [0, 0, 0])
    return m


def read_glb(path, names=None):
    """{node name: {pos, idx, nrm?, tissue?, color, extras}} with world transforms applied. Uncompressed GLB only."""
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20 : 20 + n])
    blob = memoryview(b)[20 + n + 8 :]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        dt = np.dtype(_CT[a["componentType"]])
        nc = _NC[a["type"]]
        off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = v.get("byteStride", 0)
        if stride and stride != dt.itemsize * nc:
            raw = np.frombuffer(blob, np.uint8, stride * (a["count"] - 1) + dt.itemsize * nc, off)
            ix = np.arange(a["count"])[:, None] * stride + np.arange(dt.itemsize * nc)[None]
            return raw[ix].copy().view(dt).reshape(-1, nc)
        return np.frombuffer(blob, dt, a["count"] * nc, off).reshape(-1, nc).copy()

    parent = {}
    for i, nd in enumerate(j["nodes"]):
        for c in nd.get("children", []):
            parent[c] = i

    def world(i):
        m = _node_matrix(j["nodes"][i])
        while i in parent:
            i = parent[i]
            m = _node_matrix(j["nodes"][i]) @ m
        return m

    out = {}
    for i, nd in enumerate(j["nodes"]):
        if "mesh" not in nd or (names is not None and nd["name"] not in names):
            continue
        ps, ns, ts, fs, base = [], [], [], [], 0
        m = world(i)
        nm = np.linalg.inv(m[:3, :3]).T
        color = None
        for p in j["meshes"][nd["mesh"]]["primitives"]:
            pos = acc(p["attributes"]["POSITION"]).astype(np.float64) @ m[:3, :3].T + m[:3, 3]
            ps.append(pos)
            if "NORMAL" in p["attributes"]:
                ns.append(acc(p["attributes"]["NORMAL"]).astype(np.float64) @ nm.T)
            if "_TISSUE" in p["attributes"]:
                ts.append(acc(p["attributes"]["_TISSUE"]))
            f = acc(p["indices"]).reshape(-1, 3).astype(np.int64)
            if np.linalg.det(m[:3, :3]) < 0:
                f = f[:, ::-1]
            fs.append(f + base)
            base += len(pos)
            if color is None and "material" in p:
                color = j["materials"][p["material"]].get("pbrMetallicRoughness", {}).get("baseColorFactor")
        g = {"pos": np.concatenate(ps), "idx": np.concatenate(fs), "color": color, "extras": nd.get("extras")}
        if ns and len(ns) == len(ps):
            g["nrm"] = np.concatenate(ns)
        if ts and len(ts) == len(ps):
            g["tissue"] = np.concatenate(ts)
        out[nd["name"]] = g
    return out


def read_obj(path):
    vs, fs = [], []
    for ln in open(path, encoding="utf-8", errors="replace"):
        if ln.startswith("v "):
            vs.append([float(x) for x in ln.split()[1:4]])
        elif ln.startswith("f "):
            k = [int(x.split("/")[0]) - 1 for x in ln.split()[1:]]
            fs.extend([k[0], k[a], k[a + 1]] for a in range(1, len(k) - 1))
    return np.array(vs, dtype=np.float64), np.array(fs, dtype=np.int64)


def weld(pos, idx, eps=1e-6, extra=None):
    """Merge vertices at the same position; drops degenerate triangles. Returns (pos, idx, map)."""
    q = np.round(pos / eps).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    f = inv[idx]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    return pos[first], f, inv


def compact(pos, idx, *attrs):
    used = np.unique(idx)
    remap = np.full(len(pos), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    return (pos[used], remap[idx], *[None if a is None else a[used] for a in attrs])


def normals(pos, idx):
    a, b, c = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    fn = np.cross(b - a, c - a)
    n = np.zeros_like(pos)
    for k in range(3):
        for d in range(3):
            n[:, d] += np.bincount(idx[:, k], fn[:, d], len(pos))
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.where(ln > 1e-20, ln, 1)


def volume(pos, idx):
    a, b, c = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6)


def orient_outward(pos, idx):
    return idx[:, ::-1] if volume(pos - pos.mean(0), idx) < 0 else idx


def merge(parts):
    ps, fs, base = [], [], 0
    for p, f in parts:
        ps.append(p)
        fs.append(f + base)
        base += len(p)
    return np.concatenate(ps), np.concatenate(fs)


def adjacency_smooth(pos, idx, values, iterations=1, lam=0.5):
    """Laplacian smoothing of per-vertex values over the mesh edges."""
    e = np.concatenate([idx[:, [0, 1]], idx[:, [1, 2]], idx[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    deg = np.bincount(e[:, 0], minlength=len(pos)).astype(np.float64)
    v = values.astype(np.float64).copy()
    flat = v.ndim == 1
    if flat:
        v = v[:, None]
    for _ in range(iterations):
        s = np.stack([np.bincount(e[:, 0], v[e[:, 1], k], len(pos)) for k in range(v.shape[1])], 1)
        avg = s / np.maximum(deg, 1)[:, None]
        v = np.where(deg[:, None] > 0, v + lam * (avg - v), v)
    return v[:, 0] if flat else v
