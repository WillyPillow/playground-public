// The room director: keeps the room alive without letting it turn into chaos. Four rules
// (docs/design/cat-behaviour.md recommendation 6) plus the bookkeeping the life behaviours share:
//   1 awake floor   a cat is reluctant to sleep when the others already are; if all sleep, the best-rested wakes
//   2 loud budget   mischief, zoomies and cat-cat chases share one slot and a 12 s cooldown
//   3 lull breaker  25 s with nothing lively starting -> one quiet cat is nudged into doing something
//   4 pounce token  one cat at a time in wiggle / pounce, 1.8 s room gap, 2.5 s personal lockout
// It also tracks the player's hand (speed, stillness), the presence point the cats look at, the food bowl,
// tidies knocked-off props, runs the shy cat's fear model, and stages the first sixty seconds of a first run.
// Behaviours read it as sim.director; it never moves a cat itself.

import { initLife, updateLife, restNeeds } from './cats/needs.js';
import { updateFear, scare } from './cats/behaviours/life/shy.js';
import { ROOM_GAP, PERSONAL_LOCKOUT } from './cats/behaviours/play/chase.js';

/** Behaviours that do not count as "something happening". */
export const QUIET = new Set(['idle', 'loaf', 'sleep', 'watch', 'box', 'perch', 'hide']);
/** Behaviours that share the loud slot. */
export const LOUD = new Set(['mischief', 'zoomies', 'catChase']);
export const LOUD_COOLDOWN = 12;
/** the shared stare waits this long, in steps, for two cats to be free while its Moment is still locked */
const STARE_WAIT = 90;
const STARE_RETRY = 5;
export const LULL_AFTER = 25;
// One copy of the pounce-token numbers: the hunt (chase.js) owns them, the director's questions use the same.
export const POUNCE_ROOM_GAP = ROOM_GAP;
export const POUNCE_LOCKOUT = PERSONAL_LOCKOUT;
export const BOWL_MAX = 6;
export const BOWL_START = 2;
export const OPENING_LENGTH = 60;
const PREY_EVENTS = ['laser:on', 'wand:on', 'wand:swish', 'toy:throw'];
const INPUT_EVENTS = ['tool:change', 'laser:on', 'laser:off', 'wand:on', 'wand:off', 'toy:throw', 'treat:drop', 'catnip:drop', 'call'];

export class Director {
  /**
   * @param {import('./sim.js').Sim} sim
   * @param {object|null} save   the save the Sim was built from (null = a first-time player)
   */
  constructor(sim, save = null) {
    this.sim = sim;
    this.rng = sim.rng.fork('director');
    /** A first-time player gets the staged opening; a returning one a normal, rested room. */
    this.firstRun = !save;
    /** When true, 90 s without input lifts the awake floor and the lull breaker (the room may fall asleep). */
    this.settleWhenIdle = false;
    this.startedAt = sim.time;
    this.inputAt = -1e9;
    this.firstInputAt = -1;
    this.preyAt = -1e9;
    /** The player's hand as the cats perceive it. `present` only with the Hand tool selected. */
    this.hand = { present: false, pos: { x: 0, y: 0, z: 0 }, speed: 0, slowFor: 0, stillFor: 0, movedAt: -1e9, anchor: { x: 0, y: 0, z: 0 }, parkedBy: null };
    /** Where the player "is": the hand if it moved in the last 4 s, else the camera. */
    this.camera = { x: 2.3, y: 1.6, z: 2.9 };
    this.presence = { x: 2.3, y: 1.6, z: 2.9 };
    this.bowl = { meals: BOWL_START, max: BOWL_MAX, emptyAt: -1, requestedBy: null };
    this.loud = { cat: null, freeAt: 0, lastAt: -1e9 };
    this.pounce = { cat: null, freeAt: 0, since: 0 };
    this.lively = { at: sim.time, nudgedAt: -1e9 };
    this.stare = { until: 0, point: { x: 0, y: 0, z: 0 }, nextAt: sim.time + this.rng.range(120, 300), joined: 0, first: null, second: null, both: 0, waited: 0 };
    this.opening = { active: this.firstRun, gestureAt: -1, laserAt: -1, roles: {}, prop: null };
    /** Room statistics for the soak report (seconds, counts). */
    this.stats = { asleep: [0, 0, 0, 0], livelyStarts: 0, maxLull: 0, loudStarts: 0, minLoudGap: Infinity, reliefWakes: 0, nudges: 0 };
    this._puddle = 0;
    this._preySince = -1;
    /** sim time of the last zoomies anywhere (the room-wide timer that makes it a set piece) */
    this.zoomiesAt = sim.time - 150;
    /** voice: sim time of the last voiced call in the room, and per cat of its last meow */
    this.voice = { at: -1e9 };
    /** one-off hints already shown */
    this.hints = {};
    // what the room remembers across a reload: how full the bowl was, which one-off hints were given
    const kept = save && typeof save === 'object' && save.room && typeof save.room === 'object' ? save.room : null;
    if (kept) {
      if (Number.isFinite(kept.bowl)) this.bowl.meals = Math.max(0, Math.min(BOWL_MAX, Math.round(kept.bowl)));
      if (kept.hints && typeof kept.hints === 'object') for (const k of Object.keys(kept.hints)) if (kept.hints[k] === true) this.hints[k] = true;
    }
    this._propHome = {};
    for (const def of sim.world.props || []) this._propHome[def.id] = { x: def.x, z: def.z, surface: def.surface };

    for (const cat of sim.cats) initLife(cat, sim);
    if (this.firstRun) this._stageOpening();
    else this._stageReturn();

    const bus = sim.bus;
    for (const e of INPUT_EVENTS) bus.on(e, () => this._input());
    for (const e of PREY_EVENTS) bus.on(e, () => (this.preyAt = sim.time));
    bus.on('laser:on', () => {
      const o = this.opening;
      if (o.active && o.laserAt < 0) {
        o.laserAt = sim.time;
        const g = o.roles.gremlin;
        if (g) g.life.eagerUntil = sim.time + 20; // her commit threshold is halved for 20 s
      }
    });
    bus.on('cat:behaviour', (e) => this._onBehaviour(e));
    bus.on('prop:land', (e) => this._crash(e));
    // a toy landing within a metre of a nervous cat is a small fright (only its first hard bounce)
    bus.on('toy:bounce', (e) => {
      const toy = e.toy;
      if (!toy || !(e.speed > 2) || toy.age > 2.5 || toy._startled) return;
      toy._startled = true;
      for (const c of sim.cats) if (Math.hypot(c.pos.x - e.pos.x, c.pos.z - e.pos.z) < 1) scare(c, 0.3);
    });
  }

  // ------------------------------------------------------------------------------------------- staging

  _stageOpening() {
    const cats = this.sim.cats;
    if (!cats.length) return;
    const o = this.opening;
    const by = (f) => cats.reduce((a, b) => (f(b) > f(a) ? b : a));
    o.roles.host = by((c) => c.personality.cuddly + c.personality.bold);
    const rest = cats.filter((c) => c !== o.roles.host);
    if (rest.length) o.roles.gremlin = rest.reduce((a, b) => (b.personality.mischief > a.personality.mischief ? b : a));
    const last = rest.filter((c) => c !== o.roles.gremlin);
    if (last.length) o.roles.shy = last.reduce((a, b) => (b.personality.bold < a.personality.bold ? b : a));
    // the gremlin has already knocked something off the table: it lies on the floor in front of her
    const g = o.roles.gremlin;
    const prop = g && this.sim.toys.items.find((t) => t.kind === 'prop' && t.id === 'remote');
    if (prop) {
      prop.pos.x = g.pos.x + Math.sin(g.yaw) * 0.34;
      prop.pos.z = g.pos.z + Math.cos(g.yaw) * 0.34;
      prop.pos.y = prop.radius;
      prop.surface = null;
      prop.fallen = true;
      prop.landed = true;
      prop.resting = true;
      prop.lastMovedAt = this.sim.time;
      o.prop = prop;
    }
    for (const c of cats) {
      c.needs.energy = Math.max(c.needs.energy, 0.8);
      c.needs.fun = Math.min(c.needs.fun, 0.4);
    }
  }

  /**
   * Rested needs for a new session: at least two cats ready to play, nobody starving. Needs never accumulate across
   * absence. The Sim cannot tell a reload from a new visit, so the game calls this when a returning player starts a
   * session; a save restored as-is keeps the needs it was saved with.
   */
  restForNewSession() {
    restNeeds(this.sim.cats, this.rng);
  }

  _stageReturn() {
    const sim = this.sim;
    // a normal start: everybody somewhere of their own choosing
    for (const cat of sim.cats) {
      if (cat.motor.surface) continue; // roster placed it on furniture (the box): leave it there
      const p = sim.world.randomPoint(this.rng);
      cat.place(p.x, p.z, null, this.rng.range(-Math.PI, Math.PI));
      cat.setPosture(this.rng.chance(0.5) ? 'sit' : 'stand');
    }
  }

  // ------------------------------------------------------------------------------------------- per tick

  update(dt) {
    const sim = this.sim;
    this._updateHand(dt);
    let asleep = 0;
    for (let i = 0; i < sim.cats.length; i++) {
      const cat = sim.cats[i];
      updateLife(cat, sim, dt);
      updateFear(cat, sim, this, dt);
      if (cat.asleep) asleep++;
      // a cat in the middle of something lively keeps the room alive, not only one that has just started
      else if (cat.brain.current && !QUIET.has(cat.brain.current.name) && (cat.moving || cat.action || this.sim.player.petting)) this.lively.at = sim.time;
    }
    const st = this.stats;
    st.asleep[Math.min(asleep, 3)] += dt;
    const lull = sim.time - this.lively.at;
    if (lull > st.maxLull) st.maxLull = lull;

    const o = this.opening;
    if (o.active && sim.time - this.startedAt > OPENING_LENGTH) o.active = false;

    const idle = this.settleWhenIdle && sim.time - this.inputAt > 90;
    // rule 1: if everyone is asleep anyway, wake the best-rested sleeper through the normal chain
    if (!idle && sim.cats.length > 1 && asleep === sim.cats.length) {
      let best = null;
      for (const c of sim.cats) if (!c.life.wakeNow && (!best || c.needs.energy > best.needs.energy)) best = c;
      if (best && (best.needs.energy >= 0.45 || sim.time - this.inputAt < 1.5)) {
        best.life.wakeNow = true;
        st.reliefWakes++;
      }
    }
    // rule 3: lull breaker
    if (!idle && lull > LULL_AFTER && sim.time - this.lively.nudgedAt > 8) {
      let pick = null;
      for (const c of sim.cats) {
        if (c.asleep || !c.brain.current || !QUIET.has(c.brain.current.name) || c.brain.current.name === 'sleep' || c.brain.current.name === 'hide') continue;
        if (!pick || c.needs.energy > pick.needs.energy) pick = c;
      }
      if (pick) {
        pick.life.lullUntil = sim.time + 10;
        pick.life.lullAt = sim.time;
        this.lively.nudgedAt = sim.time;
        st.nudges++;
      }
    }
    // The designated responder and the pounce token live in the attention layer (sim.attention), which sees the
    // hunt state; the director only answers questions about them (mayPounce) and makes a cat eager (eagerUntil).
    this._updateBowl();
    this._updateProps();
    this._updatePuddle(dt, asleep);
    this._updateStare(dt);
  }

  _input() {
    const t = this.sim.time;
    if (this.firstInputAt < 0) this.firstInputAt = t;
    if (this.opening.active && this.opening.gestureAt < 0) this.opening.gestureAt = t;
    this.inputAt = t;
  }

  /** The view may report where the camera is, so cats without a hand to look at look at the player. */
  setCamera(point) {
    if (!point || !Number.isFinite(point.x + point.y + point.z)) return;
    this.camera.x = point.x;
    this.camera.y = point.y;
    this.camera.z = point.z;
  }

  _updateHand(dt) {
    const sim = this.sim;
    const h = this.hand;
    const p = sim.player.hand;
    const here = !!p && sim.player.tool === 'hand';
    if (!here) {
      h.present = false;
      h.speed = 0;
      h.slowFor = 0;
      h.stillFor = 0;
    } else {
      if (!h.present) {
        h.present = true;
        h.pos.x = h.anchor.x = p.x;
        h.pos.y = h.anchor.y = p.y;
        h.pos.z = h.anchor.z = p.z;
        h.speed = 0;
        h.movedAt = sim.time;
        this._input();
      }
      const d = Math.hypot(p.x - h.pos.x, p.y - h.pos.y, p.z - h.pos.z);
      const v = Math.min(d / dt, 20);
      h.speed += (v - h.speed) * Math.min(1, dt * 12);
      h.pos.x = p.x;
      h.pos.y = p.y;
      h.pos.z = p.z;
      h.slowFor = h.speed < 0.15 ? h.slowFor + dt : 0;
      // "still" = has drifted less than 3 cm from where it came to rest
      if (Math.hypot(p.x - h.anchor.x, p.y - h.anchor.y, p.z - h.anchor.z) > 0.03) {
        h.anchor.x = p.x;
        h.anchor.y = p.y;
        h.anchor.z = p.z;
        h.stillFor = 0;
        h.movedAt = sim.time;
        this._input();
      } else h.stillFor += dt;
    }
    if (sim.player.petting) this.inputAt = sim.time;
    if (sim.toys.laser.on && sim.toys.laser.speed > 0.3) this.preyAt = this.inputAt = sim.time;
    if (sim.toys.wand.active) this.preyAt = this.inputAt = sim.time;
    const pr = this.presence;
    const src = h.present && sim.time - h.movedAt < 4 ? h.pos : this.camera;
    pr.x = src.x;
    pr.y = src.y;
    pr.z = src.z;
  }

  // ------------------------------------------------------------------------------------------- rule 1

  /** Multiplier on a cat's wish to fall asleep. */
  sleepMod(cat) {
    const sim = this.sim;
    if (this.settleWhenIdle && sim.time - this.inputAt > 90) return 1;
    let others = 0;
    let asleep = 0;
    for (const c of sim.cats) {
      if (c === cat) continue;
      others++;
      if (c.asleep || (c.brain.current && c.brain.current.name === 'sleep')) asleep++;
    }
    let m = 1;
    if (others > 0 && asleep === others) m = cat.needs.energy < 0.08 ? 1 : 0.25;
    else if (others > 1 && asleep === others - 1) m = 0.8;
    if (cat.life.lullUntil > sim.time) m *= 0.6;
    return m;
  }

  // ------------------------------------------------------------------------------------------- rule 2

  /** Multiplier on a loud behaviour's score: 0 while the slot is taken or cooling down. */
  loudMod(cat) {
    const t = this.sim.time;
    const l = this.loud;
    if (l.cat && l.cat !== cat) return 0;
    if (!l.cat && t < l.freeAt) return 0;
    return t - this.preyAt < 3 ? 0.2 : 1;
  }

  claimLoud(cat) {
    const l = this.loud;
    const t = this.sim.time;
    if (l.cat === cat) return true;
    if (l.cat || t < l.freeAt) return false;
    l.cat = cat;
    const gap = t - l.lastAt;
    if (l.lastAt > -1e8 && gap < this.stats.minLoudGap) this.stats.minLoudGap = gap;
    l.lastAt = t;
    this.stats.loudStarts++;
    return true;
  }

  releaseLoud(cat) {
    const l = this.loud;
    if (l.cat !== cat) return;
    l.cat = null;
    l.freeAt = this.sim.time + LOUD_COOLDOWN;
  }

  // ------------------------------------------------------------------------------------------- rule 3

  /** Multiplier on a quiet behaviour's score while the lull breaker is nudging this cat. */
  quietMod(cat, name) {
    if (cat.life.lullUntil <= this.sim.time) return 1;
    return name === 'watch' ? 0.5 : name === 'sleep' ? 0.6 : 0.3;
  }

  /** True when a quiet behaviour should wrap up now (the lull breaker cut its timer to 1.5 s). */
  cutShort(cat) {
    // only what it was doing when it was nudged; a quiet thing it picks afterwards is its own choice
    return cat.life.lullUntil > this.sim.time && cat.brain.since <= (cat.life.lullAt ?? -1) && cat.brain.elapsed > 1.5;
  }

  _onBehaviour(e) {
    if (QUIET.has(e.name)) return;
    this.lively.at = this.sim.time;
    this.stats.livelyStarts++;
    if (e.cat && e.cat.life) e.cat.life.lullUntil = 0;
  }

  // ------------------------------------------------------------------------------------------- rule 4

  /** May this cat start its wiggle / pounce now? The others keep stalking, flank or watch. */
  mayPounce(cat) {
    // one token for the whole room: the attention layer's (the hunt takes and returns it)
    const t = this.sim.time;
    const tok = this.sim.attention.token;
    if (tok.cat === cat) return true;
    return !tok.cat && t >= tok.freeAt && t - cat.hunt.lastPounceAt >= POUNCE_LOCKOUT;
  }

  /** Takes the token for a pounce that is not part of the hunt (cat-cat play). */
  takePounce(cat) {
    if (!cat || !this.mayPounce(cat)) return false;
    this.sim.attention.token.cat = cat;
    this.pounce.cat = cat;
    this.pounce.since = this.sim.time;
    return true;
  }

  /** Returns a token taken with takePounce. */
  pounceLanded(cat) {
    const tok = this.sim.attention.token;
    if (!cat || tok.cat !== cat) return;
    tok.cat = null;
    tok.freeAt = this.sim.time + POUNCE_ROOM_GAP;
    cat.hunt.lastPounceAt = this.sim.time;
    this.pounce.cat = null;
  }

  // ------------------------------------------------------------------------------------------- bowl, props, ambient

  /** The player tapped the bowl: fills it. @returns {boolean} whether it needed filling */
  refillBowl() {
    const b = this.bowl;
    if (b.meals >= b.max) return false;
    const asker = b.requestedBy;
    b.meals = b.max;
    b.emptyAt = -1;
    b.requestedBy = null;
    this._input();
    if (asker) this.sim.addFriendship(asker, 5, 'bowl');
    return true;
  }

  /** A cat takes one meal. @returns {boolean} false when the bowl is empty */
  takeMeal() {
    const b = this.bowl;
    if (b.meals <= 0) return false;
    b.meals--;
    if (b.meals <= 0) b.emptyAt = this.sim.time;
    return true;
  }

  _updateBowl() {
    const b = this.bowl;
    // hunger never harms: an empty bowl nobody answers is quietly topped up after a while
    if (b.meals <= 0 && b.emptyAt >= 0 && this.sim.time - b.emptyAt > 150) {
      b.meals = 3;
      b.emptyAt = -1;
      b.requestedBy = null;
    }
  }

  /** Knocked-off things nobody has touched for 60 s tidy themselves back. */
  _updateProps() {
    const sim = this.sim;
    if (this.opening.active) return;
    const items = sim.toys.items;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.kind !== 'prop' || !t.fallen || t.heldBy || !t.resting || sim.time - t.lastMovedAt < 60) continue;
      const home = this._propHome[t.id];
      const s = home && sim.world.surfaceById(home.surface);
      if (!s) continue;
      let busy = false;
      for (const c of sim.cats) if (c.surface === s) busy = true;
      if (busy) continue;
      t.pos.x = home.x;
      t.pos.z = home.z;
      t.pos.y = s.y + t.radius;
      t.vel.x = t.vel.y = t.vel.z = 0;
      t.surface = home.surface;
      t.fallen = false;
      t.landed = false;
      t.lastTouchedBy = null;
      t.resting = true;
      sim.toys.slide(t, 0, 0); // whatever was slid onto its spot meanwhile makes room
    }
  }

  /** A crash: a fear impulse for everyone, by boldness (the shy one may bolt). */
  _crash(e) {
    if (!(e.speed > 1)) return;
    for (const c of this.sim.cats) {
      if (c.asleep) continue;
      c.life.fear = Math.min(1, c.life.fear + 0.5 * (1 - c.personality.bold));
    }
  }

  _updatePuddle(dt, asleep) {
    if (asleep < 2) {
      this._puddle = 0;
      return;
    }
    const cats = this.sim.cats;
    let pair = null;
    for (let i = 0; i < cats.length && !pair; i++) {
      for (let j = i + 1; j < cats.length; j++) {
        const a = cats[i];
        const b = cats[j];
        if (a.asleep && b.asleep && Math.abs(a.pos.y - b.pos.y) < 0.1 && a.distTo(b.pos) <= 0.45) pair = a;
      }
    }
    this._puddle = pair ? this._puddle + dt : 0;
    if (pair && this._puddle >= 10) this.sim.moments.trigger('cuddlePuddle', pair);
  }

  /**
   * Ambient deck: every few minutes somebody stares at nothing for 6-10 s; 35% of the time a second cat joins.
   * Only the head and ears are taken over, and only while the cat is doing something quiet.
   */
  _updateStare(dt) {
    const sim = this.sim;
    const s = this.stare;
    if (sim.time >= s.nextAt) {
      // While the shared stare has never been seen, wait for a moment when two cats are free for it: during
      // play the timer otherwise always finds them busy and the Moment never comes. After a minute and a half
      // of waiting a lone starer goes ahead, and the wait for a pair starts again shortly after.
      const locked = !sim.moments.isUnlocked('theySeeSomething');
      const pair = sim.cats.filter((c) => this._canStare(c)).length >= 2;
      if (locked && !pair && s.waited < STARE_WAIT) {
        s.waited += STARE_RETRY;
        s.nextAt = sim.time + STARE_RETRY;
        return;
      }
      s.waited = 0;
      s.nextAt = sim.time + (locked && !pair ? this.rng.range(20, 40) : this.rng.range(240, 480));
      const r = sim.world.room;
      const wall = this.rng.chance(0.5);
      s.point.x = wall ? this.rng.range(-r.width / 2, r.width / 2) : -r.width / 2;
      s.point.z = wall ? -r.depth / 2 : this.rng.range(-r.depth / 2, r.depth / 2);
      s.point.y = this.rng.range(1.2, 2.2);
      s.until = sim.time + this.rng.range(6, 10);
      s.both = 0;
      const free = sim.cats.filter((c) => this._canStare(c));
      s.first = free.length ? this.rng.pick(free) : null;
      const rest = free.filter((c) => c !== s.first);
      // the pity rule makes sure the pair is seen eventually
      // (and the first time two cats are free for it, the second one always joins)
      s.second = s.first && rest.length && sim.moments.roll('theySeeSomething', s.first, locked ? 1 : 0.35) ? this.rng.pick(rest) : null;
      s.joinAt = sim.time + 1.5;
    }
    if (sim.time >= s.until) {
      s.first = s.second = null;
      return;
    }
    let n = 0;
    for (const c of [s.first, s.second]) {
      if (!c || !this._canStare(c) || (c === s.second && sim.time < s.joinAt)) continue;
      c.look(s.point);
      c.express({ ears: 'forward', pupil: 0.8, eyeOpen: 1, tail: 'twitch' });
      n++;
    }
    if (n === 2) {
      s.both += dt;
      if (s.both >= 3) sim.moments.trigger('theySeeSomething', s.first);
    }
  }

  _canStare(c) {
    const b = c.brain.current;
    // any awake cat that is sitting still at something quiet (only the head and ears are borrowed)
    return !c.asleep && !!b && !c.moving && !c.action && b.name !== 'sleep' && QUIET.has(b.name);
  }

  /**
   * Voice discipline (recommendation 23): at least 6 s between a cat's meows and at most one voiced call per 1.5 s
   * in the room. Purrs, chatter and the yawn squeak are not calls. Asked by Cat.say().
   */
  mayVocalise(cat, kind) {
    if (kind === 'purr' || kind === 'chatter' || kind === 'yawn') return true;
    const t = this.sim.time;
    if (t - this.voice.at < 1.5) return false;
    if ((kind === 'meow' || kind === 'mew' || kind === 'yowl') && t - (cat.life.meowAt ?? -1e9) < 6) return false;
    if (kind === 'meow' || kind === 'mew' || kind === 'yowl') cat.life.meowAt = t;
    this.voice.at = t;
    return true;
  }

  /** Affinity between two cats (0..1). */
  affinity(a, b) {
    return affinityOf(a, b);
  }
}

/** Base affinity per pair (first-run trio from the reference); anything else derives from sociability. */
export const AFFINITY = Object.freeze({ 'apricot+inkwell': 0.75, 'apricot+nimbus': 0.6, 'inkwell+nimbus': 0.35 });

export function affinityOf(a, b) {
  const key = a.id < b.id ? `${a.id}+${b.id}` : `${b.id}+${a.id}`;
  const base = AFFINITY[key] ?? 0.25 + 0.25 * (a.personality.social + b.personality.social);
  const drift = (a.life && a.life.affinity && a.life.affinity[b.id]) || 0;
  return base + drift;
}

/** Shared naps and play nudge a pair's affinity by 0.01, within +-0.15 of its base. */
export function bond(a, b, amount = 0.01) {
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!x.life) continue;
    const m = x.life.affinity || (x.life.affinity = {});
    m[y.id] = Math.max(-0.15, Math.min(0.15, (m[y.id] || 0) + amount));
  }
}
