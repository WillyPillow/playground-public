// Pure helpers for the HUD (no DOM), kept apart so they can be unit-tested under node.

export const TOOL_ORDER = Object.freeze(['hand', 'laser', 'wand', 'throw', 'treat', 'catnip']);
export const THROW_ORDER = Object.freeze(['ball', 'yarn', 'mouse']);

/** Name and one line of how, per tool. */
export const TOOL_META = Object.freeze({
  hand: { name: 'Hand', how: 'Rub a cat to pet it' },
  laser: { name: 'Laser', how: 'Touch and drag the dot' },
  wand: { name: 'Feather wand', how: 'Sweep fast to make it fly' },
  throw: { name: 'Throw', how: 'Flick to throw, or tap the floor' },
  treat: { name: 'Treats', how: 'Tap the floor to drop one' },
  catnip: { name: 'Catnip', how: 'Drag to sprinkle' },
});
export const THROW_NAMES = Object.freeze({ ball: 'Ball', yarn: 'Yarn', mouse: 'Mouse' });

/** Friendship level names (controls-and-ux appendix 4). */
export const LEVEL_NAMES = Object.freeze(['Stranger', 'Acquaintance', 'Friend', 'Good friend', 'Best friend', 'Soulmate']);
/** What the next level brings, indexed by the current level. */
export const NEXT_TEASER = Object.freeze([
  'Next: comes when you call',
  'Next: greets you and plays fetch',
  'Next: slow blinks back at you',
  'Next: lets you rub its belly',
  'Next: a move of its very own',
  'You two are as close as it gets',
]);
export const MOOD_WORDS = Object.freeze({
  happy: 'Happy', playful: 'Playful', sleepy: 'Sleepy', hungry: 'Hungry',
  grumpy: 'Grumpy', curious: 'Curious', scared: 'Wary', content: 'Content',
});
export const WANT_WORDS = Object.freeze({ play: 'Wants to play', treat: 'Wants a treat', pets: 'Wants pets', rest: 'Wants to be left alone' });

/** Next throwable after `kind`. */
export function nextThrowable(kind) {
  const i = THROW_ORDER.indexOf(kind);
  return THROW_ORDER[(i + 1) % THROW_ORDER.length];
}

/**
 * What a cat wants, as one of 'play' | 'treat' | 'pets' | 'rest' | null.
 * Uses the explicit `want` field when the game sets it, otherwise reads the emptiest need (0 empty .. 1 full).
 */
export function deriveWant(cat) {
  if (!cat) return null;
  if (cat.want !== undefined) return WANT_WORDS[cat.want] ? cat.want : null;
  const n = cat.needs;
  if (!n) return null;
  let want = null;
  let low = 0.3;
  if (n.energy < low) { low = n.energy; want = 'rest'; }
  if (n.food < low) { low = n.food; want = 'treat'; }
  if (n.fun < low) { low = n.fun; want = 'play'; }
  if (n.affection < low) { low = n.affection; want = 'pets'; }
  return want;
}

/**
 * Toast discipline: one at a time. Only Moments collapse: more than three of them waiting become one summary
 * that leads to the journal. Tips ("New toy!") and refusals are always shown, each in its turn.
 * Mutates and drains `queue` as needed. Returns the toast to show now, or null.
 */
export function takeToast(queue) {
  if (!queue.length) return null;
  let n = 0;
  for (const t of queue) if (t.kind === 'moment') n++;
  if (n > 3) {
    const first = queue.findIndex((t) => t.kind === 'moment');
    const rest = queue.filter((t) => t.kind !== 'moment');
    queue.length = 0;
    queue.push(...rest);
    queue.splice(first, 0, { kind: 'moment', text: `+${n} moments`, sub: 'Open the journal', collapsed: n });
  }
  return queue.shift();
}

/**
 * Where an edge chip sits for a cat projected at (x, y), possibly outside the band.
 * @returns {{ x: number, y: number, angle: number }} chip centre, and the bearing in degrees (0 = right, 90 = down)
 */
export function edgeChip(x, y, band) {
  const cx = (band.left + band.right) / 2;
  const cy = (band.top + band.bottom) / 2;
  const angle = Math.atan2(y - cy, x - cx) * 180 / Math.PI;
  return {
    x: Math.round(Math.min(band.right, Math.max(band.left, x))),
    y: Math.round(Math.min(band.bottom, Math.max(band.top, y))),
    angle: Math.round(angle / 5) * 5,
  };
}

/** Quantise 0..1 to `steps` so tiny changes do not touch the DOM. */
export function quant(v, steps) {
  if (!(v > 0)) return 0;
  return Math.round(Math.min(1, v) * steps) / steps;
}

/** True when a hex colour is dark (so details drawn on it should be light). */
export function isDark(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const l = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return l < 110;
}
