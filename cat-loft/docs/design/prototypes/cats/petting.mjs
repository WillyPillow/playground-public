// Petting ladder timings + bliss timings + friendship pacing (arithmetic checks for the review).
import { ARCH } from './sim.mjs';
const stimRate = { cheek: 0.015, forehead: 0.02, neck: 0.035, back: 0.06, tailbase: 0.10, flank: 0.10, tail: 0.25, paws: 0.25, belly: 0.5 };
const like = { cheek: 0.9, forehead: 0.8, neck: 0.6, back: 0.4, tailbase: 0.1, flank: 0.0, tail: -0.5, paws: -0.6, belly: -0.8 };
const stages = [0.45, 0.65, 0.85, 1.0];
console.log('Seconds of continuous good-speed stroking until: flick / thump / ripple / bap   (neg-like zones have x2 stim)');
for (const [name, t] of Object.entries(ARCH)) {
  const row = [];
  for (const z of ['cheek', 'neck', 'back', 'tailbase', 'tail', 'belly']) {
    let r = stimRate[z] * (1.3 - t.patient) * (like[z] < 0 ? 2 : 1);
    // same-spot factor x1.5 after 6 s
    const tt = stages.map((s) => { const a = r * 6; return s <= a ? s / r : 6 + (s - a) / (r * 1.5); });
    row.push(`${z} ${tt.map((x) => x.toFixed(x < 10 ? 1 : 0)).join('/')}`);
  }
  console.log(name.padEnd(11) + row.join(' | '));
}
console.log('\nBliss: seconds of stroking to reach lean-in .2 / purr .4 / knead .6 / flop .8 / melt 1.0 (rate .12*like*q, q=1)');
for (const z of ['cheek', 'forehead', 'neck', 'back']) console.log(z.padEnd(9) + [0.2, 0.4, 0.6, 0.8, 1].map((b) => (b / (0.12 * like[z])).toFixed(1)).join(' / '));

// Friendship pacing
const thresholds = [15, 45, 100, 180, 300];
const rates = { 'focused cozy+play mix (one cat)': 18, 'attention split over 3 cats': 8, 'shy cat, focused, no-contact sources only': 10, 'shy cat, casual': 4 };
console.log('\nFriendship: minutes to reach L1..L5 at XP/min');
for (const [k, r] of Object.entries(rates)) console.log(k.padEnd(44) + `${r}/min -> ` + thresholds.map((x) => (x / r).toFixed(1)).join(' / '));
