/**
 * Chooses the data source at startup and exposes test hooks.
 *
 *  ?data=mock              → mock data (also VITE_DATA_SOURCE=mock)
 *  dev + no manifest.json  → mock data with a console warning (before the pipeline has run)
 *  ?testHooks=1 or dev     → window.__atlas = { store } for Playwright / the QA agent
 */
import type { AtlasDataSource, BodyId, GlbDecoder } from '@/contract';
import { bodyBaseUrl, MODELS_BASE_URL } from '@/config';
import { createMockDataSource } from '@/mocks';
import { createHttpDataSource } from './httpDataSource';
import { useAtlasStore } from './store';

declare global {
  interface Window {
    __atlas?: { store: typeof useAtlasStore; dataSource: AtlasDataSource };
  }
}

export interface BootstrapOptions {
  /** The body to start with (src/ui/lib/body.ts reads it from the URL or the saved choice). */
  body?: BodyId;
}

export async function chooseDataSource(
  decodeGlb: GlbDecoder,
  body: BodyId = 'male',
): Promise<{ dataSource: AtlasDataSource; sourceFor: (body: BodyId) => AtlasDataSource }> {
  const params = new URLSearchParams(window.location.search);
  const mock = (latencyMs = 0) => {
    const sourceFor = () => createMockDataSource({ latencyMs });
    return { dataSource: sourceFor(), sourceFor };
  };
  if (params.get('data') === 'mock' || import.meta.env.VITE_DATA_SOURCE === 'mock')
    return mock(Number(params.get('mockLatency') ?? 0));
  if (import.meta.env.DEV) {
    try {
      const res = await fetch(`${MODELS_BASE_URL}manifest.json`, { method: 'HEAD' });
      const isJson = res.headers.get('content-type')?.includes('json');
      if (!res.ok || !isJson) {
        console.warn(
          '[atlas] public/models/manifest.json not found — using mock data. Run `npm run assets:build`.',
        );
        return mock();
      }
    } catch {
      return mock();
    }
  }
  const sourceFor = (b: BodyId) => createHttpDataSource({ baseUrl: bodyBaseUrl(b), decodeGlb });
  return { dataSource: sourceFor(body), sourceFor };
}

export async function bootstrap(
  decodeGlb: GlbDecoder,
  { body = 'male' }: BootstrapOptions = {},
): Promise<void> {
  const { dataSource, sourceFor } = await chooseDataSource(decodeGlb, body);
  const params = new URLSearchParams(window.location.search);
  if (import.meta.env.DEV || params.has('testHooks')) {
    window.__atlas = { store: useAtlasStore, dataSource };
  }
  const { init } = useAtlasStore.getState();
  await init(dataSource, { body, sourceFor });
  // Never leave the page empty because of a remembered choice.
  if (body !== 'male' && useAtlasStore.getState().dataStatus === 'error')
    await init(sourceFor('male'), { body: 'male', sourceFor });
}
