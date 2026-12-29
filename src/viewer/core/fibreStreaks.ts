/**
 * Muscle fibres for phones: the streaks of the fibre shader (materials.ts FIBRE_FIELD, bundle scale), computed once
 * per vertex while loading and stored in `tissue` A. The shader then only reads an interpolated value, instead of
 * averaging the 3D noise texture in every pixel, which is too much work for phone GPUs.
 */
import type { BufferGeometry } from 'three';
import { CELLS, NOISE_SIZE } from './detailNoise';
import { FIBRES } from './tissue';

/** Range of streak values that A covers (0.5 = none). */
export const STREAK_RANGE = 1;

/** Trilinear lookup of the noise texture's R channel (repeating), 0..1. */
function noiseAt(data: Uint8Array, x: number, y: number, z: number): number {
  const n = NOISE_SIZE;
  const u = x * n - 0.5;
  const v = y * n - 0.5;
  const w = z * n - 0.5;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const iw = Math.floor(w);
  const fu = u - iu;
  const fv = v - iv;
  const fw = w - iw;
  const m = n - 1; // power of two
  const x0 = iu & m;
  const x1 = (iu + 1) & m;
  const y0 = (iv & m) * n;
  const y1 = ((iv + 1) & m) * n;
  const z0 = (iw & m) * n * n;
  const z1 = ((iw + 1) & m) * n * n;
  const at = (i: number) => data[i * 4]!;
  const a = (at(z0 + y0 + x0) * (1 - fu) + at(z0 + y0 + x1) * fu) * (1 - fv);
  const b = (at(z0 + y1 + x0) * (1 - fu) + at(z0 + y1 + x1) * fu) * fv;
  const c = (at(z1 + y0 + x0) * (1 - fu) + at(z1 + y0 + x1) * fu) * (1 - fv);
  const d = (at(z1 + y1 + x0) * (1 - fu) + at(z1 + y1 + x1) * fu) * fv;
  return ((a + b) * (1 - fw) + (c + d) * fw) / 255;
}

/** Write the streaks of one structure into `tissue` A. `ends`: fibre ends (a, b), or none for no streaks. */
export function bakeStreaks(g: BufferGeometry, ends: readonly number[] | undefined, noise: Uint8Array): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const tissue = g.getAttribute('tissue');
  const out = tissue.array as Uint8Array;
  if (ends?.length !== 6) {
    for (let i = 0; i < pos.count; i++) out[i * 4 + 3] = 128;
    return;
  }
  const [ax, ay, az, bx, by, bz] = ends as [number, number, number, number, number, number];
  const h = Math.max(0.5 * Math.hypot(bx - ax, by - ay, bz - az), 1e-6);
  const ux = (bx - ax) / (2 * h);
  const uy = (by - ay) / (2 * h);
  const uz = (bz - az) / (2 * h);
  const scale = FIBRES.bundle / FIBRES.period;
  const step = FIBRES.step / CELLS / scale;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    // Tangent of the circular arc through a, b and the point (see FIBRE_VERTEX), laid onto the surface.
    const rx = px - (ax + bx) / 2;
    const ry = py - (ay + by) / 2;
    const rz = pz - (az + bz) / 2;
    const x = rx * ux + ry * uy + rz * uz;
    const qx = rx - x * ux;
    const qy = ry - x * uy;
    const qz = rz - x * uz;
    const rho = Math.max(Math.hypot(qx, qy, qz), 1e-5);
    const k = rho - (x * x + rho * rho - h * h) / (2 * rho);
    let tx = ux * k - (qx * x) / rho;
    let ty = uy * k - (qy * x) / rho;
    let tz = uz * k - (qz * x) / rho;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const nx = nor.getX(i);
    const ny = nor.getY(i);
    const nz = nor.getZ(i);
    const dot = (tx * nx + ty * ny + tz * nz) / tl;
    tx = tx / tl - nx * dot;
    ty = ty / tl - ny * dot;
    tz = tz / tl - nz * dot;
    const flat = Math.hypot(tx, ty, tz);
    if (flat < 0.05) {
      out[i * 4 + 3] = 128;
      continue;
    }
    const s = step / flat;
    let sum = 0;
    for (let j = 0; j < FIBRES.samples; j++) {
      const t = (j - (FIBRES.samples - 1) / 2) * s;
      const wx = (px + tx * t) * scale;
      const wy = (py + ty * t) * scale;
      const wz = (pz + tz * t) * scale;
      // The same turned noise axes as the shader's fibreTurn (columns).
      sum += noiseAt(
        noise,
        0.36 * wx - 0.8 * wy + 0.48 * wz + 0.13,
        0.48 * wx + 0.6 * wy + 0.64 * wz + 0.57,
        -0.8 * wx + 0.6 * wz + 0.29,
      );
    }
    const streak = (sum / FIBRES.samples - 0.5) * FIBRES.gain;
    out[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, 0.5 + streak / (2 * STREAK_RANGE))) * 255);
  }
}
