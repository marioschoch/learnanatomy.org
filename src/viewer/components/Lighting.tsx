/**
 * Soft studio lighting: a procedural room environment (no network, PMREM once) for gentle specular shape,
 * a hemisphere fill, and key, fill and rim lights that follow the camera (key upper left, fill lower right, rim behind), so
 * structures are lit the same from every side the student orbits to.
 */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PMREMGenerator, Vector3 } from 'three';
import type { DirectionalLight } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { look } from '../core/tissue';

const _right = new Vector3();
const _up = new Vector3();
const _fwd = new Vector3();

export function Lighting() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const key = useRef<DirectionalLight>(null);
  const fill = useRef<DirectionalLight>(null);
  const rim = useRef<DirectionalLight>(null);

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.3;
    return () => {
      if (scene.environment === env) scene.environment = null;
      env.dispose();
    };
  }, [gl, scene]);

  useFrame(({ camera }) => {
    const l = key.current;
    if (!l) return;
    camera.matrixWorld.extractBasis(_right, _up, _fwd);
    // _fwd is the camera's +Z (pointing backwards); the light sits behind-left-above the viewer.
    // Key light from the upper left of the view: enough angle to model bone surfaces, never from behind.
    l.position
      .copy(camera.position)
      .addScaledVector(_right, -2.4)
      .addScaledVector(_up, 2.2)
      .addScaledVector(_fwd, 0.2);
    l.target.position.copy(camera.position).addScaledVector(_fwd, -3);
    l.target.updateMatrixWorld();
    const f = fill.current;
    if (f) {
      f.position.copy(camera.position).addScaledVector(_right, 1.5).addScaledVector(_up, -0.4);
      f.target.position.copy(l.target.position);
      f.target.updateMatrixWorld();
    }
    // Rim light from behind the model, upper right: a thin bright edge that lifts the figure off the backdrop.
    const r = rim.current;
    if (r) {
      r.position.copy(l.target.position).addScaledVector(_right, 2).addScaledVector(_up, 1.6);
      r.position.addScaledVector(_fwd, -2.2);
      r.target.position.copy(l.target.position);
      r.target.updateMatrixWorld();
    }
  }, -0.9);

  return (
    <>
      <hemisphereLight args={['#f4f6ff', '#3d3631', 0.55]} />
      <directionalLight ref={key} intensity={3.1} color="#fff8ee" />
      <directionalLight ref={fill} intensity={0.55} color="#e8eeff" />
      {!look().lite && <directionalLight ref={rim} intensity={1.4} color="#f3f6ff" />}
    </>
  );
}
