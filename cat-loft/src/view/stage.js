// Renderer and light setup shared by the game and the development harness pages, so a model that looks
// right in the cat lab looks the same in the loft.
import * as THREE from 'three';

/**
 * @param {{ canvas?: HTMLCanvasElement, antialias?: boolean, shadows?: boolean, preserveDrawingBuffer?: boolean }} [opts]
 */
export function createRenderer(opts = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas: opts.canvas,
    antialias: opts.antialias ?? true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = opts.shadows ?? true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft by default in this three.js version (PCFSoftShadowMap is deprecated)
  return renderer;
}

/**
 * A warm key light with soft shadows plus sky/ground fill. Returns the lights so callers can retune them.
 * @param {THREE.Scene} scene
 * @param {{ shadowArea?: number, shadowMapSize?: number }} [opts]
 */
export function addStudioLights(scene, opts = {}) {
  const hemi = new THREE.HemisphereLight('#fff6e8', '#b79a86', 1.15);
  scene.add(hemi);

  const key = new THREE.DirectionalLight('#fff0d8', 2.4);
  key.position.set(2.2, 4.5, 3.0);
  key.castShadow = true;
  const area = opts.shadowArea ?? 3;
  key.shadow.camera.left = -area;
  key.shadow.camera.right = area;
  key.shadow.camera.top = area;
  key.shadow.camera.bottom = -area;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 14;
  key.shadow.mapSize.set(opts.shadowMapSize ?? 2048, opts.shadowMapSize ?? 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  scene.add(key);
  scene.add(key.target);

  const rim = new THREE.DirectionalLight('#cfe0ff', 0.55);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(rim);

  return { hemi, key, rim };
}
