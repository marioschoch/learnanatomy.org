/**
 * The R3F canvas and everything inside it. Loaded lazily by ../Viewer.tsx (keeps R3F/drei/three-mesh-bvh out of
 * the main bundle).
 *
 * Rendering is on demand (frameloop="demand"): store changes, camera motion and animations call invalidate().
 * The canvas is transparent over a CSS backdrop; renderer.localClippingEnabled is on for the section planes.
 */
import { Component, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { NeutralToneMapping } from 'three';
import type { BodyId } from '@/contract';
import { useAtlasStore } from '@/state';
import { AtlasScene } from '../core/AtlasScene';
import { fragile, touchDevice, watchPage } from '../core/deviceGuard';
import { ViewerBus } from '../core/ViewerBus';
import { CameraRig, DEFAULT_FOV } from './CameraRig';
import { Labels } from './Labels';
import { Lighting } from './Lighting';
import { OrientationGizmo } from './OrientationGizmo';
import { LoadingProgress, StatsOverlay } from './Overlays';
import { AdaptiveResolution, ContextLossGuard, StatsProbe } from './Performance';
import { Picking } from './Picking';
import { SceneSync } from './SceneSync';
import { ViewInsets } from './ViewInsets';
import { useViewerStrings } from './strings';

// Module constants: R3F re-applies Canvas config whose identity changes.
const GL = {
  antialias: true,
  alpha: true,
  stencil: false,
  powerPreference: 'high-performance',
  toneMapping: NeutralToneMapping,
  localClippingEnabled: true,
} as const;
/** Starting pixel ratio limit; AdaptiveResolution raises it to 2 when the device has headroom. */
const dprLimit = (): [number, number] => [1, fragile() ? 1 : touchDevice() ? 1.5 : 2];
const CAMERA = { fov: DEFAULT_FOV, near: 0.01, far: 100, position: [0, 1, 4] as [number, number, number] };

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { error: boolean }
> {
  override state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  override componentDidCatch(error: unknown) {
    console.error('[viewer] 3D view failed:', error);
  }
  override render() {
    return this.state.error ? this.props.fallback : this.props.children;
  }
}

function WebGlError() {
  const s = useViewerStrings();
  return (
    <div className="flex h-full items-center justify-center p-6 text-center text-sm text-neutral-200">
      {s.webglError}
    </div>
  );
}

/**
 * The scene outlives StrictMode's simulated unmount/remount: dispose is deferred one tick and cancelled when the
 * component mounts again with the same scene.
 */
function useDeferredDispose(scene: AtlasScene) {
  useEffect(() => {
    const t = scene as AtlasScene & { __disposeTimer?: number };
    if (t.__disposeTimer !== undefined) {
      window.clearTimeout(t.__disposeTimer);
      t.__disposeTimer = undefined;
    }
    return () => {
      t.__disposeTimer = window.setTimeout(() => scene.dispose(), 0);
    };
  }, [scene]);
}

/**
 * One AtlasScene per body. Switching the body makes a new one and disposes the old one with all its geometry before
 * the new geometry has been fetched, so there is never more than one body in memory. The canvas, its WebGL context
 * and the camera stay.
 */
function useBodyScene(): { body: BodyId; scene: AtlasScene } {
  const body = useAtlasStore((s) => s.body);
  const [held, setHeld] = useState(() => ({ body, scene: new AtlasScene() }));
  if (held.body !== body) setHeld({ body, scene: new AtlasScene() });
  useDeferredDispose(held.scene);
  return held;
}

const showStats = () =>
  import.meta.env.DEV ||
  (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('stats'));

export default function ViewerCanvas() {
  const { body, scene } = useBodyScene();
  const [bus] = useState(() => new ViewerBus());
  const [stats] = useState(showStats);
  const [dpr] = useState(dprLimit);
  useEffect(watchPage, []);

  return (
    <>
      <CanvasErrorBoundary fallback={<WebGlError />}>
        <Canvas
          frameloop="demand"
          dpr={dpr}
          gl={GL}
          camera={CAMERA}
          onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
          data-testid="viewer-canvas"
        >
          <ViewInsets />
          <Lighting />
          <SceneSync key={`sync-${body}`} scene={scene} body={body} />
          <CameraRig scene={scene} bus={bus} />
          <Picking scene={scene} bus={bus} />
          <Labels key={`labels-${body}`} scene={scene} />
          <StatsProbe scene={scene} bus={bus} />
          <AdaptiveResolution />
          <ContextLossGuard />
        </Canvas>
      </CanvasErrorBoundary>
      <OrientationGizmo bus={bus} />
      <LoadingProgress />
      {stats && <StatsOverlay bus={bus} />}
    </>
  );
}
