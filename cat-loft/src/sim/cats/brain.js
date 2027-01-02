// The decision framework: scores every behaviour a few times a second, runs the winner, and switches only when
// something clearly beats what the cat is doing. See the Behaviour typedef for what a behaviour is.

/**
 * @typedef {Object} Behaviour
 * @property {string} name
 * @property {string | ((cat: import('./cat.js').Cat, sim: import('../sim.js').Sim) => string)} label   shown as cat.activity
 * @property {(cat: import('./cat.js').Cat, sim: import('../sim.js').Sim) => number} score
 *   0 = not applicable; about 0.2 idle pastimes, 0.5 ordinary wants, 0.8 strong urges, above 1 reflexes
 * @property {(cat: import('./cat.js').Cat, sim: import('../sim.js').Sim) => void} [enter]
 * @property {(cat: import('./cat.js').Cat, sim: import('../sim.js').Sim, dt: number) => (boolean|void)} update   true when finished
 * @property {(cat: import('./cat.js').Cat, sim: import('../sim.js').Sim, interrupted: boolean) => void} [exit]
 * @property {number} [minTime]   seconds during which only a reflex-level score (> 1) can pre-empt it
 * @property {number} [inertia]   bonus on its own score while running (default 0.15)
 * @property {number} [cooldown]  seconds before it may be chosen again
 */

export const RESCORE_INTERVAL = 0.3;
const SWITCH_MARGIN = 0.05;
const NOISE = 0.03;
const REFLEX = 1;
/** a current behaviour scoring below this (inertia included) is a pastime a hunt may cut short */
const PASTIME = 0.65;

export class Brain {
  /**
   * @param {import('./cat.js').Cat} cat
   * @param {import('../sim.js').Sim} sim
   */
  constructor(cat, sim) {
    this.cat = cat;
    this.sim = sim;
    this.rng = cat.rng.fork('brain');
    /** Set false to drive the cat by hand (tests, cut-scenes). */
    this.enabled = true;
    /** @type {Behaviour|null} */
    this.current = null;
    /** sim time the current behaviour started */
    this.since = 0;
    this._timer = (cat.index % 3) * (RESCORE_INTERVAL / 3);
    /** @type {Record<string, number>} behaviour name -> sim time it becomes available again */
    this.cooldowns = {};
  }

  /** Seconds the current behaviour has been running. */
  get elapsed() {
    return this.sim.time - this.since;
  }

  /** Switches to the named behaviour now, whatever the scores say. @returns {boolean} */
  force(name) {
    const b = this.sim.behaviours.find((x) => x.name === name);
    if (!b) return false;
    this._switch(b, true);
    return true;
  }

  /** Ends the current behaviour (as interrupted) and leaves the cat with none until the next re-score. */
  clear() {
    this._end(true);
  }

  _end(interrupted) {
    const b = this.current;
    if (!b) return;
    this.current = null;
    if (b.exit) b.exit(this.cat, this.sim, interrupted);
    if (b.cooldown) this.cooldowns[b.name] = this.sim.time + b.cooldown;
  }

  _switch(b, interrupted) {
    const cat = this.cat;
    const sim = this.sim;
    const prev = this.current ? this.current.name : cat.behaviour || null;
    this._end(interrupted);
    this.current = b;
    this.since = sim.time;
    if (!cat.memory[b.name]) cat.memory[b.name] = {};
    cat.behaviour = b.name;
    if (b.enter) b.enter(cat, sim);
    this._label();
    sim.bus.emit('cat:behaviour', { cat, name: b.name, prev });
  }

  _label() {
    const b = this.current;
    if (!b) return;
    const l = typeof b.label === 'function' ? b.label(this.cat, this.sim) : b.label;
    if (l) this.cat.activity = l;
  }

  /** Scores everything and switches when something clearly wins. */
  rescore() {
    const cat = this.cat;
    const sim = this.sim;
    const list = sim.behaviours;
    const cur = this.current;
    let best = null;
    let bestScore = 0;
    let curScore = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b !== cur && this.cooldowns[b.name] > sim.time) continue;
      let s = b.score(cat, sim);
      if (!(s > 0)) continue; // also drops NaN
      if (b === cur) {
        s += b.inertia ?? 0.15;
        curScore = s;
        continue;
      }
      s += this.rng.jitter(NOISE);
      if (s > bestScore) {
        bestScore = s;
        best = b;
      }
    }
    if (!cur) {
      if (best) this._switch(best, false);
      return;
    }
    if (!best) return;
    if (bestScore <= curScore + SWITCH_MARGIN) return;
    // A minimum time yields to a reflex, and a low-scoring pastime also yields to a hunt: prey that has just
    // won a cat over is not made to wait for her to finish toying with a bottle cap.
    const hunt = best.name === 'chase' && curScore < PASTIME;
    if (cur.minTime && this.elapsed < cur.minTime && bestScore <= REFLEX && !hunt) return;
    this._switch(best, true);
  }

  update(dt) {
    if (!this.enabled) return;
    this._timer -= dt;
    if (this._timer <= 0 || !this.current) {
      this._timer = RESCORE_INTERVAL;
      this.rescore();
      this._label();
    }
    const b = this.current;
    if (b && b.update(this.cat, this.sim, dt) === true) {
      this._end(false);
      this._timer = 0; // choose the next thing on the next tick
    }
  }
}
