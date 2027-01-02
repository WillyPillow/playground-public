// Moments: little firsts the game remembers. Each is something a cat did, fires once per save, and records the
// cat and the time. The set from docs/design/cat-behaviour.md appendix C, in four tiers, less the two that had no
// way to happen in this house (Meant to do that: there is no failed jump; Not impressed: no cat is immune).
//
// A Moment unlocks in one of two ways:
//   - `on` names a bus event (with an optional `test`) and the rule fires by itself, or
//   - the behaviour that knows the exact instant calls sim.moments.trigger(id, cat).
// Chance-based ones go through sim.moments.roll(id, cat, chance), which forces success on the fifth try (pity rule).
// On unlock: 'moment' { id, title, text, cat? } on the bus and +5 friendship for that cat.

/**
 * @typedef {Object} MomentDef
 * @property {string} id
 * @property {'firsts'|'play'|'home'|'trust'} tier
 * @property {string} title
 * @property {string} text    the one-liner shown once unlocked; {cat} is replaced by the cat's name
 * @property {string} hint    a nudge shown while still locked
 * @property {string} [on]    bus event that can unlock it (omit for trigger()-only Moments)
 * @property {(payload: any, sim: import('./sim.js').Sim, state: object) => boolean} [test]   extra condition on the event
 * @property {(payload: any) => object|null} [who]   which cat gets the credit (default: payload.cat)
 * @property {string} trigger  the exact trigger in words, for whoever wires it
 */

/** Motor running: the purr has to stay on for 3 s without a break. */
function purrHeld(p, sim, st) {
  const cat = p.cat;
  if (!cat || !(p.liking > 0) || cat.pose.purr < 0.4) {
    if (cat) st[cat.id] = undefined;
    return false;
  }
  const s = st[cat.id];
  if (!s || sim.time - s.last > 1) {
    st[cat.id] = { start: sim.time, last: sim.time };
    return false;
  }
  s.last = sim.time;
  return sim.time - s.start >= 3;
}

/** @type {MomentDef[]} */
export const MOMENTS = [
  // ---- firsts
  { id: 'helloYou', tier: 'firsts', title: 'Hello, you', text: 'A cat sniffed your fingers: the feline handshake.', hint: 'Hold your hand still and let someone come to you.', trigger: 'SniffHand completes (hand slower than 0.15 m/s within 0.35 m of the nose for 1 s, cat awake, fear < 0.35)' },
  { id: 'firstPurr', tier: 'firsts', title: 'Motor running', text: 'First purr: about 25 pulses a second, all for you.', hint: 'Try the chin.', on: 'cat:pet', test: purrHeld, trigger: 'a purr caused by petting stays on for 3 s' },
  { id: 'firstPounce', tier: 'firsts', title: 'First pounce', text: 'Wiggle, launch, glory.', hint: 'Move a toy like prey: dart, pause, dart.', on: 'cat:pounce', trigger: 'a cat leaves the ground in a pounce at a player-controlled target' },
  { id: 'slowBlink', tier: 'firsts', title: 'Slow blink', text: 'You said "I trust you" in cat. They said it back.', hint: 'Close your eyes slowly at a calm cat.', on: 'cat:slowblink', test: (p) => !!p.returned, trigger: 'SlowBlinkReturn finishes within 3 s of a player blink gesture' },
  { id: 'boxCat', tier: 'firsts', title: 'If I fits, I sits', text: 'The box was the best purchase all along.', hint: 'The box is the best seat in the house.', trigger: 'a cat stays sitting in the box for 5 s' },
  { id: 'propDown', tier: 'firsts', title: 'Gravity check', text: 'It was on the table. Now it is not.', hint: 'Tables are for clearing.', on: 'prop:land', who: (p) => (p.prop && p.prop.lastTouchedBy) || null, trigger: 'a table object lands on the floor after a cat pushed it' },
  { id: 'bellyTrap', tier: 'firsts', title: 'Belly trap', text: 'The belly is a display of trust, not an invitation.', hint: 'That fluffy belly looks so inviting...', on: 'cat:bellytrap', trigger: 'hand dwells 0.4 s on the belly of a cat without belly privileges and GrabKick starts' },
  { id: 'ekEkEk', tier: 'firsts', title: 'Ek-ek-ek', text: 'Chattering at a bird that will never be caught.', hint: 'Sometimes a bird lands on the window sill.', trigger: 'a cat chatters for 2 s while the bird is on the sill' },
  // ---- play
  { id: 'firstCatch', tier: 'play', title: 'Got it!', text: 'You let them win. Good human.', hint: 'Let the feather be caught, and leave the string slack.', on: 'cat:win', trigger: 'feather held with the string slack for 1.5 s (VictoryKick starts)' },
  { id: 'cleanKill', tier: 'play', title: 'Clean kill', text: 'Every hunt needs an ending: the dot led to something real.', hint: 'End a laser hunt on a treat or a toy.', on: 'cat:catch', test: (p) => p.clean === true, trigger: 'a pounce at the laser dot lands with a treat or toy within 0.15 m and the cat takes it within 2 s' },
  { id: 'whereDidItGo', tier: 'play', title: 'Where did it go?', text: 'It was right under this paw. Checked twice.', hint: 'Switch the dot off just as it is caught.', trigger: 'laser switched off within 0.6 s of a pounce landing on the dot (CheckUnderPaw plays)' },
  { id: 'airCat', tier: 'play', title: 'Air cat', text: 'Briefly, gloriously, a bird.', hint: 'Hold the feather high.', trigger: 'a cat rears up and claps its forepaws at the feather 0.75 m or more above its feet' },
  { id: 'specialDelivery', tier: 'play', title: 'Special delivery', text: 'Announced with a muffled mrrow, dropped at your fingers.', hint: 'A friend with a toy mouse may bring it to you.', on: 'cat:gift', trigger: 'a carried toy is dropped within 0.6 m of the hand' },
  { id: 'friendlyFire', tier: 'play', title: 'Friendly fire', text: 'The dot was on his tail. She had no choice.', hint: 'What if the dot sat on another cat?', trigger: 'a pounce at the laser dot lands on another cat' },
  { id: 'pawFromVoid', tier: 'play', title: 'Paw from the void', text: 'She is not coming out. She is absolutely playing.', hint: 'Run a toy past the box.', trigger: 'a cat inside cover (the box) bats at a toy 3 times within 10 s' },
  { id: 'nipTrip', tier: 'play', title: 'Nip trip', text: 'Sniff, chew, rub, roll: a ten-minute holiday in forty seconds.', hint: 'Sprinkle some catnip.', on: 'cat:catnip', test: (p) => p.type !== 'immune', trigger: 'a cat completes 5 s of the catnip roll on a pile the player sprinkled' },
  // ---- home life
  { id: 'biscuits', tier: 'home', title: 'Making biscuits', text: 'Kneading: a kitten habit kept for the truly comfortable.', hint: 'Soft places get kneaded before a nap.', trigger: 'Knead runs 4 s on a soft surface' },
  { id: 'zoomies', tier: 'home', title: 'Zoomies!', text: 'Officially a "frenetic random activity period".', hint: 'Give it time. It comes from nowhere.', trigger: 'zoomies not caused by catnip last 6 s' },
  { id: 'cuddlePuddle', tier: 'home', title: 'Cuddle puddle', text: 'Warmth shared is warmth doubled.', hint: 'Friends nap together.', trigger: 'two cats asleep side by side for 10 s' },
  { id: 'blep', tier: 'home', title: 'Blep', text: 'Tongue out. Nobody tell them.', hint: 'Watch closely after a wash.', trigger: 'tongue left out for 3 s' },
  { id: 'theySeeSomething', tier: 'home', title: 'They see something', text: 'There is nothing there. Probably.', hint: 'Sometimes they all stare at the same empty corner.', trigger: 'two cats stare at the same nothing for 3 s' },
  { id: 'starving', tier: 'home', title: 'Starving (allegedly)', text: 'The bowl is half full. This is an emergency.', hint: 'Some cats have opinions about bowl levels.', trigger: 'a cat gives the food request meow at the bowl while it is at least 40% full' },
  { id: 'treatThief', tier: 'home', title: 'Treat thief', text: 'That one was not for you.', hint: 'Bold cats take what they like.', trigger: 'a treat dropped for cat A is eaten by cat B' },
  // ---- trust
  { id: 'fairWarning', tier: 'trust', title: 'Fair warning', text: 'Tail flick, ears out, skin ripple. They did tell you.', hint: 'Watch the tail while you pet.', on: 'cat:swat', trigger: 'a bap after all three overstimulation warnings showed in one petting bout' },
  { id: 'askedNicely', tier: 'trust', title: 'Asked nicely', text: 'You stopped. They asked for more.', hint: 'Stop at the first tail flick and see what happens.', trigger: 'petting stops within 2 s of the first warning and the cat bunts the hand within 5 s' },
  { id: 'cantMove', tier: 'trust', title: "Can't move, cat asleep", text: 'The most binding contract known to science.', hint: 'Rest your hand near a sleepy friend and keep still.', trigger: 'a cat has been asleep on the parked hand for 20 s' },
  { id: 'outOfBox', tier: 'trust', title: 'Out of the box', text: 'She came to you, on her terms, in her time.', hint: 'Someone small is watching from the box.', trigger: 'a cat with bold <= 0.2 completes a bunt or rub on the hand for the first time' },
  { id: 'welcomeHome', tier: 'trust', title: 'Welcome home', text: 'Tails up, straight to you. They remembered.', hint: 'Come back to a friend.', trigger: 'at session start a cat at friendship level 3 or more completes its greeting' },
];

/** Chance-based Moments are forced on this try (pity rule). */
export const PITY_TRIES = 5;

export class Moments {
  /**
   * @param {import('./sim.js').Sim} sim
   * @param {MomentDef[]} [defs]
   * @param {Record<string, { cat: string|null, t: number }>} [saved]
   */
  constructor(sim, defs = MOMENTS, saved = null) {
    this.sim = sim;
    this.defs = defs;
    /** @type {Record<string, { cat: string|null, t: number }>} id -> who did it first and when */
    this.unlocked = {};
    /** id -> failed rolls so far (pity rule) */
    this.tries = {};
    this._byId = new Map();
    for (const d of defs) this._byId.set(d.id, d);
    if (saved && typeof saved === 'object') {
      for (const d of defs) {
        const s = saved[d.id];
        if (s) this.unlocked[d.id] = { cat: typeof s.cat === 'string' ? s.cat : null, t: Number.isFinite(s.t) ? s.t : 0 };
      }
    }
    const byEvent = new Map();
    for (const d of defs) {
      if (!d.on) continue;
      if (!byEvent.has(d.on)) byEvent.set(d.on, []);
      byEvent.get(d.on).push({ def: d, state: {} });
    }
    for (const [type, list] of byEvent) {
      sim.bus.on(type, (payload) => {
        for (const { def: d, state } of list) {
          if (this.unlocked[d.id]) continue;
          if (d.test && !d.test(payload || {}, sim, state)) continue;
          this.unlock(d, d.who ? d.who(payload || {}) : payload && payload.cat ? payload.cat : null);
        }
      });
    }
  }

  get count() {
    return Object.keys(this.unlocked).length;
  }

  get total() {
    return this.defs.length;
  }

  isUnlocked(id) {
    return !!this.unlocked[id];
  }

  /** Unlocks a Moment by id from a behaviour that knows the exact instant. @returns {boolean} whether it was new */
  trigger(id, cat = null) {
    const def = this._byId.get(id);
    return def ? this.unlock(def, cat) : false;
  }

  /**
   * A chance-based Moment: call each time its precondition happens. Succeeds with probability `chance`, and always
   * on the fifth try. The caller unlocks it with trigger() when the visible part has played out.
   * @returns {boolean} whether the roll succeeded
   */
  roll(id, cat, chance) {
    if (this.unlocked[id]) return cat.rng.chance(chance);
    const n = (this.tries[id] || 0) + 1;
    if (n >= PITY_TRIES || cat.rng.chance(chance)) {
      this.tries[id] = 0;
      return true;
    }
    this.tries[id] = n;
    return false;
  }

  /** @param {MomentDef} def @param {object|null} cat */
  unlock(def, cat = null) {
    if (this.unlocked[def.id]) return false;
    const name = cat && cat.name ? cat.name : null;
    this.unlocked[def.id] = { cat: name, t: this.sim.time };
    // credited to the cat that did it: texts without a {cat} slot get the name in front
    const text = def.text.includes('{cat}') ? def.text.replace('{cat}', name || 'A cat') : name ? `${name}: ${def.text}` : def.text;
    const payload = { id: def.id, title: def.title, text };
    if (cat) payload.cat = cat;
    this.sim.bus.emit('moment', payload);
    if (cat && this.sim.friendship) this.sim.friendship.moment(cat, def.id);
    return true;
  }

  /** @returns {(import('./types.js').HudMoment & { tier: string })[]} */
  list() {
    return this.defs.map((d) => {
      const u = this.unlocked[d.id];
      return { id: d.id, tier: d.tier, title: d.title, text: d.text.replace('{cat}', (u && u.cat) || 'A cat'), hint: d.hint, unlocked: !!u, catName: u ? u.cat : null };
    });
  }

  serialize() {
    const out = {};
    for (const id of Object.keys(this.unlocked)) out[id] = { cat: this.unlocked[id].cat, t: this.unlocked[id].t };
    return out;
  }
}
