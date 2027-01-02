// The loft itself: shell, furniture, light and the bird. Draws what the layout data says and nothing else:
// every mesh is built from the same numbers the simulation collides with (src/sim/world/layout.js).
//
//   const view = createRoomView({ layout, mode: 'day', quality: 'high', debug: false });
//   scene.add(view.group);
//   each frame: view.update(dt, { time, camera, wallFade, bird, sunPatch }); scene.background.copy(view.background);
//
//   view.group        everything, lights included
//   view.background   THREE.Color for scene.background (changes with the mode)
//   view.lights       { key, fill, lamp, wash }: key = shadow-casting DirectionalLight, fill = HemisphereLight,
//                     lamp = SpotLight under the floor lamp's shade (evening only), wash = shadowless
//                     DirectionalLight that lifts the two walls the camera sees
//   view.walls        { back, left, front, right } wall meshes (faded through update's wallFade)
//   view.mode         the mode last asked for
//   view.setMode(mode, { immediate })   'day' | 'evening', crossfades over MODE_SECONDS
//   view.setQuality(q)                  'high' | 'medium' | 'low'
//   view.dispose()
//
// Draw calls: floor, rug + base, furniture, furniture detail, 4 walls, backdrop, lamp shade, sun patch,
// shafts, bird (2), blob shadows (low only), debug lines: 11 - 18 per frame including the shadow pass.
// Nothing in update() allocates.
import * as THREE from 'three';
import { PALETTE } from './palette.js';
import { GeoBuilder, col, paintMaterial } from './room/kit.js';
import { buildFurniture } from './room/furniture.js';
import { BACKDROP, WALL_T, buildBird, buildWalls, makeBackdropTexture, makeFloorTexture } from './room/shell.js';

const WALLS = ['back', 'left', 'front', 'right'];
const MODE_SECONDS = 1.2;
const SHADOW_SIZE = { high: 2048, medium: 1024, low: 0 };

// Light levels per mode. Day sums to about pi on an upward-facing surface, so palette colours read true.
const LIGHT = {
  day: { key: 1.75, fill: 1.5, wash: 0.75, lamp: 0, shade: 0.0 },
  evening: { key: 1.35, fill: 1.9, wash: 0.85, lamp: 17, shade: 1.25 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

const UNLIT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const BACKDROP_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uEve;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float u = clamp( vUv.x, 0.004, 0.996 ) * 0.5;
  vec3 day = texture2D( map, vec2( u, vUv.y ) ).rgb;
  vec3 eve = texture2D( map, vec2( u + 0.5, vUv.y ) ).rgb;
  gl_FragColor = vec4( mix( day, eve, uEve ), uOpacity );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Light through a four-pane window, sheared the way the cheat sun leans.
const PATCH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;
float pane( vec2 p, vec2 c, vec2 h ) {
  vec2 d = smoothstep( h, h - vec2( 0.2, 0.22 ), abs( p - c ) );
  return d.x * d.y;
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.x += p.y * 0.22;
  float m = pane( p, vec2( -0.38, 0.44 ), vec2( 0.36, 0.42 ) ) + pane( p, vec2( 0.38, 0.44 ), vec2( 0.36, 0.42 ) )
          + pane( p, vec2( -0.38, -0.46 ), vec2( 0.36, 0.46 ) ) + pane( p, vec2( 0.38, -0.46 ), vec2( 0.36, 0.46 ) );
  gl_FragColor = vec4( uColor * ( m * uStrength ), 1.0 );
  #include <colorspace_fragment>
}`;

// Soft blob under each floor-standing piece: the contact shadow when there is no shadow map (quality 'low').
const BLOB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;
varying vec2 vInner;
void main() {
  // full strength under the footprint, fading out across the margin around it
  vec2 q = clamp( ( abs( vUv * 2.0 - 1.0 ) - vInner ) / ( 1.0 - vInner ), 0.0, 1.0 );
  float a = ( 1.0 - q.x ) * ( 1.0 - q.y );
  gl_FragColor = vec4( uColor, a * a * uStrength );
  #include <colorspace_fragment>
}`;

const BLOB_VERT = /* glsl */ `
attribute vec2 inner;
varying vec2 vUv;
varying vec2 vInner;
void main() {
  vUv = uv;
  vInner = inner;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;
void main() {
  float across = smoothstep( 0.0, 0.3, vUv.x ) * smoothstep( 1.0, 0.7, vUv.x );
  float along = smoothstep( 0.0, 0.25, vUv.y ) * smoothstep( 1.0, 0.55, vUv.y );
  gl_FragColor = vec4( uColor * ( across * along * uStrength ), 1.0 );
  #include <colorspace_fragment>
}`;

/**
 * @param {{ layout: import('../sim/types.js').Layout, mode?: 'day'|'evening', quality?: 'high'|'medium'|'low', debug?: boolean }} opts
 */
export function createRoomView({ layout, mode = 'day', quality = 'high', debug = false }) {
  const room = layout.room;
  const win = layout.window;
  const group = new THREE.Group();
  group.name = 'room';
  const disposables = [];
  const own = (x) => {
    disposables.push(x);
    return x;
  };

  const eve = { value: mode === 'evening' ? 1 : 0 };
  const paint = own(paintMaterial(eve));

  // ------------------------------------------------------------------------------------------ floor
  const floorTex = own(makeFloorTexture(room));
  const floorGeo = own(new THREE.PlaneGeometry(room.width, room.depth));
  floorGeo.rotateX(-Math.PI / 2);
  {
    const c = col('floor');
    const n = floorGeo.attributes.position.count;
    const cd = new Float32Array(n * 3);
    const ce = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      cd.set(c.d, i * 3);
      ce.set(c.e, i * 3);
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(cd, 3));
    floorGeo.setAttribute('colorB', new THREE.BufferAttribute(ce, 3));
  }
  const floorMat = own(paintMaterial(eve, { map: floorTex }));
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  floor.name = 'floor';
  group.add(floor);

  // -------------------------------------------------------------------------------------- furniture
  const mainB = new GeoBuilder();
  const detailB = new GeoBuilder();
  const flatB = new GeoBuilder();
  // the diorama's base slab, a hair under the floor plane
  flatB.box(col('woodDark', 0.92), room.width + 2 * WALL_T, 0.14, room.depth + 2 * WALL_T, 0, -0.143, 0, { r: 0.02 });
  buildFurniture(layout, mainB, detailB, flatB);
  const lampF = layout.furniture.find((f) => f.type === 'lamp') || null;

  const main = new THREE.Mesh(own(mainB.build()), paint);
  main.castShadow = main.receiveShadow = true;
  main.name = 'furniture';
  const detail = new THREE.Mesh(own(detailB.build()), paint);
  detail.castShadow = detail.receiveShadow = true;
  detail.name = 'furniture-detail';
  const flat = new THREE.Mesh(own(flatB.build()), paint);
  flat.receiveShadow = true;
  flat.name = 'rug-and-base';
  group.add(flat, main, detail);

  // blob contact shadows, only shown when the shadow map is off
  const blobU = { uColor: { value: new THREE.Color(PALETTE.fx.ink) }, uStrength: { value: 0.42 } };
  const blobMat = own(new THREE.ShaderMaterial({ uniforms: blobU, vertexShader: BLOB_VERT, fragmentShader: BLOB_FRAG, transparent: true, depthWrite: false }));
  const blobs = new THREE.Mesh(own(buildBlobs(layout)), blobMat);
  blobs.name = 'blob-shadows';
  blobs.renderOrder = 1;
  blobs.visible = false;
  group.add(blobs);

  // ------------------------------------------------------------------------------------------ walls
  const wallGeos = buildWalls(layout, quality);
  const walls = {};
  const wallFade = { back: 1, left: 1, front: 1, right: 1 };
  for (const name of WALLS) {
    const mat = own(paintMaterial(eve));
    const mesh = new THREE.Mesh(own(wallGeos[name]), mat);
    mesh.receiveShadow = true; // walls never cast: the key light must reach the room from the cut-away side
    mesh.name = `wall-${name}`;
    walls[name] = mesh;
    group.add(mesh);
  }

  // --------------------------------------------------------------------------- outside the window
  let backdrop = null;
  let backdropMat = null;
  if (win) {
    const tex = own(makeBackdropTexture());
    backdropMat = own(new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uEve: eve, uOpacity: { value: 1 } },
      vertexShader: UNLIT_VERT,
      fragmentShader: BACKDROP_FRAG,
    }));
    backdrop = new THREE.Mesh(own(new THREE.PlaneGeometry(BACKDROP.width, BACKDROP.height)), backdropMat);
    backdrop.position.set(win.x - 0.1, BACKDROP.bottom + BACKDROP.height / 2, win.z - BACKDROP.behind);
    backdrop.name = 'backdrop';
    group.add(backdrop);
  }

  // the bird: body and head, so the head can peck and tilt
  const birdGeo = buildBird();
  const bird = new THREE.Group();
  bird.name = 'bird';
  const birdBody = new THREE.Mesh(own(birdGeo.body), paint);
  const birdHead = new THREE.Mesh(own(birdGeo.head), paint);
  birdHead.position.set(0, 0.052, 0.034);
  bird.add(birdBody, birdHead);
  bird.visible = false;
  group.add(bird);

  // ------------------------------------------------------------------------------- sun patch + shafts
  const sunColor = new THREE.Color(PALETTE.day.sun);
  const patchU = { uColor: { value: sunColor }, uStrength: { value: 0 } };
  const patchMat = own(new THREE.ShaderMaterial({
    uniforms: patchU,
    vertexShader: UNLIT_VERT,
    fragmentShader: PATCH_FRAG,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  }));
  const patchGeo = own(new THREE.PlaneGeometry(1, 1));
  patchGeo.rotateX(-Math.PI / 2);
  const patch = new THREE.Mesh(patchGeo, patchMat);
  patch.name = 'sun-patch';
  patch.renderOrder = 2;
  patch.visible = false;
  group.add(patch);

  const shaftU = { uColor: { value: sunColor }, uStrength: { value: 0 } };
  const shaftMat = own(new THREE.ShaderMaterial({
    uniforms: shaftU,
    vertexShader: UNLIT_VERT,
    fragmentShader: SHAFT_FRAG,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    side: THREE.DoubleSide,
  }));
  const shaftGeo = own(new THREE.BufferGeometry());
  const shaftPos = new Float32Array(2 * 4 * 3);
  shaftGeo.setAttribute('position', new THREE.BufferAttribute(shaftPos, 3));
  shaftGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0]), 2));
  shaftGeo.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]);
  const shafts = new THREE.Mesh(shaftGeo, shaftMat);
  shafts.name = 'sun-shafts';
  shafts.frustumCulled = false;
  shafts.renderOrder = 3;
  shafts.visible = false;
  group.add(shafts);

  const patchAt = { x: NaN, z: NaN, radius: 0 };
  let patchStrength = 0;
  function placePatch(x, z, radius) {
    if (patchAt.x === x && patchAt.z === z && patchAt.radius === radius) return;
    patchAt.x = x;
    patchAt.z = z;
    patchAt.radius = radius;
    patch.position.set(x, 0.028, z);
    patch.scale.set(radius * 2.5, 1, radius * 2.3);
    if (!win) return;
    // two sheets from the window's pane columns down to the patch
    const top = win.sill + win.height * 0.92;
    for (let i = 0; i < 2; i++) {
      const wx0 = win.x + (i - 1) * win.width * 0.5 + 0.08;
      const wx1 = wx0 + win.width * 0.5 - 0.16;
      const px0 = x + (i - 1) * radius * 1.0 + 0.06;
      const px1 = px0 + radius * 1.0 - 0.12;
      const o = i * 12;
      const pz = z + radius * (i ? 0.5 : 0.75);
      shaftPos[o] = wx0;
      shaftPos[o + 3] = wx1;
      shaftPos[o + 1] = shaftPos[o + 4] = top;
      shaftPos[o + 2] = shaftPos[o + 5] = win.z + 0.03;
      shaftPos[o + 6] = px0;
      shaftPos[o + 9] = px1;
      shaftPos[o + 7] = shaftPos[o + 10] = 0.03;
      shaftPos[o + 8] = shaftPos[o + 11] = pz;
    }
    shaftGeo.attributes.position.needsUpdate = true;
  }
  if (win) placePatch(win.x + 0.25, win.z + 1.35, 0.7);

  // ------------------------------------------------------------------------------------------ lights
  const C = (hex) => new THREE.Color(hex);
  // The evening palette colours are already dusk-toned, so the evening light is only gently cool: moonlight
  // blue softened with the evening cream. A saturated blue light would turn the oak and the cats to mud.
  const dusk = C(PALETTE.evening.sun).lerp(C(PALETTE.evening.trim), 0.5);
  const colors = {
    key: [C(PALETTE.day.sun), dusk],
    sky: [C(PALETTE.day.fill), dusk.clone().lerp(C(PALETTE.evening.fill), 0.2)],
    ground: [C(PALETTE.day.ground), dusk.clone().lerp(C(PALETTE.evening.ground), 0.6)],
    wash: [C(PALETTE.day.sun), dusk],
    background: [C(PALETTE.day.background), C(PALETTE.evening.background)],
    shade: [C(PALETTE.day.trim).multiplyScalar(0.92), C(PALETTE.evening.lamp)],
  };

  const fill = new THREE.HemisphereLight(colors.sky[0], colors.ground[0], 1);
  fill.name = 'fill';
  const key = new THREE.DirectionalLight(colors.key[0], 1);
  key.name = 'key';
  key.position.set(4.6, 7.8, 2.7); // front-right and high, turned a little off the camera's line so shadows show
  key.target.position.set(0, 0.6, 0);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 3;
  key.shadow.blurSamples = 12;
  fitShadowCamera(key, room);
  // a low, shadowless wash from the camera side that lifts the two visible walls without flattening the floor
  const wash = new THREE.DirectionalLight(colors.wash[0], 0.75);
  wash.name = 'wash';
  wash.position.set(4.9, 2.6, 8.5);
  wash.target.position.set(0, 0.5, 0);
  const lamp = new THREE.SpotLight(PALETTE.evening.lamp, 0, 7, 1.12, 1, 1.6);
  lamp.name = 'lamp';
  if (lampF) {
    const k = lampF.params || {};
    lamp.position.set(lampF.x + 0.05, (k.shadeY ?? 1.2) + 0.1, lampF.z - 0.05);
    lamp.target.position.set(lampF.x + 0.75, 0, lampF.z - 0.85);
  }
  group.add(fill, key, key.target, wash, wash.target, lamp, lamp.target);
  const lights = { key, fill, lamp, wash };

  // the lamp shade glows on its own material
  let shade = null;
  let shadeMat = null;
  if (lampF) {
    const k = lampF.params || {};
    const shadeY = k.shadeY ?? 1.2;
    const r = Math.min(lampF.w, lampF.d) / 2;
    shadeMat = own(new THREE.MeshStandardMaterial({ color: colors.shade[0].clone(), emissive: PALETTE.evening.lamp, emissiveIntensity: 0, roughness: 0.9, metalness: 0 }));
    const pts = [[r * 0.98, 0], [r * 0.66, lampF.h - shadeY - 0.012], [r * 0.6, lampF.h - shadeY], [0.001, lampF.h - shadeY]].map(([x, y]) => new THREE.Vector2(x, y));
    pts.unshift(new THREE.Vector2(0.001, 0.02), new THREE.Vector2(r * 0.9, 0.012));
    shade = new THREE.Mesh(own(new THREE.LatheGeometry(pts, 22)), shadeMat);
    shade.geometry.computeVertexNormals();
    shade.position.set(lampF.x, shadeY, lampF.z);
    shade.castShadow = true;
    shade.name = 'lamp-shade';
    group.add(shade);
  }

  // ------------------------------------------------------------------------------------------- debug
  let debugLines = null;
  if (debug) {
    debugLines = buildDebug(layout);
    own(debugLines.geometry);
    own(debugLines.material);
    group.add(debugLines);
  }

  // -------------------------------------------------------------------------------------------- state
  const background = new THREE.Color();
  let target = eve.value;
  let currentQuality = null;

  function applyMode() {
    const t = eve.value;
    const D = LIGHT.day;
    const E = LIGHT.evening;
    key.color.lerpColors(colors.key[0], colors.key[1], t);
    key.intensity = lerp(D.key, E.key, t);
    fill.color.lerpColors(colors.sky[0], colors.sky[1], t);
    fill.groundColor.lerpColors(colors.ground[0], colors.ground[1], t);
    fill.intensity = lerp(D.fill, E.fill, t);
    wash.color.lerpColors(colors.wash[0], colors.wash[1], t);
    wash.intensity = lerp(D.wash, E.wash, t);
    // the lamp comes on in the second half of the fade, like a switch with a warm-up
    const on = smooth(Math.min(1, Math.max(0, (t - 0.35) / 0.65)));
    lamp.intensity = lerp(D.lamp, E.lamp, on);
    lamp.visible = lamp.intensity > 0.001;
    if (shadeMat) {
      shadeMat.color.lerpColors(colors.shade[0], colors.shade[1], on);
      shadeMat.emissiveIntensity = lerp(D.shade, E.shade, on);
    }
    background.lerpColors(colors.background[0], colors.background[1], t);
  }

  function setMode(next, { immediate = false } = {}) {
    target = next === 'evening' ? 1 : 0;
    if (immediate) {
      eve.value = target;
      patchStrength = -1; // snap on the next update
      applyMode();
    }
  }

  function setQuality(q) {
    if (!(q in SHADOW_SIZE)) q = 'high';
    if (q === currentQuality) return;
    currentQuality = q;
    const size = SHADOW_SIZE[q];
    key.castShadow = size > 0;
    if (size > 0 && key.shadow.mapSize.x !== size) {
      key.shadow.mapSize.set(size, size);
      if (key.shadow.map) {
        key.shadow.map.dispose();
        key.shadow.map = null;
      }
    }
    detail.visible = q !== 'low';
    blobs.visible = q === 'low';
    shafts.userData.allowed = q !== 'low';
  }

  const NO_FADE = { back: 1, left: 1, front: 1, right: 1 };
  const NO_ARGS = {};

  function update(dt, { wallFade: fade = NO_FADE, bird: birdState = null, sunPatch = null } = NO_ARGS) {
    // mode crossfade
    if (eve.value !== target) {
      const step = dt / MODE_SECONDS;
      eve.value = target > eve.value ? Math.min(target, eve.value + step) : Math.max(target, eve.value - step);
      applyMode();
    }

    // walls
    for (let i = 0; i < WALLS.length; i++) {
      const name = WALLS[i];
      const f = fade[name] ?? 1;
      wallFade[name] = f;
      const mesh = walls[name];
      const mat = mesh.material;
      mesh.visible = f > 0.01;
      const solid = f > 0.995;
      if (mat.transparent === solid) {
        mat.transparent = !solid;
        mat.needsUpdate = true;
      }
      mat.opacity = solid ? 1 : f;
      mat.depthWrite = f > 0.6;
    }
    const outside = win ? wallFade[win.wall] ?? 1 : 0;
    if (backdrop) {
      backdrop.visible = outside > 0.01;
      backdropMat.uniforms.uOpacity.value = outside;
      const see = outside < 0.995;
      if (backdropMat.transparent !== see) {
        backdropMat.transparent = see;
        backdropMat.needsUpdate = true;
      }
    }

    // sun patch and shafts
    if (sunPatch) placePatch(sunPatch.x, sunPatch.z, sunPatch.radius);
    const want = (sunPatch ? sunPatch.strength : 0) * (1 - eve.value);
    patchStrength = patchStrength < 0 ? want : patchStrength + (want - patchStrength) * Math.min(1, dt * 3);
    patchU.uStrength.value = patchStrength * 0.24;
    patch.visible = patchStrength > 0.004;
    shaftU.uStrength.value = patchStrength * 0.07 * outside;
    shafts.visible = patch.visible && outside > 0.01 && shafts.userData.allowed !== false;

    // the bird
    const show = !!(birdState && birdState.present) && outside > 0.5;
    bird.visible = show;
    if (show) {
      const t = birdState.t || 0;
      const c = t % 3.4;
      const hop = c < 0.28 ? Math.sin((c / 0.28) * Math.PI) * 0.035 : 0;
      const pop = Math.min(1, t / 0.25);
      // drawn 1.45x toy-size so it reads from across the room; lifted so its feet stay on the ledge
      bird.position.set(birdState.pos.x, birdState.pos.y + 0.028 + hop, birdState.pos.z);
      bird.scale.setScalar(1.45 * (0.3 + 0.7 * smooth(pop)));
      const turn = Math.floor(t / 3.4);
      bird.rotation.y = Math.sin(turn * 12.9898) * 0.7 + Math.sin(t * 0.7) * 0.08;
      // two quick pecks in the middle of each cycle
      const pk = c > 1.3 && c < 2.1 ? Math.abs(Math.sin(((c - 1.3) / 0.8) * Math.PI * 2)) : 0;
      birdBody.rotation.x = pk * 0.55;
      birdHead.position.set(0, 0.052 - pk * 0.045, 0.034 + pk * 0.03);
      birdHead.rotation.x = pk * 1.0;
      const tilt = c > 2.4 ? Math.sin(turn * 78.233) > 0 ? 1 : -1 : 0;
      birdHead.rotation.z += (tilt * 0.42 - birdHead.rotation.z) * Math.min(1, dt * 14 + (dt === 0 ? 1 : 0));
      birdHead.rotation.y = Math.sin(t * 1.9 + turn) * 0.25;
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
    disposables.length = 0;
    if (key.shadow.map) key.shadow.map.dispose();
    key.dispose();
    lamp.dispose();
    fill.dispose();
    wash.dispose();
    group.removeFromParent();
    group.clear();
  }

  setQuality(quality);
  applyMode();
  patchStrength = -1;

  return { group, background, lights, walls, setMode, setQuality, update, dispose, get mode() { return target ? 'evening' : 'day'; } };
}

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Fits the directional light's shadow frustum to the room box (plus a small margin). */
function fitShadowCamera(light, room) {
  const cam = light.shadow.camera;
  _m.lookAt(light.position, light.target.position, cam.up);
  _m.setPosition(light.position);
  _m.invert();
  const hx = room.width / 2 + 0.05;
  const hz = room.depth / 2 + 0.05;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < 8; i++) {
    _v.set(i & 1 ? hx : -hx, i & 2 ? 2.0 : -0.05, i & 4 ? hz : -hz).applyMatrix4(_m);
    minX = Math.min(minX, _v.x);
    maxX = Math.max(maxX, _v.x);
    minY = Math.min(minY, _v.y);
    maxY = Math.max(maxY, _v.y);
    minZ = Math.min(minZ, _v.z);
    maxZ = Math.max(maxZ, _v.z);
  }
  cam.left = minX;
  cam.right = maxX;
  cam.bottom = minY;
  cam.top = maxY;
  cam.near = Math.max(0.1, -maxZ - 0.3);
  cam.far = -minZ + 0.3;
  cam.updateProjectionMatrix();
}

/** One quad per floor-standing piece, a little larger than its footprint, just above the rug. */
function buildBlobs(layout) {
  const pos = [];
  const uv = [];
  const inner = [];
  const idx = [];
  for (const f of layout.furniture) {
    if (f.type === 'rug' || (f.y || 0) > 0.01) continue;
    const margin = 0.16;
    const hw = f.w / 2 + margin;
    const hd = f.d / 2 + margin;
    const ix = (f.w / 2 - 0.03) / hw;
    const iz = (f.d / 2 - 0.03) / hd;
    inner.push(ix, iz, ix, iz, ix, iz, ix, iz);
    const n = pos.length / 3;
    const y = (layout.rug ? layout.rug.y : 0) + 0.006;
    pos.push(f.x - hw, y, f.z - hd, f.x + hw, y, f.z - hd, f.x - hw, y, f.z + hd, f.x + hw, y, f.z + hd);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('inner', new THREE.Float32BufferAttribute(inner, 2));
  g.setIndex(idx);
  return g;
}

/** Wireframes of every solid, surface and spot in the layout, for checking the meshes against the data. */
function buildDebug(layout) {
  const pos = [];
  const colr = [];
  const c = new THREE.Color();
  const seg = (x0, y0, z0, x1, y1, z1) => {
    pos.push(x0, y0, z0, x1, y1, z1);
    colr.push(c.r, c.g, c.b, c.r, c.g, c.b);
  };
  const rect = (s, y) => {
    seg(s.minX, y, s.minZ, s.maxX, y, s.minZ);
    seg(s.maxX, y, s.minZ, s.maxX, y, s.maxZ);
    seg(s.maxX, y, s.maxZ, s.minX, y, s.maxZ);
    seg(s.minX, y, s.maxZ, s.minX, y, s.minZ);
  };
  c.set(PALETTE.toys.laser);
  for (const s of layout.solids) {
    rect(s, s.minY);
    rect(s, s.maxY);
    seg(s.minX, s.minY, s.minZ, s.minX, s.maxY, s.minZ);
    seg(s.maxX, s.minY, s.minZ, s.maxX, s.maxY, s.minZ);
    seg(s.maxX, s.minY, s.maxZ, s.maxX, s.maxY, s.maxZ);
    seg(s.minX, s.minY, s.maxZ, s.minX, s.maxY, s.maxZ);
  }
  c.set('#22e0ff');
  for (const s of layout.surfaces) {
    rect(s, s.y + 0.004);
    seg(s.minX, s.y + 0.004, s.minZ, s.maxX, s.y + 0.004, s.maxZ);
    seg(s.maxX, s.y + 0.004, s.minZ, s.minX, s.y + 0.004, s.maxZ);
  }
  c.set('#7dff3c');
  for (const name of Object.keys(layout.spots)) {
    const s = layout.spots[name];
    const y = s.y + 0.01;
    seg(s.x - 0.08, y, s.z, s.x + 0.08, y, s.z);
    seg(s.x, y, s.z - 0.08, s.x, y, s.z + 0.08);
    seg(s.x, y, s.z, s.x, y + 0.25, s.z);
    seg(s.x, y + 0.25, s.z, s.x + Math.sin(s.yaw) * 0.22, y + 0.25, s.z + Math.cos(s.yaw) * 0.22);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  const m = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, toneMapped: false });
  const lines = new THREE.LineSegments(g, m);
  lines.renderOrder = 10;
  lines.name = 'debug';
  return lines;
}
