import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, FrontSide, PlaneGeometry, Ray, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { LoadedChunk, Structure } from '@/contract';
import type { StructureRender } from '@/state';
import { ChunkBatch } from './ChunkBatch';
import { AtlasMaterials } from './materials';
import { bakeStreaks } from './fibreStreaks';
import { createDetailNoise } from './detailNoise';
import { abdominalLayer, buildRectusWindow, splitByWindow, windowDepth } from './rectusWindow';
import { resetLook } from './tissue';

function box(min: [number, number, number], max: [number, number, number], cells = 1): BufferGeometry {
  const g = new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2], cells, cells * 3, 1);
  g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  g.deleteAttribute('uv');
  g.setAttribute(
    'tissue',
    new BufferAttribute(new Uint8Array(g.getAttribute('position').count * 4), 4, true),
  );
  return g;
}

// A belly in miniature: both recti, the external oblique as one sheet per side in front of them.
const RA_L = 'rectus-abdominis-muscle-l';
const RA_R = 'rectus-abdominis-muscle-r';
const EO_L = 'external-abdominal-oblique-muscle-l';
const EO_R = 'external-abdominal-oblique-muscle-r';
const geometries = (): Record<string, BufferGeometry> => ({
  [RA_L]: box([0.01, 0.9, 0.08], [0.07, 1.2, 0.1]),
  [RA_R]: box([-0.07, 0.9, 0.08], [-0.01, 1.2, 0.1]),
  [EO_L]: box([0.004, 0.86, 0.105], [0.13, 1.25, 0.11], 12),
  [EO_R]: box([-0.13, 0.86, 0.105], [-0.004, 1.25, 0.11], 12),
});

const frontRay = (x: number, y: number) => new Ray(new Vector3(x, y, 5), new Vector3(0, 0, -1));
const DRAWN: StructureRender = { mode: 'normal', opacity: 1, pickable: true };
const HIDDEN: StructureRender = { mode: 'hidden', opacity: 0, pickable: false };

describe('window over the abs', () => {
  it('maps the outline with a signed distance and closes the gap in the midline', () => {
    const g = geometries();
    const win = buildRectusWindow([g[RA_L]!, g[RA_R]!])!;
    expect(windowDepth(win, 0.04, 1.05, 0.108)).toBeGreaterThan(0);
    expect(windowDepth(win, 0, 1.05, 0.108)).toBeGreaterThan(0); // linea alba
    expect(windowDepth(win, 0.04, 1.05, 0.07)).toBeLessThanOrEqual(0); // back wall of the sheath
    expect(windowDepth(win, 0.08, 1.05, 0.108)).toBeLessThanOrEqual(0); // lateral
    expect(windowDepth(win, 0.04, 1.22, 0.108)).toBeLessThanOrEqual(0); // above
    expect(windowDepth(win, 5, 5, 5)).toBeLessThanOrEqual(0); // off the map
    expect(buildRectusWindow([])).toBeNull();
  });

  it('cuts a sheet along the outline without losing or adding surface', () => {
    const g = geometries();
    const win = buildRectusWindow([g[RA_L]!, g[RA_R]!])!;
    const area = (b: BufferGeometry) => {
      const p = b.getAttribute('position');
      const v = (i: number) => new Vector3().fromBufferAttribute(p, b.index!.getX(i));
      let sum = 0;
      for (let i = 0; i < b.index!.count; i += 3)
        sum +=
          v(i + 1)
            .sub(v(i))
            .cross(v(i + 2).sub(v(i)))
            .length() / 2;
      return sum;
    };
    const sheet = g[EO_L]!;
    sheet.userData.fibre = [0, 1, 0, 0.1, 1, 0];
    const parts = splitByWindow(sheet, win)!;
    expect(area(parts.rest) + area(parts.front)).toBeCloseTo(area(sheet), 6);
    expect(area(parts.front)).toBeGreaterThan(0.02);
    for (const [part, sign] of [
      [parts.rest, -1],
      [parts.front, 1],
    ] as const) {
      expect(part.userData.fibre).toEqual(sheet.userData.fibre);
      expect(part.getAttribute('tissue').array).toBeInstanceOf(Uint8Array);
      expect(part.getAttribute('tissue').normalized).toBe(true);
      const p = part.getAttribute('position');
      for (let i = 0; i < p.count; i++)
        expect(windowDepth(win, p.getX(i), p.getY(i), p.getZ(i)) * sign).toBeGreaterThan(-0.004);
    }
    // Nothing in front of the rectus: nothing to cut.
    expect(splitByWindow(box([0.2, 1, 0], [0.3, 1.1, 0.01]), win)).toBeNull();
  });

  it('bakes streaks that run along the fibres', () => {
    const noise = createDetailNoise();
    const g = new PlaneGeometry(0.1, 0.1, 50, 50);
    const count = g.getAttribute('position').count;
    g.setAttribute('tissue', new BufferAttribute(new Uint8Array(count * 4), 4, true));
    bakeStreaks(g, [0, -5, 0, 0, 5, 0], noise.image.data as Uint8Array); // fibres along y
    const a = g.getAttribute('tissue').array;
    const at = (row: number, col: number) => a[(row * 51 + col) * 4 + 3]!;
    let along = 0;
    let across = 0;
    for (let r = 0; r < 50; r++)
      for (let c = 0; c < 50; c++) {
        along += Math.abs(at(r + 1, c) - at(r, c));
        across += Math.abs(at(r, c + 1) - at(r, c));
      }
    expect(across).toBeGreaterThan(along * 2);
    bakeStreaks(g, undefined, noise.image.data as Uint8Array);
    expect(at(10, 10)).toBe(128); // no direction, no streaks
  });

  it('knows the layers by id', () => {
    expect(
      [EO_L, 'internal-abdominal-oblique-muscle-r', 'transversus-abdominis-muscle-l'].map(abdominalLayer),
    ).toEqual([1, 2, 3]);
    expect(abdominalLayer(RA_L)).toBe(4);
    expect(abdominalLayer('linea-alba')).toBe(5);
    expect(abdominalLayer('biceps-brachii-l')).toBe(0);
  });

  describe('picking', () => {
    let batch: ChunkBatch;
    const pick = (x: number, y: number) => batch.raycast(frontRay(x, y), 0, 100, FrontSide)?.id;

    beforeEach(() => {
      window.history.replaceState(null, '', '/?look=3');
      resetLook();
      const nodes = Object.entries(geometries()).map(([nodeName, geometry]) => ({ nodeName, geometry }));
      const structures = Object.fromEntries(
        nodes.map((n) => [
          n.nodeName,
          {
            id: n.nodeName,
            system: 'muscular',
            color: '#e76e57',
            names: { en: n.nodeName },
            centroid: [0, 1, 0],
          },
        ]),
      ) as unknown as Record<string, Structure>;
      batch = new ChunkBatch({
        chunk: { file: 'muscular.glb', nodes } as unknown as LoadedChunk,
        system: 'muscular',
        layerOrder: 7,
        structures,
        systemColor: '#e76e57',
        explodeVectors: new Map(),
        explodeCenter: [0, 1, 0],
        materials: new AtlasMaterials(),
      });
    });
    afterEach(() => {
      batch.dispose();
      window.history.replaceState(null, '', '/');
      resetLook();
    });

    it('gives the rectus abdominis on the belly and the oblique on the flank', () => {
      batch.applyRender(() => DRAWN);
      expect(pick(0.04, 1.05)).toBe(RA_L);
      expect(pick(-0.04, 1.05)).toBe(RA_R);
      expect(pick(0.1, 1.05)).toBe(EO_L);
      expect(pick(-0.1, 1.05)).toBe(EO_R);
    });

    it('closes the sheath on the side whose rectus is hidden', () => {
      batch.applyRender((id) => (id === RA_L ? HIDDEN : DRAWN));
      expect(pick(0.04, 1.05)).toBe(EO_L);
      expect(pick(-0.04, 1.05)).toBe(RA_R);
    });

    it('puts the label of the oblique on a part that is still there', () => {
      batch.applyRender(() => DRAWN);
      const p = batch.closestSurfacePoint(batch.instanceOf.get(EO_L)!, [0.05, 1.05, 0.12]);
      expect(p[0]).toBeGreaterThan(0.065);
    });
  });
});
