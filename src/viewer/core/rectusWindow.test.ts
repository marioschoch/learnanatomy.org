import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, FrontSide, Ray, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { LoadedChunk, Structure } from '@/contract';
import type { StructureRender } from '@/state';
import { ChunkBatch } from './ChunkBatch';
import { AtlasMaterials } from './materials';
import { abdominalLayer, buildRectusWindow, inRectusWindow } from './rectusWindow';
import { resetLook } from './tissue';

function box(min: [number, number, number], max: [number, number, number]): BufferGeometry {
  const g = new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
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
  [EO_L]: box([0.004, 0.86, 0.105], [0.13, 1.25, 0.11]),
  [EO_R]: box([-0.13, 0.86, 0.105], [-0.004, 1.25, 0.11]),
});

const frontRay = (x: number, y: number) => new Ray(new Vector3(x, y, 5), new Vector3(0, 0, -1));
const DRAWN: StructureRender = { mode: 'normal', opacity: 1, pickable: true };
const HIDDEN: StructureRender = { mode: 'hidden', opacity: 0, pickable: false };

describe('window over the abs', () => {
  it('maps the outline with a signed distance and closes the gap in the midline', () => {
    const g = geometries();
    const win = buildRectusWindow([g[RA_L]!, g[RA_R]!])!;
    expect(inRectusWindow(win, 0.04, 1.05, 0.108)).toBe(true);
    expect(inRectusWindow(win, 0, 1.05, 0.108)).toBe(true); // linea alba
    expect(inRectusWindow(win, 0.04, 1.05, 0.07)).toBe(false); // back wall of the sheath
    expect(inRectusWindow(win, 0.08, 1.05, 0.108)).toBe(false); // lateral
    expect(inRectusWindow(win, 0.04, 1.22, 0.108)).toBe(false); // above
    expect(inRectusWindow(win, 5, 5, 5)).toBe(false); // off the map
    expect(buildRectusWindow([])).toBeNull();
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
