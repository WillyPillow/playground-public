// Cat Lab: renders the cat body in standardized, deterministic pose sheets so its look and animation
// can be judged from screenshots.   dev/cat-lab.html?sheet=<name>
//
// Sheets: postures, profile, walk, trot, run, stalk, face, ears, tails, look, coats, builds, actions1, actions2,
//         jump, moods, petting, turntable, hero, live, custom
// custom: ?sheet=custom&posture=sit&coat=tuxedo&cam=three&speed=0&action=groom&at=1.2&tail=up&ears=forward&t=2.5
import * as THREE from 'three';
import { createCatBody } from '../src/view/cat/body.js';
import { createRenderer, addStudioLights } from '../src/view/stage.js';
import { defaultPose, POSTURES, TAIL_MOODS, EAR_MOODS, ACTIONS } from '../src/sim/types.js';
import { COATS, COAT_NAMES, makeGenome } from '../src/sim/cats/coats.js';

const params = new URLSearchParams(location.search);
const sheetName = params.get('sheet') ?? 'postures';
const DT = 1 / 60;
const num = (key, fallback) => (params.has(key) ? Number(params.get(key)) : fallback);

// A varied cast so proportions, coats and builds all get exercised.
const CAST = [
  makeGenome({ id: 'g0', name: 'Ginger', seed: 11, coat: 'gingerTabby', size: 1.0, chonk: 0.4, fluff: 0.3 }),
  makeGenome({ id: 'g1', name: 'Tux', seed: 12, coat: 'tuxedo', size: 1.05, chonk: 0.25, fluff: 0.15 }),
  makeGenome({ id: 'g2', name: 'Calico', seed: 13, coat: 'calico', size: 0.92, chonk: 0.55, fluff: 0.6 }),
  makeGenome({ id: 'g3', name: 'Silver', seed: 14, coat: 'silverTabby', size: 1.1, chonk: 0.9, fluff: 0.35 }),
  makeGenome({ id: 'g4', name: 'Point', seed: 15, coat: 'colorpoint', size: 1.0, chonk: 0.1, fluff: 0.2, legLength: 1.08, earSize: 1.18 }),
  makeGenome({ id: 'g5', name: 'Black', seed: 16, coat: 'black', size: 1.0, chonk: 0.45, fluff: 0.95, tailLength: 1.1 }),
  makeGenome({ id: 'g6', name: 'White', seed: 17, coat: 'white', size: 0.82, chonk: 0.3, fluff: 0.4, earSize: 1.15 }),
  makeGenome({ id: 'g7', name: 'Tortie', seed: 18, coat: 'tortie', size: 0.97, chonk: 0.5, fluff: 0.3 }),
  makeGenome({ id: 'g8', name: 'Blue', seed: 19, coat: 'blueGrey', size: 1.0, chonk: 0.7, fluff: 0.25, legLength: 0.78 }),
  makeGenome({ id: 'g9', name: 'Cream', seed: 20, coat: 'creamBicolor', size: 1.0, chonk: 0.4, fluff: 0.5, tailLength: 0.5 }),
  makeGenome({ id: 'g10', name: 'Spots', seed: 21, coat: 'spotted', size: 1.04, chonk: 0.2, fluff: 0.1 }),
];
const castByCoat = (coat) => CAST.find((g) => g.coat === COATS[coat]) ?? CAST[0];

// Camera presets, relative to the cat's ground point. The cat faces +Z; +X is its left side.
// Distances are written for a 0.46 m cat and scaled by LAB_SCALE for the 0.60 m toy-proportioned one.
const LAB_SCALE = 1.3;
const CAMS = {
  three: { pos: [0.62, 0.4, 0.92], target: [0, 0.15, 0.02], fov: 30 },
  side: { pos: [1.55, 0.2, 0], target: [0, 0.17, 0], fov: 25 },
  front: { pos: [0, 0.22, 1.35], target: [0, 0.17, 0], fov: 25 },
  rear: { pos: [-0.62, 0.42, -0.95], target: [0, 0.16, -0.05], fov: 30 },
  top: { pos: [0, 1.7, 0.001], target: [0, 0, 0], fov: 25 },
  face: { head: true, pos: [0.1, 0.03, 0.52], target: [0, 0, 0], fov: 22 },
  faceSide: { head: true, pos: [0.5, 0.02, 0.12], target: [0, 0, 0], fov: 22 },
};

const oneShot = (name, at, extra = {}) => ({ action: { name, at, ...extra } });
const loop = (name, secs, extra = {}) => ({ action: { name, at: secs, ...extra } });

const SHEETS = {
  postures: { cols: 3, cells: POSTURES.map((p) => ({ label: p, pose: { posture: p }, cam: 'three', zoom: p === 'rear' ? 1.3 : 1 })) },
  profile: { cols: 3, cells: POSTURES.map((p) => ({ label: `${p} (profile)`, pose: { posture: p }, cam: 'side', zoom: p === 'rear' ? 1.25 : 1 })) },
  walk: { cols: 4, cells: frames('walk 0.55 m/s', 0.55, 8, 0.115) },
  trot: { cols: 4, cells: frames('trot 1.5 m/s', 1.5, 8, 0.06) },
  run: { cols: 4, cells: frames('gallop 3.4 m/s', 3.4, 8, 0.045) },
  stalk: { cols: 4, cells: frames('stalk 0.25 m/s', 0.25, 8, 0.16, { posture: 'crouch', stalk: 1, pupil: 1, ears: 'forward', tail: 'low' }) },
  face: {
    cols: 3,
    cells: [
      { label: 'neutral', pose: { posture: 'sit' }, cam: 'face' },
      { label: 'content (eyes half, purr)', pose: { posture: 'sit', eyeOpen: 0.55, purr: 1, pupil: 0.35 }, cam: 'face' },
      { label: 'hunting (pupils wide, ears forward)', pose: { posture: 'sit', pupil: 1, ears: 'forward', arousal: 1 }, cam: 'face' },
      { label: 'sleepy (eyes 0.2)', pose: { posture: 'sit', eyeOpen: 0.2, arousal: 0.05 }, cam: 'face' },
      { label: 'meow (mouth open)', pose: { posture: 'sit', mouthOpen: 1 }, cam: 'face', ...oneShot('meow', 0.5) },
      { label: 'annoyed (ears back, slit pupils)', pose: { posture: 'sit', ears: 'back', pupil: 0.05, eyeOpen: 0.7 }, cam: 'face' },
      { label: 'afraid (ears flat, pupils wide)', pose: { posture: 'sit', ears: 'flat', pupil: 1 }, cam: 'face' },
      { label: 'asleep', pose: { posture: 'loaf', asleep: true, eyeOpen: 0 }, cam: 'face' },
      { label: 'profile', pose: { posture: 'sit' }, cam: 'faceSide' },
    ],
  },
  ears: { cols: 3, cells: EAR_MOODS.map((e) => ({ label: `ears: ${e}`, pose: { posture: 'sit', ears: e }, cam: 'face' })) },
  tails: { cols: 3, cells: TAIL_MOODS.map((t) => ({ label: `tail: ${t}`, pose: { posture: 'stand', tail: t }, cam: 'rear', settle: 3.2 })) },
  look: {
    cols: 3,
    cells: [
      { label: 'look left (+X)', pose: { posture: 'stand' }, look: [1.2, 0.25, 0.6], cam: 'three' },
      { label: 'look right (-X)', pose: { posture: 'stand' }, look: [-1.2, 0.25, 0.6], cam: 'three' },
      { label: 'look up', pose: { posture: 'sit' }, look: [0.1, 1.4, 0.6], cam: 'three' },
      { label: 'look down at paws', pose: { posture: 'sit' }, look: [0.05, 0, 0.28], cam: 'three' },
      { label: 'look behind left', pose: { posture: 'sit' }, look: [0.9, 0.3, -1], cam: 'three' },
      { label: 'look at camera', pose: { posture: 'sphinx' }, look: [0.62, 0.4, 0.92], cam: 'three' },
    ],
  },
  coats: { cols: 4, cells: CAST.map((g) => ({ label: `${Object.keys(COATS).find((k) => COATS[k] === g.coat)}`, genome: g, pose: { posture: 'stand' }, cam: 'three' })) },
  builds: {
    cols: 4,
    cells: [
      { label: 'size 0.82 kitten-ish', genome: CAST[6], pose: { posture: 'sit' }, cam: 'three' },
      { label: 'size 1.1 chonk 0.9', genome: CAST[3], pose: { posture: 'sit' }, cam: 'three' },
      { label: 'slim, long legs, big ears', genome: CAST[4], pose: { posture: 'stand' }, cam: 'side' },
      { label: 'short legs, chonk 0.7', genome: CAST[8], pose: { posture: 'stand' }, cam: 'side' },
      { label: 'fluff 0.95 long hair', genome: CAST[5], pose: { posture: 'stand' }, cam: 'three' },
      { label: 'fluff 0.95 loaf', genome: CAST[5], pose: { posture: 'loaf' }, cam: 'three' },
      { label: 'bobtail', genome: CAST[9], pose: { posture: 'stand' }, cam: 'rear' },
      { label: 'chonk 0.9 loaf', genome: CAST[3], pose: { posture: 'loaf' }, cam: 'three' },
    ],
  },
  actions1: {
    cols: 4,
    cells: [
      { label: 'groom (sit) 0.6 s', pose: { posture: 'sit' }, cam: 'three', ...loop('groom', 0.6, { side: 'L' }) },
      { label: 'groom (sit) 1.5 s', pose: { posture: 'sit' }, cam: 'three', ...loop('groom', 1.5, { side: 'L' }) },
      { label: 'eat', pose: { posture: 'stand' }, cam: 'three', ...loop('eat', 1.1, { target: [0, 0.03, 0.3] }) },
      { label: 'drink', pose: { posture: 'stand' }, cam: 'side', ...loop('drink', 0.9, { target: [0, 0.04, 0.3] }) },
      { label: 'sniff', pose: { posture: 'stand' }, cam: 'three', ...loop('sniff', 0.8, { target: [0.1, 0.05, 0.4] }) },
      { label: 'knead', pose: { posture: 'stand' }, cam: 'three', ...loop('knead', 0.7) },
      { label: 'scratch (rear)', pose: { posture: 'rear' }, cam: 'side', zoom: 1.25, ...loop('scratch', 0.8, { target: [0, 0.4, 0.22] }) },
      { label: 'chatter (sit)', pose: { posture: 'sit', ears: 'forward', tail: 'twitch' }, look: [0.3, 0.9, 2], cam: 'face', ...loop('chatter', 0.5) },
      { label: 'kick (side)', pose: { posture: 'side', pupil: 1 }, cam: 'three', ...loop('kick', 0.5) },
      { label: 'kick (belly)', pose: { posture: 'belly', pupil: 1 }, cam: 'three', ...loop('kick', 0.5) },
      { label: 'bat L (stand) mid', pose: { posture: 'stand', pupil: 1 }, cam: 'three', ...oneShot('bat', 0.45, { side: 'L', target: [0.12, 0.12, 0.34] }) },
      { label: 'bat R (sit) mid', pose: { posture: 'sit', pupil: 1 }, cam: 'three', ...oneShot('bat', 0.45, { side: 'R', target: [-0.1, 0.3, 0.3] }) },
    ],
  },
  actions2: {
    cols: 4,
    cells: [
      { label: 'bat up (rear)', pose: { posture: 'rear', pupil: 1 }, cam: 'three', zoom: 1.3, ...oneShot('bat', 0.45, { side: 'R', target: [-0.05, 0.62, 0.2] }) },
      { label: 'bat (belly)', pose: { posture: 'belly', pupil: 1 }, cam: 'three', ...oneShot('bat', 0.45, { side: 'L', target: [0.05, 0.35, 0.1] }) },
      { label: 'tap (stand) mid', pose: { posture: 'stand' }, cam: 'three', ...oneShot('tap', 0.55, { side: 'R', target: [-0.08, 0.02, 0.32] }) },
      { label: 'headbutt mid', pose: { posture: 'stand', eyeOpen: 0.4, tail: 'up' }, cam: 'three', ...oneShot('headbutt', 0.5, { target: [0.05, 0.3, 0.34] }) },
      { label: 'stretch 0.3 (bow)', pose: { posture: 'stand' }, cam: 'side', ...oneShot('stretch', 0.3) },
      { label: 'stretch 0.75 (rear)', pose: { posture: 'stand' }, cam: 'side', ...oneShot('stretch', 0.75) },
      { label: 'yawn peak', pose: { posture: 'sit' }, cam: 'face', ...oneShot('yawn', 0.5) },
      { label: 'shake', pose: { posture: 'stand' }, cam: 'three', ...oneShot('shake', 0.4) },
      { label: 'startle', pose: { posture: 'stand', tail: 'puffed', ears: 'flat', pupil: 1 }, cam: 'side', ...oneShot('startle', 0.5) },
      { label: 'hiss', pose: { posture: 'crouch', ears: 'flat', pupil: 0.2 }, cam: 'three', ...oneShot('hiss', 0.5) },
      { label: 'lickLips', pose: { posture: 'sit' }, cam: 'face', ...oneShot('lickLips', 0.5) },
      { label: 'slowBlink mid', pose: { posture: 'loaf' }, cam: 'face', ...oneShot('slowBlink', 0.5) },
    ],
  },
  jump: {
    cols: 3,
    cells: [
      { label: 'pounce wiggle (crouch)', pose: { posture: 'crouch', wiggle: 1, pupil: 1, ears: 'forward', tail: 'swish' }, cam: 'rear' },
      { label: 'jump prep', pose: { posture: 'stand' }, cam: 'side', jump: { phase: 'prep', t: 0.8, vy: 0, pitch: 0.15, style: 'leap' } },
      { label: 'air: rising', pose: { posture: 'stand' }, cam: 'side', lift: 0.25, jump: { phase: 'air', t: 0.2, vy: 2.4, pitch: 0.55, style: 'leap' } },
      { label: 'air: apex', pose: { posture: 'stand' }, cam: 'side', lift: 0.5, jump: { phase: 'air', t: 0.5, vy: 0, pitch: 0, style: 'leap' } },
      { label: 'air: falling', pose: { posture: 'stand' }, cam: 'side', lift: 0.25, jump: { phase: 'air', t: 0.82, vy: -2.4, pitch: -0.5, style: 'leap' } },
      { label: 'land', pose: { posture: 'stand' }, cam: 'side', jump: { phase: 'land', t: 0.3, vy: 0, pitch: -0.1, style: 'leap' } },
      { label: 'pounce: mid-air', pose: { posture: 'stand', pupil: 1, ears: 'forward' }, cam: 'three', lift: 0.18, jump: { phase: 'air', t: 0.55, vy: -0.6, pitch: -0.2, style: 'pounce' } },
      { label: 'hop: apex', pose: { posture: 'stand' }, cam: 'three', lift: 0.12, jump: { phase: 'air', t: 0.5, vy: 0, pitch: 0, style: 'hop' } },
      { label: 'drop: falling', pose: { posture: 'stand' }, cam: 'side', lift: 0.4, jump: { phase: 'air', t: 0.6, vy: -2.8, pitch: -0.7, style: 'drop' } },
    ],
  },
  moods: {
    cols: 3,
    cells: [
      { label: 'friendly greeting', pose: { posture: 'stand', tail: 'up', eyeOpen: 0.75, ears: 'neutral', purr: 0.5 }, look: [0.6, 0.5, 0.9], cam: 'three' },
      { label: 'curious', pose: { posture: 'sit', tail: 'question', ears: 'forward', pupil: 0.7 }, look: [0.5, 0.3, 0.8], cam: 'three' },
      { label: 'stalking', pose: { posture: 'crouch', stalk: 1, tail: 'low', ears: 'forward', pupil: 1, arousal: 0.9 }, look: [0.3, 0.02, 1.5], cam: 'three' },
      { label: 'content loaf', pose: { posture: 'loaf', eyeOpen: 0.45, purr: 0.8, arousal: 0.1 }, cam: 'three' },
      { label: 'asleep (curl)', pose: { posture: 'curl', asleep: true, eyeOpen: 0, arousal: 0 }, cam: 'three' },
      { label: 'asleep (side)', pose: { posture: 'side', asleep: true, eyeOpen: 0, arousal: 0 }, cam: 'three' },
      { label: 'overstimulated', pose: { posture: 'sit', tail: 'lash', ears: 'back', pupil: 0.8, arousal: 0.9 }, cam: 'three' },
      { label: 'scared', pose: { posture: 'crouch', tail: 'tucked', ears: 'flat', pupil: 1, arousal: 1 }, cam: 'three' },
      { label: 'belly-up invitation', pose: { posture: 'belly', eyeOpen: 0.6, purr: 0.7, tail: 'twitch' }, look: [0.6, 0.5, 0.9], cam: 'three' },
    ],
  },
  petting: {
    cols: 3,
    cells: [
      { label: 'pet head (loves it)', pose: { posture: 'sit', eyeOpen: 0.3, purr: 1, tail: 'up' }, cam: 'three', pet: { zone: 'head', anchor: 'crown', pressure: 0.8, liking: 1 } },
      { label: 'pet chin (loves it)', pose: { posture: 'sit', eyeOpen: 0.25, purr: 1 }, cam: 'face', pet: { zone: 'chin', anchor: 'mouth', pressure: 0.7, liking: 1 } },
      { label: 'pet back (stand)', pose: { posture: 'stand', eyeOpen: 0.5, purr: 0.8, tail: 'up' }, cam: 'side', pet: { zone: 'back', anchor: 'back', pressure: 0.8, liking: 0.8 } },
      { label: 'pet rump (elevator butt)', pose: { posture: 'stand', eyeOpen: 0.5, purr: 0.9, tail: 'up' }, cam: 'side', pet: { zone: 'rump', anchor: 'rump', pressure: 0.9, liking: 1 } },
      { label: 'pet belly (dislikes)', pose: { posture: 'belly', ears: 'side', pupil: 0.9, tail: 'lash' }, cam: 'three', pet: { zone: 'belly', anchor: 'chest', pressure: 0.6, liking: -0.7 } },
      { label: 'carrying a toy', pose: { posture: 'stand', carrying: true, tail: 'up' }, cam: 'three' },
    ],
  },
  turntable: {
    cols: 4,
    cells: Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return { label: `sit ${i * 45} deg`, pose: { posture: 'sit' }, camSpec: { pos: [Math.sin(a) * 1.15, 0.36, Math.cos(a) * 1.15], target: [0, 0.16, 0], fov: 28 } };
    }),
  },
  hero: {
    cols: 3,
    cells: [
      { label: 'ginger sit', genome: CAST[0], pose: { posture: 'sit', tail: 'tucked', eyeOpen: 0.9 }, look: [0.62, 0.4, 0.92], cam: 'three', zoom: 0.8 },
      { label: 'tuxedo stand', genome: CAST[1], pose: { posture: 'stand', tail: 'up' }, look: [0.62, 0.4, 0.92], cam: 'three', zoom: 0.85 },
      { label: 'calico loaf', genome: CAST[2], pose: { posture: 'loaf', eyeOpen: 0.6 }, look: [0.62, 0.4, 0.92], cam: 'three', zoom: 0.75 },
    ],
  },
  custom: {
    cols: 1,
    cells: [
      {
        label: `custom ${location.search}`,
        genome: makeGenome({
          ...castByCoat(params.get('coat') ?? 'gingerTabby'),
          size: num('size', 1),
          chonk: num('chonk', 0.4),
          fluff: num('fluff', 0.3),
          legLength: num('legLength', 1),
          tailLength: num('tailLength', 1),
          earSize: num('earSize', 1),
        }),
        pose: {
          posture: params.get('posture') ?? 'stand',
          speed: num('speed', 0),
          stalk: num('stalk', 0),
          tail: params.get('tail') ?? 'neutral',
          ears: params.get('ears') ?? 'neutral',
          eyeOpen: num('eyeOpen', 1),
          pupil: num('pupil', 0.45),
          mouthOpen: num('mouthOpen', 0),
          purr: num('purr', 0),
          arousal: num('arousal', 0.4),
          wiggle: num('wiggle', 0),
          lean: num('lean', 0),
          asleep: params.get('asleep') === '1',
          carrying: params.get('carrying') === '1',
        },
        cam: params.get('cam') ?? 'three',
        zoom: num('zoom', 1),
        settle: num('t', 2.5),
        ...(params.get('action') ? { action: { name: params.get('action'), at: num('at', 0.5), side: params.get('side') ?? 'L' } } : {}),
      },
    ],
  },
};

function frames(label, speed, count, stepSeconds, extra = {}) {
  return Array.from({ length: count }, (_, i) => ({
    label: `${label}  +${(i * stepSeconds).toFixed(2)} s`,
    pose: { posture: 'stand', speed, ...extra },
    cam: 'side',
    settle: 2 + i * stepSeconds,
  }));
}

// ------------------------------------------------------------------------------------------- scene

const canvas = document.getElementById('c');
const renderer = createRenderer({ canvas, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#e9e1d6');
const lights = addStudioLights(scene, { shadowArea: 1.6 });

function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#d8cab7';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(90, 70, 60, 0.16)';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: gridTexture(), roughness: 1 }));
ground.material.map.repeat.set(4000, 4000); // one tile = 10 cm
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
const tmp = new THREE.Vector3();

function buildCell(cell, index) {
  const genome = cell.genome ?? CAST[0];
  const t0 = performance.now();
  const body = createCatBody(genome);
  const buildMs = performance.now() - t0;
  const origin = new THREE.Vector3(index * 6, (cell.lift ?? 0) * LAB_SCALE, 0);
  body.root.position.copy(origin);
  body.root.rotation.y = 0;
  scene.add(body.root);
  const pose = { ...defaultPose(), ...cell.pose, posture: 'stand', action: null, jump: null };
  const target = { ...defaultPose(), ...cell.pose };
  const settle = cell.settle ?? 2.5;
  let time = 0;
  let updateMs = 0;
  let updates = 0;
  const step = (p) => {
    body.root.position.z += (p.speed ?? 0) * DT;
    if (cell.look) p.lookAt = { x: body.root.position.x + cell.look[0] * LAB_SCALE, y: origin.y + cell.look[1] * LAB_SCALE, z: body.root.position.z + cell.look[2] * LAB_SCALE };
    if (cell.pet) {
      const a = body.getAnchor(cell.pet.anchor, tmp);
      p.petted = { zone: cell.pet.zone, point: { x: a.x, y: a.y, z: a.z }, pressure: cell.pet.pressure, liking: cell.pet.liking };
    }
    const s = performance.now();
    body.update(DT, p, { time, groundY: 0 });
    updateMs += performance.now() - s;
    updates++;
    time += DT;
  };
  // 0.4 s standing first, so posture transitions get exercised rather than skipped.
  for (let i = 0; i < 24; i++) step({ ...pose, speed: 0 });
  Object.assign(pose, target);
  while (time < settle) step(pose);
  if (cell.jump) {
    pose.jump = { ...cell.jump };
    for (let i = 0; i < 20; i++) step(pose);
  }
  if (cell.action) {
    const def = ACTIONS[cell.action.name];
    const total = def.loop ? cell.action.at : cell.action.at * def.dur;
    const tgt = cell.action.target;
    for (let elapsed = 0; elapsed <= total + 1e-6; elapsed += DT) {
      pose.action = {
        name: cell.action.name,
        t: def.loop ? elapsed : Math.min(1, elapsed / def.dur),
        side: cell.action.side,
        target: tgt ? { x: body.root.position.x + tgt[0] * LAB_SCALE, y: origin.y + tgt[1] * LAB_SCALE, z: body.root.position.z + tgt[2] * LAB_SCALE } : undefined,
        intensity: 1,
      };
      step(pose);
    }
  }
  let meshes = 0;
  let tris = 0;
  body.root.traverse((o) => {
    if (o.isMesh && o.geometry) {
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
    }
  });
  return { cell, body, pose, origin, stats: { buildMs, updateMs: updateMs / Math.max(1, updates), meshes, tris: Math.round(tris) } };
}

function placeCamera(entry, aspect) {
  const { cell, body } = entry;
  const spec = cell.camSpec ?? CAMS[cell.cam ?? 'three'];
  const zoom = (cell.zoom ?? 1) * LAB_SCALE;
  const base = spec.head ? body.getAnchor('head', new THREE.Vector3()) : new THREE.Vector3(body.root.position.x, 0, body.root.position.z);
  const target = base.clone().add(new THREE.Vector3(...spec.target).multiplyScalar(spec.head ? 1 : LAB_SCALE));
  if (!spec.head && cell.lift) target.y += cell.lift * LAB_SCALE * 0.6;
  const offset = new THREE.Vector3(...spec.pos).sub(new THREE.Vector3(...spec.target)).multiplyScalar(zoom);
  camera.position.copy(target).add(offset);
  camera.fov = spec.fov;
  camera.aspect = aspect;
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  lights.key.position.set(target.x + 2.2, 4.5, target.z + 3.0);
  lights.key.target.position.copy(target);
  lights.key.target.updateMatrixWorld();
}

function renderSheet(entries, cols) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const rows = Math.ceil(entries.length / cols);
  const cw = Math.floor(w / cols);
  const ch = Math.floor(h / rows);
  const labels = document.getElementById('labels');
  labels.textContent = '';
  renderer.setScissorTest(true);
  entries.forEach((entry, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    entries.forEach((e) => (e.body.root.visible = e === entry));
    placeCamera(entry, cw / ch);
    renderer.setViewport(col * cw, h - (row + 1) * ch, cw, ch);
    renderer.setScissor(col * cw, h - (row + 1) * ch, cw, ch);
    renderer.render(scene, camera);
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = entry.cell.label;
    label.style.left = `${col * cw + 6}px`;
    label.style.top = `${row * ch + 6}px`;
    labels.appendChild(label);
  });
  renderer.setScissorTest(false);
}

function showStats(entries) {
  const s = entries[0].stats;
  const avg = entries.reduce((a, e) => a + e.stats.updateMs, 0) / entries.length;
  document.getElementById('stats').textContent =
    `sheet=${sheetName}  per cat: ${s.meshes} meshes, ${s.tris} tris, build ${s.buildMs.toFixed(1)} ms, update ${avg.toFixed(3)} ms`;
  return { sheet: sheetName, meshes: s.meshes, tris: s.tris, buildMs: s.buildMs, updateMs: avg };
}

function runLive() {
  // Real-time preview for people: a cat walks a circle and cycles through postures.
  const body = createCatBody(CAST[Number(params.get('cast') ?? 0) % CAST.length]);
  scene.add(body.root);
  const pose = defaultPose();
  let time = 0;
  let yaw = 0;
  const entry = { cell: { cam: 'three', zoom: 1.6 }, body };
  renderer.setAnimationLoop(() => {
    const cycle = Math.floor(time / 4) % (POSTURES.length + 3);
    const moving = cycle >= POSTURES.length;
    pose.posture = moving ? 'stand' : POSTURES[cycle];
    pose.speed = moving ? [0.5, 1.5, 3.2][cycle - POSTURES.length] : 0;
    pose.turnRate = moving ? pose.speed / 1.2 : 0;
    yaw += pose.turnRate * DT;
    body.root.rotation.y = yaw;
    body.root.position.x += Math.sin(yaw) * pose.speed * DT;
    body.root.position.z += Math.cos(yaw) * pose.speed * DT;
    body.update(DT, pose, { time, groundY: 0 });
    time += DT;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    placeCamera(entry, w / h);
    renderer.render(scene, camera);
    window.__ready = true;
  });
}


// ------------------------------------------------------------------------------------------- contract check

// Exercises the CatBody contract with a seeded torture sequence and reports problems as data.
function runContract() {
  const problems = [];
  const note = (msg) => {
    if (problems.length < 60 && !problems.includes(msg)) problems.push(msg);
  };
  let seed = 12345;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pickOne = (arr) => arr[Math.floor(rnd() * arr.length)];
  const ANCHORS = ['head', 'mouth', 'nose', 'crown', 'back', 'rump', 'tailTip', 'pawFL', 'pawFR', 'chest'];
  const actionNames = Object.keys(ACTIONS);

  function script(steps) {
    // The same pseudo-random pose sequence every time it is called with a fresh seed.
    const out = [];
    const pose = defaultPose();
    let hold = 0;
    let action = null;
    for (let i = 0; i < steps; i++) {
      if (hold-- <= 0) {
        hold = 20 + Math.floor(rnd() * 90);
        pose.posture = pickOne(POSTURES);
        pose.speed = pose.posture === 'stand' && rnd() < 0.6 ? rnd() * 4.2 : pose.posture === 'crouch' && rnd() < 0.5 ? rnd() * 0.5 : 0;
        pose.turnRate = pose.speed > 0 ? (rnd() - 0.5) * 5 : 0;
        pose.stalk = pose.posture === 'crouch' ? rnd() : 0;
        pose.tail = pickOne(TAIL_MOODS);
        pose.ears = pickOne(EAR_MOODS);
        pose.eyeOpen = rnd();
        pose.pupil = rnd();
        pose.mouthOpen = rnd() < 0.2 ? rnd() : 0;
        pose.purr = rnd() < 0.3 ? rnd() : 0;
        pose.arousal = rnd();
        pose.wiggle = rnd() < 0.2 ? rnd() : 0;
        pose.lean = rnd() < 0.2 ? rnd() * 2 - 1 : 0;
        pose.carrying = rnd() < 0.15;
        pose.asleep = (pose.posture === 'curl' || pose.posture === 'side') && rnd() < 0.5;
        pose.lookAt = rnd() < 0.6 ? { x: (rnd() - 0.5) * 6, y: rnd() * 2, z: (rnd() - 0.5) * 6 } : null;
        pose.petted = rnd() < 0.2 ? { zone: pickOne(['head', 'chin', 'cheek', 'back', 'rump', 'belly', 'tail', 'paw']), point: { x: 0, y: 0.2, z: 0.1 }, pressure: rnd(), liking: rnd() * 2 - 1 } : null;
        pose.jump = rnd() < 0.15 ? { phase: pickOne(['prep', 'air', 'land']), t: rnd(), vy: (rnd() - 0.5) * 6, pitch: (rnd() - 0.5) * 1.6, style: pickOne(['hop', 'leap', 'pounce', 'drop']) } : null;
        action = rnd() < 0.5 ? { name: pickOne(actionNames), elapsed: 0, side: pickOne(['L', 'R']), target: rnd() < 0.7 ? { x: (rnd() - 0.5) * 0.6, y: rnd() * 0.6, z: 0.1 + rnd() * 0.4 } : undefined } : null;
      }
      if (action) {
        const def = ACTIONS[action.name];
        action.elapsed += DT;
        pose.action = { name: action.name, t: def.loop ? action.elapsed : Math.min(1, action.elapsed / def.dur), side: action.side, target: action.target, intensity: 1 };
      } else {
        pose.action = null;
      }
      out.push(JSON.parse(JSON.stringify(pose)));
    }
    return out;
  }

  function finiteTree(root, label) {
    root.updateMatrixWorld(true);
    let bad = 0;
    root.traverse((o) => {
      const e = o.matrixWorld.elements;
      for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) bad++;
    });
    if (bad) note(`${label}: ${bad} non-finite matrix elements`);
    return bad === 0;
  }

  function drive(genome, poses, sampleEvery) {
    const body = createCatBody(genome);
    scene.add(body.root);
    body.root.position.set(0, 0, 0);
    const samples = [];
    const v = new THREE.Vector3();
    const before = body.root.matrix.clone();
    let time = 0;
    let ok = true;
    let maxY = -Infinity;
    let minY = Infinity;
    const t0 = performance.now();
    poses.forEach((pose, i) => {
      try {
        body.update(DT, pose, { time, groundY: 0 });
      } catch (err) {
        note(`${genome.id}: update threw at step ${i} (${pose.posture}/${pose.action?.name ?? '-'}): ${err.message}`);
        ok = false;
      }
      time += DT;
      if (i % sampleEvery === 0) {
        for (const name of ANCHORS) {
          let a;
          try {
            a = body.getAnchor(name, v);
          } catch (err) {
            note(`${genome.id}: getAnchor('${name}') threw: ${err.message}`);
            continue;
          }
          if (!a || ![a.x, a.y, a.z].every(Number.isFinite)) note(`${genome.id}: getAnchor('${name}') not finite at step ${i} (${pose.posture})`);
          else {
            samples.push(a.x, a.y, a.z);
            maxY = Math.max(maxY, a.y);
            minY = Math.min(minY, a.y);
            if (Math.hypot(a.x, a.z) > 1.6 * genome.size) note(`${genome.id}: anchor '${name}' is ${Math.hypot(a.x, a.z).toFixed(2)} m from the root at step ${i} (${pose.posture}/${pose.action?.name ?? '-'})`);
          }
        }
        if (!finiteTree(body.root, `${genome.id} step ${i} (${pose.posture}/${pose.action?.name ?? '-'})`)) ok = false;
      }
    });
    const ms = (performance.now() - t0) / poses.length;
    body.root.updateMatrix();
    if (!body.root.matrix.equals(before)) note(`${genome.id}: update() changed root's own transform (position/rotation/scale must be left to the owner)`);
    if (maxY > 1.7 * genome.size) note(`${genome.id}: an anchor went ${maxY.toFixed(2)} m above the ground`);
    if (minY < -0.08) note(`${genome.id}: an anchor went ${(-minY).toFixed(2)} m below the ground`);
    return { body, samples, ms, ok };
  }

  const poses = (seed = 777, script(1500));
  const perf = [];
  const first = [];
  for (const genome of CAST) {
    const r = drive(genome, poses, 25);
    perf.push(r.ms);
    first.push(r);
  }

  // Determinism: a second body with the same genome and the same inputs must end up in the same place.
  seed = 777;
  const again = drive(CAST[0], script(1500), 25);
  const a = first[0].samples;
  const b = again.samples;
  let maxDiff = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
  if (a.length !== b.length || maxDiff > 1e-6) note(`not deterministic: identical inputs gave anchors differing by ${maxDiff.toExponential(2)} m`);

  // Standing dimensions (size 1 genome): about 0.60 m nose to rump, 0.31 m at the shoulder, crown about 0.44 m.
  const ref = createCatBody(makeGenome({ id: 'ref', seed: 5, coat: 'gingerTabby' }));
  scene.add(ref.root);
  const stand = defaultPose();
  for (let i = 0; i < 180; i++) ref.update(DT, stand, { time: i * DT, groundY: 0 });
  ref.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(ref.root);
  const dims = { length: box.max.z - box.min.z, height: box.max.y - box.min.y, width: box.max.x - box.min.x, minY: box.min.y };
  const v = new THREE.Vector3();
  const standAnchors = Object.fromEntries(ANCHORS.map((n) => [n, ref.getAnchor(n, v).toArray().map((x) => +x.toFixed(3))]));
  if (dims.minY < -0.02 || dims.minY > 0.03) note(`standing cat does not rest on the ground: lowest point is at y = ${dims.minY.toFixed(3)}`);
  if (standAnchors.nose[2] < 0.1) note(`nose anchor is not in front of the root (+Z): z = ${standAnchors.nose[2]}`);
  if (standAnchors.tailTip[2] > 0) note(`tail tip anchor is not behind the root: z = ${standAnchors.tailTip[2]}`);
  if (standAnchors.pawFL[0] <= standAnchors.pawFR[0]) note('pawFL should be on the +X side of pawFR (+X is the cat\'s left)');
  if (standAnchors.crown[1] < 0.33 || standAnchors.crown[1] > 0.56) note(`standing crown height ${standAnchors.crown[1]} m is outside 0.33..0.56 (a size-1 cat stands about 0.44 m tall at the top of the head)`);
  const noseToRump = standAnchors.nose[2] - standAnchors.rump[2];
  if (noseToRump < 0.45 || noseToRump > 0.75) note(`nose-to-rump length ${noseToRump.toFixed(2)} m is outside 0.45..0.75 (a size-1 cat is about 0.60 m)`);

  // Picking: rays fired at each anchor from outside should hit the cat.
  const ray = new THREE.Raycaster();
  let hits = 0;
  const zones = new Set();
  const from = new THREE.Vector3();
  for (const name of ['head', 'back', 'rump', 'chest']) {
    const target = ref.getAnchor(name, new THREE.Vector3());
    for (const off of [[0.6, 0.5, 0.6], [-0.6, 0.5, 0.2], [0, 1, 0.01]]) {
      from.set(target.x + off[0], target.y + off[1], target.z + off[2]);
      ray.set(from, target.clone().sub(from).normalize());
      let hit = null;
      try {
        hit = ref.pick(ray);
      } catch (err) {
        note(`pick threw: ${err.message}`);
      }
      if (hit) {
        hits++;
        zones.add(hit.zone);
        if (!hit.point || !Number.isFinite(hit.distance)) note('pick returned a hit without a finite point/distance');
      }
    }
  }
  if (hits < 9) note(`pick missed too often: ${hits}/12 rays aimed at the body hit it`);
  ray.set(new THREE.Vector3(5, 5, 5), new THREE.Vector3(0, 1, 0));
  if (ref.pick(ray)) note('pick reported a hit for a ray pointing away from the cat');

  // Resources and disposal.
  let meshes = 0;
  let tris = 0;
  const materials = new Set();
  const textures = new Set();
  ref.root.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh || o.isLine || o.isPoints) {
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        materials.add(m);
        for (const key of ['map', 'normalMap', 'alphaMap', 'emissiveMap', 'roughnessMap']) if (m[key]) textures.add(m[key]);
      }
      if (o.isMesh && !o.castShadow && o.material.transparent !== true) note(`mesh "${o.name || o.type}" does not cast a shadow`);
    }
  });
  const memBefore = { ...renderer.info.memory };
  for (const r of [...first, again, { body: ref }]) {
    scene.remove(r.body.root);
    try {
      r.body.dispose();
    } catch (err) {
      note(`dispose threw: ${err.message}`);
    }
  }

  const report = {
    ok: problems.length === 0,
    problems,
    updateMsAvg: +(perf.reduce((x, y) => x + y, 0) / perf.length).toFixed(4),
    updateMsMax: +Math.max(...perf).toFixed(4),
    standing: { dims: Object.fromEntries(Object.entries(dims).map(([k, x]) => [k, +x.toFixed(3)])), anchors: standAnchors },
    resources: { meshes, tris: Math.round(tris), materials: materials.size, textures: textures.size },
    pick: { hits, of: 12, zones: [...zones] },
    memoryBeforeDispose: memBefore,
  };
  document.getElementById('stats').textContent = `contract: ${report.ok ? 'OK' : problems.length + ' problem(s)'}  update ${report.updateMsAvg} ms  ${meshes} meshes ${report.resources.tris} tris`;
  const pre = document.createElement('pre');
  pre.style.cssText = 'position:absolute;inset:0;margin:0;padding:12px;overflow:auto;background:#fffaf2;color:#2e2226;font-size:12px';
  pre.textContent = JSON.stringify(report, null, 1);
  document.body.appendChild(pre);
  return report;
}

if (sheetName === 'live') {
  runLive();
} else if (sheetName === 'contract') {
  window.__lab = { contract: runContract() };
  window.__ready = true;
} else {
  const sheet = SHEETS[sheetName];
  if (!sheet) {
    document.getElementById('stats').textContent = `unknown sheet "${sheetName}". Try: ${Object.keys(SHEETS).join(', ')}, live`;
    window.__lab = { error: 'unknown sheet', sheets: Object.keys(SHEETS) };
    window.__ready = true;
  } else {
    const entries = sheet.cells.map(buildCell);
    renderSheet(entries, sheet.cols);
    window.__lab = { sheets: Object.keys(SHEETS), stats: showStats(entries), entries };
    window.addEventListener('resize', () => renderSheet(entries, sheet.cols));
    window.__ready = true;
  }
}
