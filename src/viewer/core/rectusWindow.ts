/**
 * The window over the abs.
 *
 * In the body the rectus abdominis lies inside the rectus sheath: the flat tendons (aponeuroses) of the external
 * oblique, the internal oblique and, below the arcuate line, the transversus abdominis run in front of it. Drawn
 * as they are, those sheets hide the abs and catch every click on the belly. Like other atlases the viewer opens
 * the sheath: while loading, splitByWindow cuts these three muscles into the part in front of the rectus and the
 * rest, and the front part is only drawn while the rectus of that side is hidden (ChunkBatch).
 *
 * The window is a front view (x, y) map built once from the two rectus meshes:
 *   distance  signed distance to the outline in metres, positive inside. The gap between both muscles counts as
 *             inside, so the linea alba is free as well.
 *   depth     z halfway through the muscle. Only what lies in front of it is cut; the sheath's back wall stays.
 *
 * As a texture, the same distance tells the shader where the three muscles are aponeurosis instead of muscle belly
 * (APONEUROSIS). The source paints them red throughout.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGFormat,
} from 'three';

export const RECTUS_IDS = { left: 'rectus-abdominis-muscle-l', right: 'rectus-abdominis-muscle-r' } as const;

/** Layer code of the rectus itself, and of the other contents of the sheath (linea alba, pyramidalis). */
export const RECTUS_LAYER = 4;
export const SHEATHED_LAYER = 5;

/** Layer code of a structure: 1–3 = sheath layer (row of APONEUROSIS + 1), 4–5 = see above, 0 = other. */
export function abdominalLayer(id: string): number {
  if (id === RECTUS_IDS.left || id === RECTUS_IDS.right) return RECTUS_LAYER;
  if (/^external-abdominal-oblique-muscle-[lr]$/.test(id)) return 1;
  if (/^internal-abdominal-oblique-muscle-[lr]$/.test(id)) return 2;
  if (/^transversus-abdominis-muscle-[lr]$/.test(id)) return 3;
  if (id === 'linea-alba' || /^pyramidalis-muscle-[lr]$/.test(id)) return SHEATHED_LAYER;
  return 0;
}

/**
 * Where the muscle belly turns into aponeurosis: `width` metres lateral to the rectus, over `soft` metres. The
 * external oblique has no muscle fibres below the anterior superior iliac spine (`below`, body height in metres).
 */
export const APONEUROSIS = [
  { width: 0.012, soft: 0.022, below: 0.975 },
  { width: 0.006, soft: 0.014, below: 0 },
  { width: 0.008, soft: 0.014, below: 0 },
] as const;

/** The window ends this far inside the outline, so the cut edge of the sheath rests on the muscle. */
export const WINDOW_INSET = 0.0015;

/** Grid spacing and margin around the muscles (the margin carries the aponeurosis distances). */
const CELL = 0.002;
const MARGIN = 0.06;

export interface RectusWindow {
  readonly width: number;
  readonly height: number;
  /** Body-space x, y of the grid's lower left corner, and its size. */
  readonly origin: readonly [number, number];
  readonly size: readonly [number, number];
  readonly distance: Float32Array;
  readonly depth: Float32Array;
}

/** Squared distance to the nearest `true` cell, exact, in cells (Felzenszwalb & Huttenlocher, one axis at a time). */
function squaredDistance(inside: (i: number) => boolean, w: number, h: number): Float64Array {
  const far = 1e12;
  const d = Float64Array.from({ length: w * h }, (_, i) => (inside(i) ? 0 : far));
  const pass = (n: number, at: (k: number) => number) => {
    const f = Float64Array.from({ length: n }, (_, k) => d[at(k)]!);
    const v = new Int32Array(n);
    const z = new Float64Array(n + 1);
    let k = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    const cross = (q: number, p: number) => (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p);
    for (let q = 1; q < n; q++) {
      let s = cross(q, v[k]!);
      while (s <= z[k]!) s = cross(q, v[--k]!);
      v[++k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1]! < q) k++;
      const p = v[k]!;
      d[at(q)] = (q - p) * (q - p) + f[p]!;
    }
  };
  for (let y = 0; y < h; y++) pass(w, (k) => y * w + k);
  for (let x = 0; x < w; x++) pass(h, (k) => k * w + x);
  return d;
}

/** `passes` rounds of a 3×3 box blur (border cells stay). */
function smooth(a: Float32Array, w: number, h: number, passes: number): void {
  for (let p = 0; p < passes; p++) {
    const src = a.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let sum = 0;
        for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) sum += src[y * w + x + dy + dx]!;
        a[y * w + x] = sum / 9;
      }
    }
  }
}

/** Build the map from the rectus meshes (body space). Returns null without geometry. */
export function buildRectusWindow(meshes: readonly BufferGeometry[]): RectusWindow | null {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const g of meshes) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      x0 = Math.min(x0, p.getX(i));
      x1 = Math.max(x1, p.getX(i));
      y0 = Math.min(y0, p.getY(i));
      y1 = Math.max(y1, p.getY(i));
    }
  }
  if (!(x1 > x0) || !(y1 > y0)) return null;
  x0 -= MARGIN;
  y0 -= MARGIN;
  const w = Math.ceil((x1 + MARGIN - x0) / CELL);
  const h = Math.ceil((y1 + MARGIN - y0) / CELL);
  const n = w * h;

  // Front and back surface per cell: rasterize every triangle at the cell centres.
  const front = new Float32Array(n).fill(-Infinity);
  const back = new Float32Array(n).fill(Infinity);
  for (const g of meshes) {
    const p = g.getAttribute('position');
    const index = g.index;
    const count = index ? index.count : p.count;
    const at = (k: number) => (index ? index.getX(k) : k);
    for (let t = 0; t + 2 < count; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
      const [ax, ay] = [(p.getX(a) - x0) / CELL - 0.5, (p.getY(a) - y0) / CELL - 0.5];
      const [bx, by] = [(p.getX(b) - x0) / CELL - 0.5, (p.getY(b) - y0) / CELL - 0.5];
      const [cx, cy] = [(p.getX(c) - x0) / CELL - 0.5, (p.getY(c) - y0) / CELL - 0.5];
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = Math.ceil(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) {
        for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
          const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area;
          const v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const z = u * p.getZ(a) + v * p.getZ(b) + (1 - u - v) * p.getZ(c);
          const i = y * w + x;
          if (z > front[i]!) front[i] = z;
          if (z < back[i]!) back[i] = z;
        }
      }
    }
  }

  // Close the gap between the two muscles row by row, interpolating the depth across it.
  const inside = new Uint8Array(n);
  const depth = new Float32Array(n).fill(NaN);
  for (let y = 0; y < h; y++) {
    let last = -1;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (front[i]! === -Infinity) continue;
      inside[i] = 1;
      depth[i] = (front[i]! + back[i]!) / 2;
      if (last >= 0) {
        for (let k = last + 1; k < x; k++) {
          inside[y * w + k] = 1;
          depth[y * w + k] =
            depth[y * w + last]! + ((depth[i]! - depth[y * w + last]!) * (k - last)) / (x - last);
        }
      }
      last = x;
    }
  }

  const outer = squaredDistance((i) => inside[i] === 1, w, h);
  const inner = squaredDistance((i) => inside[i] === 0, w, h);
  const distance = new Float32Array(n);
  for (let i = 0; i < n; i++)
    distance[i] = (inside[i] ? Math.sqrt(inner[i]!) - 0.5 : 0.5 - Math.sqrt(outer[i]!)) * CELL;

  // The outline follows grid cells: smooth the steps out of it.
  smooth(distance, w, h, 4);

  // Outside the outline the depth only feeds the texture filter at the border: continue the nearest row value.
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) if (Number.isNaN(depth[y * w + x]!)) depth[y * w + x] = depth[y * w + x - 1]!;
    for (let x = w - 2; x >= 0; x--)
      if (Number.isNaN(depth[y * w + x]!)) depth[y * w + x] = depth[y * w + x + 1]!;
  }
  for (let i = w; i < n; i++) if (Number.isNaN(depth[i]!)) depth[i] = depth[i - w]!;
  for (let i = n - w - 1; i >= 0; i--) if (Number.isNaN(depth[i]!)) depth[i] = depth[i + w]!;

  return { width: w, height: h, origin: [x0, y0], size: [w * CELL, h * CELL], distance, depth };
}

/**
 * How far a body-space point lies inside the window in metres: positive = in front of the rectus and within its
 * outline, negative = outside.
 */
export function windowDepth(win: RectusWindow, x: number, y: number, z: number): number {
  const u = (x - win.origin[0]) / CELL - 0.5;
  const v = (y - win.origin[1]) / CELL - 0.5;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  if (ix < 0 || iy < 0 || ix + 1 >= win.width || iy + 1 >= win.height) return -MARGIN;
  const fx = u - ix;
  const fy = v - iy;
  const i = iy * win.width + ix;
  const sample = (a: Float32Array) =>
    (a[i]! * (1 - fx) + a[i + 1]! * fx) * (1 - fy) +
    (a[i + win.width]! * (1 - fx) + a[i + win.width + 1]! * fx) * fy;
  return Math.min(sample(win.distance) - WINDOW_INSET, z - sample(win.depth));
}

/** Rounds of halving the triangles at the border before the cut, so that it follows the curved outline. */
const REFINE = 2;

/**
 * Cut a sheath muscle along the window. `front` is the part in front of the rectus, `rest` everything else, or null
 * when the cut leaves one side empty. Works on indexed geometries with any attributes; the source stays unchanged.
 */
export function splitByWindow(
  g: BufferGeometry,
  win: RectusWindow,
): { rest: BufferGeometry; front: BufferGeometry } | null {
  const names = Object.keys(g.attributes);
  const sources = names.map((n) => g.getAttribute(n));
  const values = sources.map((a) => Array.from(a.array as ArrayLike<number>));
  const pos = values[names.indexOf('position')]!;
  const count = g.getAttribute('position').count;
  const f: number[] = [];
  const measure = (i: number) => windowDepth(win, pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
  for (let i = 0; i < count; i++) f.push(measure(i));

  const cache = new Map<string, number>();
  /** Vertex on the edge a–b at t (shared by both triangles of the edge). */
  const between = (a: number, b: number, t: number, kind: string): number => {
    if (a > b) return between(b, a, 1 - t, kind);
    const key = `${kind}${a},${b}`;
    let i = cache.get(key);
    if (i === undefined) {
      i = f.length;
      sources.forEach((src, k) => {
        const v = values[k]!;
        for (let c = 0; c < src.itemSize; c++) {
          const x = v[a * src.itemSize + c]! * (1 - t) + v[b * src.itemSize + c]! * t;
          v.push(src.array instanceof Float32Array ? x : Math.round(x));
        }
      });
      f.push(kind === 'cut' ? 0 : measure(i));
      cache.set(key, i);
    }
    return i;
  };

  let border: number[] = [];
  const sides: [rest: number[], front: number[]] = [[], []];
  const sort = (tri: readonly number[]): boolean => {
    const inside = tri.filter((i) => f[i]! > 0).length;
    if (inside !== 0 && inside !== 3) return false;
    sides[inside === 3 ? 1 : 0].push(...tri);
    return true;
  };
  const index = g.index;
  const total = index ? index.count : count;
  for (let t = 0; t + 2 < total; t += 3) {
    const tri = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
    if (!sort(tri)) border.push(...tri);
  }
  for (let round = 0; round < REFINE; round++) {
    const next: number[] = [];
    for (let t = 0; t < border.length; t += 3) {
      const [a, b, c] = [border[t]!, border[t + 1]!, border[t + 2]!];
      const ab = between(a, b, 0.5, 'mid');
      const bc = between(b, c, 0.5, 'mid');
      const ca = between(c, a, 0.5, 'mid');
      for (const tri of [
        [a, ab, ca],
        [ab, b, bc],
        [ca, bc, c],
        [ab, bc, ca],
      ])
        if (!sort(tri)) next.push(...tri);
    }
    border = next;
  }
  // One corner (a) lies on its own side: cut the triangle into a tip and a quad.
  for (let t = 0; t < border.length; t += 3) {
    const tri = [border[t]!, border[t + 1]!, border[t + 2]!];
    const inside = tri.map((i) => f[i]! > 0);
    const lone = [0, 1, 2].find((k) => inside.filter((v) => v === inside[k]).length === 1)!;
    const a = tri[lone]!;
    const b = tri[(lone + 1) % 3]!;
    const c = tri[(lone + 2) % 3]!;
    const p = between(a, b, f[a]! / (f[a]! - f[b]!), 'cut');
    const q = between(a, c, f[a]! / (f[a]! - f[c]!), 'cut');
    sides[inside[lone] ? 1 : 0].push(a, p, q);
    sides[inside[lone] ? 0 : 1].push(p, b, c, p, c, q);
  }
  if (sides[0].length === 0 || sides[1].length === 0) return null;

  /** Compact copy with only the vertices these triangles use. */
  const build = (tris: readonly number[]): BufferGeometry => {
    const slot = new Map<number, number>();
    const idx = new Uint32Array(tris.length);
    tris.forEach((v, k) => {
      let s = slot.get(v);
      if (s === undefined) slot.set(v, (s = slot.size));
      idx[k] = s;
    });
    const out = new BufferGeometry();
    sources.forEach((src, k) => {
      const Ctor = src.array.constructor as new (n: number) => Float32Array;
      const arr = new Ctor(slot.size * src.itemSize);
      for (const [v, s] of slot)
        for (let c = 0; c < src.itemSize; c++) arr[s * src.itemSize + c] = values[k]![v * src.itemSize + c]!;
      out.setAttribute(names[k]!, new BufferAttribute(arr, src.itemSize, src.normalized));
    });
    out.setIndex(new BufferAttribute(slot.size > 65535 ? idx : Uint16Array.from(idx), 1));
    out.userData = { ...g.userData };
    return out;
  };
  return { rest: build(sides[0]), front: build(sides[1]) };
}

/** The map as a texture: R = distance in centimetres (more precision in half floats), G = depth in metres. */
export function rectusWindowTexture(win: RectusWindow): DataTexture {
  const data = new Uint16Array(win.width * win.height * 2);
  for (let i = 0; i < win.distance.length; i++) {
    data[i * 2] = DataUtils.toHalfFloat(win.distance[i]! * 100);
    data[i * 2 + 1] = DataUtils.toHalfFloat(win.depth[i]!);
  }
  const tex = new DataTexture(data, win.width, win.height, RGFormat, HalfFloatType);
  tex.name = 'atlas-rectus-window';
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
