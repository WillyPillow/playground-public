// A plain stand-in for the loft behind the room view interface (src/view/room.js), so the game can run
// before the real room exists: a floor, a rug, four fading walls, one soft box per collision solid,
// a key light with shadows and a fill.
import * as THREE from 'three';
import { PALETTE } from './palette.js';

const SOLID_COLOURS = {
  sofa: 'sofa', sideTable: 'wood', windowSeat: 'wood', bookshelf: 'woodDark', sideboard: 'wood', catTree: 'carpet',
  scratchPost: 'sisal', box: 'cardboard', catBed: 'cushion', bowl: 'trim', lamp: 'lamp', wallShelf: 'woodDark', toyBasket: 'sisal',
};

/**
 * @param {{ layout: import('../sim/types.js').Layout, mode?: 'day'|'evening', quality?: 'high'|'low' }} opts
 */
export function createRoomView({ layout, mode = 'day', quality = 'high' }) {
  const group = new THREE.Group();
  group.name = 'room-stand-in';
  const room = layout.room;
  const background = new THREE.Color(PALETTE[mode].background);
  /** @type {Array<{ mat: THREE.Material & { color: THREE.Color }, key: string, target: THREE.Color }>} */
  const tinted = [];
  const trash = [];
  const typeOf = new Map(layout.furniture.map((f) => [f.id, f.type]));

  const material = (key, extra) => {
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE[mode][key], roughness: 0.85, metalness: 0, ...extra });
    tinted.push({ mat, key, target: new THREE.Color(PALETTE[mode][key]) });
    trash.push(mat);
    return mat;
  };
  const add = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    trash.push(geo);
    group.add(mesh);
    return mesh;
  };

  const floor = add(new THREE.BoxGeometry(room.width, 0.2, room.depth), material('floor'), 0, -0.1, 0);
  floor.receiveShadow = true;
  const rugDef = layout.rug || (layout.furniture.find((f) => f.type === 'rug') && (() => {
    const f = layout.furniture.find((x) => x.type === 'rug');
    return { minX: f.x - f.w / 2, maxX: f.x + f.w / 2, minZ: f.z - f.d / 2, maxZ: f.z + f.d / 2 };
  })());
  if (rugDef) {
    const rug = add(new THREE.BoxGeometry(rugDef.maxX - rugDef.minX, 0.012, rugDef.maxZ - rugDef.minZ), material('rug', { roughness: 1 }),
      (rugDef.minX + rugDef.maxX) / 2, 0.006, (rugDef.minZ + rugDef.maxZ) / 2);
    rug.receiveShadow = true;
  }

  // walls: thin boxes that fade out when they stand between the camera and the room
  const walls = {};
  const wall = (name, w, x, z, rotY) => {
    const mat = material('wall', { transparent: true });
    const mesh = add(new THREE.BoxGeometry(w, room.height, 0.08), mat, x, room.height / 2, z);
    mesh.rotation.y = rotY;
    mesh.receiveShadow = true;
    walls[name] = mesh;
  };
  wall('back', room.width + 0.16, 0, -room.depth / 2 - 0.04, 0);
  wall('front', room.width + 0.16, 0, room.depth / 2 + 0.04, 0);
  wall('left', room.depth, -room.width / 2 - 0.04, 0, Math.PI / 2);
  wall('right', room.depth, room.width / 2 + 0.04, 0, Math.PI / 2);

  // the window: a bright pane on its wall
  const win = layout.window;
  let pane = null;
  if (win) {
    const paneMat = new THREE.MeshBasicMaterial({ color: PALETTE[mode].skyHorizon });
    trash.push(paneMat);
    tinted.push({ mat: paneMat, key: 'skyHorizon', target: new THREE.Color(PALETTE[mode].skyHorizon) });
    pane = add(new THREE.PlaneGeometry(win.width, win.height), paneMat, 0, win.sill + win.height / 2, 0);
    if (win.wall === 'left') {
      pane.position.x = -room.width / 2 + 0.005;
      pane.position.z = win.z;
      pane.rotation.y = Math.PI / 2;
    } else {
      pane.position.x = win.x;
      pane.position.z = -room.depth / 2 + 0.005;
    }
  }

  // one box per collision solid, in the colour of the furniture it belongs to
  const mats = new Map();
  for (const s of layout.solids) {
    const key = SOLID_COLOURS[typeOf.get(s.furniture)] || 'wood';
    if (!mats.has(key)) mats.set(key, material(key));
    const w = Math.max(0.02, s.maxX - s.minX);
    const h = Math.max(0.02, s.maxY - s.minY);
    const d = Math.max(0.02, s.maxZ - s.minZ);
    const mesh = add(new THREE.BoxGeometry(w, h, d), mats.get(key), (s.minX + s.maxX) / 2, (s.minY + s.maxY) / 2, (s.minZ + s.maxZ) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }

  // lights
  const hemi = new THREE.HemisphereLight(PALETTE[mode].fill, PALETTE[mode].ground, 1);
  const key = new THREE.DirectionalLight(PALETTE[mode].sun, 2.2);
  key.position.set(-2.4, 5.2, 3.4);
  key.castShadow = quality !== 'low';
  const sc = key.shadow.camera;
  sc.left = -4.2;
  sc.right = 4.2;
  sc.top = 4.2;
  sc.bottom = -4.2;
  sc.near = 0.5;
  sc.far = 16;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 4;
  const lamp = new THREE.PointLight(PALETTE.evening.lamp, 0, 7, 1.6);
  const lampDef = layout.furniture.find((f) => f.type === 'lamp');
  lamp.position.set(lampDef ? lampDef.x : 1.6, lampDef ? lampDef.h * 0.9 : 1.4, lampDef ? lampDef.z + 0.1 : -1.4);
  group.add(hemi, key, key.target, lamp);
  const lights = { hemi, key, lamp };

  const LIGHT = {
    day: { hemi: 1.25, key: 2.3, lamp: 0 },
    evening: { hemi: 0.95, key: 0.75, lamp: 14 },
  };
  const targets = { hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), key: new THREE.Color(), bg: new THREE.Color(), hemi: 1, keyI: 1, lamp: 0 };
  let current = mode;

  function setTargets(m) {
    const p = PALETTE[m];
    for (const t of tinted) t.target.set(p[t.key]);
    targets.hemiSky.set(p.fill);
    targets.hemiGround.set(p.ground);
    targets.key.set(p.sun);
    targets.bg.set(p.background);
    targets.hemi = LIGHT[m].hemi;
    targets.keyI = LIGHT[m].key;
    targets.lamp = LIGHT[m].lamp;
  }
  function blend(k) {
    for (const t of tinted) t.mat.color.lerp(t.target, k);
    hemi.color.lerp(targets.hemiSky, k);
    hemi.groundColor.lerp(targets.hemiGround, k);
    key.color.lerp(targets.key, k);
    background.lerp(targets.bg, k);
    hemi.intensity += (targets.hemi - hemi.intensity) * k;
    key.intensity += (targets.keyI - key.intensity) * k;
    lamp.intensity += (targets.lamp - lamp.intensity) * k;
  }
  let settling = 0;
  function setMode(m, { immediate = false } = {}) {
    if (m !== 'day' && m !== 'evening') return;
    current = m;
    setTargets(m);
    if (immediate) {
      blend(1);
      settling = 0;
    } else settling = 3;
  }
  function setQuality(q) {
    key.castShadow = q !== 'low';
  }
  function update(dt, env = {}) {
    if (settling > 0) {
      settling -= dt;
      blend(settling <= 0 ? 1 : 1 - Math.exp(-dt * 3.5));
    }
    const fade = env.wallFade;
    if (fade) {
      for (const name in walls) {
        const f = fade[name] === undefined ? 1 : fade[name];
        const mesh = walls[name];
        mesh.visible = f > 0.02;
        mesh.material.opacity = f;
        mesh.material.depthWrite = f > 0.98;
      }
      if (pane && win) pane.visible = (fade[win.wall === 'left' ? 'left' : 'back'] ?? 1) > 0.5;
    }
  }
  function dispose() {
    for (const t of trash) t.dispose();
    key.shadow.map?.dispose();
    group.clear();
    if (group.parent) group.parent.remove(group);
  }

  setMode(mode, { immediate: true });

  return {
    group, background, lights, setMode, setQuality, update, dispose,
    get mode() {
      return current;
    },
  };
}
