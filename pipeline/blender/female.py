"""Builds the female body from the male one (ARCHITECTURE.md §4.8). Z-Anatomy has no female model, so:

  1. every mesh and label anchor of the male export (with extras.py's additions) goes through one smooth space
     deformation to female proportions: height, shoulders, rib cage, pelvis, subpubic angle, limbs, neck, larynx, face;
     the skin gets the subcutaneous fat of hips, thighs, buttocks and breasts on top of it; the bones of the arms keep
     their shape (class Arms)
  2. male genital structures are removed
  3. uterus, tubes, ovaries, vagina, their ligaments and vessels and the mammary glands come from the Human Reference
     Atlas (Visible Human Female, CC BY 4.0), fitted by the pelvis; vulva, urethra and ovarian vessels are modelled here

    node pipeline/blender/run.mjs female [-- --systems regions,skeletal]    (subset: for looking at the shape only)
Writes data/export/female/raw/<system>.glb and data/export/female/scene.json."""

import json
import os
import re
import sys

import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import extras as X  # noqa: E402
import shading  # noqa: E402
from atlas_geo import compact, merge, normals, orient_outward, read_glb, weld  # noqa: E402
from export import GlbWriter  # noqa: E402

HRA = os.path.join(X.ROOT, "data", "raw", "hra")
OUT = os.path.join(X.ROOT, "data", "export", "female")
K = 0.935  # 1.74 m (with hair) -> 1.63 m
SYSTEMS = ["skeletal", "insertions", "joints", "visceral", "cardiovascular", "lymphoid", "nervous", "muscular", "regions"]


def log(m):
    print(f"[female] {m}", flush=True)


# ------------------------------------------------------------------------------------------------ deformation
def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(x, c, s):
    return np.exp(-(((x - c) / s) ** 2))


class Table:
    """Smooth 1D function of height from a few knots."""

    H = 0.002

    def __init__(self, knots, blur=0.02):
        y, v = np.array(sorted(knots)).T
        g = np.arange(-0.2, 2.0, self.H)
        k = np.arange(-3 * blur, 3 * blur + self.H, self.H)
        w = np.exp(-((k / blur) ** 2))
        pad = len(k) // 2
        s = np.interp(np.arange(-pad, len(g) + pad) * self.H - 0.2, y, v)
        self.g, self.v = g, np.convolve(s, w / w.sum(), "valid")[: len(g)]

    def __call__(self, y):
        return np.interp(y, self.g, self.v)


# Sideways shift (m, before scaling by K) reached at the half width WIDTH; limbs beyond it move along unstretched.
# Targets: biacromial / height 0.218 -> 0.21, bi-iliac / height 0.155 -> 0.168, narrower rib cage and waist.
SHIFT = Table([(0.0, 0), (0.42, 0.0), (0.62, 0.004), (0.82, 0.011), (0.95, 0.0155), (1.0, 0.0105), (1.07, -0.013), (1.13, -0.0155),
               (1.22, -0.012), (1.3, -0.011), (1.38, -0.0155), (1.42, -0.0155), (1.47, -0.003), (1.52, 0), (1.75, 0)])
WIDTH = Table([(0.0, 0.08), (0.7, 0.09), (0.9, 0.1), (1.1, 0.12), (1.3, 0.12), (1.4, 0.15), (1.5, 0.06), (1.75, 0.06)])
DEPTH = Table([(0.9, 0), (1.05, -0.03), (1.2, -0.07), (1.35, -0.06), (1.42, -0.03), (1.48, 0)])
ARM = [np.array(v) for v in zip((0.69, 0.284, 0.08), (0.80, 0.272, 0.036), (0.85, 0.266, 0.018), (1.10, 0.226, -0.035), (1.38, 0.182, -0.035))]
LEG = [np.array(v) for v in zip((0.07, 0.082, -0.045), (0.25, 0.088, -0.045), (0.445, 0.084, -0.022), (0.65, 0.088, -0.016), (0.87, 0.092, -0.012))]
ARM_G = Table([(0.68, 0.06), (0.84, 0.07), (0.95, 0.10), (1.25, 0.15), (1.36, 0.14), (1.44, 0.0)])
LEG_G = Table([(0.05, 0), (0.1, 0.05), (0.3, 0.055), (0.45, 0.05), (0.7, 0.045), (0.82, 0.0)])

BREAST = (0.1145, 1.2805)  # nipple level: fourth intercostal space


def breast(ax, y):
    """0..1 height profile of the breast around its nipple, fuller below than above."""
    ex = (ax - BREAST[0]) / np.where(ax > BREAST[0], 0.066, 0.094)
    dy = y - BREAST[1]
    ey = dy / np.where(dy > 0, 0.105, 0.066)
    r2 = ex**2 + ey**2
    return np.where(r2 < 1, np.clip(1 - r2, 0, 1) ** np.where(dy > 0, 1.55, 1.2), 0)


def trunk_field(p, skin=False, cavity=False):
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax, sg = np.abs(x), np.sign(x)
    dx, dy, dz = np.zeros_like(x), np.zeros_like(x), np.zeros_like(x)  # dx: away from the midline

    t = ax / WIDTH(y)
    dx += SHIFT(y) * t / (1 + t**4) ** 0.25
    # wider subpubic angle and outlet: the ischial tuberosities turn outwards below the symphysis
    dx += 0.012 * bump(y, 0.806, 0.032) * sstep(0.0, 0.045, ax) * (1 - sstep(0.055, 0.125, ax))
    # lower, broader pelvis: iliac crests come down a little
    dy -= 0.006 * bump(y, 1.0, 0.04) * sstep(0.03, 0.09, ax) * (1 - sstep(0.15, 0.19, ax))
    dz += DEPTH(y) * (z + 0.02) * (1 - sstep(0.14, 0.2, ax))

    for (ly, lx, lz), g, r0, r1 in ((ARM, ARM_G, 0.045, 0.075), (LEG, LEG_G, 0.075, 0.115)):
        ex, ez = ax - np.interp(y, ly, lx), z - np.interp(y, ly, lz)
        w = g(y) * (1 - sstep(r0, r1, np.hypot(ex, ez)))
        dx -= w * ex
        dz -= w * ez

    # neck and larynx
    n = bump(y, 1.475, 0.035) * (1 - sstep(0.07, 0.1, ax))
    dx -= 0.07 * n * ax
    dz -= 0.07 * n * (z + 0.03)
    l = np.exp(-((ax / 0.03) ** 2) - ((y - 1.478) / 0.028) ** 2 - ((z - 0.03) / 0.03) ** 2)
    dx -= 0.08 * l * ax
    dy -= 0.08 * l * (y - 1.478)
    dz -= 0.0045 * l
    # face: smaller jaw and chin, softer brow, smaller mastoid and nose
    head = sstep(1.49, 1.52, y)
    jaw = head * (1 - sstep(1.545, 1.585, y)) * sstep(-0.02, 0.02, z)
    dx -= 0.11 * jaw * ax
    dy += 0.005 * jaw * sstep(1.54, 1.5, y)
    dz -= 0.003 * jaw * sstep(0.05, 0.09, z)
    dz -= 0.0028 * bump(y, 1.612, 0.011) * sstep(0.07, 0.09, z) * (1 - sstep(0.035, 0.05, ax))
    dz -= 0.004 * np.exp(-((ax / 0.013) ** 2) - ((y - 1.566) / 0.02) ** 2) * sstep(0.092, 0.115, z)

    if cavity:  # room for the vagina between bladder and rectum, where the male has the prostate
        front = np.interp(y, [0.80, 0.83, 0.86, 0.90], [-0.030, -0.034, -0.032, -0.026])
        w = bump(y, 0.848, 0.036) * (1 - sstep(0.05, 0.08, ax))
        dz += 0.008 * w * np.tanh((z - front) / 0.006)

    lips = np.exp(-((ax / 0.018) ** 2) - ((y - 1.5335) / 0.009) ** 2) * sstep(0.088, 0.096, z)
    dz += 0.0014 * lips

    if skin:
        cheek = np.exp(-(((ax - 0.036) / 0.016) ** 2) - ((y - 1.548) / 0.018) ** 2) * sstep(0.03, 0.06, z)  # fuller cheeks
        dx += 0.0016 * cheek
        dz += 0.0022 * cheek
        torso = 1 - sstep(0.186, 0.204, ax)
        dx += torso * sstep(0.07, 0.15, ax) * (0.0115 * bump(y, 0.845, 0.075) + 0.004 * bump(y, 0.70, 0.08))
        dz -= torso * 0.013 * bump(y, 0.87, 0.06) * sstep(-0.02, -0.09, z) * bump(ax, 0.075, 0.06)
        dz -= torso * 0.005 * bump(y, 0.73, 0.07) * sstep(-0.01, -0.07, z)
        dz += torso * 0.005 * bump(y, 0.925, 0.05) * sstep(0.02, 0.08, z) * (1 - sstep(0.07, 0.13, ax))
        b = breast(ax, y) * sstep(-0.02, 0.05, z)
        dx += 0.001 * b
        dy -= 0.006 * b
        dz += 0.047 * b
    return np.stack([sg * (ax + dx), y + dy, z + dz], 1) * K


class Arms:
    """The bones of the arm keep the shape they have in the male and only get smaller. The space deformation that widens
    the hips would bend the forearm next to them, so humerus, forearm and hand move as one rigid piece, turned a little
    outwards at the shoulder to clear the hips; scapula and clavicle are each fitted to their place in the narrower
    shoulder. Soft tissue follows the nearest bone. Everything here is worked out on the left (|x|) and mirrored."""

    TURN = np.radians(3.0)
    PARTS = (r"^(Humerus|Radius|Ulna|Scaphoid|Lunate|Triquetrum|Pisiform|Trapezium|Trapezoid|Capitate|Hamate)\b|metacarpal bone|phalanx of .* of hand",
             r"^Scapula\b", r"^Clavicle\b")
    REACH = ((0.05, 0.09), (0.02, 0.05), (0.02, 0.05))
    LO, STEP, N = np.array([-0.005, 0.655, -0.2]), 0.005, (76, 180, 80)
    # free space between arm and trunk below the armpit
    GAP = [np.array(v) for v in zip((0.66, 0.190, 0.222), (0.82, 0.186, 0.216), (0.86, 0.182, 0.218), (0.94, 0.172, 0.202), (1.02, 0.160, 0.182), (1.10, 0.153, 0.174), (1.16, 0.158, 0.172))]

    def __init__(self):
        sk = read_glb(os.path.join(X.RAW, "skeletal.glb"))
        self.sk = {n: weld(g["pos"], g["idx"])[:2] for n, g in sk.items()}
        left = [[g for n, g in self.sk.items() if n.endswith(".l") and re.search(r, n)] for r in self.PARTS]
        trunk = [g for n, g in self.sk.items() if self.part(n) is None and not n.endswith(".r") and np.abs(g[0][:, 1] - 1.05).min() < 0.45]
        self.sim = [None, self.fit(merge(left[1])[0]), None]
        # the clavicle spans from the sternum to the acromion, so both of its joints stay closed
        v = self.sk["Clavicle.l"][0]
        ends = np.array([v[v[:, 0] < v[:, 0].min() + 0.012].mean(0), v[v[:, 0] > v[:, 0].max() - 0.012].mean(0)])
        to = np.array([trunk_field(ends[:1])[0], self.move(1, ends[1:])[0]])
        a, b = ends[1] - ends[0], to[1] - to[0]
        k = np.linalg.norm(b) / np.linalg.norm(a)
        R = np.array(Vector(a).rotation_difference(Vector(b)).to_matrix()).T
        self.sim[2] = (k, R, to[0] - k * ends[0] @ R)
        h = self.sk["Humerus.l"][0]
        c = h[h[:, 1] > h[:, 1].max() - 0.04].mean(0)
        co, si = np.cos(self.TURN), np.sin(self.TURN)
        R = np.array([[co, si, 0], [-si, co, 0], [0, 0, 1]])  # row vectors
        self.sim[0] = (K, R, self.move(1, c[None])[0] + [0.0009, 0, 0] - K * c @ R)  # the head is a little large for the socket
        ax = [self.LO[i] + np.arange(self.N[i]) * self.STEP for i in range(3)]
        nodes = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3).tolist()
        self.grid = []
        for g, far in zip([*left, trunk], (0.1, 0.06, 0.06, 0.12)):
            t = X.bvh(*merge(g))
            d = np.array([t.find_nearest(q, far)[3] or far for q in nodes], dtype=np.float32)
            self.grid.append(d.reshape(self.N))
        self.near = None

    @classmethod
    def part(cls, name):
        return next((i for i, r in enumerate(cls.PARTS) if re.search(r, name)), None)

    @staticmethod
    def fit(p):
        """Uniform scale, rotation and shift that come closest to the space deformation."""
        q = trunk_field(p)
        a, b = p - p.mean(0), q - q.mean(0)
        u, s, v = np.linalg.svd(a.T @ b)
        d = np.array([1, 1, np.sign(np.linalg.det(u @ v))])
        R = (u * d) @ v
        k = (s * d).sum() / (a**2).sum()
        return k, R, q.mean(0) - k * p.mean(0) @ R

    def move(self, i, p):
        k, R, t = self.sim[i]
        return k * p @ R + t

    def dist(self, p):
        g = np.clip((p - self.LO) / self.STEP, 0, np.array(self.N) - 1.001)
        i = g.astype(int)
        f = g - i
        out = []
        for d in self.grid:
            v = 0
            for c in np.ndindex(2, 2, 2):
                w = np.prod(np.where(c, f, 1 - f), axis=1)
                v = v + w * d[i[:, 0] + c[0], i[:, 1] + c[1], i[:, 2] + c[2]]
            out.append(v)
        return out

    def apply(self, p, base):
        side = np.where(p[:, 0] < 0, -1.0, 1.0)[:, None] * [1, 0, 0] + [0, 1, 1]
        q = p * side
        sel = np.flatnonzero((q[:, 0] > 0.004) & (q[:, 1] > 0.66) & (q[:, 1] < 1.54))
        if not len(sel):
            return base
        q = q[sel]
        d = self.dist(q)
        x, y = q[:, 0], q[:, 1]
        arm = sstep(np.interp(y, *self.GAP[:2]), np.interp(y, self.GAP[0], self.GAP[2]), x)
        low = 1 - sstep(1.13, 1.24, y)  # below the armpit the gap decides, above it the distance to the bones
        w = [1 / (np.maximum(v - 0.004, 0) + 5e-4) ** 3 for v in d]
        for i, (a, b) in enumerate(self.REACH):
            w[i] = w[i] * (1 - sstep(a, b, d[i]))
        w[0] = w[0] * (1 - low * (1 - arm)) + low * arm * 1e-3
        for i in (1, 2, 3):
            w[i] = w[i] * (1 - low * arm)
        w[2] = w[2] * sstep(0.01, 0.028, x)  # not the windpipe between the clavicles
        tot = sum(w)
        # slimmer soft tissue: towards the axis of the arm, nothing next to the bones
        e = np.stack([x - np.interp(y, *ARM[:2]), np.zeros_like(x), q[:, 2] - np.interp(y, ARM[0], ARM[2])], 1)
        g = ARM_G(y) * (1 - sstep(0.045, 0.075, np.hypot(e[:, 0], e[:, 2]))) * sstep(0.003, 0.03, d[0])
        out = base[sel] * side[sel] * (w[3] / tot)[:, None]
        for i in range(3):
            out += self.move(i, q - g[:, None] * e if i == 0 else q) * (w[i] / tot)[:, None]
        base = base.copy()
        base[sel] = out * side[sel]
        return base

    def bone(self, i, p, nrm):
        """A whole bone, moved without any change of shape."""
        s = np.where(p[:, 0].mean() < 0, -1.0, 1.0) * np.array([1.0, 0, 0]) + [0, 1, 1]
        return self.move(i, p * s) * s, (nrm * s) @ self.sim[i][1] * s

    def attach(self, p, nrm, q, qn):
        """Muscle attachments lie on the bones: they move exactly like the bone under them."""
        if self.near is None:
            names = list(self.sk)
            v, f = merge([self.sk[n] for n in names])
            self.near = X.bvh(v, f), np.repeat([-1 if self.part(n) is None else self.part(n) for n in names], [len(self.sk[n][1]) for n in names])
        t, of = self.near
        part = np.full(len(p), -2)
        for i in np.flatnonzero((np.abs(p[:, 0]) > 0.004) & (p[:, 1] > 0.66) & (p[:, 1] < 1.54)):
            h = t.find_nearest(p[i], 0.004)
            if h[0] is not None:
                part[i] = of[h[2]]
        for i in range(3):
            m = part == i
            s = np.where(p[m, 0] < 0, -1.0, 1.0)[:, None] * [1, 0, 0] + [0, 1, 1]
            q[m], qn[m] = self.move(i, p[m] * s) * s, (nrm[m] * s) @ self.sim[i][1] * s
        m = part == -1
        q[m] = trunk_field(p[m].astype(np.float64))
        return q, qn


_arms = []


def arms():
    if not _arms:
        _arms.append(Arms())
        log("arms: distances to the bones ready")
    return _arms[0]


def field(p, **kw):
    return arms().apply(p, trunk_field(p, **kw))


def warp(p, nrm=None, chunk=300000, **kw):
    p = np.asarray(p, dtype=np.float64)
    out = np.empty_like(p)
    on = None if nrm is None else np.empty_like(p)
    h = 2e-4
    for i in range(0, len(p), chunk):
        q = p[i : i + chunk]
        out[i : i + chunk] = f = field(q, **kw)
        if nrm is not None:  # normals turn with the cofactor matrix of the Jacobian
            a, b, c = (field(q + e, **kw) - f for e in np.eye(3) * h)
            n = nrm[i : i + chunk].astype(np.float64)
            m = np.cross(b, c) * n[:, :1] + np.cross(c, a) * n[:, 1:2] + np.cross(a, b) * n[:, 2:3]
            on[i : i + chunk] = m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-30)
    return out if nrm is None else (out, on)


def F(*p, **kw):
    """A point of the male body in the female one."""
    return field(np.array([p], dtype=np.float64), **kw)[0]


# ------------------------------------------------------------------------------------------------ male -> female
DROP = re.compile(
    r"penis|^Penis|Testis|testis|Scrot|scrot|Prostat|prostat|deferen|Seminal|Epididy|Ejaculat|Spermatic|Bulbo-urethral|"
    r"^Male |^Urethra$|^(Bulbospongiosus|Ischiocavernosus) muscle|^Urogenital region|^Hairs of head|testicular"
)


def subdivide(g):
    """Each triangle in four (chest skin: the breasts bend it more than its mesh can follow)."""
    f = g["idx"].astype(np.int64)
    e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
    u, inv = np.unique(e, axis=0, return_inverse=True)
    n, k = len(g["pos"]), len(f)
    m = inv.reshape(3, k).T + n
    nm = g["nrm"][u].sum(1)
    g["pos"] = np.concatenate([g["pos"], g["pos"][u].mean(1)])
    g["nrm"] = np.concatenate([g["nrm"], nm / np.maximum(np.linalg.norm(nm, axis=1, keepdims=True), 1e-20)])
    g["idx"] = np.concatenate(
        [np.stack(t, 1) for t in ((f[:, 0], m[:, 0], m[:, 2]), (m[:, 0], f[:, 1], m[:, 1]), (m[:, 2], m[:, 1], f[:, 2]), (m[:, 0], m[:, 1], m[:, 2]))]
    )


def load_male(systems):
    scene = json.load(open(os.path.join(X.ROOT, "data", "export", "scene.json"), encoding="utf-8"))
    ex = json.load(open(os.path.join(X.OUT, "extras.json"), encoding="utf-8"))
    replaced = set(ex["replaces"])
    old = {o["name"]: o for o in scene["objects"]}
    objs = {o["name"]: o for o in scene["objects"] if o["name"] not in replaced}
    for r in ex["records"]:
        objs[r["name"]] = {**(old.get(r["name"], {}) if r["name"] in replaced else {}), **r}
    for n, par in ex["reparent"].items():
        objs[n] = {**objs[n], "parent": par}
    glb = {}
    for s in systems:
        g = {n: m for n, m in read_glb(os.path.join(X.RAW, f"{s}.glb")).items() if n not in replaced}
        extra = os.path.join(X.OUT, f"{s}.glb")
        if os.path.exists(extra):
            g.update(read_glb(extra))
        glb[s] = g
    return scene, objs, glb


def deform(glb):
    if "regions" in glb:
        h = glb["regions"]["Pubic hairs"]
        c = np.array([0, 0.868, 0.0])
        h["pos"] = (c + (h["pos"] - c) * [0.72, 0.72, 1.0] - [0, 0, 0.003]).astype(np.float32)
    chest = re.compile(r"^(Pectoral|Mammary|Inframammary|Presternal|Lateral region of thorax|Infraclavicular|Deltopectoral)")
    for s, nodes in glb.items():
        skin = s == "regions"
        names = list(nodes)
        for n in names:
            if skin and chest.match(n):
                subdivide(nodes[n])
        cnt = [len(nodes[n]["pos"]) for n in names]
        P = np.concatenate([nodes[n]["pos"] for n in names])
        N = np.concatenate([nodes[n]["nrm"] for n in names])
        P0, N0 = P, N
        P, N = warp(P, N, skin=skin, cavity=s == "visceral")
        if s == "insertions":
            P, N = arms().attach(P0, N0, P, N)
        if s == "skeletal":
            i = 0
            for n, c in zip(names, cnt):
                k = arms().part(n)
                if k is not None:
                    P[i : i + c], N[i : i + c] = arms().bone(k, P0[i : i + c].astype(np.float64), N0[i : i + c].astype(np.float64))
                elif not re.search("artilage", n):
                    P[i : i + c] = trunk_field(P0[i : i + c].astype(np.float64))
                i += c
        i = 0
        for n, c in zip(names, cnt):
            g = nodes[n]
            g["pos"], g["nrm"] = P[i : i + c], N[i : i + c]
            i += c
            fb = g["extras"].get("fibre") if g.get("extras") else None
            if fb:
                e = warp(np.array(fb, dtype=np.float64).reshape(2, 3))
                g["extras"]["fibre"] = [round(float(v), 6) for v in e.ravel()]
        log(f"{s}: {len(names)} meshes, {len(P)} vertices")


# ------------------------------------------------------------------------------------------------ organs
def hra(file, names, ratio=None):
    g = read_glb(os.path.join(HRA, file))
    got = [m for n, m in g.items() if re.search(names, n)]
    if not got:
        raise SystemExit(f"{file}: no {names}")
    p, f = merge([weld(m["pos"], m["idx"])[:2] for m in got])
    if ratio:
        p, f = X.decimate(p, f, ratio)
    return p.astype(np.float64), f


ORGAN = "#d98880"
LIG = "#dcd3b4"
PV = ["Pelvis", "Trunk"]
INT, EXT = "Female internal genitalia.g", "Female external genitalia.g"


def group(name, parent, system, objs):
    objs[name] = {"name": name, "type": "FONT", "system": system, "parent": parent, "collections": [], "regionCollections": [], "kind": "group"}


def bladder():
    """The male bladder reaches back to the rectum. In the female the uterus and the vagina lie between them, so its back
    wall comes forward and it gets narrower; the ends of the ureters follow."""
    g = X._glb["visceral"]["Urinary bladder"]
    tree = X.bvh(*weld(g["pos"], g["idx"])[:2])
    z = np.linspace(-0.2, 0.2, 2001)
    slope = np.where(z < -0.06, 1.0, 0.33 + 0.67 * sstep(0.008, 0.034, z))
    zs = np.concatenate([[0], np.cumsum((slope[1:] + slope[:-1]) / 2 * np.diff(z))])
    zs += 0.05 - np.interp(0.05, z, zs)  # the front stays

    def move(p):
        q = p.copy()
        q[:, 0] *= 0.86
        q[:, 2] = np.interp(p[:, 2], z, zs)
        return q

    for n in ("Urinary bladder", "Ureter.l", "Ureter.r"):
        g = X._glb["visceral"][n]
        p = g["pos"].astype(np.float64)
        if n != "Urinary bladder":
            d = np.array([(tree.find_nearest(Vector(v), 0.06)[3] or 0.06) for v in p])
            p = p + (move(p) - p) * (1 - sstep(0.003, 0.05, d))[:, None]
        else:
            p = move(p)
        g["pos"] = p
        g.pop("w", None)
        wp, wf, inv = weld(p, g["idx"], eps=1e-6)
        g["nrm"] = normals(wp, wf)[inv]


def genitals(objs):
    bladder()
    group("Female genital system.g", "Genital systems.g", "visceral", objs)
    group(INT, "Female genital system.g", "visceral", objs)
    group(EXT, "Female genital system.g", "visceral", objs)
    put, tube, ell = X.put, X.tube, X.ellipsoid
    # fit by the bony pelvis (box of both hip bones); the uterus keeps its own proportions
    src, _ = hra("3d-vh-f-pelvis.glb", "ilium_compact|ischium_compact|pubis_compact")
    dst = np.concatenate([X.atlas("skeletal", f"Hip bone.{s}")[0] for s in "lr"])
    s0, s1, d0, d1 = src.min(0), src.max(0), dst.min(0), dst.max(0)
    sc = (d1 - d0) / (s1 - s0)
    log(f"HRA pelvis -> atlas: scale {sc.round(3)}")
    cs, cd = (s0 + s1) / 2, (d0 + d1) / 2
    ut, _ = hra("VH_F_Uterus.glb", "body_of|fundus|cervix$")
    mid = float((ut[:, 0].min() + ut[:, 0].max()) / 2)  # the donor's uterus lies a little off the midline
    keep = np.array([0.95, 0.93, 0.93])
    uc = np.array([mid, *ut.mean(0)[1:]])
    # place the uterus on the bladder of this body
    bl = X.atlas("visceral", "Urinary bladder")[0]
    uc_d = (uc - cs) * sc + cd
    uc_d[0] = 0.0

    def fit(p):
        """Affine by the pelvis far from the uterus, its own scale near it."""
        far = (p - cs) * sc + cd
        far[:, 0] = (p[:, 0] - mid) * sc[0]
        near = (p - uc) * keep + uc_d
        w = sstep(0.03, 0.075, np.linalg.norm(p - uc, axis=1))[:, None]
        return near * (1 - w) + far * w + lift

    lift = np.zeros(3)
    probe = fit(ut)
    top = bl[:, 1].max()
    front = probe[probe[:, 2] > probe[:, 2].max() - 0.03]
    lift = np.array([0, max(0.0, top + 0.0015 - front[:, 1].min()), 0.0])
    log(f"uterus lifted by {lift[1] * 1000:.1f} mm to rest on the bladder")

    def sym(p, f):
        """Left side of a paired donor part and its mirror image (the source sides differ and some are swapped)."""
        return p, f

    kw = dict(source="hra")
    for name, la, rx, col in (
        ("Fundus of uterus", None, "fundus", "#d98880"),
        ("Body of uterus", None, "body_of|lower_uterine|cornua|anterior_wall|posterior_wall", "#d27c75"),
        ("Cervix of uterus", None, "VH_F_cervix$|cervical_os", "#c4685f"),
    ):
        p, f = hra("VH_F_Uterus.glb", rx, None)
        put(name, "visceral", "Uterus.g", la, col, PV, fit(p), f, **kw)
    group("Uterus.g", INT, "visceral", objs)
    p, f = hra("3d-vh-f-ovary-l.glb", ".")
    p = fit(p)
    ov = p.mean(0)
    p, f = X.with_modifier(p, f, "SUBSURF", levels=2)
    X.put_pair("Ovary", "visceral", INT, None, "#e9d3b4", PV, p, orient_outward(p, f), **kw)
    group("Uterine tube.g", INT, "visceral", objs)
    for name, rx in (("Isthmus of uterine tube", "isthmus"), ("Ampulla of uterine tube", "ampulla"),
                     ("Infundibulum of uterine tube", "infundibulum"), ("Fimbriae of uterine tube", "fibria")):
        p, f = hra("3d-vh-f-fallopian-tube-l.glb", rx, 0.4)
        X.put_pair(name, "visceral", "Uterine tube.g", None, "#e0a184" if "Fimb" not in name else "#cf7f6e", PV, fit(p), f, **kw)

    group("Ligaments of uterus and ovary.g", INT, "visceral", objs)
    lg = "VH_F_Ligaments_Uterus_Ovaries.glb"
    raw = read_glb(os.path.join(HRA, lg))

    def left(rx, ratio=None):  # the file swaps left and right for some ligaments: choose by position
        got = [m for n, m in raw.items() if re.search(rx, n) and m["pos"][:, 0].mean() > mid]
        p, f = merge([weld(m["pos"], m["idx"])[:2] for m in got])
        return X.decimate(p, f, ratio) if ratio else (p, f)

    LG = "Ligaments of uterus and ovary.g"
    for name, la, rx in (("Round ligament of uterus", None, "round_lig"), ("Uterosacral ligament", None, "uterosacral"),
                         ("Cardinal ligament", None, "cardinal"), ("Suspensory ligament of ovary", None, "suspensory"),
                         ("Proper ovarian ligament", None, "ovarian_ligament")):
        p, f = left(rx)
        p = fit(p)
        if name.startswith("Round"):  # ends in the inguinal canal: lead its end to the deep inguinal ring, then the labium
            c = [p[np.abs(np.linalg.norm(p - ov * [0.2, 1, 1], axis=1) - r) < 0.004].mean(0) for r in ()]
        X.put_pair(name, "visceral", LG, la, LIG, PV, p, f, **kw)
    p, f = hra(lg, "broad|mesosalpinx|mesovarium", 0.35)
    put("Broad ligament of uterus", "visceral", LG, None, "#ead9bd", PV, fit(p), f, hidden=True, **kw)

    for vein in (False, True):
        g = read_glb(os.path.join(HRA, "VH_F_Blood_Vasculature_of_Uterus.glb"))
        for s in "lr":
            m = next(v for n, v in g.items() if ("vein" in n) == vein and (v["pos"][:, 0].mean() > mid) == (s == "l"))
            p, f, _ = weld(m["pos"], m["idx"])
            par = f"Internal iliac vein.{s}" if vein else f"Anterior division of internal iliac artery.{s}"
            put(f"{'Uterine veins' if vein else 'Uterine artery'}.{s}", "cardiovascular", par, None, "#5a6fb0" if vein else "#c0392b", PV,
                fit(p.astype(np.float64)), f, curve=True, **kw)

    # -- lower tract: modelled between fixed points of this pelvis
    cx = fit(hra("VH_F_Uterus.glb", "external_cervical_os")[0]).mean(0)
    vo = F(0, 0.770, 0.016)  # vaginal orifice
    uo = F(0, 0.783, 0.034)  # external urethral orifice
    path = [cx + [0, 0.006, -0.004], cx + [0, -0.006, 0.0], (cx + vo) / 2 + [0, -0.001, -0.0095], vo]
    p, f = tube(path, [0.0135, 0.0165, 0.0145, 0.0105], 28, 0.42, [1, 0, 0], step=0.003)
    put("Vagina", "visceral", INT, None, "#d58c8c", PV, p, f)
    neck = bl[bl[:, 1] < bl[:, 1].min() + 0.004].mean(0)
    p, f = tube([neck + [0, 0.004, 0], neck, (neck + uo) / 2 + [0, 0, -0.002], uo], [0.0045, 0.0038, 0.0035, 0.0034], 14)
    put("Female urethra", "visceral", "Urinary system.g", None, "#e2b48c", PV, p, f,
        definition="The female urethra is about 4 cm long. It runs from the bladder in front of the vagina to the external urethral "
        "orifice in the vestibule. Because it is short, bladder infections are more common than in men.")
    vulva(objs)
    vessels(objs, ov)
    room(objs)


def vulva(objs):
    tube, ell, put, pair = X.tube, X.ellipsoid, X.put, X.put_pair
    cav = X._glb["visceral"]["Corpus cavernosum of penis"]["pos"]
    cav = cav[cav[:, 0] > 0]
    zs = [F(0, 0.82, z)[2] for z in (-0.027, -0.018, -0.008, 0.002, 0.012)]
    line = [cav[np.abs(cav[:, 2] - z) < 0.004].mean(0) for z in zs]
    root = F(0, 0.822, 0.029)
    group("Clitoris.g", EXT, "visceral", objs)
    er = "#c97f86"
    crus = tube([*line, root + [0.0028, -0.001, -0.004], root + [0.0022, 0, 0]], [0.0016, 0.0034, 0.0038, 0.0038, 0.0036, 0.0032, 0.003], 14)
    pair("Crus of clitoris", "visceral", "Clitoris.g", None, er, PV, *crus)
    tip = F(0, 0.800, 0.0545)
    p, f = tube([root + [0, 0, -0.001], root + [0, 0.001, 0.007], (root + tip) / 2 + [0, 0.004, 0.006], tip], [0.0042, 0.0042, 0.0036, 0.0028], 16, 0.85, [1, 0, 0])
    put("Body of clitoris", "visceral", "Clitoris.g", None, er, PV, p, f)
    put("Glans of clitoris", "visceral", "Clitoris.g", None, "#c4626c", PV, *ell(tip + [0, -0.001, 0.0006], [0.0029, 0.0034, 0.0031]))
    b = [F(0.0045, 0.796, 0.041), F(0.0105, 0.787, 0.031), F(0.0135, 0.782, 0.017), F(0.013, 0.784, 0.004)]
    bulb = tube(b, [0.0014, 0.0036, 0.0052, 0.0042], 16, 0.8, [0, 1, 0])
    pair("Bulb of vestibule", "visceral", EXT, None, "#b8646c", PV, *bulb)
    pair("Greater vestibular gland", "visceral", EXT, None, "#d9a077", PV, *ell(F(0.0135, 0.7825, -0.002), [0.0038, 0.0032, 0.0042]))
    X.add_muscle_pair("Bulbospongiosus muscle", "Perineal muscles.g", "Musculus bulbospongiosus", PV,
                      *tube([F(0.003, 0.807, 0.046), F(0.0125, 0.7855, 0.033), F(0.0175, 0.7795, 0.017), F(0.0145, 0.782, 0.0), F(0.0025, 0.793, -0.022)],
                            [0.0016, 0.0042, 0.0062, 0.005, 0.0022], 16, 0.45, [1, 0.3, 0]),
                      "Covers the bulb of the vestibule on each side of the vaginal orifice, narrows the orifice and compresses the "
                      "greater vestibular gland. Nerve: pudendal nerve.")
    X.add_muscle_pair("Ischiocavernosus muscle", "Perineal muscles.g", "Musculus ischiocavernosus", PV,
                      *tube([line[0] + [0.002, -0.002, -0.006], *[q + [0.0004, -0.0026, 0] for q in line[1:]], root + [0.004, -0.004, -0.004]],
                            [0.0022, 0.0046, 0.005, 0.0044, 0.0036, 0.0018], 16, 0.62, [1, 0.6, 0]),
                      "Covers the crus of the clitoris and presses blood towards its body. Nerve: pudendal nerve.")

    # skin: mons pubis and labia majora close the opening the male urogenital region leaves; `rim` is its border
    n, m = 90, 19
    def along(q):
        c = X.spline([F(*v, skin=True) for v in q], 0.0005)
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
        return np.stack([np.interp(np.linspace(0, d[-1], n), d, c[:, k]) for k in range(3)], 1)

    mid = along(((0, 0.8405, 0.070), (0, 0.822, 0.0765), (0, 0.800, 0.0705), (0, 0.779, 0.055), (0, 0.760, 0.036), (0, 0.7475, 0.017), (0, 0.7405, 0.001), (0, 0.739, -0.0135)))
    rim = along(((0.022, 0.8365, 0.0655), (0.0305, 0.829, 0.0605), (0.027, 0.814, 0.0535), (0.0215, 0.802, 0.0465), (0.0195, 0.787, 0.042), (0.019, 0.774, 0.0355),
                 (0.0145, 0.760, 0.0245), (0.0095, 0.748, 0.012), (0.006, 0.7415, 0.002), (0.0045, 0.739, -0.0125)))
    u = np.linspace(0, 1, n)
    t = np.gradient(mid, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    out = np.cross(t, [1.0, 0, 0])  # outwards from the body, in the median plane
    out *= np.sign((out @ np.array([0, -0.7, 0.7])).mean())
    high = np.interp(u, [0, 0.15, 0.4, 0.65, 0.88, 1], [0.0, 0.003, 0.0065, 0.006, 0.002, 0.0]) * K
    cleft = sstep(0.24, 0.38, u) * (1 - sstep(0.86, 0.97, u))
    v = np.linspace(0, 1, m)
    grid = np.empty((n, m, 3))
    for i in range(n):
        ease = v**1.15
        base = mid[i] * (1 - ease[:, None]) + rim[i] * ease[:, None]
        lip = np.sin(np.pi * np.clip(v / 0.92, 0, 1)) ** 0.75 * high[i]
        groove = -cleft[i] * 0.011 * K * np.exp(-((v / 0.14) ** 2)) - 0.0035 * K * sstep(0.86, 1.0, v)
        grid[i] = base + np.outer(np.where(v == 0, 0.0002, 0.0) + 0.0025 * sstep(0.86, 1.0, v), [1, 0, 0]) + np.outer(lip + groove, out[i])
    th = 0.0022
    nr = np.cross(np.gradient(grid, axis=0), np.gradient(grid, axis=1))
    nr /= np.maximum(np.linalg.norm(nr, axis=2, keepdims=True), 1e-12)
    if (nr[n // 2, m // 2] @ out[n // 2]) < 0:
        nr = -nr
    p, f = slab(grid, grid - nr * th)
    X.put_pair("Urogenital region", "regions", "Regions of perineum.g", None, objs["Anal region.l"]["color"], PV, p, f, source="own",
               definition="Front part of the perineum with the external genitalia: mons pubis, labia majora and, between them, the vestibule.")
    # labia minora: thin folds beside the vestibule
    rows = []
    a, b = int(n * 0.36), int(n * 0.82)
    for i in range(a, b, 2):
        w = (i - a) / (b - a)
        hgt = 0.0085 * K * np.sin(np.pi * np.clip(0.12 + w * 0.88, 0, 1)) ** 0.7
        base = mid[i] - out[i] * 0.0105 * K
        side = (0.0022 + 0.0042 * np.sin(np.pi * w)) * K
        rows.append([base + [side + 0.0012 * np.sin(k / 6 * np.pi) + 0.0006 * k / 6, 0, 0] + out[i] * hgt * k / 6 for k in range(7)])
    p, f = X.plate(np.array(rows), 0.0016, [1, 0, 0])
    p, f = X.with_modifier(p, f, "SUBSURF", levels=1)
    X.put_pair("Labium minus of vulva", "visceral", EXT, None, "#c9777a", PV, p, orient_outward(p, f))


def slab(a, b):
    """Closed plate between two point grids."""
    r, c = a.shape[:2]
    pos = np.concatenate([a.reshape(-1, 3), b.reshape(-1, 3)])
    k, f = r * c, []
    for i in range(r - 1):
        for j in range(c - 1):
            q = (i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j)
            f += [[q[0], q[1], q[2]], [q[0], q[2], q[3]], [k + q[0], k + q[2], k + q[1]], [k + q[0], k + q[3], k + q[2]]]
    rim = [*range(c), *(i * c + c - 1 for i in range(1, r)), *((r - 1) * c + j for j in range(c - 2, -1, -1)), *(i * c for i in range(r - 2, 0, -1))]
    for x, y in zip(rim, rim[1:] + rim[:1]):
        f += [[y, x, k + x], [y, k + x, k + y]]
    f = np.array(f)
    return pos, orient_outward(pos, f)


def clip(system, old, new, point, normal, objs, la=None):
    """Shortens a male vessel or nerve to the part the female body has, optionally under its female name."""
    p, f = weld(X._glb[system][old]["pos"], X._glb[system][old]["idx"])[:2]
    p, f = X.cut(p, f, point, normal)[0]
    o = objs.pop(old)
    del X._glb[system][old]
    X.put(new, system, o["parent"], la, o["color"], o["regionCollections"], p, f, source="z-anatomy", curve=True)


def vessels(objs, ov):
    cv = "cardiovascular"
    front = F(0, 0.82, 0.047)
    for s in "lr":
        clip(cv, f"Dorsal artery of penis.{s}", f"Dorsal artery of clitoris.{s}", front, (0, 0, -1), objs)
        clip(cv, f"Superficial external pudendal artery.{s}", f"Superficial external pudendal artery.{s}", F(0, 0.815, 0.05), (0, 1, 0), objs)
        clip(cv, f"External pudendal veins.{s}", f"External pudendal veins.{s}", F(0, 0.815, 0.05), (0, 1, 0), objs)
        clip("nervous", f"Genital branch of genitofemoral nerve.{s}", f"Genital branch of genitofemoral nerve.{s}", F(0, 0.815, 0.05), (0, 1, 0), objs)
    clip(cv, "Deep dorsal vein of penis", "Deep dorsal vein of clitoris", front, (0, 0, -1), objs)
    for old, new, sd in (("Left testicular artery", "Left ovarian artery", 1), ("Right testicular artery.r", "Right ovarian artery", -1),
                         ("Left testicular vein", "Left ovarian vein", 1), ("Right testicular vein", "Right ovarian vein", -1)):
        q = X.atlas(cv, old)[0]
        end = ov * [sd, 1, 1]
        y0, y1 = q[:, 1].max() - 0.002, F(0, 0.985, 0)[1]
        pts = [X.at_height(q, y, 0.003) for y in np.linspace(y0, y1, 12)]
        vein = "vein" in new
        off = np.array([0.002 * sd if vein else 0, 0, -0.002 if vein else 0])
        pts += [pts[-1] * 0.45 + (end + [0.004 * sd, 0.03, -0.006]) * 0.55 + off, end + [0.003 * sd, 0.016, -0.003] + off, end + [0, 0.006, 0] + off * 0.5]
        o = objs[old]
        X.put(new, cv, o["parent"], "Arteria ovarica" + (" sinistra" if sd > 0 else " dextra") if not vein else None, o["color"], PV + ["Abdomen"],
              *X.tube(pts, 0.0014 if vein else 0.0011, 8), curve=True,
              definition=None if vein else "Arises from the abdominal aorta below the renal artery, crosses the ureter and reaches the ovary "
              "through the suspensory ligament. It anastomoses with the uterine artery.")


def room(objs):
    """Bowel loops give way to the uterus, the tubes and the ovaries."""
    body = [g for g in X.geos["visceral"] if re.match(r"(Fundus|Body|Cervix) of uterus|Ovary|.*uterine tube", g[0])]
    p, f = merge([(g[1], g[2]) for g in body])
    tree = X.bvh(p, f)
    c = p.mean(0)
    margin, reach = 0.0025, 0.055
    for n in ("Ileum", "Mesentery", "Sigmoid colon", "Jejunum", "Urinary bladder", "Rectum"):
        g = X._glb["visceral"][n]
        q = g["pos"]
        moved = 0.0
        for _ in range(6):
            d = np.full(len(q), 1.0)
            v = np.zeros_like(q)
            for i, x in enumerate(q):
                if np.abs(x - c).max() > 0.1:
                    continue
                h = tree.find_nearest(Vector(x), 0.03)
                if h[0] is None:
                    continue
                w = np.array(h[0]) - x
                inside = (Vector(x) - h[0]).dot(h[1]) < 0
                d[i] = -h[3] if inside else h[3]
                v[i] = (w if inside else -w) / max(h[3], 1e-6)
            bad = d < margin
            if not bad.any():
                break
            # push whole neighbourhoods, not single vertices: loops move, they do not dent
            src, push = q[bad], v[bad] * (margin - d[bad])[:, None]
            if len(src) > 400:
                k = np.linspace(0, len(src) - 1, 400).astype(int)
                src, push = src[k], push[k]
            w = np.exp(-(((q[:, None] - src[None]) ** 2).sum(2)) / (2 * 0.012**2))
            strong = np.linalg.norm(push, axis=1)
            step = (w[..., None] * push[None]).sum(1) / np.maximum(w.sum(1), 1e-9)[:, None] * w.max(1)[:, None]
            step *= min(1.0, 0.02 / max(strong.max(), 1e-9))
            q = q + step
            moved = max(moved, float(np.linalg.norm(q - g["pos"], axis=1).max()))
        g["pos"] = q
        if moved:
            wp, wf, inv = weld(q, g["idx"], eps=1e-6)
            g["nrm"] = normals(wp, wf)[inv]
            log(f"room for the uterus: {n} moved by up to {moved * 1000:.0f} mm")


# ------------------------------------------------------------------------------------------------ breasts
def breasts(objs):
    group("Breast.g", "Visceral systems.g", "visceral", objs)
    skin = merge([weld(X._glb["regions"][n]["pos"], X._glb["regions"][n]["idx"])[:2] for n in X._glb["regions"]
                  if n.endswith(".l") and re.match(r"(Pectoral|Mammary|Inframammary|Presternal|Lateral region of thorax|Infraclav|Deltopec|Hypochon|Epigas)", n)])
    st = X.bvh(*skin)
    wall = merge([X.atlas("muscular", n) for n in X._glb["muscular"] if n.endswith(".l") and re.search(r"pectoralis major|Serratus anterior|External abdominal oblique|Rectus abdominis", n)]
                 + [X.atlas("skeletal", n) for n in X._glb["skeletal"] if re.search(r"rib\.l$|sternum", n)])
    wt = X.bvh(*wall)
    fat, ff = hra("3d-vh-f-mammary-gland-l.glb", "fat", 0.12)
    ft = X.bvh(fat, ff)
    nip = hra("3d-vh-f-mammary-gland-l.glb", "nipple")[0].mean(0)
    apex = F(BREAST[0], BREAST[1], 0.128, skin=True)
    sx, sy = 0.86, 0.86

    def zrange(tree, x, y, inner):
        a = X.ray(tree, (x, y, 0.4), (0, 0, -1))
        return None if a is None else a[2]

    def nest(p):
        """Same relative depth between chest wall and skin as in the donor's breast between its back and front."""
        out = np.empty_like(p)
        for i, q in enumerate(p):
            a, b = X.ray(ft, (q[0], q[1], 0.4), (0, 0, -1)), X.ray(ft, (q[0], q[1], -0.4), (0, 0, 1))
            x, y = apex[0] + (q[0] - nip[0]) * sx, apex[1] + (q[1] - nip[1]) * sy
            t = 0.5 if a is None else np.clip((q[2] - b[2]) / max(a[2] - b[2], 1e-4), 0, 1.0)
            zs, zw = zrange(st, x, y, False), zrange(wt, x, y, True)
            zs = zs if zs is not None else apex[2]
            zw = zw if zw is not None else zs - 0.012
            hi, lo = zs - 0.0028, min(zw + 0.0012, zs - 0.0035)
            out[i] = [x, y, lo + t * (hi - lo)]
        return out

    TH = ["Thorax", "Trunk"]
    f0 = "3d-vh-f-mammary-gland-l.glb"
    for name, rx, ratio, col, hid in (
        ("Lobes of mammary gland", "lobes", 0.22, "#dd9a8c", False),
        ("Lactiferous ducts", "ducts|sinuses", 0.35, "#f0ddb0", False),
        ("Suspensory ligaments of breast", "suspensory", 0.22, "#e6e0cf", False),
    ):
        p, f = hra(f0, rx, ratio)
        p = nest(p)
        f = f[np.linalg.norm(p[f] - p[np.roll(f, 1, 1)], axis=2).max(1) < 0.006]  # triangles torn at the donor's outline
        X.put_pair(name, "visceral", "Breast.g", None, col, TH, p, f, source="hra", hidden=hid)
    # fat body: only where the breast stands off the chest wall
    p = nest(fat)
    thick = np.array([(zrange(st, a, b, 0) or 0) - (zrange(wt, a, b, 0) or 0) for a, b in p[:, :2]])
    tri = thick[ff].min(1) > 0.009
    p, f = X.close(p, ff[tri])
    p, f = X.smooth(p, f, 4)
    X.put_pair("Adipose tissue of breast", "visceral", "Breast.g", "Corpus adiposum mammae", "#ecd08a", TH, p, orient_outward(p, f), source="hra", hidden=True,
               definition="Fat between and around the lobes of the mammary gland. It gives the breast its size and shape.")
    # areola and nipple on the skin
    ar = hra(f0, "VH_F_areola_L")[0]
    quad = lambda a: np.stack([np.ones(len(a)), *(d := (a[:, :2] - nip[:2]).T), d[0] ** 2, d[1] ** 2, d[0] * d[1]], 1)  # noqa: E731
    top = ar[ar[:, 2] > np.percentile(ar[:, 2], 35)]
    co, *_ = np.linalg.lstsq(quad(top), top[:, 2], rcond=None)
    for name, rx, ratio, col in (("Areola", "VH_F_areola_L|tubercles", 0.15, "#c08a74"), ("Nipple", "nipple", 0.3, "#b27464")):
        p, f = hra(f0, rx, ratio)
        rel = p[:, 2] - quad(p) @ co  # height over the donor's skin
        q = np.empty_like(p)
        for i, a in enumerate(p):
            x, y = apex[0] + (a[0] - nip[0]) * 1.1, apex[1] + (a[1] - nip[1]) * 1.1
            h = X.ray(st, (x, y, 0.4), (0, 0, -1))
            near = np.exp(-(((a[0] - nip[0]) ** 2 + (a[1] - nip[1]) ** 2) / 0.005**2))
            q[i] = [x, y, h[2] + 0.0009 + np.clip(rel[i], -0.0015, 0.008) - 0.0022 * near]
        X.put_pair(name, "regions", "Pectoral region", None, col, TH, q, f, source="hra", parent_sided=True)


# ------------------------------------------------------------------------------------------------ hair
def hair(objs):
    """Hair tied back in a knot: locks along the scalp from the hairline to the back of the head."""
    names = [n for n in X._glb["regions"] if re.match(r"(Frontal|Parietal|Occipital|Temporal|Mastoid|Posterior region of neck|Auricular region)", n)]
    skin = merge([weld(X._glb["regions"][n]["pos"], X._glb["regions"][n]["idx"])[:2] for n in names])
    st = X.bvh(*skin)
    c = F(0, 1.63, -0.012)
    knot = F(0, 1.655, -0.137)
    aim = knot + [0, 0, 0.022]
    rng = np.random.default_rng(5)

    def scalp(d, lift):
        d = d / np.linalg.norm(d)
        h = X.ray(st, c + d * 0.2, -d)
        r = np.linalg.norm(h - c) if h is not None else 0.085 * K
        return c + d * (r + lift)

    line = [F(*q) for q in ((0, 1.673, 0.084), (0.022, 1.670, 0.080), (0.043, 1.655, 0.067), (0.058, 1.635, 0.047), (0.066, 1.616, 0.024),
                            (0.072, 1.606, 0.012), (0.071, 1.612, -0.010), (0.069, 1.590, -0.030), (0.060, 1.566, -0.052), (0.040, 1.553, -0.074), (0.018, 1.549, -0.084), (0, 1.548, -0.086))]
    edge = X.spline(line, 0.002)
    parts = []
    # cap under the locks, so no scalp shows between them
    rows = []
    for e in edge[::3]:
        a, b = e - c, aim - c
        rows.append([scalp(a * (1 - t) + b * t + np.array([0.0, 0.05, 0]) * np.sin(np.pi * t) * max(0.0, a[2] / 0.1 + 0.2), 0.0045 * min(1, t * 6 + 0.2)) for t in np.linspace(0, 1, 22)])
    g = np.array(rows)
    side = [slab(g, g + (c - g) * 0.04)]
    for k in range(46):
        e = edge[int((k + 0.5) / 46 * (len(edge) - 1))] + rng.normal(size=3) * 0.0012
        a, b = e - c, aim + rng.normal(size=3) * [0.006, 0.006, 0.002] - c
        up = np.array([0.0, 0.05, 0]) * max(0.0, a[2] / 0.1 + 0.2)
        ts = np.linspace(0, 1, 9)
        pts = [scalp(a * (1 - t) + b * t + up * np.sin(np.pi * t), 0.0045 + 0.0026 * np.sin(np.pi * min(1, t * 1.15)) ** 0.5 + rng.uniform(0, 0.0012)) for t in ts]
        r = rng.uniform(0.0052, 0.0075)
        ax = np.cross(pts[4] - pts[3], pts[4] - c)
        side.append(X.tube(pts, [r * 0.35, r * 0.9, r, r, r, r, r * 0.95, r * 0.8, r * 0.5], 8, 0.42, ax, step=0.004))
    p, f = merge(side)
    parts += [(p, f), (p * [-1, 1, 1], f[:, ::-1])]
    # knot: locks wound around an ellipsoid
    parts.append(X.ellipsoid(knot, [0.024, 0.024, 0.019], 24, 14))
    for k in range(7):
        ph = k / 7 * 2 * np.pi
        pts = []
        for t in np.linspace(0, 1, 16):
            th = ph + t * 3.6
            rr = 0.0245 * np.sin(np.pi * (0.14 + 0.74 * t)) ** 0.7
            pts.append(knot + [rr * np.cos(th), rr * np.sin(th), 0.017 * np.cos(np.pi * (0.10 + 0.82 * t))])
        parts.append(X.tube(pts, [0.003] + [0.0066] * 14 + [0.002], 8, 0.6, step=0.004))
    p, f = merge(parts)
    o = objs["Hairs of head"]
    X.put("Hairs of head", "regions", o["parent"], None, o["color"], o["regionCollections"], p, f, source="own")


# ------------------------------------------------------------------------------------------------ write
def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    systems = argv[argv.index("--systems") + 1].split(",") if "--systems" in argv else SYSTEMS
    scene, objs, glb = load_male(systems)
    log("male body read")
    deform(glb)
    X._glb = glb
    X.records, X.geos, X.removed = [], {}, []
    full = systems == SYSTEMS
    old_hair = objs["Hairs of head"]
    if "visceral" in glb and "skeletal" in glb and "cardiovascular" in glb and "nervous" in glb:
        genitals(objs)
    if "regions" in glb and "muscular" in glb and "visceral" in glb:
        breasts(objs)
    objs["Hairs of head"] = old_hair
    if "regions" in glb:
        hair(objs)
    for n in [n for n in objs if DROP.search(n)]:
        del objs[n]
    alive = lambda o: not o.get("parent") or o["parent"] in objs or o["parent"] in new  # noqa: E731
    new = {r["name"] for r in X.records}
    for r in X.records:
        objs[r["name"]] = r
    for n in [n for n, o in objs.items() if o["kind"] in ("label", "line", "helper") and not alive(o)]:
        del objs[n]
    lost = [n for n, o in objs.items() if not alive(o)]
    if lost and full:
        raise SystemExit(f"parents missing for {lost[:20]}")
    # label anchors move with the body
    lab = [o for o in objs.values() if o.get("anchor")]
    if lab:
        A = np.array([o["anchor"] for o in lab], dtype=np.float64)
        skin = np.array([o["system"] == "regions" for o in lab])
        B = np.where(skin[:, None], warp(A, skin=True), warp(A))
        for o, b in zip(lab, B):
            o["anchor"] = [round(float(v), 6) for v in b]
    os.makedirs(os.path.join(OUT, "raw"), exist_ok=True)
    for s in systems:
        w = GlbWriter()
        made = {n for n, *_ in X.geos.get(s, [])}
        for n, g in glb[s].items():
            if n in made or (n not in objs) or objs[n].get("kind") != "structure":
                continue
            geo = {"pos": g["pos"].astype(np.float32), "nrm": g["nrm"].astype(np.float32), "idx": g["idx"].astype(np.uint32)}
            if g.get("tissue") is not None:
                geo["tissue"] = g["tissue"]
            w.add(n, geo, g["color"], g.get("extras"))
        for name, p, f, color, _ in X.geos.get(s, []):
            geo = {"pos": p.astype(np.float32), "nrm": normals(p, f).astype(np.float32), "idx": f.astype(np.uint32)}
            ext = None
            if s in ("muscular", "skeletal"):
                geo["tissue"] = np.zeros((len(p), 4), np.uint8)
            if s == "muscular" and (ends := shading.fibre_ends(geo["pos"], np.zeros(len(p)))) is not None:
                ext = {"fibre": [round(float(v), 6) for v in (*ends[0], *ends[1])]}
            w.add(name, geo, color, ext)
        w.write(os.path.join(OUT, "raw", f"{s}.glb"))
    scene["objects"] = list(objs.values())
    with open(os.path.join(OUT, "scene.json"), "w", encoding="utf-8") as fh:
        json.dump(scene, fh, ensure_ascii=False)
    log(f"written: {', '.join(systems)}")


if __name__ == "__main__":
    main()
