// HUD lab: mounts the real HUD over a stand-in scene and drives it with mock HudState fixtures.
//   ?state=title|play|newtool|card|journal|settings|toasts|busy   &mode=day|evening
// Every action callback is logged to the console as "[action] name [args]" and recorded in window.__actions.
import { createHud } from '../src/ui/hud.js';
import { Emitter } from '../src/core/events.js';
import { TOOLS, THROWABLES } from '../src/sim/types.js';

const params = new URLSearchParams(location.search);
const which = params.get('state') || 'play';
const mode = params.get('mode') === 'evening' ? 'evening' : 'day';
const mount = document.getElementById('app');
const scene = document.getElementById('scene');
const bus = new Emitter();

const COATS = {
  miso: { pattern: 'tabby', base: '#e39a45', secondary: '#b9682a', tertiary: '#fff1dc', eye: '#6fae5a', nose: '#e58f8f', pads: '#e9a3a3' },
  pixel: { pattern: 'tuxedo', base: '#2f2a30', secondary: '#2f2a30', tertiary: '#fff6e6', eye: '#e9b44c', nose: '#d88a8a', pads: '#c97f86' },
  bean: { pattern: 'point', base: '#eadbc4', secondary: '#7a5a48', tertiary: '#fff6e6', eye: '#4fb3bf', nose: '#a8736a', pads: '#c49a90' },
};
const cat = (id, name, extra) => ({
  id, name, coat: COATS[id], activity: 'sitting on the rug', mood: 'content', friendship: 0, friendshipProgress: 0.2,
  needs: { energy: 0.8, food: 0.6, fun: 0.8, affection: 0.8 }, want: null, bubble: false, ...extra,
});
const MOMENTS = [
  ['first-purr', 'First purr', 'Rubbed until the motor started.', 'Something about a good rub'],
  ['first-pounce', 'First pounce', 'Wiggle, wiggle, launch.', 'Something about the red dot'],
  ['caught-dot', 'Caught the dot', 'It was under the paw. Then it was not.', 'Let them win once'],
  ['first-fetch', 'First fetch', 'Brought it all the way back.', 'Throw it for a friend'],
  ['first-treat', 'First treat', 'Crunch.', 'Something tasty'],
  ['belly-trap', 'Belly trap', 'It looked like an invitation.', 'Not every belly is an offer'],
  ['gravity', 'Gravity check', 'The mug was in the way.', 'Something on the shelf'],
  ['zoomies', 'Zoomies', 'Three laps of the loft at midnight speed.', 'Something leafy'],
  ['fits-sits', 'If I fits I sits', 'The box was exactly the right size.', 'Something about boxes'],
  ['where', 'Where did it go', 'Stared at the wall for a while.', 'Turn the dot off mid-chase'],
  ['slow-blink', 'Slow blink', 'I love you, in cat.', 'Hold still and look'],
  ['gift', 'A gift', 'A slightly damp toy mouse.', 'Come back another day'],
];
const moments = (n) => ({
  unlocked: n, total: 25,
  list: Array.from({ length: 25 }, (_, i) => {
    const m = MOMENTS[i % MOMENTS.length];
    return { id: i < MOMENTS.length ? m[0] : `${m[0]}-${i}`, title: m[1], text: m[2], hint: m[3], unlocked: i < n, catName: i < n ? ['Miso', 'Pixel', 'Bean'][i % 3] : null };
  }),
});
const tools = (open, extra = {}) => {
  const t = {};
  for (const name of TOOLS) t[name] = { enabled: true, cooldown: 0, locked: !open.includes(name), ...(extra[name] || {}) };
  if (!t.treat.locked && t.treat.count === undefined) { t.treat.count = 3; t.treat.max = 5; }
  return t;
};

const base = {
  started: true, tool: 'hand', throwable: 'ball', tools: tools(TOOLS), mode, modeSetting: mode, muted: false, volume: 0.8, music: true, quality: 'auto',
  hint: null, focusCatId: null, moments: moments(3),
  cats: [
    cat('miso', 'Miso', { friendship: 2, friendshipProgress: 0.62, mood: 'happy', activity: 'purring on the rug', want: 'pets' }),
    cat('pixel', 'Pixel', { friendship: 1, friendshipProgress: 0.2, mood: 'playful', activity: 'watching the red dot' }),
    cat('bean', 'Bean', { friendship: 0, friendshipProgress: 0.05, mood: 'sleepy', activity: 'napping in the box', want: 'rest' }),
  ],
};
const FIXTURES = {
  title: () => ({ ...base, started: false }),
  play: () => ({ ...base, tools: tools(['hand', 'laser', 'throw']), hint: 'Rub to pet', moments: moments(1) }),
  newtool: () => ({ ...base, tool: 'laser', tools: tools(['hand', 'laser', 'throw'], { throw: { isNew: true } }), hint: 'New toy', moments: moments(2) }),
  card: () => ({ ...base, tool: 'treat', focusCatId: 'miso' }),
  journal: () => ({ ...base, moments: moments(7) }),
  settings: () => ({ ...base }),
  toasts: () => ({ ...base, tool: 'throw', throwable: 'yarn', moments: moments(4) }),
  busy: () => ({
    ...base, tool: 'catnip', tools: tools(TOOLS, { catnip: { cooldown: 0.6, enabled: false }, treat: { count: 0, max: 5, enabled: false } }),
    hint: 'The jar refills by itself. Try another toy while you wait.', moments: moments(12),
    cats: [
      cat('miso', 'Sir Reginald Fluffington III', { friendship: 5, friendshipProgress: 1, mood: 'hungry', activity: 'staring at the treat pouch as if it owes him money', want: 'treat', bubble: true }),
      cat('pixel', 'Captain Marmalade', { friendship: 3, friendshipProgress: 0.4, mood: 'grumpy', activity: 'knocking the pencil cup off the desk, slowly', want: 'play', bubble: true }),
      cat('bean', 'Bean the Unstoppable', { friendship: 1, friendshipProgress: 0.8, mood: 'scared', activity: 'hiding behind the sofa', offscreen: true }),
    ],
  }),
};
const state = (FIXTURES[which] || FIXTURES.play)();
mount.setAttribute('data-mode', mode);

// Blobs standing in for the cats; their rects give the HUD the projected head positions.
const SPOTS = [[40, 62], [66, 50], [18, 74]];
const blobs = state.cats.map((c, i) => {
  const b = document.createElement('div');
  b.className = 'cat';
  b.style.cssText = `left:${SPOTS[i][0]}%;top:${SPOTS[i][1]}%;background:${c.coat.base}`;
  if (c.offscreen) b.style.left = '118%';
  scene.append(b);
  return b;
});
function project() {
  state.cats.forEach((c, i) => {
    const r = blobs[i].getBoundingClientRect();
    const x = r.left + r.width * 0.07;
    const y = r.top - r.height * 0.4;
    c.screen = { x, y, onScreen: x > 0 && x < innerWidth && y > 0 && y < innerHeight };
  });
}

// Actions: log them all, and apply the obvious ones to the mock state so behaviour can be checked.
const log = [];
const apply = {
  start: () => { state.started = true; bus.emit('game:start', {}); },
  selectTool: (tool) => { if (state.tools[tool] && !state.tools[tool].locked) { state.tool = tool; state.tools[tool].isNew = false; } },
  cycleThrowable: () => { state.throwable = THROWABLES[(THROWABLES.indexOf(state.throwable) + 1) % THROWABLES.length]; },
  setMuted: (m) => { state.muted = !!m; },
  setVolume: (x) => { state.volume = x; },
  setMusic: (on) => { state.music = !!on; },
  setMode: (m) => { state.modeSetting = m; state.mode = m === 'auto' ? 'day' : m; },
  setQuality: (q) => { state.quality = q; },
  setReducedMotion: (on) => { state.reducedMotion = !!on; },
  focusCat: (id) => { state.focusCatId = id; },
  resetProgress: () => { for (const c of state.cats) { c.friendship = 0; c.friendshipProgress = 0; } state.moments = moments(0); },
  lockedTap: () => {},
};
const names = ['start', 'selectTool', 'cycleThrowable', 'call', 'setMuted', 'setVolume', 'setMusic', 'setMode', 'setQuality', 'setReducedMotion', 'focusCat', 'cameraHome', 'cameraRotate', 'cameraZoom', 'resetProgress', 'pause', 'lockedTap'];
const actions = {};
for (const name of names) {
  actions[name] = (...args) => {
    log.push([name, ...args]);
    console.log(`[action] ${name} ${JSON.stringify(args)}`);
    if (apply[name]) apply[name](...args);
  };
}

const hud = createHud({ mount, bus, actions });
let frozen = false;
function frame() {
  if (!frozen) { project(); hud.update(state); }
  requestAnimationFrame(frame);
}
project();
hud.update(state);

if (which === 'card') document.getElementById('hud-cat-miso').click();
if (which === 'journal') hud.open('journal');
if (which === 'settings') hud.open('settings');
hud.update(state);
requestAnimationFrame(frame);

Object.assign(window, { __hud: hud, __state: state, __bus: bus, __actions: log, __freeze: (on) => { frozen = !!on; } });
const fontsReady = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve();
fontsReady.then(() => {
  // Toasts start once the page has settled, so a screenshot always catches the first one.
  if (which === 'toasts') {
    bus.emit('moment', { id: 'first-fetch', title: 'First fetch', text: 'Brought it all the way back.' });
    bus.emit('toast', { text: 'Tap the toy again to swap it', kind: 'tip' });
  }
  if (which === 'busy') bus.emit('moment', { id: 'gravity', title: 'Gravity check, with eye contact', text: 'The mug was in the way.' });
  requestAnimationFrame(() => { window.__ready = true; });
});
