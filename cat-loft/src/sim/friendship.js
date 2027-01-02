// Friendship bookkeeping: named sources with caps so nothing can be ground, cat-initiated moments count double,
// points never go down. Sim.addFriendship(cat, points, source?, opts?) is the single entry point and delegates here;
// a call without a source is granted as given (uncapped), so older callers keep working.
// Numbers: docs/design/cat-behaviour.md appendix H.

/**
 * cap = most points this source may grant one cat per `per` seconds (Infinity = no cap).
 * @type {Record<string, { cap: number, per: number }>}
 */
export const SOURCES = Object.freeze({
  pet: { cap: 12, per: 60 }, // +0.5 per second while bliss >= 0.3
  askMore: { cap: 9, per: 60 }, // +3: the cat asked for more and you resumed
  sniff: { cap: 2, per: 60 }, // +2: offered hand sniffed
  blink: { cap: 4, per: 45 }, // +4 returned / +2 you answer theirs
  treat: { cap: 6.5, per: 120 }, // +2 for the first three in 2 min, then +0.5 (pass 2 each time; the cap does the rest)
  play: { cap: 15, per: 60 }, // pounce +0.5, catch +1.5, real catch +4
  called: { cap: 3, per: 60 }, // +3: came when called and was rewarded within 6 s
  bowl: { cap: Infinity, per: 60 }, // +5 per answered request
  backOff: { cap: 2, per: 30 }, // +2: you backed off after a flinch / stopped at the first warning
  handNap: { cap: 12, per: 600 }, // +1 per 5 s asleep on the parked hand
  moment: { cap: Infinity, per: 60 }, // +5 the first time a Moment involves this cat
  bunt: { cap: 4, per: 60 }, // the cat's own visits: bunt, rub, follow, gift
  greet: { cap: 3, per: 120 },
});

/** What each level looks like (the behaviours read these). */
export const LEVEL = Object.freeze({ sniff: 1, tailUp: 2, bunt: 3, follow: 3, blinkFirst: 3, gift: 3, knead: 4, handNap: 3, greet: 3, bonded: 5 });

export class Friendship {
  /** @param {import('./sim.js').Sim} sim */
  constructor(sim) {
    this.sim = sim;
    /** catId -> source -> { start, sum } */
    this._win = {};
    /** catId -> { momentId: true } */
    this._moments = {};
  }

  /**
   * Points this source would still grant now.
   * @returns {number}
   */
  room(cat, source) {
    const def = SOURCES[source];
    if (!def || def.cap === Infinity) return Infinity;
    const w = this._window(cat, source, def);
    return Math.max(0, def.cap - w.sum);
  }

  _window(cat, source, def) {
    const byCat = this._win[cat.id] || (this._win[cat.id] = {});
    let w = byCat[source];
    if (!w) w = byCat[source] = { start: this.sim.time, sum: 0 };
    if (this.sim.time - w.start >= def.per) {
      w.start = this.sim.time;
      w.sum = 0;
    }
    return w;
  }

  /**
   * Applies the source's cap (and the x2 for things the cat started). @returns {number} the points to grant
   * @param {{ initiated?: boolean }} [opts]
   */
  filter(cat, points, source, opts) {
    if (!(points > 0)) return 0;
    const def = source ? SOURCES[source] : null;
    const k = opts && opts.initiated ? 2 : 1; // the cap counts base points; the doubling comes on top
    if (!def) return points * k;
    if (source === 'treat') {
      // full value for the first three in two minutes, then a quarter
      const w = this._window(cat, source, def);
      const p = w.sum >= 6 ? points * 0.25 : points;
      w.sum += 2;
      return p * k;
    }
    if (def.cap === Infinity) return points * k;
    const w = this._window(cat, source, def);
    const p = Math.min(points, def.cap - w.sum);
    if (p <= 0) return 0;
    w.sum += p;
    return p * k;
  }

  /** +5 the first time a given Moment involves this cat. */
  moment(cat, id) {
    if (!cat || !cat.id) return;
    const seen = this._moments[cat.id] || (this._moments[cat.id] = {});
    if (seen[id]) return;
    seen[id] = true;
    this.sim.addFriendship(cat, 5, 'moment');
  }

  /** A bap, belly trap or bolt costs no points: only comfort dips, and it is back within 30 s. */
  dip(cat, amount = 0.5) {
    if (cat.life) cat.life.comfort = Math.max(0, cat.life.comfort - amount);
  }
}
