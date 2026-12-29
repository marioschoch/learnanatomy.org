import type { AtlasDataSource, BodyId, Manifest } from '@/contract';
import { createMockDataSource } from '@/mocks';
import { resetAtlasStore, scalePose, useAtlasStore } from './index';

const s = () => useAtlasStore.getState();

/** Mock data where the female has no liver, hides the skull by default and is 0.9 times as tall. */
function femaleSource(wait?: Promise<void>): AtlasDataSource {
  const ds = createMockDataSource();
  return {
    ...ds,
    async loadManifest() {
      await wait;
      const m = await ds.loadManifest();
      const max = [...m.bodyBounds.max] as Manifest['bodyBounds']['max'];
      max[1] = m.bodyBounds.min[1] + (max[1] - m.bodyBounds.min[1]) * 0.9;
      return { ...m, appDataVersion: 'female', bodyBounds: { min: m.bodyBounds.min, max } };
    },
    async loadSearchIndex(m) {
      const index = await ds.loadSearchIndex(m);
      return { ...index, entries: index.entries.filter((e) => e.id !== 'liver') };
    },
  };
}

const start = (female: () => AtlasDataSource) =>
  s().init(createMockDataSource(), {
    body: 'male',
    sourceFor: (b: BodyId) => (b === 'female' ? female() : createMockDataSource()),
  });

describe('setBody', () => {
  beforeEach(() => resetAtlasStore());

  it('replaces the data and keeps what exists in both bodies', async () => {
    await start(() => femaleSource());
    s().setLayerVisible('muscular', true);
    s().setLayerOpacity('muscular', 0.4);
    s().select('femur-l');
    s().togglePinned('liver');
    s().togglePinned('femur-l');
    s().setNodeHidden('liver', true);
    s().setXray(true);

    expect(await s().setBody('female')).toBe(true);
    expect(s().body).toBe('female');
    expect(s().bodyLoading).toBeNull();
    expect(s().dataStatus).toBe('loaded');
    expect(s().manifest?.appDataVersion).toBe('female');
    expect(s().selectedId).toBe('femur-l');
    expect(s().pinnedIds).toEqual(['femur-l']);
    expect(s().hiddenIds.liver).toBeUndefined();
    expect(s().layers.muscular).toEqual({ visible: true, opacity: 0.4 });
    expect(s().xray).toBe(true);
    expect(s().structures['femur-l']).toBeDefined();
    expect(s().systemLoad.muscular?.meta).toBe('loaded');
  });

  it('drops a selection that the other body does not have', async () => {
    await start(() => femaleSource());
    s().select('liver');
    s().setIsolate('isolate', ['liver']);
    await s().setBody('female');
    expect(s().selectedId).toBeNull();
    expect(s().isolate.mode).toBe('none');
  });

  it('keeps the old body on screen while loading and when loading fails', async () => {
    let fail!: (e: Error) => void;
    await start(() => femaleSource(new Promise((_, reject) => (fail = reject))));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const done = s().setBody('female');
    expect(s().bodyLoading).toBe('female');
    expect(s().body).toBe('male');
    expect(s().manifest).not.toBeNull();
    fail(new Error('HTTP 404'));
    expect(await done).toBe(false);
    expect(s().body).toBe('male');
    expect(s().bodyLoading).toBeNull();
    expect(s().dataStatus).toBe('loaded');
    log.mockRestore();
  });

  it('the last choice wins when switching back while loading', async () => {
    let go!: () => void;
    await start(() => femaleSource(new Promise((resolve) => (go = resolve))));
    const first = s().setBody('female');
    const second = s().setBody('male');
    go();
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(s().body).toBe('male');
    expect(s().bodyLoading).toBeNull();
  });

  it('ignores metadata of the old body that arrives after the switch', async () => {
    const male = createMockDataSource();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await s().init(
      {
        ...male,
        loadStructures: async (sys) => {
          if (sys.id === 'muscular') await gate;
          const file = await male.loadStructures(sys);
          return sys.id === 'muscular'
            ? { ...file, structures: file.structures.map((x) => ({ ...x, color: '#000001' })) }
            : file;
        },
      },
      { body: 'male', sourceFor: () => femaleSource() },
    );
    const late = s().ensureSystemMeta('muscular');
    await s().setBody('female');
    release();
    await late;
    await s().ensureSystemMeta('muscular');
    expect(Object.values(s().structures).some((x) => x.color === '#000001')).toBe(false);
    expect(s().systemLoad.muscular?.meta).toBe('loaded');
  });

  it('scalePose keeps the view of a smaller body', () => {
    expect(scalePose({ position: [0, 1, 4], target: [0, 1, 0] }, 0.5)).toEqual({
      position: [0, 0.5, 2],
      target: [0, 0.5, 0],
    });
  });
});
