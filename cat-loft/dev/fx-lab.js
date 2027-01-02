// FX Lab: the toy views and the effects on a plain stand-in loft built from a real Sim's layout solids, stepped
// deterministically and frozen at a readable moment so they can be judged from screenshots.
//   dev/fx-lab.html?scene=<name>&mode=day|evening&cam=close|play[&reduced=1][&live=1]
// Scenes: toys, throw, busy, fx-<effect> (see SCENES), and contact sheets fx-sheetA / fx-sheetB / fx-sheetC.
import * as THREE from 'three';
import { Sim } from '../src/sim/sim.js';
import { createRenderer, addStudioLights } from '../src/view/stage.js';
import { PALETTE } from '../src/view/palette.js';
import { createToyViews } from '../src/view/toys.js';
import { createFx } from '../src/view/fx.js';

const params = new URLSearchParams(location.search);
const sceneName = params.get('scene') ?? 'toys';
const mode = params.get('mode') === 'evening' ? 'evening' : 'day';
const camName = params.get('cam') === 'play' ? 'play' : 'close';
const reduced = params.get('reduced') === '1';
const DT = 1 / 60;
const ZERO = { x: 0, y: 0, z: 0 };

// The game's default view direction: in from the front-right, about 34 degrees down.
const VIEW_YAW = 0.62;
const VIEW_PITCH = (34 * Math.PI) / 180;
function camFor(focus, dist, yaw = VIEW_YAW, pitch = VIEW_PITCH) {
  const c = Math.cos(pitch);
  return { pos: [focus[0] + Math.sin(yaw) * c * dist, focus[1] + Math.sin(pitch) * dist, focus[2] + Math.cos(yaw) * c * dist], target: focus };
}
const PLAY = camFor([0, 0.35, 0], 8.2);

// ---------------------------------------------------------------------------------------------- scenes
// cats: stand-in cats (the fx only read pos, yaw, asleep, pose.posture and genome.size).
// setup(ctx) schedules things with ctx.at(t, fn) / ctx.every(period, t0, t1, fn). The picture is taken at `at`.
const cat = (x, z, yaw = 0.7, posture = 'stand', extra = {}) => ({ x, z, yaw, posture, ...extra });
const one = [cat(0.2, 0.5, 0.75, 'sit')];
const P0 = { x: 0.2, y: 0, z: 0.5 };

const SCENES = {
  toys: {
    real: true,
    at: 1.4,
    focus: [0.2, 0.22, 0.7],
    dist: 2.9,
    setup(ctx) {
      const { sim } = ctx;
      const rest = (kind, x, z, yaw = 0, extra) => {
        const t = sim.toys.spawn(kind, { x, y: 0.2, z }, ZERO, extra);
        t.rot.y = Math.sin(yaw / 2);
        t.rot.w = Math.cos(yaw / 2);
        return t;
      };
      rest('ball', -0.3, 0.75, 0.5);
      rest('yarn', 0.05, 0.9, 2.4);
      rest('mouse', 0.42, 0.85, 2.2);
      rest('treat', 0.2, 1.15);
      rest('treat', -0.12, 1.2);
      const mug = sim.toys.spawn('prop', { x: 0.72, y: 0.3, z: 0.62 }, { x: 0.2, y: 0, z: 0.25 }, { propKind: 'mug', radius: 0.045, height: 0.095, color: '#e9785f' });
      mug.fallen = true;
      sim.toys.addCatnip({ x: 0.62, y: 0, z: 0.25 });
      ctx.every(DT, 0, 99, (t) => {
        sim.pointLaser({ x: -0.3 + Math.sin(t * 2) * 0.05, y: 0, z: 0.35 });
        sim.moveWand({ x: 0.15 + Math.sin(t * 4.2) * 0.3, y: 0.62 + Math.cos(t * 8.4) * 0.04, z: 0.2 });
      });
    },
    panels(cam) {
      if (cam === 'play') return [{ cam: PLAY, fov: 30 }];
      return [
        { rect: [0, 0, 0.64, 1], label: 'floor toys, laser, wand, catnip' },
        { rect: [0.64, 0, 0.36, 0.34], cam: camFor([-2.05, 0.55, -0.94], 1.1, 1.1), label: 'side table: mug, remote' },
        { rect: [0.64, 0.34, 0.36, 0.33], cam: camFor([1.27, 0.78, -1.8], 1.5, 0.2), label: 'sideboard: pencil cup, pot, mug' },
        { rect: [0.64, 0.67, 0.36, 0.33], cam: camFor([-2.3, 1.53, -1.42], 1.0, 1.2), label: 'bookshelf: vase' },
      ];
    },
  },
  throw: {
    real: true,
    at: 1.0,
    focus: [0.3, 0.3, 0.9],
    dist: 2.6,
    setup(ctx) {
      ctx.sim.throwToy('ball', { x: 1.6, y: 0.9, z: 1.5 }, { x: -2.3, y: 1.6, z: -1.3 });
      ctx.sim.throwToy('yarn', { x: -0.6, y: 0.04, z: 1.0 }, ZERO);
    },
    panels() {
      return [
        { rect: [0, 0, 1, 1 / 3], at: 0.3, label: 't = 0.30 s  in flight' },
        { rect: [0, 1 / 3, 1, 1 / 3], at: 0.64, label: 't = 0.64 s  bounce' },
        { rect: [0, 2 / 3, 1, 1 / 3], at: 1.05, label: 't = 1.05 s  rising again' },
      ];
    },
  },
  'fx-shadows': {
    at: 0.5,
    focus: [-0.6, 0.3, 0.3],
    dist: 4.2,
    cats: [cat(0.5, 0.9, 0.9, 'stand'), cat(-0.3, 1.0, 0.3, 'sit'), cat(1.1, 0.2, -0.6, 'loaf'), cat(0.2, 0.0, 1.2, 'stand', { y: 0.55 }), cat(-2.05, 0.4, 1.5, 'sit', { onGround: true }), cat(-1.3, 1.75, 0.4, 'curl', { onGround: true })],
    setup(ctx) {
      const t = ctx.sim.toys;
      t.spawn('ball', { x: -0.9, y: 0.04, z: 0.5 }).resting = true;
      const air = t.spawn('ball', { x: -0.6, y: 0.75, z: 0.1 });
      air.heldBy = 'hand';
      const hi = t.spawn('yarn', { x: -1.0, y: 1.5, z: 0.9 });
      hi.heldBy = 'hand';
      t.spawn('mouse', { x: -1.25, y: 0.04, z: 0.95 }).resting = true;
    },
  },
  'fx-hearts': {
    cats: one,
    at: 2.7,
    setup: (ctx) => ctx.every(0.25, 0, 9, () => ctx.bus.emit('cat:pet', { cat: ctx.cats[0], zone: 'head', liking: 0.8, pos: P0 })),
  },
  'fx-friendship': { cats: one, at: 0.5, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:friendship', { cat: ctx.cats[0], level: 2, prevLevel: 1 })) },
  'fx-swat': { cats: one, at: 0.2, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:swat', { cat: ctx.cats[0], pos: { x: 0.42, y: 0.3, z: 0.72 } })) },
  'fx-emote': {
    at: 0.8,
    focus: [0, 0.3, 0.4],
    dist: 3.4,
    cats: ['alert', 'question', 'heart', 'sleep', 'music', 'anger', 'sparkle', 'hungry', 'dizzy'].map((e, i) => cat(-1.0 + (i % 5) * 0.5 + (i >= 5 ? 0.25 : 0), i >= 5 ? 0.95 : 0.1, 0.6, 'sit', { emote: e })),
    setup: (ctx) => ctx.at(0, () => ctx.cats.forEach((c) => ctx.bus.emit('cat:emote', { cat: c, emote: c.emote, pos: c.pos }))),
  },
  'fx-sleep': { cats: [cat(0.2, 0.5, 0.75, 'loaf', { asleep: true })], at: 4.0, setup() {} },
  'fx-land': {
    cats: [cat(0.2, 0.5, 0.75, 'crouch')],
    at: 0.22,
    setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:land', { cat: ctx.cats[0], pos: P0, impact: 0.9 })),
  },
  'fx-bounce': {
    real: true,
    at: 0.6,
    setup: (ctx) => ctx.sim.throwToy('ball', { x: 0.55, y: 1.1, z: 0.75 }, { x: -0.5, y: -3.5, z: -0.35 }),
  },
  'fx-pounce': {
    cats: [cat(0.0, 0.4, 0.9, 'crouch', { y: 0.12 })],
    at: 0.14,
    setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:pounce', { cat: ctx.cats[0], target: { pos: { x: 0.9, y: 0, z: 1.0 } }, pos: ctx.cats[0].pos })),
  },
  'fx-catch': { cats: one, at: 0.16, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:catch', { cat: ctx.cats[0], toy: null, pos: { x: 0.45, y: 0.06, z: 0.75 } })) },
  'fx-miss': { cats: [cat(0.2, 0.5, 0.75, 'crouch')], at: 0.2, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:miss', { cat: ctx.cats[0], toy: null, pos: { x: 0.45, y: 0.02, z: 0.75 } })) },
  'fx-bite': { cats: one, at: 0.2, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:bite', { cat: ctx.cats[0], what: 'treat', pos: { x: 0.42, y: 0.14, z: 0.72 } })) },
  'fx-lap': { cats: one, at: 0.2, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('cat:lap', { cat: ctx.cats[0], pos: { x: 0.42, y: 0.1, z: 0.72 } })) },
  'fx-scratch': {
    cats: [cat(1.85, 0.2, 1.57, 'rear')],
    focus: [2.05, 0.4, 0.2],
    at: 0.3,
    setup: (ctx) => ctx.every(0.2, 0, 9, () => ctx.bus.emit('cat:scratch', { cat: ctx.cats[0], pos: { x: 2.1, y: 0.5, z: 0.25 } })),
  },
  'fx-catnip': {
    at: 0.45,
    focus: [0.2, 0.12, 0.5],
    setup: (ctx) => ctx.at(0, () => {
      const p = { x: 0.2, y: ctx.sim.world.groundHeight(0.2, 0.5, 1), z: 0.5 };
      ctx.sim.toys.addCatnip(p);
      ctx.bus.emit('catnip:drop', { pos: p });
    }),
  },
  'fx-treat': {
    at: 0.12,
    focus: [0.2, 0.08, 0.5],
    dist: 1.1,
    setup: (ctx) => ctx.at(0, () => {
      const y = ctx.sim.world.groundHeight(0.2, 0.5, 1);
      ctx.sim.toys.spawn('treat', { x: 0.2, y: y + 0.02, z: 0.5 });
      ctx.bus.emit('treat:drop', { pos: { x: 0.2, y, z: 0.5 } });
    }),
  },
  'fx-propland': {
    at: 0.13,
    focus: [0.2, 0.12, 0.5],
    setup: (ctx) => ctx.at(0, () => {
      const prop = ctx.sim.toys.spawn('prop', { x: 0.2, y: 0.07, z: 0.5 }, ZERO, { propKind: 'mug', radius: 0.045, height: 0.095, color: '#e9785f' });
      prop.fallen = true;
      prop.rot.x = 0.6;
      prop.rot.w = 0.8;
      ctx.bus.emit('prop:land', { prop, pos: { ...prop.pos }, speed: 3.5 });
    }),
  },
  'fx-call': { cats: [cat(-0.5, 0.2, 0.9, 'sit')], at: 0.5, focus: [0.2, 0.1, 0.5], dist: 2.4, setup: (ctx) => ctx.at(0, () => ctx.bus.emit('call', { pos: { x: 0.4, y: 0, z: 0.7 } })) },
  'fx-chirp': {
    at: 0.75,
    focus: [-0.3, 1.15, -2.1],
    dist: 2.4,
    yaw: 0.25,
    pitch: 0.2,
    setup: (ctx) => ctx.at(0, () => ctx.bus.emit('bird:chirp', { pos: { ...ctx.sim.bird.pos } })),
  },
};

SCENES.busy = {
  at: 2.6,
  focus: [0.1, 0.3, 0.5],
  dist: 4.4,
  cats: [cat(-0.6, 0.3, 0.7, 'sit'), cat(0.5, 1.0, 0.2, 'loaf', { asleep: true }), cat(1.0, 0.2, -0.5, 'stand'), cat(-0.2, 1.3, 1.6, 'crouch'), cat(1.85, 0.2, 1.57, 'rear'), cat(-1.3, 0.9, 0.9, 'sit')],
  setup(ctx) {
    const { sim, bus, cats } = ctx;
    const emotes = ['alert', 'question', 'heart', 'sleep', 'music', 'anger', 'sparkle', 'hungry', 'dizzy'];
    for (let i = 0; i < 4; i++) sim.toys.spawn(['ball', 'yarn', 'mouse', 'ball'][i], { x: -0.9 + i * 0.6, y: 0.5 + i * 0.2, z: 0.2 + (i % 2) * 0.9 }, { x: 0.6 - i * 0.4, y: 1, z: 0.3 });
    ctx.every(0.25, 0, 9, () => cats.forEach((c, i) => i !== 1 && bus.emit('cat:pet', { cat: c, zone: 'head', liking: 0.9, pos: c.pos })));
    ctx.every(0.45, 1.2, 9, (t) => {
      const k = Math.round(t / 0.45);
      const c = cats[k % cats.length];
      const p = { x: c.pos.x + 0.25, y: 0.1, z: c.pos.z + 0.25 };
      bus.emit('cat:emote', { cat: c, emote: emotes[k % emotes.length], pos: c.pos });
      bus.emit('cat:land', { cat: c, pos: c.pos, impact: 1 });
      bus.emit('cat:catch', { cat: c, toy: null, pos: p });
      bus.emit('cat:bite', { cat: c, what: 'kibble', pos: p });
      bus.emit('cat:lap', { cat: c, pos: p });
      bus.emit('cat:miss', { cat: c, toy: null, pos: p });
      bus.emit('cat:pounce', { cat: c, target: null, pos: c.pos });
      bus.emit('cat:scratch', { cat: cats[4], pos: { x: 2.1, y: 0.5, z: 0.25 } });
      bus.emit('cat:friendship', { cat: c, level: 2, prevLevel: 1 });
      bus.emit('cat:swat', { cat: c, pos: p });
      bus.emit('call', { pos: { x: 0.2, y: 0, z: 1.3 } });
      bus.emit('bird:chirp', { pos: { ...sim.bird.pos } });
      bus.emit('prop:land', { prop: sim.toys.items.find((x) => x.kind === 'prop'), pos: { x: 0.9, y: 0.06, z: 1.4 }, speed: 4 });
      bus.emit('treat:drop', { pos: { x: 0.6, y: 0.02, z: 1.5 } });
      const cp = { x: -0.8 + (k % 3) * 0.7, y: 0.02, z: 1.5 };
      sim.toys.addCatnip(cp);
      bus.emit('catnip:drop', { pos: cp });
    });
    ctx.every(DT, 0, 99, (t) => {
      sim.pointLaser({ x: 0.9 + Math.sin(t * 2) * 0.3, y: 0.02, z: 0.6 });
      sim.moveWand({ x: -0.1 + Math.sin(t * 4.2) * 0.4, y: 0.8, z: 0.7 });
    });
  },
};

const SHEETS = {
  'fx-sheetA': { cols: 3, scenes: ['fx-hearts', 'fx-friendship', 'fx-swat', 'fx-sleep', 'fx-land', 'fx-bounce'] },
  'fx-sheetB': { cols: 3, scenes: ['fx-pounce', 'fx-catch', 'fx-miss', 'fx-bite', 'fx-lap', 'fx-scratch'] },
  'fx-sheetC': { cols: 3, scenes: ['fx-catnip', 'fx-treat', 'fx-propland', 'fx-call', 'fx-chirp', 'fx-emote'] },
};

// ---------------------------------------------------------------------------------------------- stage

const canvas = document.getElementById('c');
const labels = document.getElementById('labels');
const renderer = createRenderer({ canvas, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
renderer.setScissorTest(true);

/** The loft as plain blocks: floor, rug, two walls and one box per collision solid. */
function buildRoom(scene, sim, pal) {
  const made = [];
  const mat = (color) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 });
    made.push(m);
    return m;
  };
  const add = (geo, m, x, y, z) => {
    const o = new THREE.Mesh(geo, m);
    made.push(geo);
    o.position.set(x, y, z);
    o.receiveShadow = true;
    o.castShadow = true;
    scene.add(o);
    return o;
  };
  const room = sim.world.room;
  const floor = add(new THREE.PlaneGeometry(room.width, room.depth).rotateX(-Math.PI / 2), mat(pal.floor), 0, 0, 0);
  floor.castShadow = false;
  add(new THREE.PlaneGeometry(room.width, room.height), mat(pal.wall), 0, room.height / 2, -room.depth / 2).castShadow = false;
  add(new THREE.PlaneGeometry(room.depth, room.height).rotateY(Math.PI / 2), mat(pal.wall), -room.width / 2, room.height / 2, 0).castShadow = false;
  const rug = sim.world.layout.rug;
  if (rug) add(new THREE.BoxGeometry(rug.maxX - rug.minX, rug.y, rug.maxZ - rug.minZ), mat(pal.rug), (rug.minX + rug.maxX) / 2, rug.y / 2, (rug.minZ + rug.maxZ) / 2).castShadow = false;
  const colours = { sofa: pal.sofa, catTree: pal.carpet, scratchPost: pal.sisal, box: pal.cardboard, catBed: pal.cushion, windowSeat: pal.wood, toyBasket: pal.sisal };
  const mats = new Map();
  for (const s of sim.world.solids) {
    if (s.furniture === 'rug') continue;
    const c = colours[s.furniture] ?? (s.soft ? pal.cushion : pal.wood);
    if (!mats.has(c)) mats.set(c, mat(c));
    add(new THREE.BoxGeometry(s.maxX - s.minX, s.maxY - s.minY, s.maxZ - s.minZ), mats.get(c), (s.minX + s.maxX) / 2, (s.minY + s.maxY) / 2, (s.minZ + s.maxZ) / 2);
  }
  return () => made.forEach((x) => x.dispose());
}

/** A stand-in cat: a 0.6 m bean with a 0.19 m head, enough to judge scale and placement. */
function buildCatProxy(scene, c, trash) {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: '#d98b4a', roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.32, 6, 14), fur);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), fur);
  const ear = new THREE.ConeGeometry(0.035, 0.06, 6);
  trash.push(fur, body.geometry, head.geometry, ear);
  const p = c.pose.posture;
  const upright = p === 'sit' || p === 'rear';
  const low = p === 'loaf' || p === 'curl' || p === 'crouch';
  if (upright) {
    body.position.set(0, p === 'rear' ? 0.3 : 0.2, -0.02);
    body.scale.set(1, p === 'rear' ? 1 : 0.75, 1);
  } else {
    body.rotation.x = Math.PI / 2;
    body.position.set(0, low ? 0.11 : 0.24, 0);
  }
  c.headLocal = upright ? [0, p === 'rear' ? 0.62 : 0.43, 0.05] : [0, low ? 0.2 : 0.33, 0.27];
  head.position.set(...c.headLocal);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(ear, fur);
    e.position.set(s * 0.055, 0.09, 0);
    head.add(e);
  }
  g.add(body, head);
  g.traverse((o) => (o.castShadow = true));
  g.position.set(c.pos.x, c.pos.y, c.pos.z);
  g.rotation.y = c.yaw;
  scene.add(g);
}

const total = { particles: 0, shadows: 0, drawCalls: 0, fxDrawCalls: 0, sceneCalls: 0 };

/** Builds one scene, steps it to its moment(s), draws it into rect (x, y, w, h in 0..1 from the top-left), disposes. */
function runScene(name, rect) {
  const def = SCENES[name];
  const scene = new THREE.Scene();
  const pal = PALETTE[mode];
  scene.background = new THREE.Color(pal.background);
  const lights = addStudioLights(scene, { shadowArea: 4 });
  if (mode === 'evening') {
    lights.hemi.color.set(pal.fill);
    lights.hemi.groundColor.set(pal.ground);
    lights.hemi.intensity = 3.2;
    lights.key.color.set(pal.lamp);
    lights.key.intensity = 1.5;
    lights.rim.intensity = 0.2;
  }
  const sim = new Sim({ seed: 1, roster: [] });
  sim.setMode(mode);
  const trash = [];
  const disposeRoom = buildRoom(scene, sim, pal);
  const cats = (def.cats ?? []).map((c, i) => {
    const y = c.onGround ? sim.world.groundHeight(c.x, c.z, 2) : (c.y ?? sim.world.groundHeight(c.x, c.z, 0.05));
    const fake = { id: `lab${i}`, pos: { x: c.x, y, z: c.z }, yaw: c.yaw, asleep: !!c.asleep, pose: { posture: c.posture }, genome: { size: 1 }, emote: c.emote };
    buildCatProxy(scene, fake, trash);
    return fake;
  });
  sim.cats.push(...cats);
  const _h = new THREE.Vector3();
  const anchorOf = (c, anchor, out) => {
    const h = c.headLocal ?? [0, 0.33, 0.27];
    const s = Math.sin(c.yaw);
    const k = Math.cos(c.yaw);
    _h.set(c.pos.x + h[2] * s + h[0] * k, c.pos.y + h[1], c.pos.z + h[2] * k - h[0] * s);
    if (anchor === 'crown') return out.set(_h.x, _h.y + 0.1, _h.z);
    if (anchor === 'mouth') return out.set(_h.x + s * 0.09, _h.y - 0.03, _h.z + k * 0.09);
    if (anchor === 'back') return out.set(c.pos.x, c.pos.y + 0.34, c.pos.z);
    if (anchor.startsWith('paw')) return out.set(c.pos.x + s * 0.2, c.pos.y, c.pos.z + k * 0.2);
    return out.copy(_h);
  };
  const toys = createToyViews({ sim });
  const fx = createFx({ sim, bus: sim.bus, anchorOf });
  fx.setReducedMotion(reduced);
  scene.add(toys.group, fx.group);

  const events = [];
  const ctx = {
    sim,
    bus: sim.bus,
    cats,
    at: (t, fn) => events.push({ t, fn, period: 0, until: t }),
    every: (period, t0, t1, fn) => events.push({ t: t0, fn, period, until: t1 }),
  };
  def.setup(ctx);

  const focus = def.focus ?? [0.25, 0.4, 0.55];
  const baseCam = camName === 'play' ? PLAY : camFor(focus, def.dist ?? 2.5, def.yaw ?? VIEW_YAW, def.pitch ?? VIEW_PITCH);
  const panels = (def.panels ? def.panels(camName) : null) ?? [{}];
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
  const setCam = (p) => {
    const c = p.cam ?? baseCam;
    const [, , rw, rh] = sub(rect, p.rect ?? [0, 0, 1, 1]);
    camera.fov = p.fov ?? 30;
    camera.aspect = (rw * innerWidth) / (rh * innerHeight);
    camera.position.set(...c.pos);
    camera.lookAt(...c.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };
  setCam(panels[0]);
  let time = 0;
  const step = () => {
    for (const e of events) {
      while (e.t <= time + 1e-9 && e.t <= e.until) {
        e.fn(e.t);
        if (!e.period) {
          e.t = Infinity;
          break;
        }
        e.t += e.period;
      }
    }
    if (def.real) sim.update(DT);
    else {
      sim.time += DT;
      sim.toys.update(DT);
    }
    time += DT;
    toys.update(DT, { time: sim.time, camera });
    fx.update(DT, { time: sim.time, camera });
  };
  const draw = (p) => {
    const [rx, ry, rw, rh] = sub(rect, p.rect ?? [0, 0, 1, 1]);
    const W = innerWidth;
    const H = innerHeight;
    setCam(p);
    // a zero-length update so camera-facing things (beam, string, billboards) match this panel's camera
    toys.update(0, { time: sim.time, camera });
    fx.update(0, { time: sim.time, camera });
    renderer.setViewport(rx * W, (1 - ry - rh) * H, rw * W, rh * H);
    renderer.setScissor(rx * W, (1 - ry - rh) * H, rw * W, rh * H);
    renderer.render(scene, camera);
    total.sceneCalls = renderer.info.render.calls;
    const el = document.createElement('div');
    el.className = 'label';
    el.textContent = p.label ?? name;
    el.style.left = `${rx * W + 6}px`;
    el.style.top = `${ry * H + 6}px`;
    labels.appendChild(el);
  };
  for (const p of panels) {
    const until = p.at ?? def.at ?? 1;
    while (time < until - 1e-9) step();
    draw(p);
  }
  // pick check: a ray through each toy's screen position must come back with that toy (or one in front of it)
  {
    const rc = new THREE.Raycaster();
    const v = new THREE.Vector3();
    let hit = 0;
    setCam(panels[0]);
    for (const t of sim.toys.items) {
      v.set(t.pos.x, t.pos.y, t.pos.z).project(camera);
      rc.setFromCamera(new THREE.Vector2(v.x, v.y), camera);
      const r = toys.pick(rc);
      if (r && (r.toy === t || r.distance < camera.position.distanceTo(new THREE.Vector3(t.pos.x, t.pos.y, t.pos.z)))) hit++;
    }
    rc.set(new THREE.Vector3(0, 2.5, 0), new THREE.Vector3(0, 1, 0));
    total.pick = `${hit}/${sim.toys.items.length}${toys.pick(rc) ? ' +false-positive' : ''}`;
  }
  let fxCalls = 0;
  fx.group.traverse((o) => {
    if (o.isMesh && o.visible && (o.geometry.instanceCount === undefined || o.geometry.instanceCount > 0)) fxCalls++;
  });
  const st = fx.stats;
  total.particles = Math.max(total.particles, st.particles);
  total.shadows = Math.max(total.shadows, st.shadows);
  total.fxDrawCalls = Math.max(total.fxDrawCalls, fxCalls);
  total.drawCalls = Math.max(total.drawCalls, total.sceneCalls);
  const api = { scene, camera, sim, toys, fx, step, draw, panels };
  if (params.get('live') === '1') return api;
  toys.dispose();
  fx.dispose();
  disposeRoom();
  trash.forEach((x) => x.dispose());
  lights.key.shadow.map?.dispose();
  return null;
}

function sub(outer, inner) {
  return [outer[0] + inner[0] * outer[2], outer[1] + inner[1] * outer[3], inner[2] * outer[2], inner[3] * outer[3]];
}

try {
  const sheet = SHEETS[sceneName];
  let live = null;
  if (sheet) {
    const rows = Math.ceil(sheet.scenes.length / sheet.cols);
    sheet.scenes.forEach((n, i) => runScene(n, [(i % sheet.cols) / sheet.cols, Math.floor(i / sheet.cols) / rows, 1 / sheet.cols, 1 / rows]));
  } else if (SCENES[sceneName]) {
    live = runScene(sceneName, [0, 0, 1, 1]);
  } else {
    throw new Error(`unknown scene "${sceneName}". Scenes: ${Object.keys(SCENES).concat(Object.keys(SHEETS)).join(', ')}`);
  }
  window.__lab = { scene: sceneName, mode, cam: camName, drawCalls: total.fxDrawCalls, sceneDrawCalls: total.drawCalls, particles: total.particles, shadows: total.shadows, pick: total.pick, scenes: Object.keys(SCENES), sheets: Object.keys(SHEETS) };
  document.getElementById('stats').textContent = `${sceneName} | ${mode} | fx draw calls ${total.fxDrawCalls} | particles ${total.particles} | shadows ${total.shadows} | scene calls ${total.drawCalls}`;
  if (live) {
    const loop = () => {
      live.step();
      labels.textContent = '';
      live.draw(live.panels[0]);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
} catch (err) {
  console.error(err);
}
window.__ready = true;
