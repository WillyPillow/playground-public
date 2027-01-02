// Cat Loft, assembled: simulation, views, camera, input, tools, audio and HUD in one frame loop.
//
// Frame order: gestures -> tools -> sim.update -> cat views, toy views, fx, room -> camera rig -> audio -> HUD -> render.
// The simulation runs behind the title screen (the cats are alive before Play); tools act only after Play and
// while no HUD panel is open.
import * as THREE from 'three';
import { createRenderer } from './view/stage.js';
import { createCameraRig } from './view/cameraRig.js';
import { createCatView } from './view/catView.js';
import { createToyViews } from './view/toys.js';
import { createFx } from './view/fx.js';
import { createMarkers } from './view/markers.js';
import { createRoomView } from './view/room.js';
import { createRoomView as createRoomStandIn } from './view/roomStandIn.js';
import { createGestures } from './input/gestures.js';
import { createAudio } from './audio/audio.js';
import { createHud } from './ui/hud.js';
import { nextThrowable } from './ui/hud-logic.js';
import { Sim, TREAT_REGEN, CATNIP_COOLDOWN } from './sim/sim.js';
import { loadSave, writeSave, clearSave } from './core/save.js';
import { createAutoQuality } from './core/auto-quality.js';
import { clamp } from './core/math.js';
import { createTools } from './tools/index.js';
import { createOnboarding } from './game/onboarding.js';

const DT_MAX = 0.05;
const STEP = 1 / 60;
const SAVE_EVERY = 20;
/** seconds between two calls, whichever control asks */
const CALL_COOLDOWN = 3;
/** how long a lost WebGL context may stay lost before the player is told */
const CONTEXT_LOST_NOTE_MS = 2000;
/** px of hysteresis on a cat entering or leaving the play band (edge chips) */
const CHIP_HYST = 10;
/** A press this close (px) to a cat's head, back or rump still lands on the cat: cats are small and they move. */
const NEAR_CAT = Object.freeze({ mouse: 24, touch: 40 });
const NEAR_ANCHORS = Object.freeze([['back', 'back'], ['head', 'head'], ['rump', 'rump']]);
const BUBBLE_TIME = 4;
const BUBBLE_AGAIN = 30;
/** Quality ladder for 'auto': pixel ratio cap and shadows, best first. */
const QUALITY = [
  { pr: 2, room: 'high' },
  { pr: 1.5, room: 'high' },
  { pr: 1, room: 'medium' },
  { pr: 1, room: 'low' },
  { pr: 0.75, room: 'low' },
];
const QUALITY_LOW = 3;

function showFatal(mount, text) {
  const el = document.createElement('div');
  el.className = 'loft-fatal';
  el.setAttribute('role', 'alert');
  el.textContent = text;
  mount.appendChild(el);
  return el;
}

function debugParams() {
  try {
    return new URLSearchParams(globalThis.location ? globalThis.location.search : '');
  } catch {
    return new URLSearchParams('');
  }
}

/**
 * @param {{ mount: HTMLElement, restored?: object|null, settings?: object|null }} opts
 *   `settings` carries the player's settings into a game that starts without a save (Reset progress).
 */
export function createGame({ mount, restored = null, settings: keptSettings = null } = {}) {
  if (!mount) throw new Error('createGame: mount is required');
  const params = debugParams();
  const win = globalThis;
  const doc = document;

  // ------------------------------------------------------------------------------------------- save and settings
  const hot = win.claude && win.claude.hot;
  const hasRestored = !!restored && typeof restored === 'object' && Object.keys(restored).length > 0;
  const usable = (x) => (x && typeof x === 'object' && x.sim && typeof x.sim === 'object' ? x : null);
  // a non-empty restored state (hot reload in a host) wins over the stored save
  const stored = loadSave();
  const save = (hasRestored ? usable(restored) : null) || usable(stored);
  const settings = { muted: false, volume: 0.8, music: true, modeSetting: 'auto', quality: 'auto', reducedMotion: null };
  // settings outlive progress: they are read from a save that holds nothing else, too
  const settingsFrom = keptSettings || (save && save.settings) || (stored && stored.settings);
  if (settingsFrom && typeof settingsFrom === 'object') {
    const s = settingsFrom;
    if (typeof s.muted === 'boolean') settings.muted = s.muted;
    if (Number.isFinite(s.volume)) settings.volume = clamp(s.volume, 0, 1);
    if (typeof s.music === 'boolean') settings.music = s.music;
    if (s.modeSetting === 'day' || s.modeSetting === 'evening' || s.modeSetting === 'auto') settings.modeSetting = s.modeSetting;
    if (s.quality === 'auto' || s.quality === 'high' || s.quality === 'low') settings.quality = s.quality;
    if (typeof s.reducedMotion === 'boolean') settings.reducedMotion = s.reducedMotion;
  }
  // debug switches (never needed in production)
  if (params.get('quality')) settings.quality = params.get('quality');
  if (params.get('mode')) settings.modeSetting = params.get('mode');
  const seed = Number(params.get('seed')) || (save && Number.isFinite(save.seed) ? save.seed : 1 + Math.floor(Math.random() * 1e6));

  // ------------------------------------------------------------------------------------------- renderer
  let renderer;
  try {
    renderer = createRenderer({});
    if (!renderer.getContext()) throw new Error('no WebGL context');
  } catch (err) {
    console.warn('[cat-loft] WebGL is unavailable', err);
    const el = showFatal(mount, 'Cat Loft needs WebGL to draw the loft, and this browser or device does not offer it. Try another browser, or switch hardware acceleration on.');
    win.__ready = true;
    return { fatal: true, dispose: () => el.remove() };
  }
  const canvas = renderer.domElement;
  canvas.className = 'loft-canvas';
  canvas.setAttribute('aria-label', 'The loft');
  mount.appendChild(canvas);

  // ------------------------------------------------------------------------------------------- simulation and views
  const sim = new Sim({ seed, save: save ? save.sim : null });
  // a returning player (a stored save, not a hot reload) finds the cats rested: needs never pile up while away
  if (save && !hasRestored) sim.director.restForNewSession();
  const bus = sim.bus;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b7cfd6');
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  const rig = createCameraRig({ camera, room: sim.world.room });
  // a glide to a cat never ends with furniture between the camera and the cat
  rig.setOccluder((from, to) => sim.world.blocksSight(from, to));

  // the stand-in room stays available behind a debug switch (?room=standin)
  const ROOM_KIND = params.get('room') === 'standin' ? 'stand-in' : 'room';
  const room = (ROOM_KIND === 'room' ? createRoomView : createRoomStandIn)({ layout: sim.world.layout, mode: sim.env.mode, quality: 'high' });
  scene.add(room.group);
  const catViews = sim.cats.map((cat) => createCatView({ cat }));
  const viewOf = new Map();
  for (const v of catViews) {
    viewOf.set(v.cat, v);
    scene.add(v.root);
  }
  const toyViews = createToyViews({ sim });
  scene.add(toyViews.group);
  const fx = createFx({
    sim,
    bus,
    anchorOf: (cat, name, out) => {
      const v = viewOf.get(cat);
      return v ? v.anchor(name, out) : out.set(cat.pos.x, cat.pos.y + 0.4, cat.pos.z);
    },
  });
  scene.add(fx.group);
  const markers = createMarkers();
  scene.add(markers.group);

  // ------------------------------------------------------------------------------------------- state
  let started = false;
  let paused = false; // by the player (Settings is open) or the debug handle
  let running = false; // the frame loop
  let disposed = false;
  let contextLost = false;
  let raf = 0;
  let lastT = 0;
  let viewW = 1;
  let viewH = 1;
  let pixelRatio = 1;
  let qLevel = 0;
  let saveTimer = 0;
  let insetTimer = 0;
  let noSave = false;
  let focusCatId = null;
  let pointerX = -1;
  let pointerY = -1;
  let currentMode = sim.env.mode;
  let reduced = false;
  let ready = false;
  let lastCallAt = -CALL_COOLDOWN;
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const offs = [];
  const listen = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  // ------------------------------------------------------------------------------------------- audio
  const _proj = { x: 0, y: 0, depth: 1, onScreen: true };
  function locateInto(pos, out) {
    rig.project(pos, _proj);
    const depth = Math.max(0.5, Math.abs(_proj.depth));
    out.pan = clamp((_proj.x / viewW) * 2 - 1, -1, 1) * 0.85;
    out.gain = clamp(0.3 + 0.7 * (rig.stops.play.dist / depth), 0, 1);
    return out;
  }
  const audio = createAudio({ bus, locate: (pos) => locateInto(pos, { pan: 0, gain: 1 }) });
  audio.setMuted(settings.muted);
  audio.setVolume(settings.volume);
  audio.setMusic(settings.music);
  const audioFrame = {
    mode: sim.env.mode,
    cats: sim.cats.map((c) => ({ id: c.id, purr: 0, pan: 0, gain: 1, voice: c.genome.voice, asleep: false })),
  };
  const unlockAudio = () => {
    audio.unlock();
  };
  listen(win, 'pointerup', unlockAudio, true);
  listen(win, 'click', unlockAudio, true);
  listen(win, 'keydown', unlockAudio, true);

  // ------------------------------------------------------------------------------------------- onboarding
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const onboarding = createOnboarding({ bus, saved: save ? save.onboarding : null, returning: !!save, coarse });
  if (params.get('unlock')) onboarding.unlockAll();

  // ------------------------------------------------------------------------------------------- picking (tool context)
  const raycaster = new THREE.Raycaster();
  const _o = { x: 0, y: 0, z: 0 };
  const _d = { x: 0, y: 0, z: 0 };
  const _v = new THREE.Vector3();
  const catHit = { cat: null, view: null, zone: 'back', point: new THREE.Vector3(), distance: 0 };
  const setRay = (x, y) => {
    rig.screenRay(x, y, raycaster.ray.origin, raycaster.ray.direction);
  };
  const nearHit = { zone: 'back', point: new THREE.Vector3(), depth: 0 };
  /** Screen distance (px) from (x, y) to the nearest of a cat's head / back / rump, if under `reach`; fills nearHit. */
  function nearCat(view, x, y, reach) {
    let best = Infinity;
    for (const [name, zone] of NEAR_ANCHORS) {
      view.anchor(name, _v);
      rig.project(_v, _proj);
      if (_proj.depth <= 0) continue;
      const px = Math.hypot(_proj.x - x, _proj.y - y);
      if (px < reach && px < best) {
        best = px;
        nearHit.zone = zone;
        nearHit.point.copy(_v);
        nearHit.depth = _proj.depth;
      }
    }
    return best;
  }
  const ctx = {
    sim,
    rig,
    markers,
    shortSide: () => Math.min(viewW, viewH),
    surfaceAt(x, y) {
      rig.screenRay(x, y, _o, _d);
      return sim.world.raycast(_o, _d, 80);
    },
    floorAt(x, y, out) {
      if (!rig.floorPoint(x, y, out)) return null;
      const r = sim.world.room;
      const cx = clamp(out.x, -r.width / 2 + 0.12, r.width / 2 - 0.12);
      const cz = clamp(out.z, -r.depth / 2 + 0.12, r.depth / 2 - 0.12);
      out.clamped = cx !== out.x || cz !== out.z;
      out.x = cx;
      out.y = 0;
      out.z = cz;
      return out;
    },
    pickCat(x, y, pointerType) {
      setRay(x, y);
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < catViews.length; i++) {
        const hit = catViews[i].pick(raycaster);
        if (hit && hit.distance < bestD) {
          bestD = hit.distance;
          best = catViews[i];
          catHit.zone = hit.zone;
          catHit.point.copy(hit.point);
        }
      }
      if (!best) {
        // fingers are fat and cats are small from across the room: accept a near miss on screen
        let bestPx = pointerType === 'touch' ? NEAR_CAT.touch : NEAR_CAT.mouse;
        for (let i = 0; i < catViews.length; i++) {
          const px = nearCat(catViews[i], x, y, bestPx);
          if (px < bestPx) {
            bestPx = px;
            best = catViews[i];
            bestD = nearHit.depth;
            catHit.zone = nearHit.zone;
            catHit.point.copy(nearHit.point);
          }
        }
      }
      if (!best) return null;
      catHit.cat = best.cat;
      catHit.view = best;
      catHit.distance = bestD;
      return catHit;
    },
    pickOn(view, x, y, pointerType) {
      if (!view) return null;
      setRay(x, y);
      const hit = view.pick(raycaster);
      if (hit) return hit;
      // the same forgiveness as the press that started the stroke
      return nearCat(view, x, y, pointerType === 'touch' ? NEAR_CAT.touch : NEAR_CAT.mouse) < Infinity ? nearHit : null;
    },
    pickToy(x, y) {
      setRay(x, y);
      return toyViews.pick(raycaster);
    },
    /** One call at a time, whoever asks (Space, the bell, a tap on the floor): repeats only teach cats to ignore it. */
    call(point) {
      if (sim.time - lastCallAt < CALL_COOLDOWN) return false;
      lastCallAt = sim.time;
      sim.callCats(point);
      return true;
    },
    followedCat: () => focusCatId,
    refuse(text, point) {
      bus.emit('toast', { text, kind: 'refuse' });
      audio.ui('error');
      markers.pulse(point, 'refuse', 0.45);
    },
    setCursor(css) {
      if (canvas.style.cursor !== css) canvas.style.cursor = css;
    },
    focusCat(id) {
      actions.focusCat(id);
    },
  };
  const tools = createTools(ctx);
  if (onboarding.isLocked(sim.player.tool)) tools.select('hand');

  // ------------------------------------------------------------------------------------------- mode, motion, quality
  const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const calmQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  function themeMode() {
    const attr = doc.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return 'evening';
    if (attr === 'light') return 'day';
    return darkQuery && darkQuery.matches ? 'evening' : 'day';
  }
  function applyMode(immediate = false) {
    const mode = settings.modeSetting === 'auto' ? themeMode() : settings.modeSetting;
    sim.setMode(mode);
    if (mode !== currentMode || immediate) room.setMode(mode, { immediate });
    currentMode = mode;
    mount.setAttribute('data-mode', mode);
  }
  function applyMotion() {
    reduced = settings.reducedMotion === null ? !!(calmQuery && calmQuery.matches) : settings.reducedMotion;
    rig.setReducedMotion(reduced);
    fx.setReducedMotion(reduced);
  }
  if (darkQuery) listen(darkQuery, 'change', () => applyMode());
  if (calmQuery) listen(calmQuery, 'change', applyMotion);
  let themeObserver = null;
  if (typeof MutationObserver === 'function') {
    themeObserver = new MutationObserver(() => applyMode());
    themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // 'auto' quality: the ladder logic lives in core/auto-quality.js (a frame cap is not a slow GPU)
  const autoQuality = createAutoQuality({
    step: (dir) => stepQuality(dir),
    level: () => qLevel,
    restore: (level) => {
      qLevel = clamp(level, 0, QUALITY.length - 1);
      applyQuality();
    },
  });
  function applyQuality() {
    const q = QUALITY[qLevel];
    const next = Math.min(win.devicePixelRatio || 1, q.pr, 2);
    room.setQuality(q.room);
    if (next !== pixelRatio) {
      pixelRatio = next;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(viewW, viewH, false);
    }
  }
  const qualityKey = (level) => `${Math.min(win.devicePixelRatio || 1, QUALITY[level].pr, 2)}|${QUALITY[level].room}`;
  function stepQuality(dir) {
    // skip rungs that change nothing on this display
    const before = qualityKey(qLevel);
    let level = qLevel;
    do level += dir; while (level > 0 && level < QUALITY.length - 1 && qualityKey(level) === before);
    level = clamp(level, 0, QUALITY.length - 1);
    if (qualityKey(level) === before) return false;
    qLevel = level;
    applyQuality();
    return true;
  }
  function setQuality(name) {
    settings.quality = name === 'high' || name === 'low' ? name : 'auto';
    if (settings.quality === 'high') qLevel = 0;
    else if (settings.quality === 'low') qLevel = QUALITY_LOW;
    autoQuality.reset();
    applyQuality();
  }
  function watchFrameTime(realDt) {
    autoQuality.sample(realDt, settings.quality === 'auto');
  }

  // ------------------------------------------------------------------------------------------- HUD
  const hudState = {
    started: false,
    tool: sim.player.tool,
    throwable: sim.player.throwable,
    tools: {
      hand: { enabled: true, cooldown: 0, locked: false, isNew: false },
      laser: { enabled: true, cooldown: 0, locked: false, isNew: false },
      wand: { enabled: true, cooldown: 0, locked: false, isNew: false },
      throw: { enabled: true, cooldown: 0, locked: false, isNew: false },
      treat: { enabled: true, cooldown: 0, locked: false, isNew: false, count: 5, max: 5 },
      catnip: { enabled: true, cooldown: 0, locked: false, isNew: false },
    },
    cats: sim.cats.map((c) => ({
      id: c.id,
      name: c.name,
      coat: c.genome.coat,
      activity: '',
      mood: 'content',
      friendship: 0,
      friendshipProgress: 0,
      needs: c.needs,
      want: null,
      bubble: false,
      screen: { x: 0, y: 0, depth: 1, onScreen: true },
    })),
    moments: { unlocked: -1, total: 0, list: [] },
    mode: sim.env.mode,
    muted: settings.muted,
    volume: settings.volume,
    hint: null,
    focusCatId: null,
    music: settings.music,
    quality: settings.quality,
    reducedMotion: false,
    modeSetting: settings.modeSetting,
    returning: !!save,
  };
  const wants = sim.cats.map(() => ({ want: null, until: 0, again: 0 }));
  const TOOL_NAMES = ['hand', 'laser', 'wand', 'throw', 'treat', 'catnip'];

  function wantOf(cat) {
    if (cat.asleep) return null;
    // the richer simulation knows what a cat is asking for right now
    if (sim.director.bowl.requestedBy === cat) return 'treat';
    if (cat.behaviour === 'visit' || cat.behaviour === 'handNap') return 'pets';
    const n = cat.needs;
    let want = null;
    let low = 0.3;
    if (n.energy < low) { low = n.energy; want = 'rest'; }
    if (n.food < low) { low = n.food; want = 'treat'; }
    if (n.fun < low) { low = n.fun; want = 'play'; }
    if (n.affection < low) { low = n.affection; want = 'pets'; }
    return want;
  }

  function buildHud() {
    const s = hudState;
    const pl = sim.player;
    s.started = started;
    s.tool = pl.tool;
    s.throwable = pl.throwable;
    for (let i = 0; i < TOOL_NAMES.length; i++) {
      const name = TOOL_NAMES[i];
      const t = s.tools[name];
      const o = onboarding.tools[name];
      t.locked = o.locked;
      t.isNew = o.isNew;
    }
    const tr = pl.treats;
    s.tools.treat.count = tr.count;
    s.tools.treat.max = tr.max;
    s.tools.treat.cooldown = tr.count === 0 ? clamp(tr.cooldown / TREAT_REGEN, 0, 1) : 0;
    s.tools.catnip.cooldown = clamp(pl.catnip.cooldown / CATNIP_COOLDOWN, 0, 1);
    for (let i = 0; i < sim.cats.length; i++) {
      const cat = sim.cats[i];
      const h = s.cats[i];
      h.activity = cat.activity;
      h.mood = cat.mood;
      h.friendship = cat.friendship.level;
      h.friendshipProgress = cat.friendship.progress;
      const w = wants[i];
      const want = wantOf(cat);
      if (want !== w.want) {
        w.want = want;
        w.until = want ? sim.time + BUBBLE_TIME : 0;
        w.again = sim.time + BUBBLE_AGAIN;
      } else if (want && sim.time > w.again) {
        w.until = sim.time + BUBBLE_TIME;
        w.again = sim.time + BUBBLE_AGAIN;
      }
      h.want = want;
      h.bubble = started && !!want && sim.time < w.until;
      catViews[i].anchor('crown', _v);
      _v.y += 0.1;
      const sc = rig.project(_v, h.screen);
      // In view = the body (not the ear tips) inside the band the HUD leaves free, with a little hysteresis so
      // a cat on the edge does not flicker: no chip is ever drawn on top of a cat, and a cat hidden under
      // the dock gets one.
      catViews[i].anchor('back', _v);
      rig.project(_v, _proj);
      const pad = h.inView ? -CHIP_HYST : CHIP_HYST;
      h.inView = _proj.depth > 0 && _proj.x >= insets.left + pad && _proj.x <= viewW - insets.right - pad && _proj.y >= insets.top + pad && _proj.y <= viewH - insets.bottom - pad;
      sc.onScreen = h.inView;
      if (sc.depth <= 0) {
        sc.x = viewW - sc.x;
        sc.y = viewH - sc.y;
      } else if (!h.inView) {
        // the chip points at the body
        sc.x = _proj.x;
        sc.y = _proj.y;
      }
    }
    const m = sim.moments;
    if (m.count !== s.moments.unlocked) {
      s.moments.list = m.list();
      s.moments.unlocked = m.count;
      s.moments.total = m.total;
    }
    s.mode = sim.env.mode;
    s.muted = settings.muted;
    s.volume = settings.volume;
    s.music = settings.music;
    s.quality = settings.quality;
    s.reducedMotion = reduced;
    s.modeSetting = settings.modeSetting;
    s.hint = started ? onboarding.hint : null;
    s.focusCatId = focusCatId;
  }

  const floorTmp = { x: 0, y: 0, z: 0, clamped: false };
  const hoverEv = { x: 0, y: 0, dx: 0, dy: 0, vx: 0, vy: 0, pointerType: 'mouse', buttons: 0, claim: 'none' };
  // where the mouse really is, wherever it last moved (over the HUD too): the canvas saw none of that
  let mouseX = -1;
  let mouseY = -1;
  function replayHover() {
    if (mouseX < 0 || !tools.enabled) return;
    const r = canvas.getBoundingClientRect();
    const x = mouseX - r.left;
    const y = mouseY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return;
    pointerX = hoverEv.x = hoverEv.x0 = x;
    pointerY = hoverEv.y = hoverEv.y0 = y;
    tools.handlers.hover(hoverEv);
  }
  const actions = {
    start() {
      if (started) return;
      started = true;
      audio.unlock();
      bus.emit('game:start', {});
      rig.home();
      queueSave();
    },
    selectTool(tool) {
      if (!tools.all[tool] || onboarding.isLocked(tool)) return;
      gestures.cancelAll();
      tools.select(tool);
      replayHover();
      onboarding.select(tool);
      rig.poke();
    },
    cycleThrowable() {
      sim.setThrowable(nextThrowable(sim.player.throwable));
      audio.ui('select');
    },
    lockedTap(tool) {
      audio.ui('error');
      onboarding.lockedTap(tool, performance.now() / 1000);
    },
    setMuted(muted) {
      settings.muted = !!muted;
      audio.setMuted(settings.muted);
      queueSave();
    },
    setVolume(volume) {
      if (!Number.isFinite(volume)) return;
      settings.volume = clamp(volume, 0, 1);
      audio.setVolume(settings.volume);
      queueSave();
    },
    setMusic(on) {
      settings.music = !!on;
      audio.setMusic(settings.music);
      queueSave();
    },
    setMode(mode) {
      if (mode !== 'day' && mode !== 'evening' && mode !== 'auto') return;
      settings.modeSetting = mode;
      applyMode();
      audio.ui('click');
      queueSave();
    },
    setQuality(name) {
      setQuality(name);
      queueSave();
    },
    setReducedMotion(on) {
      settings.reducedMotion = !!on;
      applyMotion();
      queueSave();
    },
    focusCat(id) {
      const cat = id ? sim.catById(id) : null;
      focusCatId = cat ? cat.id : null;
      rig.follow(cat ? () => cat.pos : null);
      rig.poke();
    },
    call() {
      if (!started || hud.isOpen) return;
      const p = pointerX >= 0 ? ctx.floorAt(pointerX, pointerY, floorTmp) : null;
      const at = p || rig.state.focus;
      if (ctx.call(at)) markers.pulse({ x: at.x, y: 0, z: at.z }, 'call', 0.8);
    },
    cameraZoom(dir) {
      rig.zoomBy(dir > 0 ? 0.18 : -0.18, viewW / 2, viewH / 2);
      onboarding.cameraUsed();
    },
    cameraRotate(dir) {
      rig.rotateStep(dir > 0 ? 1 : -1);
      onboarding.cameraUsed();
    },
    cameraHome() {
      focusCatId = null;
      rig.home();
    },
    pause(on) {
      setPaused(!!on);
    },
    resetProgress() {
      // forgets friendships and Moments, as the button says; sound, light and motion settings are not progress
      const kept = { ...settings };
      clearSave();
      noSave = true;
      // start again in place: a reload is not always possible inside a host frame
      setTimeout(() => {
        dispose();
        clearSave();
        writeSave({ settings: kept });
        const fresh = createGame({ mount, restored: null, settings: kept });
        if (fresh && fresh.start) fresh.start();
      }, 0);
    },
  };
  const hud = createHud({ mount, bus, actions });

  // ------------------------------------------------------------------------------------------- input
  const track = (fn) => (ev) => {
    if (ev && ev.pointerType !== 'touch') {
      pointerX = ev.x;
      pointerY = ev.y;
    }
    onboarding.acted();
    fn(ev);
  };
  const th = tools.handlers;
  const gestures = createGestures({
    element: canvas,
    options: { claim: (x, y, pointerType) => tools.claim(x, y, pointerType) },
    handlers: {
      toolDown: track(th.toolDown),
      toolMove: th.toolMove,
      toolUp: th.toolUp,
      toolCancel: th.toolCancel,
      hover: (ev) => {
        pointerX = ev.x;
        pointerY = ev.y;
        th.hover(ev);
      },
      hoverEnd: () => {
        pointerX = pointerY = -1;
        th.hoverEnd();
      },
      tap: track(th.tap),
      doubleTap: th.doubleTap,
      longPress: th.longPress,
      longPressEnd: th.longPressEnd,
      camOrbit: (dx, dy, pointerType) => {
        rig.orbitBy(dx, dy, pointerType);
        if (started) onboarding.cameraUsed();
      },
      camOrbitEnd: (vx, vy) => rig.orbitEnd(vx, vy),
      camZoom: (z, cx, cy) => {
        if (z.ratio !== undefined) rig.pinchBy(z.ratio, cx, cy);
        else rig.zoomBy(z.deltaZ, cx, cy);
        if (started) onboarding.cameraUsed();
      },
      camHome: () => actions.cameraHome(),
    },
  });

  // ------------------------------------------------------------------------------------------- resize
  function resize() {
    viewW = Math.max(1, mount.clientWidth);
    viewH = Math.max(1, mount.clientHeight);
    // browser zoom or another monitor changes devicePixelRatio: re-derive the buffer scale, not the cached one
    pixelRatio = Math.min(win.devicePixelRatio || 1, QUALITY[qLevel].pr, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(viewW, viewH, false);
    const ins = hud.getInsets();
    insets.top = ins.top;
    insets.right = ins.right;
    insets.bottom = ins.bottom;
    insets.left = ins.left;
    rig.resize(viewW, viewH, insets);
    gestures.invalidateRect();
  }
  function checkInsets() {
    const ins = hud.getInsets();
    if (ins.top !== insets.top || ins.bottom !== insets.bottom || ins.left !== insets.left || ins.right !== insets.right
      || mount.clientWidth !== viewW || mount.clientHeight !== viewH) resize();
  }
  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      resize();
      if (!running && ready) render(); // keep the picture right while paused in the background
    });
    resizeObserver.observe(mount);
  } else listen(win, 'resize', resize);

  // ------------------------------------------------------------------------------------------- save
  function snapshot() {
    return { seed, sim: sim.serialize(), settings: { ...settings }, onboarding: onboarding.serialize(), savedAt: Date.now() };
  }
  function saveNow() {
    saveTimer = 0;
    if (noSave || disposed) return false;
    // a visitor who never pressed Play has no progress: saving here would make them "returning" next time
    if (!started && !save) return false;
    return writeSave(snapshot());
  }
  function queueSave() {
    saveTimer = Math.max(saveTimer, SAVE_EVERY - 1);
  }
  if (hot && typeof hot.snapshot === 'function') {
    try {
      hot.snapshot(() => snapshot());
    } catch (err) {
      console.warn('[cat-loft] could not register the hot snapshot', err);
    }
  }
  for (const type of ['cat:friendship', 'moment']) offs.push(bus.on(type, queueSave));

  // ------------------------------------------------------------------------------------------- frame
  const viewEnv = { time: 0, camera };
  const roomEnv = { time: 0, camera, wallFade: rig.wallFade, bird: sim.bird, sunPatch: null };
  const sunPatches = { day: sim.world.sunPatch('day'), evening: sim.world.sunPatch('evening') };

  function setPaused(on) {
    if (on === paused) return;
    paused = on;
    if (started) bus.emit(on ? 'game:pause' : 'game:resume', {});
    if (on) gestures.cancelAll();
  }

  /** One step of everything except drawing. `light` skips audio and the HUD (used while fast-forwarding). */
  function advance(dt, light = false) {
    const active = started && !paused && !hud.isOpen;
    if (tools.enabled && !active) gestures.cancelAll();
    const woke = active && !tools.enabled;
    tools.setEnabled(active);
    // back from a panel (or just started): the pointer has not moved, so tell the tool where it is, or the
    // laser dot and the hidden cursor stay missing until the next mouse move
    if (woke) replayHover();
    if (!paused) {
      tools.update(dt);
      sim.setCamera(camera.position); // where the player watches from: what a cat looks at when it looks at you
      sim.update(dt);
      for (let i = 0; i < catViews.length; i++) catViews[i].update(dt, sim.time, reduced);
      viewEnv.time = sim.time;
      toyViews.update(dt, viewEnv);
      fx.update(dt, viewEnv);
    }
    roomEnv.time = sim.time;
    roomEnv.sunPatch = sunPatches[sim.env.mode];
    room.update(dt, roomEnv);
    markers.update(dt, sim.time);
    rig.update(dt);
    scene.background.copy(room.background);
    let hearts = 0;
    for (let i = 0; i < sim.cats.length; i++) hearts += sim.cats[i].friendship.level;
    onboarding.update(active ? dt : 0, { tool: sim.player.tool, hearts });
    if (light) return;
    if (!paused) {
      audioFrame.mode = sim.env.mode;
      for (let i = 0; i < sim.cats.length; i++) {
        const cat = sim.cats[i];
        const a = audioFrame.cats[i];
        a.purr = cat.pose.purr;
        a.asleep = cat.asleep;
        locateInto(cat.pos, a);
      }
      audio.update(dt, audioFrame);
    }
    buildHud();
    hud.update(hudState);
  }

  function render() {
    if (contextLost || disposed) return;
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      win.__ready = true;
    }
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const real = (now - lastT) / 1000;
    lastT = now;
    if (!(real > 0)) return;
    gestures.frame(now);
    advance(Math.min(real, DT_MAX));
    render();
    watchFrameTime(Math.min(real, 0.25));
    saveTimer += real;
    if (saveTimer >= SAVE_EVERY) saveNow();
    insetTimer += real;
    if (insetTimer > 0.4) {
      insetTimer = 0;
      checkInsets();
    }
  }
  function startLoop() {
    if (running || disposed) return;
    running = true;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  // page lifecycle
  function onVisibility() {
    if (doc.hidden) {
      stopLoop();
      gestures.cancelAll();
      audio.suspend();
      saveNow();
    } else {
      audio.resume();
      autoQuality.warm(1.5);
      startLoop(); // lastT is reset, so the time away is not simulated
    }
  }
  listen(win, 'pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mouseX = e.clientX;
    mouseY = e.clientY;
  }, { capture: true, passive: true });
  listen(doc, 'visibilitychange', onVisibility);
  listen(win, 'pagehide', () => saveNow());
  // A lost WebGL context usually comes back by itself within a moment. If it does not, say so: otherwise the
  // player is left with a working HUD over an empty picture.
  let lostNote = null;
  let lostTimer = 0;
  const clearLost = () => {
    clearTimeout(lostTimer);
    lostTimer = 0;
    if (lostNote) lostNote.remove();
    lostNote = null;
  };
  listen(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    clearLost();
    lostTimer = setTimeout(() => {
      if (contextLost && !disposed) lostNote = showFatal(mount, 'The picture was lost. It may come back by itself; if it does not, reload the page to bring the loft back.');
    }, CONTEXT_LOST_NOTE_MS);
  });
  listen(canvas, 'webglcontextrestored', () => {
    contextLost = false;
    clearLost();
    resize();
  });
  offs.push(clearLost);

  // ------------------------------------------------------------------------------------------- boot
  function dispose() {
    if (disposed) return;
    stopLoop();
    disposed = true;
    for (const off of offs.splice(0)) off();
    if (resizeObserver) resizeObserver.disconnect();
    if (themeObserver) themeObserver.disconnect();
    gestures.dispose();
    hud.dispose();
    audio.dispose();
    onboarding.dispose();
    for (const v of catViews) v.dispose();
    toyViews.dispose();
    fx.dispose();
    markers.dispose();
    room.dispose();
    renderer.dispose();
    canvas.remove();
    if (win.__catloft && win.__catloft.game === game) win.__catloft = undefined;
  }

  const game = {
    sim,
    rig,
    hud,
    audio,
    tools,
    onboarding,
    settings,
    actions,
    room: ROOM_KIND,
    get started() {
      return started;
    },
    get running() {
      return running;
    },
    get paused() {
      return paused;
    },
    start: () => actions.start(),
    save: saveNow,
    snapshot,
    dispose,
  };

  const _screen = { x: 0, y: 0, depth: 1, onScreen: true };
  win.__catloft = {
    game,
    sim,
    rig,
    /** Advances the simulation and the views by `seconds` in 1/60 s steps, then draws once. */
    step(seconds = STEP) {
      const n = Math.max(1, Math.round(seconds / STEP));
      for (let i = 0; i < n; i++) {
        // The frame loop re-reads the HUD's bands a few times a second of real time. Scripted time has no
        // real time passing, so re-read them here; otherwise edge chips and framing lag behind the HUD.
        checkInsets();
        advance(STEP, i < n - 1);
      }
      render();
      lastT = performance.now();
      return sim.time;
    },
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    start: () => actions.start(),
    setTool(name) {
      onboarding.unlockThrough(name);
      actions.selectTool(name);
      return sim.player.tool;
    },
    /** Screen position (CSS px in the canvas) of a cat's body, by id, or of a world point. */
    screenOf(what) {
      let p = what;
      if (typeof what === 'string') {
        const cat = sim.catById(what);
        const v = cat && viewOf.get(cat);
        if (!v) return null;
        p = v.anchor('back', _v);
      }
      if (!p) return null;
      rig.project(p, _screen);
      return { x: _screen.x, y: _screen.y, onScreen: _screen.onScreen };
    },
    stats() {
      const info = renderer.info.render;
      return {
        fps: Math.round(1000 / Math.max(1, autoQuality.frameMs)),
        frameMs: autoQuality.frameMs,
        drawCalls: info.calls,
        triangles: info.triangles,
        pixelRatio,
        quality: settings.quality,
        qualityLevel: qLevel,
        shadows: QUALITY[qLevel].room !== 'low',
        room: ROOM_KIND,
      };
    },
  };

  resize();
  applyMotion();
  applyMode(true);
  setQuality(settings.quality);
  // settle the first pose before the first picture, then start the clock
  rig.goToStop('room', undefined, { duration: 0 });
  advance(STEP);
  render();
  if (doc.hidden) audio.suspend();
  else startLoop();
  return game;
}
