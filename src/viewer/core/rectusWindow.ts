/**
 * The window over the abs.
 *
 * In the body the rectus abdominis lies inside the rectus sheath: the flat tendons (aponeuroses) of the external
 * oblique, the internal oblique and, below the arcuate line, the transversus abdominis run in front of it. Drawn
 * as they are, those sheets hide the abs and catch every click on the belly. Like other atlases the viewer opens
 * the sheath: the parts of these three muscles that lie in front of the rectus are neither drawn nor pickable
 * while the rectus of that side is visible. Hide (or do not isolate) the rectus and the sheets are complete again.
 *
 * The window is a front view (x, y) map built once from the two rectus meshes:
 *   distance  signed distance to the outline in metres, positive inside. The gap between both muscles counts as
 *             inside, so the linea alba is free as well.
 *   depth     z halfway through the muscle. Only what lies in front of it is removed; the sheath's back wall stays.
 * The shader reads it as a texture (smooth edges), picking reads the same numbers here.
 *
 * The same distance tells where the three muscles are aponeurosis instead of muscle belly (APONEUROSIS). The source
 * paints them red throughout.
 */
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat } from 'three';
import type { BufferGeometry } from 'three';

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

/** True when a body-space point of a sheath layer lies in the window (same test as the shader). */
export function inRectusWindow(win: RectusWindow, x: number, y: number, z: number): boolean {
  const u = (x - win.origin[0]) / CELL - 0.5;
  const v = (y - win.origin[1]) / CELL - 0.5;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  if (ix < 0 || iy < 0 || ix + 1 >= win.width || iy + 1 >= win.height) return false;
  const fx = u - ix;
  const fy = v - iy;
  const i = iy * win.width + ix;
  const sample = (a: Float32Array) =>
    (a[i]! * (1 - fx) + a[i + 1]! * fx) * (1 - fy) +
    (a[i + win.width]! * (1 - fx) + a[i + win.width + 1]! * fx) * fy;
  return sample(win.distance) > WINDOW_INSET && z > sample(win.depth);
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
