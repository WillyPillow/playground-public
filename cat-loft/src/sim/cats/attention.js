// The attention stack: a stimulus bus between the player's tools and the cats.
// Every cat keeps ONE focus (the most salient thing, with hysteresis) and answers it in a fixed order with fixed
// latencies - ears, then eyes, then head, then body - even when it then declines to do anything about it.
// A cat that declines says so with a refusal token (ear flick, one eye opening, a tail thump, a look away).
// Also here: the presence point ("where the player is"), staggered group reactions, and the per-tick
// bookkeeping the play behaviours rely on (prey interest, petting decay, call trust).
// See docs/design/cat-behaviour.md recommendation 1 and appendix I.

import { clamp, clamp01 } from '../../core/math.js';
import { makeHuntState, trackPrey, bumpNovelty, APPEAL_FLOOR, FRESH_SECONDS } from '../toys/prey.js';
import { makePetState, petRest } from '../petting.js';

/** Stimuli by kind: sense, salience 0..1, range in metres (appendix I). */
export const STIMULI = Object.freeze({
  rustle: { sense: 'sound', salience: 1.0, range: 99, life: 1.5 }, // the treat bag
  pour: { sense: 'sound', salience: 0.9, range: 99, life: 1.5 }, // kibble into the bowl
  crash: { sense: 'sound', salience: 0.9, range: 99, life: 1.5 },
  bird: { sense: 'sight', salience: 0.7, range: 6, life: 1 },
  bell: { sense: 'sound', salience: 0.6, range: 6, life: 0.8 },
  call: { sense: 'sound', salience: 0.5, range: 8, life: 1.5 },
  prey: { sense: 'sight', salience: 0.3, range: 8, life: 0 }, // + 0.6 preyScore
  hand: { sense: 'sight', salience: 0.15, range: 4, life: 0 }, // + 0.3 when it moved in the last second
  treat: { sense: 'smell', salience: 0.5, range: 1.5, life: 3 },
  catnip: { sense: 'smell', salience: 0.6, range: 2.5, life: 4 },
  object: { sense: 'sight', salience: 0.4, range: 4, life: 10 }, // a new motionless thing
  blink: { sense: 'sight', salience: 0.6, range: 99, life: 2.5 }, // the player's slow blink
});

/** Response latencies in seconds. The ear latency is the "input received" signal: personality never touches it. */
export const LATENCY = Object.freeze({ ears: [0.08, 0.15], eyes: [0.12, 0.2], head: [0.25, 0.35], body: [0.5, 1.2], consider: [0.5, 1.5], considerMax: 3 });
export const HYSTERESIS = 1.3;
export const WAVE = Object.freeze([0.08, 0.25]);
export const PRESENCE_HAND_SECONDS = 4;
export const REFUSAL_TOKENS = Object.freeze(['earFlick', 'oneEye', 'tailThump', 'lookAway']);
export const RUSTLE_COOLDOWN = 8;
/** prey-like play nobody has taken up for this long makes the best-placed cat the designated responder */
export const RESPONDER_AFTER = 2.5;
/** seconds a cat that said yes to a call has to set off; after that she owes a refusal token instead */
export const CALL_WINDOW = 5;
/** a cat that has declined a toy does not say so again for this long */
export const TOY_REFUSAL_GAP = 20;
const FOCUS_INTERVAL = 0.1;
const VISION_COS = Math.cos((100 * Math.PI) / 180); // a 200 degree cone
/** Behaviours that drive the head, ears and tail themselves: the overlay keeps its hands off while they run. */
const OWNERS = Object.freeze({ chase: true, petted: true, treat: true, protest: true, catnip: true, poke: true, come: true });

function makeAttn(cat) {
  return {
    /** what the cat is attending to, or null */
    focus: null,
    _f: { key: '', kind: 'hand', pos: { x: 0, y: 0, z: 0 }, score: 0, salience: 0, interest: 0, since: 0, stim: null },
    /** how far down the response order it has got: 0 nothing, 1 ears, 2 eyes, 3 head, 4 body */
    stage: 0,
    earsAt: 0,
    eyesAt: 0,
    headAt: 0,
    bodyAt: Infinity,
    /** no locomotion toward the focus before this time (the consideration pause) */
    considerUntil: 0,
    judged: true,
    /** the refusal token being shown, or null */
    refusal: null,
    _r: { token: 'earFlick', why: '', at: -10, until: 0, ears: 'neutral', tail: 'neutral', eyeOpen: 1 },
    refusals: 0,
    lastRefusalAt: -10,
    /** per-cat delay for the shared stimulus in flight (the wave) */
    wave: 0,
    laserFrom: 0,
    featherFrom: 0,
    birdFrom: 0,
    muteKey: '',
    muteUntil: 0,
    dwellUntil: Infinity,
    wrote: false,
    timer: (cat.index % 3) * (FOCUS_INTERVAL / 3),
    /** how much it believes a call means something: 0..1 */
    callTrust: 1,
    /** sim time of the last 'toy' refusal (they are not repeated within TOY_REFUSAL_GAP) */
    toyRefusedAt: -1e9,
    /** the dinner bell: it heard the treat bag and is coming, until this time */
    bellUntil: 0,
    blink: null,
    /** a new, motionless thing this cat has been given to inspect (see the poke behaviour) */
    pokeTarget: null,
    blinkXpAt: -99,
  };
}

export class Attention {
  /** @param {import('../sim.js').Sim} sim */
  constructor(sim) {
    this.sim = sim;
    this.rng = sim.rng.fork('attention');
    /** where the player watches from; set with sim.setCamera() */
    this.camera = { x: sim.world.room.width * 0.42, y: 1.7, z: sim.world.room.depth * 0.7 };
    this.hand = { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0, has: false, movedAt: -99, speed: 0, stillFor: 0 };
    this._presence = { x: 0, y: 0, z: 0 };
    this._floor = { x: 0, y: 0, z: 0 };
    /** @type {Array<{ kind: string, sense: string, pos: {x:number,y:number,z:number}, salience: number, range: number, at: number, until: number, id: number, shared: boolean }>} */
    this.stimuli = [];
    this._pool = [];
    this._nextId = 1;
    this._rustleAt = -99;
    this._bellAt = -99;
    this.preySince = -1;
    this.flags = {};
    /** the pounce token: one cat at a time may wiggle or pounce, with a room-wide gap after each landing */
    this.token = { cat: null, freeAt: 0 };
    this._pokeTimer = 0.5;
    this._lastCall = { time: -99, rewarded: true };
    for (const cat of sim.cats) this.adopt(cat);
    const bus = sim.bus;
    bus.on('laser:on', () => this._wave('laserFrom'));
    bus.on('wand:on', () => this._wave('featherFrom'));
    bus.on('bird:arrive', () => this._wave('birdFrom'));
    bus.on('prop:land', (e) => this.emit('crash', e.pos));
    bus.on('toy:jingle', (e) => {
      if (sim.time - this._bellAt > 0.4) {
        this._bellAt = sim.time;
        this.emit('bell', e.pos, { shared: false });
      }
    });
    bus.on('treat:drop', (e) => {
      this.emit('treat', e.pos, { shared: false });
      this._lastCall.rewarded = true;
      for (const cat of sim.cats) if (sim.time - cat.hunt.lastLaserPounceAt < 5) cat.hunt.frustration = Math.max(0, cat.hunt.frustration - 0.6);
    });
    bus.on('catnip:drop', (e) => this.emit('catnip', e.pos, { shared: false }));
    bus.on('tool:change', (e) => {
      const key = e.tool === 'wand' ? 'feather' : e.tool === 'laser' ? 'laser' : e.tool === 'throw' ? sim.player.throwable : null;
      if (key) for (const cat of sim.cats) bumpNovelty(cat, key);
      if (e.tool === 'treat') this.rustle();
    });
  }

  /** Gives a cat its attention, hunt and petting state (done for every cat of the Sim at construction). */
  adopt(cat) {
    cat.attn = makeAttn(cat);
    cat.hunt = makeHuntState(cat);
    cat.pet = makePetState();
    cat.nip = { refractoryUntil: 0, afterglowUntil: 0, braveUntil: 0, sniffed: {} };
  }

  // ------------------------------------------------------------------------------------------- stimulus bus

  /**
   * Announces something interesting. kind is a key of STIMULI (its sense, salience, range and life are the defaults).
   * shared stimuli reach each cat after its own 80 - 250 ms delay, so heads turn as a wave.
   * @param {keyof typeof STIMULI} kind
   * @param {{x:number,y:number,z:number}} pos
   * @param {{ salience?: number, range?: number, life?: number, shared?: boolean }} [opts]
   */
  emit(kind, pos, opts = {}) {
    const def = STIMULI[kind];
    if (!def || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
    const now = this.sim.time;
    let s = null;
    for (let i = 0; i < this._pool.length; i++) if (this._pool[i].until <= now) s = this._pool[i];
    if (!s) {
      if (this._pool.length >= 24) return null;
      s = { kind, sense: 'sound', pos: { x: 0, y: 0, z: 0 }, salience: 0, range: 0, at: 0, until: 0, id: 0, shared: true };
      this._pool.push(s);
    }
    s.kind = kind;
    s.sense = def.sense;
    s.pos.x = pos.x;
    s.pos.y = Number.isFinite(pos.y) ? pos.y : 0;
    s.pos.z = pos.z;
    s.salience = opts.salience ?? def.salience;
    s.range = opts.range ?? def.range;
    s.at = now;
    s.until = now + (opts.life ?? def.life);
    s.id = this._nextId++;
    s.shared = opts.shared !== false;
    if (s.shared) for (const cat of this.sim.cats) cat.attn.wave = this.rng.range(WAVE[0], WAVE[1]);
    return s;
  }

  _wave(field) {
    const now = this.sim.time;
    for (const cat of this.sim.cats) cat.attn[field] = now + this.rng.range(WAVE[0], WAVE[1]);
  }

  /** The treat bag rustles (at most every 8 s): every ear turns, foodies come trotting, sleeping foodies wake. */
  rustle() {
    const sim = this.sim;
    if (sim.time - this._rustleAt < RUSTLE_COOLDOWN) return false;
    this._rustleAt = sim.time;
    this.emit('rustle', this.presenceOnFloor());
    for (const cat of sim.cats) if (cat.personality.foodie >= 0.7 && cat.needs.food < 0.9) cat.attn.bellUntil = sim.time + 6;
    return true;
  }

  // ------------------------------------------------------------------------------------------- presence

  /** Where "the player" is for a cat to look at: the hand if it moved in the last 4 s, otherwise the camera. */
  presence() {
    const h = this.hand;
    const p = this._presence;
    const src = h.has && this.sim.time - h.movedAt < PRESENCE_HAND_SECONDS ? h : this.camera;
    p.x = src.x;
    p.y = src.y;
    p.z = src.z;
    return p;
  }

  /** The presence point brought down onto the floor inside the room (somewhere a cat can walk to). */
  presenceOnFloor() {
    const p = this.presence();
    const w = this.sim.world.clampToWalkable(p.x, p.z, null);
    this._floor.x = w.x;
    this._floor.y = 0;
    this._floor.z = w.z;
    return this._floor;
  }

  setCamera(point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return;
    this.camera.x = point.x;
    this.camera.y = point.y;
    this.camera.z = point.z;
  }

  // ------------------------------------------------------------------------------------------- refusals

  /**
   * The cat declines (a call, a toy, a blink): show one refusal token now. Never silent, never nothing.
   * @returns {string} the token shown
   */
  refuse(cat, why = '') {
    const a = cat.attn;
    const now = this.sim.time;
    if (a.refusal && now < a.refusal.until) return a.refusal.token;
    const pose = cat.pose;
    const lying = cat.posture === 'loaf' || cat.posture === 'curl' || cat.posture === 'side' || cat.posture === 'sphinx' || cat.posture === 'belly';
    const token = cat.asleep || cat.needs.energy < 0.2 ? 'oneEye' : cat.behaviour === 'chase' || cat.moving ? 'earFlick' : lying ? 'tailThump' : cat.rng.chance(0.5) ? 'lookAway' : 'earFlick';
    const r = a._r;
    r.token = token;
    r.why = why;
    r.at = now;
    r.until = now + (token === 'earFlick' ? 0.12 : token === 'oneEye' ? 1 : token === 'tailThump' ? 0.6 : 1.1);
    r.ears = pose.ears;
    r.tail = pose.tail;
    r.eyeOpen = pose.eyeOpen;
    a.refusal = r;
    a.refusals++;
    a.lastRefusalAt = now;
    this.sim.bus.emit('cat:refuse', { cat, token, why });
    return token;
  }

  _applyRefusal(cat) {
    const a = cat.attn;
    const r = a.refusal;
    if (!r) return;
    const pose = cat.pose;
    const now = this.sim.time;
    if (now >= r.until) {
      // put back what the token borrowed, unless a behaviour has changed it since
      if (r.token === 'earFlick' && pose.ears === 'back') pose.ears = r.ears;
      if (r.token === 'oneEye' && pose.ears === 'back') pose.ears = r.ears;
      if (r.token === 'tailThump' && pose.tail === 'swish') pose.tail = r.tail;
      if (r.token === 'oneEye' && !cat.asleep) pose.eyeOpen = r.eyeOpen;
      if (r.token === 'lookAway') cat.look(null);
      a.refusal = null;
      return;
    }
    if (r.token === 'earFlick') pose.ears = 'back';
    else if (r.token === 'oneEye') {
      if (now - r.at < 0.12) pose.ears = 'back';
      else if (pose.ears === 'back') pose.ears = r.ears;
      pose.eyeOpen = 0.35; // one eye, opened a crack (cat.update shuts the eyes of a sleeper again right after)
    } else if (r.token === 'tailThump') pose.tail = 'swish';
    else if (r.token === 'lookAway') {
      const p = this.presence();
      const dx = cat.pos.x - p.x;
      const dz = cat.pos.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      LOOK.x = cat.pos.x + (dx / d) * 1.5 + (dz / d) * 0.8;
      LOOK.y = cat.pos.y + 0.1;
      LOOK.z = cat.pos.z + (dz / d) * 1.5 - (dx / d) * 0.8;
      cat.look(LOOK);
    }
  }

  // ------------------------------------------------------------------------------------------- calling, blinking

  /**
   * The player called. Every ear turns; each cat comes with probability
   * clamp(0.15 + 0.12 L + 0.2 bold + 0.25 hunger + 0.15 affection - 0.4 asleep - 0.3 busy, 0.02, 0.95) x callTrust,
   * and the ones that stay put say so with a refusal token.
   */
  call(pos) {
    const sim = this.sim;
    this.emit('call', pos);
    // a call that led to nothing costs trust: spam it and all you get is ear flicks
    const last = this._lastCall;
    if (!last.rewarded && sim.time - last.time < 30) for (const cat of sim.cats) cat.attn.callTrust = Math.max(0.1, cat.attn.callTrust - 0.15);
    last.time = sim.time;
    last.rewarded = false;
    for (const cat of sim.cats) {
      const p = this.callChance(cat);
      // only a cat that could come may say yes: a sleeper, or one that has only just come, says no out loud
      const can = !cat.asleep && !(cat.brain.cooldowns.come > sim.time);
      const answer = cat.rng.chance(p) && can;
      cat.memory.call = { pos, time: sim.time, answer, p };
      if (!answer) this.refuse(cat, 'call');
    }
  }

  callChance(cat) {
    const busy = cat.behaviour === 'chase' || cat.behaviour === 'eat' || cat.behaviour === 'treat' || cat.behaviour === 'catnip';
    const p = 0.15 + 0.12 * cat.friendship.level + 0.2 * cat.personality.bold + 0.25 * (1 - cat.needs.food) + 0.15 * (1 - cat.needs.affection) - (cat.asleep ? 0.4 : 0) - (busy ? 0.3 : 0);
    return clamp(p, 0.02, 0.95) * cat.attn.callTrust;
  }

  /**
   * The player slow-blinks at a cat. A calm, awake cat turns to the camera and may blink back after 0.6 - 1.8 s;
   * a hunting or sleeping one answers with an ear flick only.
   * @returns {boolean} whether the cat will consider answering
   */
  slowBlink(cat) {
    const sim = this.sim;
    if (!cat || !cat.attn) return false;
    const a = cat.attn;
    if (a.blink) return true;
    const calm = !cat.asleep && cat.pose.arousal < 0.65 && !BUSY_BLINK[cat.behaviour] && !cat.jumping;
    if (!calm) {
      this.refuse(cat, 'blink');
      return false;
    }
    if (cat.moving && (cat.behaviour === 'wander' || cat.behaviour === 'idle')) cat.stop(); // it pauses mid-stroll to look at you
    const p = clamp(0.35 + 0.1 * cat.friendship.level + 0.3 * cat.personality.cuddly - 0.3 * cat.pose.arousal, 0.15, 0.95);
    a.blink = { at: sim.time, answerAt: sim.time + cat.rng.range(0.6, 1.8), will: cat.rng.chance(p), done: false, until: 0 };
    return true;
  }

  _updateBlink(cat) {
    const a = cat.attn;
    const b = a.blink;
    const sim = this.sim;
    const now = sim.time;
    if (cat.asleep || cat.behaviour === 'chase') {
      a.blink = null;
      return;
    }
    if (!b.done) {
      cat.look(this.camera);
      if (now < b.answerAt) return;
      b.done = true;
      b.until = now + 2.2;
      if (!b.will) {
        this.refuse(cat, 'blink');
        b.until = now + 1.2;
        return;
      }
      cat.play('slowBlink');
      cat.needs.affection = Math.min(1, cat.needs.affection + 0.15);
      if (now - a.blinkXpAt >= 45) {
        a.blinkXpAt = now;
        sim.addFriendship(cat, 4, 'blink');
      }
      sim.bus.emit('cat:slowblink', { cat, returned: true });
      if (cat.rng.chance(0.3 + 0.1 * cat.friendship.level)) cat.memory.call = { pos: { ...this.presenceOnFloor() }, time: now + 1.6, answer: true, p: 1, quiet: true };
    } else if (now >= b.until) {
      a.blink = null;
      cat.look(null); // the soft look away
    } else if (now < b.until - 0.7) cat.look(this.camera);
  }

  // ------------------------------------------------------------------------------------------- per tick

  update(dt) {
    const sim = this.sim;
    const now = sim.time;
    // the hand: has it moved, how fast
    const hp = sim.player.hand;
    const h = this.hand;
    if (hp) {
      const moved = h.has ? Math.hypot(hp.x - h.x, hp.y - h.y, hp.z - h.z) : 1;
      h.speed = h.has && dt > 0 ? moved / dt : 0;
      // "moved" = has drifted a centimetre from where it last rested; a per-tick distance test would call a
      // slow glide still at high refresh rates
      if (!h.has || Math.hypot(hp.x - h.ax, hp.y - h.ay, hp.z - h.az) > 0.01) {
        h.ax = hp.x;
        h.ay = hp.y;
        h.az = hp.z;
        h.movedAt = now;
        h.stillFor = 0;
      } else h.stillFor += dt;
      h.x = hp.x;
      h.y = hp.y;
      h.z = hp.z;
      h.has = true;
    } else {
      h.has = false;
      h.speed = 0;
    }
    // the pounce token cannot be held by a cat that is no longer hunting
    const tok = this.token;
    if (tok.cat && tok.cat.behaviour !== 'chase' && !(sim.director.pounce.cat === tok.cat && now - sim.director.pounce.since < 4)) tok.cat = sim.director.pounce.cat = null;

    if (sim.player.petting) this._lastCall.rewarded = true;
    this._pokeTimer -= dt;
    if (this._pokeTimer <= 0) {
      this._pokeTimer = 0.5;
      this._assignPokes();
    }

    let anyPrey = false;
    let anyEngaged = false;
    const cats = sim.cats;
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i];
      const a = cat.attn;
      trackPrey(cat, sim, dt);
      if (cat.hunt.prey > 0.35) anyPrey = true;
      if (cat.behaviour === 'chase') anyEngaged = true;
      const pet = sim.player.petting;
      if (!pet || pet.cat !== cat) {
        petRest(cat, sim, dt);
        cat.pet.sleepPet = 0;
      } else if (cat.behaviour !== 'petted') {
        // touched but not answering: asleep (the sleepy refusal: 'mrrp?', one eye, back to sleep) or sulking
        const p = cat.pet;
        if (cat.asleep) {
          p.sleepPet += dt;
          if (now - p.sleepyAt > 6) {
            p.sleepyAt = now;
            this.refuse(cat, 'pet');
            cat.say('mrrp', 0.3);
          }
        } else if (now < p.refuseUntil && now - p.sleepyAt > 3) {
          p.sleepyAt = now;
          this.refuse(cat, 'pet');
        }
        petRest(cat, sim, dt);
      }
      // "yes" that never turned into coming (something better held her) is still owed an answer: never nothing
      const called = cat.memory.call;
      if (called && called.answer && !called.quiet && now - called.time > CALL_WINDOW) {
        called.answer = false;
        this.refuse(cat, 'call');
      }
      if (a.callTrust < 1) a.callTrust = Math.min(1, a.callTrust + 0.01 * dt);
      a.timer -= dt;
      if (a.timer <= 0) {
        a.timer = FOCUS_INTERVAL;
        this._pickFocus(cat);
      }
      this._respond(cat);
      if (a.blink) this._updateBlink(cat);
      this._applyRefusal(cat);
    }
    // designated responder: prey-like play that nobody has taken up within 4 s halves the best cat's threshold
    if (anyPrey && !anyEngaged) {
      if (this.preySince < 0) this.preySince = now;
      if (now - this.preySince > RESPONDER_AFTER) {
        let best = null;
        for (let i = 0; i < cats.length; i++) {
          const c = cats[i];
          if (c.asleep || c.needs.energy < 0.12 || c.hunt.appeal <= APPEAL_FLOOR) continue;
          if (!best || c.hunt.appeal > best.hunt.appeal) best = c;
        }
        for (let i = 0; i < cats.length; i++) cats[i].hunt.commitScale = cats[i] === best ? 0.5 : 1;
      }
    } else {
      this.preySince = -1;
      if (anyEngaged) for (let i = 0; i < cats.length; i++) cats[i].hunt.commitScale = 1;
    }
  }

  /** Hands every new, motionless thing (a thrown toy at rest, a fallen prop) to the best-placed free cat to inspect. */
  _assignPokes() {
    const sim = this.sim;
    const now = sim.time;
    const items = sim.toys.items;
    const cats = sim.cats;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.poked || t.removed || t.heldBy || !t.resting || t.restAt === undefined || t.kind === 'treat' || (t.kind === 'prop' && !t.fallen)) continue;
      if (now - t.restAt < FRESH_SECONDS) continue; // still prey: let somebody hunt it first
      if (now - t.restAt > 40) {
        t.poked = true; // not new any more
        continue;
      }
      if (t.pokeClaim && t.pokeClaim.attn.pokeTarget === t) continue;
      let best = null;
      let bestScore = 0;
      for (let j = 0; j < cats.length; j++) {
        const c = cats[j];
        if (c.asleep || c.needs.energy < 0.12 || c.attn.pokeTarget || BUSY[c.behaviour]) continue;
        const s = (0.3 + c.personality.bold + c.personality.playful) / (1 + c.distTo(t.pos) / 2);
        if (s > bestScore) {
          bestScore = s;
          best = c;
        }
      }
      if (!best) continue;
      t.pokeClaim = best;
      best.attn.pokeTarget = t;
      if (!t.announced) {
        t.announced = true;
        this.emit('object', t.pos, { shared: false });
      }
    }
    for (let j = 0; j < cats.length; j++) {
      const t = cats[j].attn.pokeTarget;
      if (t && (t.poked || t.removed || t.heldBy || !t.resting)) cats[j].attn.pokeTarget = null;
    }
  }

  /** Can this cat perceive a stimulus of this sense at this point? */
  _perceives(cat, sense, pos, range) {
    const dx = pos.x - cat.pos.x;
    const dz = pos.z - cat.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) return -1;
    if (sense === 'sight') {
      if (cat.asleep) return -1;
      if (d > 0.3) {
        // vision cone of 200 degrees around where the head points (the body's heading is close enough)
        const c = (dx * Math.sin(cat.yaw) + dz * Math.cos(cat.yaw)) / d;
        if (c < VISION_COS) return -1;
      }
    }
    return d;
  }

  _interest(cat, kind) {
    const p = cat.personality;
    switch (kind) {
      case 'prey':
        return 0.3 + 0.7 * p.playful;
      case 'rustle':
      case 'treat':
      case 'pour':
        return 0.4 + 0.6 * p.foodie;
      case 'hand':
        return 0.4 + 0.3 * p.cuddly + 0.3 * p.bold;
      case 'bird':
      case 'bell':
        return 0.4 + 0.6 * p.playful;
      case 'object':
      case 'catnip':
        return 0.3 + 0.35 * (p.bold + p.playful);
      default:
        return 1; // crash, call, blink: everybody notices
    }
  }

  _consider(cat, key, kind, pos, salience, interest, d, stim) {
    const a = cat.attn;
    if (key === a.muteKey && this.sim.time < a.muteUntil) return;
    let score = (salience * interest) / (1 + d / 3);
    const cur = a.focus;
    if (cur && cur.key === key) score *= HYSTERESIS;
    if (score <= BEST.score) return;
    BEST.score = score;
    BEST.key = key;
    BEST.kind = kind;
    BEST.pos = pos;
    BEST.salience = salience;
    BEST.interest = interest;
    BEST.stim = stim;
  }

  _pickFocus(cat) {
    const sim = this.sim;
    const now = sim.time;
    const a = cat.attn;
    BEST.score = 0.03;
    BEST.key = '';
    // announced stimuli
    for (let i = 0; i < this._pool.length; i++) {
      const s = this._pool[i];
      if (now >= s.until || now < s.at + (s.shared ? a.wave : 0)) continue;
      const d = this._perceives(cat, s.sense, s.pos, s.range);
      if (d < 0) continue;
      this._consider(cat, 's' + s.id, s.kind, s.pos, s.salience, this._interest(cat, s.kind), d, s);
    }
    // the thing it might hunt
    const h = cat.hunt;
    if (h.key && !cat.asleep && !(h.key === 'laser' && now < a.laserFrom) && !(h.key === 'feather' && now < a.featherFrom)) {
      const pos = h.key === 'laser' ? sim.toys.laser.pos : h.key === 'feather' ? sim.toys.wand.feather.pos : h.toy ? h.toy.pos : null;
      if (pos && h.prey > 0.02) {
        const d = this._perceives(cat, 'sight', pos, STIMULI.prey.range);
        if (d >= 0 && (h.visible || now - h.lostAt < 3)) this._consider(cat, 'prey:' + h.key, 'prey', pos, STIMULI.prey.salience + 0.6 * h.prey, this._interest(cat, 'prey'), d, null);
      }
    }
    // the bird on the sill
    if (sim.bird.present && now >= a.birdFrom) {
      const d = this._perceives(cat, 'sight', sim.bird.pos, STIMULI.bird.range);
      if (d >= 0) this._consider(cat, 'bird', 'bird', sim.bird.pos, STIMULI.bird.salience, this._interest(cat, 'bird'), d, null);
    }
    // the player's hand
    const hand = this.hand;
    if (hand.has) {
      const d = this._perceives(cat, 'sight', hand, STIMULI.hand.range);
      if (d >= 0) this._consider(cat, 'hand', 'hand', hand, STIMULI.hand.salience + (now - hand.movedAt < 1 ? 0.3 : 0), this._interest(cat, 'hand'), d, null);
    }

    const cur = a.focus;
    if (!BEST.key) {
      if (cur) this._drop(cat);
      return;
    }
    if (cur && cur.key === BEST.key) {
      cur.score = BEST.score;
      cur.salience = BEST.salience;
      // nothing holds a cat's gaze for ever: after a few seconds a dull thing is tuned out for a while
      if (now >= a.dwellUntil) {
        a.muteKey = cur.key;
        a.muteUntil = now + 8;
        this._drop(cat);
      }
      return;
    }
    // a new focus: schedule the fixed response order
    const f = a._f;
    f.key = BEST.key;
    f.kind = BEST.kind;
    f.pos = BEST.pos; // live reference (a lure, the hand) or the stimulus' own copy
    f.score = BEST.score;
    f.salience = BEST.salience;
    f.interest = BEST.interest;
    f.since = now;
    f.stim = BEST.stim;
    if (cur && a.wrote) this._release(cat);
    a.focus = f;
    a.stage = 0;
    const r = cat.rng;
    a.earsAt = now + r.range(LATENCY.ears[0], LATENCY.ears[1]);
    a.eyesAt = now + r.range(LATENCY.eyes[0], LATENCY.eyes[1]);
    a.headAt = now + r.range(LATENCY.head[0], LATENCY.head[1]);
    a.bodyAt = f.interest * f.salience > 0.4 || f.interest > 0.75 ? now + r.range(LATENCY.body[0], LATENCY.body[1]) : Infinity;
    a.considerUntil = now + Math.min(LATENCY.considerMax, r.range(LATENCY.consider[0], LATENCY.consider[1]) * (2 - cat.personality.energy));
    a.dwellUntil = f.kind === 'prey' ? Infinity : now + r.range(2.5, 5) + (f.kind === 'bird' ? 6 : 0);
    a.judged = f.kind !== 'prey';
  }

  _drop(cat) {
    const a = cat.attn;
    if (a.wrote) this._release(cat);
    a.focus = null;
    a.stage = 0;
  }

  /** Gives back the pose fields the overlay borrowed. */
  _release(cat) {
    const a = cat.attn;
    a.wrote = false;
    if (OWNERS[cat.behaviour]) return;
    if (cat.pose.ears === 'forward') cat.pose.ears = 'neutral';
    if (!cat.asleep) cat.look(null);
  }

  /** Plays the response order for the cat's focus: ears, eyes, head, body. */
  _respond(cat) {
    const a = cat.attn;
    const f = a.focus;
    if (!f) return;
    const now = this.sim.time;
    if (f.stim && now >= f.stim.until + 1.5) {
      this._drop(cat);
      return;
    }
    const stage = now >= a.bodyAt ? 4 : now >= a.headAt ? 3 : now >= a.eyesAt ? 2 : now >= a.earsAt ? 1 : 0;
    a.stage = stage;
    // a toy it has looked at and will not chase: say so (within 300 ms of the head turning)
    if (!a.judged && stage >= 3) {
      a.judged = true;
      // it is being offered, and declined. Said once: a focus that flips away and back re-arms the judgement,
      // and a cat settling down to sleep has already given her answer.
      if (cat.hunt.appeal < APPEAL_FLOOR && cat.hunt.prey > 0.3 && cat.behaviour !== 'chase' && cat.behaviour !== 'sleep' && now - a.toyRefusedAt > TOY_REFUSAL_GAP) {
        a.toyRefusedAt = now;
        this.refuse(cat, 'toy');
      }
    }
    if (stage === 0 || OWNERS[cat.behaviour]) return;
    const pose = cat.pose;
    // ears: always, asleep or not
    if (pose.ears === 'neutral') {
      pose.ears = 'forward';
      a.wrote = true;
    }
    if (cat.asleep) {
      if (now - f.since > 1.2 && pose.ears === 'forward') pose.ears = 'neutral';
      return;
    }
    if (stage >= 2) {
      if (pose.eyeOpen < 0.9) pose.eyeOpen = Math.min(1, pose.eyeOpen + 0.3);
      const pupil = clamp01(0.45 + 0.45 * f.salience);
      if (pose.pupil < pupil) pose.pupil = pupil;
    }
    if (stage >= 3 && !cat.attn.blink && !(a.refusal && a.refusal.token === 'lookAway')) {
      cat.look(f.pos);
      a.wrote = true;
    }
    if (stage >= 4 && !cat.moving && !cat.action && (cat.posture === 'stand' || cat.posture === 'sit')) cat.faceToward(f.pos);
  }
}

const BUSY_BLINK = Object.freeze({ chase: true, protest: true, treat: true, eat: true, catnip: true, come: true, poke: true });
const BUSY = Object.freeze({ chase: true, petted: true, treat: true, eat: true, catnip: true, protest: true, sleep: true, come: true });
const BEST = { score: 0, key: '', kind: 'hand', pos: null, salience: 0, interest: 0, stim: null };
const LOOK = { x: 0, y: 0, z: 0 };
