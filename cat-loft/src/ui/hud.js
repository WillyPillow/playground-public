// The HUD: a DOM layer of sticker-like controls over the full-screen canvas.
//
//   const hud = createHud({ mount, bus, actions });
//   hud.update(state)   every frame; diffs against what is on screen and touches the DOM only where it differs
//   hud.getInsets()     { top, right, bottom, left } in CSS px: the bands the HUD occupies
//   hud.isOpen          true while the title screen, the journal or settings cover the scene
//   hud.dispose()
//
// The HUD never implements game behaviour. It calls `actions.*` (all optional) and shows what `state` says.

import {
  TOOL_ORDER, TOOL_META, THROW_NAMES, LEVEL_NAMES, NEXT_TEASER, MOOD_WORDS, WANT_WORDS,
  nextThrowable, deriveWant, takeToast, edgeChip, quant, isDark,
} from './hud-logic.js';

/**
 * Fields the HUD reads BEYOND HudState in src/sim/types.js. All are optional: the HUD works without them,
 * but the features named here stay off.
 *
 * @typedef {Object} HudStateExtras
 * @property {boolean} [music]            music on (Settings switch). Default true.
 * @property {'auto'|'high'|'low'} [quality]   Settings choice. Default 'auto'.
 * @property {boolean} [reducedMotion]    Settings switch; also stills the HUD's own motion. Default: the system preference.
 * @property {'day'|'evening'|'auto'} [modeSetting]   what the player chose in Settings; `mode` stays the look in effect. Default: `mode`.
 * @property {boolean} [returning]        a save exists: the title pill reads "come back" instead of "come in".
 *
 * Per tool, on state.tools[tool] (next to enabled, cooldown, count):
 * @typedef {Object} HudToolExtras
 * @property {boolean} [locked]   not unlocked yet: dim silhouette slot. A tap calls actions.lockedTap(tool) instead of selectTool.
 * @property {boolean} [isNew]    just unlocked and not used yet: the slot pops and pulses until it is selected.
 * @property {number} [max]       capacity when `count` is given (pips in the context strip). Default 5.
 *
 * Per cat, on state.cats[i]:
 * @typedef {Object} HudCatExtras
 * @property {'play'|'treat'|'pets'|'rest'|null} [want]   what it wants now (chip badge, card line, bubble icon).
 *                                        When the field is absent the HUD derives it from `needs` (emptiest need under 0.3).
 * @property {boolean} [bubble]           show the thought bubble over its head right now (the game owns the 4 s timing).
 * @property {{ x: number, y: number, onScreen?: boolean }} [screen]
 *                                        its head projected into #app, CSS px from the top-left corner. Keep reporting
 *                                        x / y when it is outside the view (mirror them if it is behind the camera) and
 *                                        set onScreen false: the HUD then shows an edge chip pointing at it.
 *
 * Extra optional action: actions.lockedTap(tool) - a locked dock slot was tapped.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  hand: '<path class="f-surface" d="M8 13.5V6a1.5 1.5 0 0 1 3 0V4.5a1.5 1.5 0 0 1 3 0V6a1.5 1.5 0 0 1 3 0v8.5a6.5 6.5 0 0 1-6.5 6.5H10a6 6 0 0 1-4.7-2.3l-1.6-2.4a1.6 1.6 0 0 1 2.5-2L8 15.5z"/><path d="M11 6v5M14 6v5"/>',
  laser: '<path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle class="f-laser" cx="12" cy="12" r="3.6"/>',
  wand: '<path d="M3.5 20.5l8-8"/><path class="f-feather" d="M10.5 13.5c-.6-5.200 3.200-9.500 10-10 .500 6.800-3.800 10.600-10 10z"/><path d="M11.500 12.500l5.500-5.500"/>',
  ball: '<circle class="f-ball" cx="12" cy="12" r="8.500"/><path d="M5 8.500c4.500 2.200 9.500 2.200 14 0M12 14.500v3"/><circle class="f-ink" cx="12" cy="13.500" r="1.500"/>',
  yarn: '<circle class="f-yarn" cx="11.500" cy="11.500" r="8"/><path d="M5 8c4 .5 8.500 3.500 11 9M4 13c3.500-.5 7 1.500 9 6M9.500 4c3 1.500 7.500 5 9.500 9M17.500 17.500c1.500 2 3.500 2.500 4.500 1.500"/>',
  mouse: '<path class="f-mouse" d="M2.500 16.500c1-5 4.500-8 9-8s7.500 3 8 8z"/><circle class="f-mouse" cx="9" cy="8.500" r="2.800"/><path d="M19.500 16c2.500 0 3-2.500 2-4"/><circle class="f-ink" cx="6.200" cy="13.300" r="1"/>',
  treat: '<path class="f-treat" d="M2.500 12c3-4.800 9-5.500 13.500-1.800l4.500-3.200v10l-4.500-3.200c-4.500 3.700-10.500 3-13.500-1.800z"/><circle class="f-ink" cx="7" cy="11.300" r="1"/>',
  catnip: '<path d="M12 21.500V10"/><path class="f-leaf" d="M12 10.500c-4.500 0-6.500-3-6.500-7 4.500 0 6.500 3 6.500 7zM12 10.500c4.500 0 6.500-3 6.500-7-4.500 0-6.500 3-6.500 7zM12 17c-3.500 0-5-2-5.500-5 3.500 0 5 2 5.500 5zM12 17c3.500 0 5-2 5.500-5-3.500 0-5 2-5.500 5z"/>',
  journal: '<path class="f-surface" d="M5 4.500h11.500a2.500 2.500 0 0 1 2.500 2.500v13H7.500a2.500 2.500 0 0 1-2.500-2.500z"/><path d="M5 17.500a2.500 2.500 0 0 1 2.500-2.500H19"/><path class="f-accent" d="M12 6.300l1 2 2.200.3-1.600 1.600.4 2.200-2-1-2 1 .4-2.200-1.600-1.600 2.200-.3z"/>',
  soundOn: '<path class="f-surface" d="M3.500 9.500v5h3.500l5 4V5.500l-5 4z"/><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.300a8 8 0 0 1 0 11.400"/>',
  soundOff: '<path class="f-surface" d="M3.500 9.500v5h3.500l5 4V5.500l-5 4z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>',
  menu: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle class="f-accent" cx="16" cy="7" r="2.500"/><circle class="f-accent" cx="8" cy="17" r="2.500"/>',
  sun: '<circle class="f-accent" cx="12" cy="12" r="4.200"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800"/>',
  moon: '<path class="f-accent" d="M20 14.300A8.300 8.300 0 1 1 9.700 4a6.600 6.600 0 0 0 10.300 10.300z"/>',
  rotL: '<path d="M4.500 12a7.500 7.500 0 1 0 2.400-5.500L4.500 8.800"/><path d="M4.500 4.300v4.500H9"/>',
  rotR: '<path d="M19.500 12a7.500 7.500 0 1 1-2.400-5.500l2.400 2.300"/><path d="M19.500 4.300v4.500H15"/>',
  home: '<path class="f-surface" d="M6 10.500V19.500h12V10.500L12 5.500z"/><path d="M3.500 12L12 5l8.500 7M10.500 19.500V15h3v4.500"/>',
  plus: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500l5 5M10.500 8v5M8 10.500h5"/>',
  minus: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500l5 5M8 10.500h5"/>',
  bell: '<path class="f-accent" d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15z"/><path d="M10 20.500a2 2 0 0 0 4 0M12 3v2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10.200a4.200 4.200 0 0 1 7.500-2.600 4.200 4.200 0 0 1 7.500 2.600C19.500 15.400 12 20 12 20z"/>',
  star: '<path class="f-ink" d="M12 3.500l2.600 5.300 5.900.9-4.300 4.100 1 5.800-5.200-2.800-5.200 2.800 1-5.800L3.500 9.700l5.900-.9z"/>',
  bulb: '<path d="M9.500 17.500h5M10.500 20.500h3M12 3.500a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2v1.100h5v-1.100c0-.8.400-1.500 1-2A6 6 0 0 0 12 3.500z"/>',
  paw: '<circle class="f-ink" cx="6" cy="11" r="2.100"/><circle class="f-ink" cx="10" cy="6.500" r="2.200"/><circle class="f-ink" cx="15" cy="6.500" r="2.200"/><circle class="f-ink" cx="18.500" cy="11" r="2.100"/><path class="f-ink" d="M12.300 11c3 0 5.200 2.800 5.200 5.300 0 2-1.500 3.200-3.200 3.200-1 0-1.400-.5-2-.5s-1 .5-2 .5c-1.700 0-3.200-1.200-3.200-3.200 0-2.500 2.200-5.300 5.200-5.300z"/>',
  zzz: '<path d="M4.500 6h6.500l-6.500 7.500h6.500M14 12h5.500L14 18.500h5.500"/>',
  swap: '<path d="M5 8.500h13l-3.500-3.500M19 15.500H6l3.500 3.500"/>',
  next: '<path d="M8 5l8 7-8 7"/>',
  question: '<path d="M8.500 9a3.500 3.500 0 1 1 5.300 3c-1.200.7-1.800 1.400-1.800 2.800"/><circle class="f-ink" cx="12" cy="18.500" r="1.200"/>',
  info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500"/><circle class="f-ink" cx="12" cy="7.800" r="1.200"/>',
};
const WANT_ICON = { play: 'yarn', treat: 'treat', pets: 'heart', rest: 'zzz' };

function icon(name, extra) {
  // Path data above is written with fixed decimals for readability; strip the padding zeros on the way out.
  const body = ICONS[name].replace(/(\.\d)00/g, '$1');
  return `<svg class="hud-i${extra ? ' ' + extra : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

function el(tag, attrs, html) {
  const node = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const val = attrs[k];
    if (val === false || val == null) continue;
    if (k === 'class') node.className = val;
    else if (k === 'text') node.textContent = val;
    else node.setAttribute(k, val === true ? '' : val);
  }
  if (html) node.innerHTML = html;
  return node;
}

/** A small front-facing cat face built from the coat, with eyes that follow the mood. */
function catFace(coat, mood) {
  const c = coat || {};
  const base = c.base || '#d9a05b';
  const second = c.secondary || base;
  const third = c.tertiary || '#fff6e6';
  const eye = c.eye || '#7fb069';
  const nose = c.nose || '#e58f8f';
  const pads = c.pads || nose;
  const ink = isDark(base) ? '#fff3df' : '#3b2a33';
  const pat = c.pattern || 'solid';
  let marks = '';
  if (pat === 'tabby') marks = `<path d="M20 9v6M15 10.500l1.500 5M25 10.500l-1.500 5M6.500 22h4M6.500 26h4M33.500 22h-4M33.500 26h-4" stroke="${second}" stroke-width="2.200" stroke-linecap="round" fill="none"/>`;
  else if (pat === 'tuxedo' || pat === 'bicolor') marks = `<path d="M20 12c2 4 7 7 7 13 0 5-3 9-7 9s-7-4-7-9c0-6 5-9 7-13z" fill="${third}"/>`;
  else if (pat === 'calico' || pat === 'tortie') marks = `<path d="M6 16c3-6 8-8 13-7-1 5-3 9-8 11z" fill="${second}"/><path d="M34 24c-1 6-5 9-10 10 0-5 2-9 6-11z" fill="${third}"/>`;
  else if (pat === 'point') marks = `<ellipse cx="20" cy="25" rx="8" ry="7" fill="${second}"/>`;
  else if (pat === 'spotted') marks = `<g fill="${second}"><circle cx="12" cy="15" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="28" cy="15" r="2"/><circle cx="9" cy="24" r="1.800"/><circle cx="31" cy="24" r="1.800"/></g>`;
  const earFill = pat === 'point' ? second : base;
  let eyes;
  if (mood === 'sleepy') eyes = `<path d="M10.500 21q3 2.400 6 0M23.500 21q3 2.400 6 0" stroke="${ink}" stroke-width="1.800" stroke-linecap="round" fill="none"/>`;
  else if (mood === 'happy' || mood === 'content') eyes = `<path d="M10.500 22q3-3.400 6 0M23.500 22q3-3.400 6 0" stroke="${ink}" stroke-width="1.800" stroke-linecap="round" fill="none"/>`;
  else {
    const pr = mood === 'playful' || mood === 'scared' || mood === 'curious' ? 2.3 : 1.5;
    eyes = `<g><circle cx="13.500" cy="21" r="3.400" fill="${eye}" stroke="${ink}" stroke-width="1"/><circle cx="26.500" cy="21" r="3.400" fill="${eye}" stroke="${ink}" stroke-width="1"/>`
      + `<ellipse cx="13.500" cy="21" rx="${pr}" ry="2.600" fill="#2b2430"/><ellipse cx="26.500" cy="21" rx="${pr}" ry="2.600" fill="#2b2430"/>`
      + `<circle cx="14.600" cy="19.800" r=".9" fill="#fff6e6"/><circle cx="27.600" cy="19.800" r=".9" fill="#fff6e6"/></g>`;
    if (mood === 'grumpy') eyes += `<path d="M9.500 16.500l7 2M30.500 16.500l-7 2" stroke="${ink}" stroke-width="1.800" stroke-linecap="round"/>`;
  }
  const mouthInk = (pat === 'tuxedo' || pat === 'bicolor') ? (isDark(third) ? '#fff3df' : '#3b2a33') : (pat === 'point' ? (isDark(second) ? '#fff3df' : '#3b2a33') : ink);
  const mouth = mood === 'hungry'
    ? `<path d="M17 28q3 2.500 6 0" stroke="${mouthInk}" stroke-width="1.400" stroke-linecap="round" fill="none"/><ellipse cx="20" cy="30" rx="1.800" ry="2" fill="${pads}"/>`
    : `<path d="M20 27.500q-2 2-4 .5M20 27.500q2 2 4 .5" stroke="${mouthInk}" stroke-width="1.400" stroke-linecap="round" fill="none"/>`;
  return (`<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">`
    + `<path d="M6.500 19L7.500 6.500l10 6.500zM33.500 19L32.500 6.500l-10 6.500z" fill="${earFill}" stroke="${earFill}" stroke-width="2" stroke-linejoin="round"/>`
    + `<path d="M9.500 15l.8-5.500 4.700 3z M30.500 15l-.8-5.500-4.700 3z" fill="${pads}"/>`
    + `<ellipse cx="20" cy="23.500" rx="15" ry="12.500" fill="${base}"/>${marks}${eyes}`
    + `<path d="M18.300 25h3.400l-1.700 2.200z" fill="${nose}" stroke="${nose}" stroke-width="1" stroke-linejoin="round"/>${mouth}</svg>`).replace(/(\.\d)00/g, '$1');
}

const coatKey = (c) => (c ? `${c.pattern}|${c.base}|${c.secondary}|${c.tertiary}|${c.eye}` : '');
const FORM_CONTROL = /^(INPUT|SELECT|TEXTAREA)$/;
// Only the events that can START a gesture are stopped. Moves and releases pass through, so a drag that began on the
// canvas and ends over a HUD sticker still reaches a game that listens on window instead of capturing the pointer.
const STOP_EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick', 'contextmenu'];

/**
 * @param {{ mount: HTMLElement, bus?: { on: Function }, actions?: Record<string, Function> }} opts
 */
export function createHud({ mount, bus, actions } = {}) {
  if (!mount) throw new Error('createHud: mount is required');
  const act = (name, ...args) => {
    const fn = actions && actions[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (err) {
      console.error(`[hud] action "${name}" threw`, err);
      return undefined;
    }
  };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const cancel = (id) => { clearTimeout(id); timers.delete(id); };
  const offs = [];
  const listen = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  /** What is on screen now. update() compares the incoming state with this, never with the DOM. */
  const v = {
    started: null, mode: null, muted: null, volume: null, music: null, quality: null, calm: null, modeSetting: null, returning: null,
    tool: null, throwable: null, hint: undefined, focus: undefined, unlocked: -1, total: -1, unseen: 0, catsKey: '',
    ctxKey: '', tools: {}, cats: new Map(),
  };
  let last = null;            // the latest state handed to update()
  let sheet = null;           // 'journal' | 'settings' | null
  let sheetOpener = null;
  let cardCat = null;         // id of the cat whose card is open
  let titleUp = true;
  let startAskedAt = 0;
  let localHint = null;
  let localHintTimer = 0;
  let layoutDirty = true;
  let W = 0;
  let H = 0;
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const band = { left: 0, top: 0, right: 0, bottom: 0 };
  let cardBox = null;
  let zoomBox = null;
  const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)') : null;

  // ------------------------------------------------------------------------------------------- build
  const root = el('div', { class: 'hud', 'data-hud': '' });
  const main = el('div', { class: 'hud-main' });
  const world = el('div', { class: 'hud-world', 'aria-hidden': 'true' });
  const edges = el('div', { class: 'hud-world' });

  const catsBox = el('div', { class: 'hud-cats', role: 'group', 'aria-label': 'Cats', hidden: true });

  const sys = el('div', { class: 'hud-sys' });
  const journalBtn = el('button', { type: 'button', class: 'hud-sticker hud-round hud-journal', id: 'hud-journal-btn', hidden: true },
    `${icon('journal')}<span class="hud-count"></span><span class="hud-badge" hidden></span>`);
  const countEl = journalBtn.querySelector('.hud-count');
  const badgeEl = journalBtn.querySelector('.hud-badge');
  const modeBtn = el('button', { type: 'button', class: 'hud-sticker hud-round hud-mode', id: 'hud-mode-btn', hidden: true });
  const soundBtn = el('button', { type: 'button', class: 'hud-sticker hud-round hud-sound', id: 'hud-sound-btn' });
  const menuBtn = el('button', { type: 'button', class: 'hud-sticker hud-round hud-menu', id: 'hud-menu-btn', 'aria-label': 'Settings and pause', title: 'Settings', hidden: true }, icon('menu'));
  sys.append(journalBtn, modeBtn, soundBtn, menuBtn);

  const toasts = el('div', { class: 'hud-toasts' });
  const toastBtn = el('button', { type: 'button', class: 'hud-sticker hud-toast', hidden: true },
    '<span class="hud-toast-ico"></span><span><span class="hud-toast-title"></span><span class="hud-toast-sub"></span></span>');
  const toastIco = toastBtn.querySelector('.hud-toast-ico');
  const toastTitle = toastBtn.querySelector('.hud-toast-title');
  const toastSub = toastBtn.querySelector('.hud-toast-sub');
  toasts.append(toastBtn);
  const live = el('div', { class: 'hud-sr', 'aria-live': 'polite', role: 'status' });

  const hintEl = el('div', { class: 'hud-sticker hud-hint', hidden: true });

  const dock = el('div', { class: 'hud-sticker hud-dock', role: 'toolbar', 'aria-label': 'Toys', hidden: true });
  /** @type {Record<string, { btn: HTMLElement, ico: HTMLElement, count: HTMLElement, fresh: HTMLElement, swap: HTMLElement, cd: HTMLElement }>} */
  const toolEls = {};
  TOOL_ORDER.forEach((tool, i) => {
    const btn = el('button', { type: 'button', class: 'hud-tool', id: `hud-tool-${tool}`, 'data-tool': tool, 'aria-pressed': 'false' },
      `<span class="hud-tool-cd" hidden></span><span class="hud-tool-ico">${icon(tool === 'throw' ? 'ball' : tool)}</span>`
      + `<span class="hud-tool-key" aria-hidden="true">${i + 1}</span><span class="hud-tool-count" hidden></span>`
      + `<span class="hud-tool-new" hidden></span><span class="hud-tool-swap" hidden>${icon('swap')}</span>`);
    toolEls[tool] = {
      btn, ico: btn.querySelector('.hud-tool-ico'), count: btn.querySelector('.hud-tool-count'),
      fresh: btn.querySelector('.hud-tool-new'), swap: btn.querySelector('.hud-tool-swap'), cd: btn.querySelector('.hud-tool-cd'),
    };
    v.tools[tool] = { locked: null, spent: null, isNew: null, cd: -1, count: undefined, label: '' };
    dock.append(btn);
  });

  const callBtn = el('button', { type: 'button', class: 'hud-sticker hud-round hud-call', id: 'hud-call-btn', 'aria-label': 'Call the cats', title: 'Call the cats', hidden: true },
    `${icon('bell')}<span class="hud-call-key" aria-hidden="true">Space</span>`);
  const ctx = el('div', { class: 'hud-sticker hud-ctx', hidden: true },
    '<span class="hud-ctx-ico"></span><span class="hud-ctx-label"></span><span class="hud-pips" hidden></span><span class="hud-bar" hidden><i></i></span><span class="hud-ctx-next" hidden></span>');
  const ctxIco = ctx.querySelector('.hud-ctx-ico');
  const ctxLabel = ctx.querySelector('.hud-ctx-label');
  const ctxPips = ctx.querySelector('.hud-pips');
  const ctxBar = ctx.querySelector('.hud-bar');
  const ctxNext = ctx.querySelector('.hud-ctx-next');

  const cam = el('div', { class: 'hud-cam', role: 'group', 'aria-label': 'Camera', hidden: true });
  const camDefs = [
    ['in', 'plus', 'Zoom in', () => act('cameraZoom', 1)],
    ['out', 'minus', 'Zoom out', () => act('cameraZoom', -1)],
    ['left', 'rotL', 'Turn left', () => act('cameraRotate', -1)],
    ['home', 'home', 'Reset the view', () => act('cameraHome')],
    ['right', 'rotR', 'Turn right', () => act('cameraRotate', 1)],
  ];
  const camFns = new Map();
  for (const [key, ico, label, fn] of camDefs) {
    const b = el('button', { type: 'button', class: `hud-sticker hud-round hud-cam-${key}`, id: `hud-cam-${key}`, 'aria-label': label, title: label }, icon(ico));
    camFns.set(b, { fn, repeat: key !== 'home' });
    cam.append(b);
  }
  const keysEl = el('div', { class: 'hud-sticker hud-keys', hidden: true }, '<span><kbd>Right-drag</kbd>turn</span><span><kbd>Wheel</kbd>zoom</span>');

  const card = el('div', { class: 'hud-sticker hud-card', role: 'group', hidden: true },
    '<div class="hud-card-head"><span class="hud-cat-face"></span><div><div class="hud-card-name"></div><div class="hud-card-doing"></div></div></div>'
    + `<button type="button" class="hud-card-close" id="hud-card-close" aria-label="Close the cat card">${icon('close')}</button>`
    + '<div class="hud-card-row"><span class="hud-hearts"></span><span class="hud-card-level"></span></div>'
    + '<div class="hud-card-progress"><i></i></div>'
    + '<div class="hud-card-row hud-card-want" hidden><span class="hud-card-want-ico"></span><span class="hud-card-want-text"></span></div>'
    + '<div class="hud-card-next"></div>');
  const cardEls = {
    face: card.querySelector('.hud-cat-face'), name: card.querySelector('.hud-card-name'), doing: card.querySelector('.hud-card-doing'),
    hearts: card.querySelector('.hud-hearts'), level: card.querySelector('.hud-card-level'), bar: card.querySelector('.hud-card-progress'),
    want: card.querySelector('.hud-card-want'), wantIco: card.querySelector('.hud-card-want-ico'), wantText: card.querySelector('.hud-card-want-text'),
    next: card.querySelector('.hud-card-next'), close: card.querySelector('.hud-card-close'),
  };
  const cv = { id: null, name: null, faceKey: null, doing: null, lvl: null, p: null, want: undefined };

  main.append(world, catsBox, sys, toasts, hintEl, keysEl, callBtn, ctx, cam, dock, edges, card);

  // Title
  const title = el('div', { class: 'hud-title' },
    '<div class="hud-title-top"><h1 class="hud-wordmark">Cat Loft</h1><p class="hud-sticker hud-tagline">A small loft, and the cats who run it.</p></div>'
    + `<button type="button" class="hud-play" id="hud-play">${icon('paw')}<span class="hud-play-text"></span></button>`);
  const playText = title.querySelector('.hud-play-text');

  // Sheets
  const scrim = el('div', { class: 'hud-scrim', hidden: true });
  const sheetHead = (name, label) => `<div class="hud-sheet-head"><h2 class="hud-sheet-title" id="hud-${name}-title">${label}</h2>`
    + (name === 'journal' ? '<span class="hud-sheet-count"></span>' : '')
    + `<button type="button" class="hud-sheet-close" id="hud-${name}-close" aria-label="Close">${icon('close')}</button></div>`;
  const journal = el('div', { class: 'hud-sheet hud-journal-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hud-journal-title', tabindex: '-1', hidden: true },
    `${sheetHead('journal', 'Moments')}<div class="hud-sheet-body" tabindex="-1"><ul class="hud-tiles"></ul><p class="hud-empty" hidden>Nothing yet. Play with the cats and see what happens.</p></div>`);
  const tiles = journal.querySelector('.hud-tiles');
  const journalCount = journal.querySelector('.hud-sheet-count');
  const journalEmpty = journal.querySelector('.hud-empty');
  const seg = (name, label, options) => `<div class="hud-set"><span class="hud-set-label" id="hud-${name}-label">${label}</span>`
    + `<div class="hud-seg" role="group" aria-labelledby="hud-${name}-label" data-seg="${name}">`
    + options.map(([val, text]) => `<button type="button" id="hud-${name}-${val}" data-value="${val}" aria-pressed="false">${text}</button>`).join('') + '</div></div>';
  const sw = (name, label, note) => `<div class="hud-set"><label class="hud-set-label" for="hud-${name}">${label}${note ? `<span class="hud-set-note">${note}</span>` : ''}</label>`
    + `<span class="hud-switch"><input type="checkbox" role="switch" id="hud-${name}"><span></span></span></div>`;
  const settings = el('div', { class: 'hud-sheet hud-settings-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hud-settings-title', tabindex: '-1', hidden: true },
    `${sheetHead('settings', 'Settings')}<div class="hud-sheet-body" tabindex="-1">`
    + sw('sound', 'Sound')
    + '<div class="hud-set"><label class="hud-set-label" for="hud-volume">Volume</label><input class="hud-range" type="range" id="hud-volume" min="0" max="100" step="1" value="80"></div>'
    + sw('music', 'Music')
    + seg('mode', 'Light', [['day', 'Day'], ['evening', 'Evening'], ['auto', 'Auto']])
    + seg('quality', 'Detail', [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']])
    + sw('motion', 'Reduce motion', 'No shake or camera glides. The cats still move.')
    + '<div class="hud-set"><span class="hud-set-label">Start over<span class="hud-set-note" id="hud-reset-note">Forgets friendships and Moments.</span></span>'
    + '<button type="button" class="hud-sticker hud-reset" id="hud-reset" aria-describedby="hud-reset-note">Reset progress</button></div>'
    + '</div>');
  const soundSw = settings.querySelector('#hud-sound');
  const volumeEl = settings.querySelector('#hud-volume');
  const musicSw = settings.querySelector('#hud-music');
  const motionSw = settings.querySelector('#hud-motion');
  const resetBtn = settings.querySelector('#hud-reset');
  const resetNote = settings.querySelector('#hud-reset-note');
  const segs = { mode: settings.querySelector('[data-seg="mode"]'), quality: settings.querySelector('[data-seg="quality"]') };

  root.append(title, main, scrim, journal, settings, live);
  mount.appendChild(root);

  // ------------------------------------------------------------------------------------------- small renderers
  function setHidden(node, hidden) {
    if (node.hidden !== hidden) node.hidden = hidden;
  }
  function heartsHtml(level) {
    let s = '';
    for (let i = 0; i < 5; i++) s += icon('heart', i < level ? 'is-on' : '');
    return s;
  }
  function renderSound(muted) {
    soundBtn.innerHTML = icon(muted ? 'soundOff' : 'soundOn');
    soundBtn.setAttribute('aria-label', muted ? 'Sound is off. Turn it on' : 'Sound is on. Turn it off');
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.title = muted ? 'Sound off (M)' : 'Sound on (M)';
    soundSw.checked = !muted;
  }
  function renderMode(mode) {
    mount.setAttribute('data-mode', mode);
    modeBtn.innerHTML = icon(mode === 'evening' ? 'moon' : 'sun');
    const to = mode === 'evening' ? 'day' : 'evening';
    modeBtn.setAttribute('aria-label', `It is ${mode}. Switch to ${to}`);
    modeBtn.title = `Switch to ${to}`;
  }
  function renderSeg(name, value) {
    for (const b of segs[name].children) b.setAttribute('aria-pressed', String(b.dataset.value === value));
  }
  function renderPlayText(returning) {
    playText.textContent = `${coarse ? 'Tap' : 'Click'} to come ${returning ? 'back' : 'in'}`;
  }
  function renderMoments(unlocked, total, unseen) {
    countEl.textContent = `${unlocked}/${total}`;
    badgeEl.textContent = String(unseen);
    setHidden(badgeEl, unseen <= 0);
    journalBtn.setAttribute('aria-label', `Moments journal. ${unlocked} of ${total} found${unseen > 0 ? `, ${unseen} new` : ''}`);
    journalBtn.title = 'Moments (J)';
    journalCount.textContent = `${unlocked} of ${total}`;
  }
  function renderHint() {
    const text = localHint || (last && last.hint) || null;
    if (text === v.hint) return;
    v.hint = text;
    if (text) hintEl.textContent = text;
    setHidden(hintEl, !text || !v.started);
  }
  function showLocalHint(text, ms = 2200) {
    localHint = text;
    cancel(localHintTimer);
    localHintTimer = later(() => { localHint = null; renderHint(); }, ms);
    renderHint();
  }

  // ------------------------------------------------------------------------------------------- dock
  function renderTool(tool, s) {
    const t = (s.tools && s.tools[tool]) || { enabled: true, cooldown: 0 };
    const e = toolEls[tool];
    const tv = v.tools[tool];
    const locked = !!t.locked;
    const spent = !locked && t.enabled === false;
    const isNew = !locked && !!t.isNew;
    const count = locked ? undefined : t.count;
    const cd = locked ? 0 : quant(t.cooldown, 40);
    if (locked !== tv.locked) { tv.locked = locked; e.btn.classList.toggle('is-locked', locked); }
    if (spent !== tv.spent) { tv.spent = spent; e.btn.classList.toggle('is-spent', spent); }
    if (isNew !== tv.isNew) {
      const was = tv.isNew;
      tv.isNew = isNew;
      e.btn.classList.toggle('is-new', isNew);
      setHidden(e.fresh, !isNew);
      if (isNew && was !== null) showLocalHint('New toy', 2600);
    }
    if (count !== tv.count) {
      tv.count = count;
      setHidden(e.count, count === undefined);
      if (count !== undefined) e.count.textContent = String(count);
    }
    if (cd !== tv.cd) {
      tv.cd = cd;
      setHidden(e.cd, cd <= 0);
      if (cd > 0) e.cd.style.setProperty('--cd', String(cd));
    }
    const meta = TOOL_META[tool];
    let label = meta.name;
    if (locked) label += ', not open yet';
    else if (tool === 'throw') label = `Throw the ${THROW_NAMES[s.throwable] || 'ball'}${s.tool === 'throw' ? '. Press again to change the toy' : ''}`;
    else if (count !== undefined) label += `, ${count} left`;
    else if (cd > 0) label += ', refilling';
    if (label !== tv.label) {
      tv.label = label;
      e.btn.setAttribute('aria-label', label);
      e.btn.title = locked ? 'Keep playing to open this' : `${meta.name}: ${meta.how}`;
    }
  }
  function renderSelected(tool) {
    for (const name of TOOL_ORDER) {
      const on = name === tool;
      const b = toolEls[name].btn;
      if ((b.getAttribute('aria-pressed') === 'true') !== on) b.setAttribute('aria-pressed', String(on));
    }
    setHidden(toolEls.throw.swap, tool !== 'throw');
  }
  function renderCtx(s) {
    const tool = s.tool;
    const t = (s.tools && s.tools[tool]) || {};
    const max = t.max || 5;
    const cd = quant(t.cooldown, 40);
    const key = `${tool}|${s.throwable}|${t.count}|${max}|${cd}|${v.started}`;
    if (key === v.ctxKey) return;
    v.ctxKey = key;
    const show = !!v.started && tool !== 'hand' && !!TOOL_META[tool];
    setHidden(ctx, !show);
    if (!show) return;
    const isThrow = tool === 'throw';
    const hasPips = t.count !== undefined;
    const hasBar = tool === 'catnip';
    ctxIco.innerHTML = icon(isThrow ? (s.throwable || 'ball') : tool);
    ctxLabel.textContent = isThrow ? (THROW_NAMES[s.throwable] || 'Ball') : TOOL_META[tool].name;
    ctxLabel.classList.toggle('is-optional', hasPips || hasBar);
    ctx.classList.toggle('is-supply', hasPips || hasBar);
    ctx.classList.toggle('is-plain', !hasPips && !hasBar && !isThrow);
    setHidden(ctxPips, !hasPips);
    if (hasPips) {
      while (ctxPips.children.length < max) ctxPips.append(el('span', { class: 'hud-pip' }));
      while (ctxPips.children.length > max) ctxPips.lastChild.remove();
      for (let i = 0; i < max; i++) ctxPips.children[i].classList.toggle('is-on', i < t.count);
    }
    setHidden(ctxBar, !hasBar);
    if (hasBar) ctxBar.style.setProperty('--fill', String(1 - cd));
    setHidden(ctxNext, !isThrow);
    if (isThrow) ctxNext.innerHTML = icon('next') + icon(nextThrowable(s.throwable));
    ctx.setAttribute('aria-label', hasPips ? `${TOOL_META[tool].name}: ${t.count} of ${max} left` : ctxLabel.textContent);
  }

  // ------------------------------------------------------------------------------------------- cats
  function buildCats(list) {
    catsBox.textContent = '';
    world.textContent = '';
    edges.textContent = '';
    v.cats.clear();
    for (const c of list) {
      const chip = el('button', { type: 'button', class: 'hud-sticker hud-cat', id: `hud-cat-${c.id}`, 'data-cat': c.id, 'aria-pressed': 'false' },
        '<span class="hud-cat-ava"><span class="hud-cat-ring"></span><span class="hud-cat-face"></span></span><span class="hud-cat-want" hidden></span><span class="hud-cat-lvl"></span>'
        + '<span class="hud-cat-text"><span class="hud-cat-name" data-truncate></span><span class="hud-hearts"></span></span>');
      const bubble = el('div', { class: 'hud-sticker hud-bubble', hidden: true });
      const edge = el('button', { type: 'button', class: 'hud-sticker hud-edge', 'data-edge': c.id, hidden: true }, '<span class="hud-cat-face"></span><span class="hud-edge-arrow"></span>');
      catsBox.append(chip);
      world.append(bubble);
      edges.append(edge);
      v.cats.set(c.id, {
        chip, bubble, edge, face: chip.querySelector('.hud-cat-face'), want: chip.querySelector('.hud-cat-want'), lvl: chip.querySelector('.hud-cat-lvl'),
        nameEl: chip.querySelector('.hud-cat-name'), hearts: chip.querySelector('.hud-hearts'), ring: chip.querySelector('.hud-cat-ring'),
        edgeFace: edge.querySelector('.hud-cat-face'),
        name: null, coat: null, faceKey: null, level: null, p: null, wantV: undefined, focus: null, label: '',
        bShow: false, bx: NaN, by: NaN, bIcon: null, eShow: false, ex: NaN, ey: NaN, ea: NaN,
      });
    }
    layoutDirty = true;
  }
  function renderCat(c, s) {
    const cvw = v.cats.get(c.id);
    let relabel = false;
    if (c.name !== cvw.name) { cvw.name = c.name; cvw.nameEl.textContent = c.name; relabel = true; }
    if (c.coat !== cvw.coat || c.mood !== cvw.mood) {
      cvw.coat = c.coat;
      cvw.mood = c.mood;
      const key = `${coatKey(c.coat)}|${c.mood}`;
      if (key !== cvw.faceKey) {
        cvw.faceKey = key;
        const svg = catFace(c.coat, c.mood);
        cvw.face.innerHTML = svg;
        cvw.edgeFace.innerHTML = svg;
      }
    }
    const level = Math.max(0, Math.min(5, c.friendship | 0));
    if (level !== cvw.level) { cvw.level = level; cvw.lvl.textContent = String(level); cvw.hearts.innerHTML = heartsHtml(level); relabel = true; }
    const p = Math.round(Math.max(0, Math.min(1, c.friendshipProgress || 0)) * 50) * 2;
    if (p !== cvw.p) { cvw.p = p; cvw.ring.style.setProperty('--p', String(p)); }
    const want = deriveWant(c);
    if (want !== cvw.wantV) {
      cvw.wantV = want;
      setHidden(cvw.want, !want);
      if (want) cvw.want.innerHTML = icon(WANT_ICON[want]);
      relabel = true;
    }
    const focus = s.focusCatId === c.id;
    if (focus !== cvw.focus) { cvw.focus = focus; cvw.chip.setAttribute('aria-pressed', String(focus)); }
    if (relabel) {
      cvw.chip.setAttribute('aria-label', `${c.name}, ${LEVEL_NAMES[level].toLowerCase()}, ${level} of 5 hearts${want ? '. ' + WANT_WORDS[want] : ''}`);
      cvw.edge.setAttribute('aria-label', `Go to ${c.name}`);
    }
    return want;
  }
  function renderWorld(list) {
    let bubbles = 0;
    const placed = [];
    for (const c of list) {
      const cvw = v.cats.get(c.id);
      const sc = c.screen;
      const on = !!sc && sc.onScreen !== false;
      // Thought bubble: at most two on screen.
      const want = cvw.wantV;
      const bShow = !!(v.started && c.bubble && want && on && bubbles < 2);
      if (bShow) {
        bubbles++;
        const bx = Math.round(Math.min(W - 40, Math.max(4, sc.x - 4)));
        const by = Math.round(Math.min(H - 48, Math.max(insets.top + 4, sc.y - 74)));
        if (bx !== cvw.bx || by !== cvw.by) { cvw.bx = bx; cvw.by = by; cvw.bubble.style.transform = `translate3d(${bx}px,${by}px,0)`; }
        if (want !== cvw.bIcon) { cvw.bIcon = want; cvw.bubble.innerHTML = icon(WANT_ICON[want]); }
      }
      if (bShow !== cvw.bShow) { cvw.bShow = bShow; cvw.bubble.hidden = !bShow; }
      // Edge chip for a cat outside the view.
      const eShow = !!(v.started && sc && !on);
      if (eShow) {
        const pos = edgeChip(sc.x, sc.y, band);
        if (cardBox && pos.x - 22 < cardBox.right + 6 && pos.y - 22 < cardBox.bottom + 6) {
          if (cardBox.bottom + 30 <= band.bottom) pos.y = Math.round(cardBox.bottom + 30); else pos.x = Math.round(cardBox.right + 30);
        }
        // Keep clear of the zoom buttons, which stand above the camera row on the right edge.
        if (zoomBox && pos.x + 22 > zoomBox.left - 6 && pos.y + 22 > zoomBox.top - 6) {
          if (zoomBox.top - 30 >= band.top) pos.y = Math.round(zoomBox.top - 30); else pos.x = Math.round(zoomBox.left - 30);
        }
        for (let guard = 0; guard < 4; guard++) {
          const hit = placed.find((q) => Math.abs(q.x - pos.x) < 48 && Math.abs(q.y - pos.y) < 48);
          if (!hit) break;
          if (pos.x <= band.left || pos.x >= band.right) pos.y = hit.y + 48 <= band.bottom ? hit.y + 48 : hit.y - 48;
          else pos.x = hit.x + 48 <= band.right ? hit.x + 48 : hit.x - 48;
        }
        placed.push(pos);
        if (pos.x !== cvw.ex || pos.y !== cvw.ey) { cvw.ex = pos.x; cvw.ey = pos.y; cvw.edge.style.transform = `translate3d(${pos.x - 22}px,${pos.y - 22}px,0)`; }
        if (pos.angle !== cvw.ea) { cvw.ea = pos.angle; cvw.edge.style.setProperty('--a', `${pos.angle}deg`); }
      }
      if (eShow !== cvw.eShow) { cvw.eShow = eShow; cvw.edge.hidden = !eShow; }
    }
  }
  function renderCard(s) {
    const c = cardCat && s.cats ? s.cats.find((x) => x.id === cardCat) : null;
    if (!c || !v.started) {
      if (cv.id !== null) {
        cv.id = null;
        cardCat = null;
        card.hidden = true;
        root.classList.remove('hud--card');
        cardBox = null;
      }
      return;
    }
    let changed = false;
    if (cv.id !== c.id) { cv.id = c.id; card.hidden = false; root.classList.add('hud--card'); changed = true; cv.name = cv.faceKey = cv.doing = cv.lvl = cv.p = null; cv.want = undefined; }
    if (c.name !== cv.name) { cv.name = c.name; cardEls.name.textContent = c.name; card.setAttribute('aria-label', `About ${c.name}`); changed = true; }
    const faceKey = `${coatKey(c.coat)}|${c.mood}`;
    if (faceKey !== cv.faceKey) { cv.faceKey = faceKey; cardEls.face.innerHTML = catFace(c.coat, c.mood); }
    const doing = `${MOOD_WORDS[c.mood] || 'Content'}${c.activity ? ' · ' + c.activity : ''}`;
    if (doing !== cv.doing) { cv.doing = doing; cardEls.doing.textContent = doing; changed = true; }
    const level = Math.max(0, Math.min(5, c.friendship | 0));
    if (level !== cv.lvl) {
      cv.lvl = level;
      cardEls.hearts.innerHTML = heartsHtml(level);
      cardEls.hearts.setAttribute('aria-label', `${level} of 5 hearts`);
      cardEls.level.textContent = `${level} · ${LEVEL_NAMES[level]}`;
      cardEls.next.textContent = NEXT_TEASER[level];
      setHidden(cardEls.bar, level >= 5);
      changed = true;
    }
    const p = Math.round(Math.max(0, Math.min(1, c.friendshipProgress || 0)) * 50) * 2;
    if (p !== cv.p) { cv.p = p; cardEls.bar.style.setProperty('--p', String(p)); }
    const want = deriveWant(c);
    if (want !== cv.want) {
      cv.want = want;
      setHidden(cardEls.want, !want);
      if (want) { cardEls.wantIco.innerHTML = icon(WANT_ICON[want]); cardEls.wantText.textContent = WANT_WORDS[want]; }
      changed = true;
    }
    if (changed) {
      const r = card.getBoundingClientRect();
      cardBox = { right: r.right, bottom: r.bottom };
      root.style.setProperty('--card-h', `${Math.ceil(r.height)}px`);
    }
  }

  // ------------------------------------------------------------------------------------------- journal
  function renderTiles(mark) {
    const list = (last && last.moments && last.moments.list) || [];
    tiles.textContent = '';
    setHidden(journalEmpty, list.length > 0);
    let marked = null;
    for (const m of list) {
      const li = el('li', { class: `hud-tile${m.unlocked ? '' : ' is-locked'}`, 'data-moment': m.id });
      li.append(el('span', { class: 'hud-tile-ico' }, icon(m.unlocked ? 'star' : 'question')));
      if (m.unlocked) {
        li.append(el('span', { class: 'hud-tile-title', text: m.title }));
        li.append(el('span', { class: 'hud-tile-sub', text: m.catName ? `${m.catName}. ${m.text}` : m.text }));
      } else {
        li.append(el('span', { class: 'hud-sr', text: 'Not found yet.' }));
        li.append(el('span', { class: 'hud-tile-sub', text: m.hint || 'Still a secret' }));
      }
      if (mark && m.id === mark) { li.classList.add('is-mark'); marked = li; }
      tiles.append(li);
    }
    if (marked) marked.scrollIntoView({ block: 'center' });
  }

  // ------------------------------------------------------------------------------------------- sheets
  const sheetEls = { journal, settings };
  function focusables(node) {
    return [...node.querySelectorAll('button, input, [tabindex="0"]')].filter((n) => !n.hidden && !n.disabled && n.getClientRects().length);
  }
  function openSheet(name, mark) {
    if (!v.started || titleUp) return;
    if (sheet === name) { if (name === 'journal' && mark) renderTiles(mark); return; }
    if (sheet) closeSheet(true);
    sheet = name;
    sheetOpener = document.activeElement && root.contains(document.activeElement) ? document.activeElement : null;
    main.inert = true;
    scrim.hidden = false;
    sheetEls[name].hidden = false;
    if (name === 'journal') {
      v.unseen = 0;
      renderMoments(v.unlocked, v.total, 0);
      renderTiles(mark);
    } else {
      disarmReset();
      act('pause', true);
    }
    layoutDirty = true;
    sheetEls[name].focus({ preventScroll: true });
  }
  function closeSheet(switching) {
    if (!sheet) return;
    const name = sheet;
    sheet = null;
    sheetEls[name].hidden = true;
    if (name === 'settings') { disarmReset(); act('pause', false); }
    if (switching) return;
    scrim.hidden = true;
    main.inert = false;
    layoutDirty = true;
    if (sheetOpener && sheetOpener.isConnected && !sheetOpener.hidden) sheetOpener.focus({ preventScroll: true });
    sheetOpener = null;
  }

  // Reset progress: two steps, in the page (confirm() does nothing in the host).
  let resetArmed = false;
  let resetTimer = 0;
  function disarmReset(text) {
    resetArmed = false;
    cancel(resetTimer);
    resetBtn.classList.remove('is-armed');
    resetBtn.textContent = 'Reset progress';
    resetNote.textContent = text || 'Forgets friendships and Moments.';
  }
  function onReset() {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.classList.add('is-armed');
      resetBtn.textContent = 'Yes, start over';
      resetNote.textContent = 'This cannot be undone. Press again within 4 seconds.';
      resetTimer = later(() => disarmReset(), 4000);
      return;
    }
    disarmReset('Done. Everyone is a stranger again.');
    act('resetProgress');
    live.textContent = 'Progress reset.';
  }

  // ------------------------------------------------------------------------------------------- toasts
  const queue = [];
  let toastOn = false;
  let toastTimer = 0;
  let toastNow = null;
  function pushToast(t) {
    if (!t || !t.text) return;
    if (queue.some((q) => q.text === t.text) || (toastNow && toastNow.text === t.text)) return;
    if (t.kind === 'refuse') {
      // the answer to something the player just tried: it goes first, and does not wait behind a tip
      queue.unshift(t);
      if (toastOn && toastNow && toastNow.kind !== 'moment' && !toastBtn.classList.contains('is-leaving')) endToast();
    } else queue.push(t);
    if (!toastOn) nextToast();
  }
  function nextToast() {
    if (titleUp) { toastOn = false; return; }
    const t = takeToast(queue);
    toastNow = t;
    if (!t) { toastOn = false; return; }
    toastOn = true;
    toastIco.innerHTML = icon(t.kind === 'moment' ? 'star' : t.kind === 'tip' ? 'bulb' : 'info');
    toastTitle.textContent = t.text;
    const sub = t.sub !== undefined ? t.sub : (t.kind === 'moment' && v.total > 0 ? `Moment ${Math.max(1, v.unlocked)} of ${v.total}` : '');
    toastSub.textContent = sub;
    setHidden(toastSub, !sub);
    toastBtn.classList.remove('is-leaving');
    // only a Moment leads to the journal; a tip or a refusal is just read, and lets clicks through to the loft
    const opens = t.kind === 'moment';
    toastBtn.setAttribute('aria-label', opens ? `${t.text}. Open the journal` : t.text);
    toastBtn.style.pointerEvents = opens ? '' : 'none';
    toastBtn.tabIndex = opens ? 0 : -1;
    toastBtn.hidden = false;
    live.textContent = t.kind === 'moment' && !t.collapsed ? `New moment: ${t.text}` : t.text;
    toastTimer = later(endToast, 2600);
  }
  function endToast() {
    cancel(toastTimer);
    toastBtn.classList.add('is-leaving');
    toastTimer = later(() => {
      toastBtn.hidden = true;
      toastNow = null;
      toastTimer = later(nextToast, 1040);
    }, 160);
  }
  if (bus && typeof bus.on === 'function') {
    const offToast = bus.on('toast', (p) => p && pushToast({ kind: p.kind || 'info', text: p.text, sub: p.kind === 'moment' ? undefined : '' }));
    const offMoment = bus.on('moment', (p) => {
      if (!p) return;
      if (sheet !== 'journal') { v.unseen++; renderMoments(v.unlocked, v.total, v.unseen); }
      pushToast({ kind: 'moment', text: p.title || 'A new moment', momentId: p.id });
    });
    if (typeof offToast === 'function') offs.push(offToast);
    if (typeof offMoment === 'function') offs.push(offMoment);
  }

  // ------------------------------------------------------------------------------------------- input
  function requestStart() {
    if (!titleUp || startAskedAt) return;
    startAskedAt = performance.now();
    title.classList.add('is-leaving');
    act('start');
  }
  function selectTool(tool) {
    const t = last && last.tools && last.tools[tool];
    const e = toolEls[tool];
    if (t && t.locked) {
      e.btn.classList.remove('is-nudge');
      void e.btn.offsetWidth;
      e.btn.classList.add('is-nudge');
      showLocalHint('Keep playing to open this');
      act('lockedTap', tool);
      return;
    }
    if (tool === 'throw' && v.tool === 'throw') { act('cycleThrowable'); return; }
    // Show the selection in this frame; the next update() confirms or corrects it.
    v.tool = tool;
    renderSelected(tool);
    act('selectTool', tool);
  }
  function toggleMute() {
    const muted = !v.muted;
    v.muted = muted;
    renderSound(muted);
    act('setMuted', muted);
  }
  function toggleMode() {
    act('setMode', v.mode === 'evening' ? 'day' : 'evening');
  }
  function toggleCard(id) {
    if (cardCat === id) { cardCat = null; act('focusCat', null); } else { cardCat = id; act('focusCat', id); }
    if (last) renderCard(last);
  }

  function closeCard() {
    const chip = cardCat && v.cats.get(cardCat);
    const hadFocus = card.contains(document.activeElement);
    // closing the card lets the camera go, the same as toggling the chip off
    if (cardCat) act('focusCat', null);
    cardCat = null;
    if (last) renderCard(last);
    if (hadFocus && chip) chip.chip.focus({ preventScroll: true });
  }

  // Press feedback in the frame the finger lands.
  let pressed = null;
  let holdTimer = 0;
  let held = false;
  const release = () => {
    if (pressed) pressed.classList.remove('is-pressed');
    pressed = null;
    cancel(holdTimer);
  };
  listen(root, 'pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (!b) return;
    release();
    pressed = b;
    held = false;
    b.classList.add('is-pressed');
    const camFn = camFns.get(b);
    if (camFn && camFn.repeat) {
      const tick = () => { held = true; camFn.fn(); holdTimer = later(tick, 110); };
      holdTimer = later(tick, 380);
    }
  });
  listen(window, 'pointerup', release, true);
  listen(window, 'pointercancel', release, true);
  listen(window, 'blur', release);

  listen(root, 'click', (e) => {
    const t = e.target;
    if (!t.closest) return;
    if (title.contains(t)) { requestStart(); return; }
    if (t === scrim) { closeSheet(); return; }
    const b = t.closest('button');
    if (!b) return;
    // A pointer click must not leave keyboard focus on the button, or Space would press it again instead of calling.
    if (e.detail > 0 && !b.closest('.hud-sheet') && document.activeElement === b) b.blur();
    if (b.dataset.tool) selectTool(b.dataset.tool);
    else if (b.dataset.cat) toggleCard(b.dataset.cat);
    else if (b.dataset.edge) act('focusCat', b.dataset.edge);
    else if (camFns.has(b)) { if (!held) camFns.get(b).fn(); held = false; }
    else if (b === soundBtn) toggleMute();
    else if (b === journalBtn) openSheet('journal');
    else if (b === menuBtn) openSheet('settings');
    else if (b === modeBtn) toggleMode();
    else if (b === callBtn) act('call');
    else if (b === toastBtn) {
      const t = toastNow;
      endToast();
      if (t && t.kind === 'moment') openSheet('journal', t.momentId);
    }
    else if (b === cardEls.close) closeCard();
    else if (b.classList.contains('hud-sheet-close')) closeSheet();
    else if (b === resetBtn) onReset();
    else if (b.parentNode === segs.mode) { renderSeg('mode', b.dataset.value); v.modeSetting = b.dataset.value; act('setMode', b.dataset.value); }
    else if (b.parentNode === segs.quality) { renderSeg('quality', b.dataset.value); v.quality = b.dataset.value; act('setQuality', b.dataset.value); }
  });
  listen(volumeEl, 'input', () => { v.volume = Number(volumeEl.value); act('setVolume', v.volume / 100); });
  listen(soundSw, 'change', () => { if (soundSw.checked === v.muted) toggleMute(); });
  listen(musicSw, 'change', () => { v.music = musicSw.checked; act('setMusic', v.music); });
  listen(motionSw, 'change', () => { v.calm = motionSw.checked; root.classList.toggle('hud--calm', v.calm); act('setReducedMotion', v.calm); });
  // Nothing that starts on the HUD reaches the canvas or the game's own listeners.
  for (const type of STOP_EVENTS) listen(root, type, (e) => e.stopPropagation());
  listen(root, 'wheel', (e) => { if (e.target.closest && e.target.closest('.hud-sheet, .hud-scrim')) e.stopPropagation(); }, { passive: true });

  listen(window, 'keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target;
    const tag = target && target.tagName;
    const key = e.key;
    if (key === 'Escape') {
      if (sheet) { closeSheet(); e.preventDefault(); } else if (cardCat) { closeCard(); e.preventDefault(); }
      return;
    }
    if (sheet && key === 'Tab') {
      const f = focusables(sheetEls[sheet]);
      if (!f.length) return;
      const first = f[0];
      const lastEl = f[f.length - 1];
      const active = document.activeElement;
      if (!sheetEls[sheet].contains(active) || active === sheetEls[sheet]) { (e.shiftKey ? lastEl : first).focus(); e.preventDefault(); }
      else if (e.shiftKey && active === first) { lastEl.focus(); e.preventDefault(); }
      else if (!e.shiftKey && active === lastEl) { first.focus(); e.preventDefault(); }
      return;
    }
    if (FORM_CONTROL.test(tag || '') || (target && target.isContentEditable)) return;
    const onButton = tag === 'BUTTON' || tag === 'A';
    if (titleUp) {
      if ((key === 'Enter' || key === ' ') && !onButton) { requestStart(); e.preventDefault(); } else if (key === 'm' || key === 'M') toggleMute();
      return;
    }
    if (key === 'm' || key === 'M') { toggleMute(); return; }
    if (key === 'j' || key === 'J') { if (sheet === 'journal') closeSheet(); else openSheet('journal'); return; }
    if (sheet) return;
    if (key >= '1' && key <= '6') { selectTool(TOOL_ORDER[Number(key) - 1]); return; }
    switch (key) {
      case 'ArrowLeft': case 'q': case 'Q': act('cameraRotate', -1); e.preventDefault(); break;
      case 'ArrowRight': case 'e': case 'E': act('cameraRotate', 1); e.preventDefault(); break;
      case '+': case '=': case 'ArrowUp': act('cameraZoom', 1); e.preventDefault(); break;
      case '-': case '_': case 'ArrowDown': act('cameraZoom', -1); e.preventDefault(); break;
      case 'h': case 'H': case 'Home': act('cameraHome'); break;
      case ' ': if (!onButton) { if (!e.repeat) act('call'); e.preventDefault(); } break;
      default:
    }
  });
  listen(window, 'resize', () => { layoutDirty = true; });

  // ------------------------------------------------------------------------------------------- layout
  function measure() {
    layoutDirty = false;
    const r = root.getBoundingClientRect();
    W = r.width;
    H = r.height;
    insets.top = insets.right = insets.bottom = insets.left = 0;
    if (v.started) {
      const sr = sys.getBoundingClientRect();
      insets.top = Math.round(sr.bottom - r.top + 3);
      const cr = catsBox.hidden ? null : catsBox.getBoundingClientRect();
      if (cr && cr.height) insets.top = Math.max(insets.top, Math.round(cr.bottom - r.top + 3));
      const dr = dock.getBoundingClientRect();
      const lr = cam.querySelector('.hud-cam-left').getBoundingClientRect();
      // On desktop the context strip sits centred above the dock: reserve its row whether or not it shows.
      const stripTop = wide && wide.matches ? dr.top - 10 - 44 : dr.top;
      insets.bottom = Math.round(r.bottom - Math.min(dr.top, lr.top, stripTop));
      const zr = cam.querySelector('.hud-cam-in').getBoundingClientRect();
      zoomBox = { left: zr.left - r.left, top: zr.top - r.top };
      band.left = 16 + 22;
      band.right = W - 16 - 22;
      band.bottom = H - insets.bottom - 8 - 22;
      band.top = Math.min(insets.top + 60 + 22, Math.max(insets.top + 6 + 22, band.bottom));
      if (sheet && !sheetEls[sheet].hidden) {
        const sh = sheetEls[sheet].getBoundingClientRect();
        if (sh.height >= H - 1) insets.right = Math.round(sh.width); else insets.bottom = Math.max(insets.bottom, Math.round(sh.height));
      }
    }
    if (cardBox) { const cr = card.getBoundingClientRect(); cardBox = { right: cr.right, bottom: cr.bottom }; }
    // Positions depend on the band: force them to be recomputed.
    for (const cvw of v.cats.values()) { cvw.ex = cvw.bx = NaN; }
  }

  // ------------------------------------------------------------------------------------------- update
  let keysTimer = 0;
  function applyStarted(started, s) {
    v.started = started;
    titleUp = !started;
    title.classList.toggle('is-leaving', false);
    setHidden(title, started);
    for (const node of [journalBtn, modeBtn, menuBtn, dock, cam, callBtn]) setHidden(node, !started);
    setHidden(keysEl, !started);
    cancel(keysTimer);
    if (started) {
      startAskedAt = 0;
      dock.classList.add('is-entering');
      keysTimer = later(() => setHidden(keysEl, true), 90000);
      if (queue.length && !toastOn) nextToast();
    } else {
      if (sheet) closeSheet();
      cardCat = null;
      cancel(toastTimer);
      toastBtn.hidden = true;
      toastOn = false;
      toastNow = null;
    }
    setHidden(catsBox, !started || !(s.cats && s.cats.length));
    v.hint = undefined;
    v.ctxKey = '';
    layoutDirty = true;
  }

  function update(s) {
    if (!s) return;
    last = s;
    const started = !!s.started;
    if (started !== v.started) applyStarted(started, s);
    else if (startAskedAt && !started && performance.now() - startAskedAt > 2000) {
      // The game did not start after all: bring the title back.
      startAskedAt = 0;
      title.classList.remove('is-leaving');
    }
    if (s.mode !== v.mode) { v.mode = s.mode; renderMode(s.mode === 'evening' ? 'evening' : 'day'); }
    const muted = !!s.muted;
    if (muted !== v.muted) { v.muted = muted; renderSound(muted); }
    const volume = Math.round((s.volume === undefined ? 0.8 : s.volume) * 100);
    if (volume !== v.volume) { v.volume = volume; if (document.activeElement !== volumeEl) volumeEl.value = String(volume); }
    const music = s.music !== false;
    if (music !== v.music) { v.music = music; musicSw.checked = music; }
    const quality = s.quality || 'auto';
    if (quality !== v.quality) { v.quality = quality; renderSeg('quality', quality); }
    const modeSetting = s.modeSetting || s.mode;
    if (modeSetting !== v.modeSetting) { v.modeSetting = modeSetting; renderSeg('mode', modeSetting); }
    const calm = s.reducedMotion === undefined ? prefersCalm : !!s.reducedMotion;
    if (calm !== v.calm) { v.calm = calm; motionSw.checked = calm; root.classList.toggle('hud--calm', calm); }
    const returning = !!s.returning;
    if (returning !== v.returning) { v.returning = returning; renderPlayText(returning); }

    // Dock
    if (s.tool !== v.tool) { v.tool = s.tool; renderSelected(s.tool); }
    if (s.throwable !== v.throwable) { v.throwable = s.throwable; toolEls.throw.ico.innerHTML = icon(ICONS[s.throwable] ? s.throwable : 'ball'); }
    for (let i = 0; i < TOOL_ORDER.length; i++) renderTool(TOOL_ORDER[i], s);
    renderCtx(s);
    renderHint();

    // Cats
    const cats = s.cats || [];
    let key = '';
    for (let i = 0; i < cats.length; i++) key += cats[i].id + ',';
    if (key !== v.catsKey) { v.catsKey = key; buildCats(cats); setHidden(catsBox, !started || !cats.length); }
    for (let i = 0; i < cats.length; i++) renderCat(cats[i], s);
    if (cardCat || cv.id !== null) renderCard(s);
    if (layoutDirty) measure();
    renderWorld(cats);

    // Moments
    const m = s.moments;
    if (m && (m.unlocked !== v.unlocked || m.total !== v.total)) {
      v.unlocked = m.unlocked;
      v.total = m.total;
      renderMoments(m.unlocked, m.total, v.unseen);
      if (sheet === 'journal') renderTiles();
    }
  }

  const prefersCalm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderSound(false);
  v.muted = false;
  renderPlayText(false);
  v.returning = false;
  listen(dock, 'animationend', () => dock.classList.remove('is-entering'));

  return {
    update,
    getInsets() {
      if (layoutDirty) measure();
      return { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left };
    },
    get isOpen() {
      return titleUp || sheet !== null;
    },
    /** Opens 'journal' or 'settings'; closes with null. For the game's own triggers (for example pausing on blur). */
    open(name) {
      if (name) openSheet(name); else closeSheet();
    },
    root,
    dispose() {
      for (const off of offs.splice(0)) off();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      root.remove();
    },
  };
}
