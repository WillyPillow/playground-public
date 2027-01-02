// The toolbar as the tutorial (controls-and-ux recommendation 6): one new verb at a time, driven by what the
// player has actually done. Listens on the bus, never pauses anything, and is saved with the game.

const ORDER = ['hand', 'laser', 'throw', 'wand', 'treat', 'catnip'];
/** Seconds of active play after the previous unlock before the next tool opens anyway. */
const FALLBACK = { laser: 25, throw: 30, wand: 35, treat: 40, catnip: 60 };
const NAMES = { laser: 'Laser pointer', throw: 'Toys to throw', wand: 'Feather wand', treat: 'Treats', catnip: 'Catnip' };
const HINTS = {
  hand: { touch: 'Rub a cat to pet it', mouse: 'Press on a cat and rub to pet it' },
  laser: { touch: 'Touch and drag the dot', mouse: 'Move the dot like prey' },
  throw: { touch: 'Tap the floor to throw', mouse: 'Click the floor to throw' },
  wand: { touch: 'Sweep fast to make it fly', mouse: 'Sweep fast to make it fly' },
  treat: { touch: 'Tap the floor to drop a treat', mouse: 'Click the floor to drop a treat' },
  catnip: { touch: 'Tap to sprinkle catnip', mouse: 'Click to sprinkle catnip' },
};
const CAMERA_HINT = { touch: 'Two fingers: turn and zoom', mouse: 'Right-drag: turn. Wheel: zoom' };
const HINT_RETURN = 6;

/**
 * @param {{ bus: { on: Function, emit: Function }, saved?: object|null, returning?: boolean, coarse?: boolean }} opts
 */
export function createOnboarding({ bus, saved = null, returning = false, coarse = false }) {
  const input = coarse ? 'touch' : 'mouse';
  /** @type {Record<string, { locked: boolean, isNew: boolean }>} */
  const tools = {};
  for (const t of ORDER) tools[t] = { locked: t !== 'hand', isNew: false };
  /** lessons finished, by tool (and 'camera') */
  const done = { hand: false, laser: false, throw: false, wand: false, treat: false, catnip: false, camera: false };
  let unlocked = 1;
  let sinceUnlock = 0;
  let activeTime = 0;
  let idle = HINT_RETURN; // the first hint shows at once
  let cameraHintLeft = 0;
  let cameraHintShown = false;
  let lastLockedTap = null;
  let lastLockedTapAt = -10;
  let hint = null;
  let tool = 'hand';
  let petCount = 0;
  const offs = [];

  const s = saved && typeof saved === 'object' ? saved : null;
  if (s && s.done && typeof s.done === 'object') for (const k in done) done[k] = !!s.done[k];
  if ((s && s.onboarded) || (returning && !s)) {
    unlocked = ORDER.length;
  } else if (s && Number.isFinite(s.unlocked)) {
    unlocked = Math.max(1, Math.min(ORDER.length, Math.round(s.unlocked)));
  }
  for (let i = 0; i < ORDER.length; i++) tools[ORDER[i]].locked = i >= unlocked;
  if (s && Number.isFinite(s.activeTime)) activeTime = s.activeTime;

  function unlockNext(announce = true) {
    if (unlocked >= ORDER.length) return null;
    const name = ORDER[unlocked++];
    tools[name].locked = false;
    tools[name].isNew = true;
    sinceUnlock = 0;
    if (announce) bus.emit('toast', { text: `New toy! ${NAMES[name]}`, kind: 'tip' });
    return name;
  }
  /** Opens every tool up to and including `name`. */
  function unlockThrough(name) {
    const i = ORDER.indexOf(name);
    while (unlocked <= i) unlockNext();
  }
  const next = () => (unlocked < ORDER.length ? ORDER[unlocked] : null);
  const finish = (name) => {
    if (!done[name]) {
      done[name] = true;
      idle = 0;
    }
  };

  const on = (type, fn) => offs.push(bus.on(type, fn));
  on('cat:pet', (e) => {
    finish('hand');
    if (e && e.liking > 0) petCount++;
    // "first bliss": a couple of seconds of strokes the cat liked
    if (petCount >= 8 && next() === 'laser') unlockNext();
  });
  on('laser:on', () => { idle = 0; });
  on('cat:pounce', () => {
    if (tool === 'laser') finish('laser');
    if (next() === 'throw') unlockNext();
  });
  on('toy:throw', () => finish('throw'));
  on('cat:catch', (e) => {
    if (e && e.toy && next() === 'wand') unlockNext();
  });
  on('cat:bat', (e) => {
    if (e && e.toy && next() === 'wand') unlockNext();
  });
  on('wand:swish', () => finish('wand'));
  on('treat:drop', () => finish('treat'));
  on('catnip:drop', () => finish('catnip'));
  on('cat:friendship', (e) => {
    if (e && e.level >= 2 && next() === 'treat') unlockNext();
  });

  return {
    tools,
    get hint() {
      return hint;
    },
    get unlockedCount() {
      return unlocked;
    },
    get allUnlocked() {
      return unlocked >= ORDER.length;
    },
    isLocked(name) {
      return !!(tools[name] && tools[name].locked);
    },
    /** The player selected a tool. */
    select(name) {
      tool = name;
      if (tools[name]) tools[name].isNew = false;
      idle = HINT_RETURN; // show how the new tool works straight away
    },
    /** A locked slot was tapped: the second tap on the same slot within 4 s opens the next tool at once. */
    lockedTap(name, time = activeTime) {
      if (lastLockedTap === name && time - lastLockedTapAt < 4) {
        lastLockedTap = null;
        return unlockNext();
      }
      lastLockedTap = name;
      lastLockedTapAt = time;
      return null;
    },
    /** The camera was moved by the player. */
    cameraUsed() {
      done.camera = true;
      cameraHintLeft = 0;
    },
    /** Any deliberate input: hides the hint for a while. */
    acted() {
      idle = 0;
    },
    unlockAll() {
      while (unlocked < ORDER.length) unlockNext(false);
      for (const t of ORDER) tools[t].isNew = false;
    },
    unlockThrough,
    /**
     * @param {number} dt seconds of active play (0 while paused or behind a panel)
     * @param {{ tool: string, hearts: number }} state hearts = the sum of all friendship levels
     */
    update(dt, state) {
      tool = state.tool;
      if (dt > 0) {
        activeTime += dt;
        idle += dt;
        const n = next();
        if (n) {
          sinceUnlock += dt;
          if (sinceUnlock >= FALLBACK[n]) unlockNext();
          else if (n === 'catnip' && state.hearts >= 5) unlockNext();
        }
        if (!done.camera && !cameraHintShown && activeTime > 40) {
          cameraHintShown = true;
          cameraHintLeft = 6;
        }
        if (cameraHintLeft > 0) cameraHintLeft -= dt;
      }
      if (cameraHintLeft > 0) hint = CAMERA_HINT[input];
      else if (!done[tool] && idle >= HINT_RETURN && HINTS[tool]) hint = HINTS[tool][input];
      else hint = null;
    },
    serialize() {
      return { onboarded: unlocked >= ORDER.length, unlocked, done: { ...done }, activeTime: Math.round(activeTime) };
    },
    dispose() {
      for (const off of offs.splice(0)) if (typeof off === 'function') off();
    },
  };
}
