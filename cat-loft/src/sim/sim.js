// The simulation: the world, the cats, the toys and the player's commands, advanced by update(dt).
// Headless and deterministic: no DOM, no three.js, all randomness from one seeded Rng.

import { Emitter } from '../core/events.js';
import { Rng } from '../core/rng.js';
import { clamp, clamp01 } from '../core/math.js';
import { TOOLS, THROWABLES } from './types.js';
import { createLayout } from './world/layout.js';
import { World } from './world/world.js';
import { ToyBox } from './toys/toys.js';
import { Cat, friendshipLevel } from './cats/cat.js';
import { separateCats } from './cats/space.js';
import { DEFAULT_ROSTER } from './cats/roster.js';
import { BEHAVIOURS } from './cats/behaviours/index.js';
import { Moments, MOMENTS } from './moments.js';
import { Attention } from './cats/attention.js'; // [play] the attention stack / stimulus bus
// [life] room director and friendship bookkeeping
import { Director } from './director.js';
import { Friendship } from './friendship.js';

export const MAX_DT = 0.05;
export const MAX_THROW_SPEED = 14;
export const TREAT_MAX = 5;
export const TREAT_REGEN = 20;
export const CATNIP_COOLDOWN = 60;
export const SIM_SAVE_VERSION = 1;
/** a saved clock beyond this (about 30 years of play) is damage, not progress */
export const MAX_SAVED_TIME = 1e9;
const UP = Object.freeze({ x: 0, y: 1, z: 0 });
const PET_TIMEOUT = 0.5;

const finite3 = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

export class Sim {
  /**
   * @param {{ seed?: number, layout?: import('./types.js').Layout, roster?: ReadonlyArray<import('./cats/roster.js').RosterEntry>,
   *           save?: object|null, behaviours?: import('./cats/brain.js').Behaviour[], moments?: import('./moments.js').MomentDef[] }} [opts]
   */
  constructor({ seed = 1, layout = createLayout(), roster = DEFAULT_ROSTER, save = null, behaviours = BEHAVIOURS, moments = MOMENTS } = {}) {
    this.seed = seed;
    this.bus = new Emitter();
    /** Who the cats are (fixed traits such as the favourite toy): from the seed alone, the same on every visit. */
    this.idRng = new Rng(seed);
    // What happens today: the seed mixed with how far the save has got, so a returning player does not walk
    // into the same tableau, the same first minute and the same bird timetable every time. Still deterministic:
    // the same seed and save always replay the same session. A new game (no clock yet) is the seed itself.
    const played = save && typeof save === 'object' && Number.isFinite(save.time) && save.time > 0 ? Math.floor(Math.min(save.time, MAX_SAVED_TIME) * 1000) : 0;
    this.rng = played ? this.idRng.fork(`session:${played}`) : new Rng(seed);
    this.time = 0;
    this.world = new World(layout);
    /** The behaviours every cat chooses from. */
    this.behaviours = behaviours;
    this.env = { mode: /** @type {'day'|'evening'} */ ('day') };
    this.bird = { present: false, pos: { x: layout.window ? layout.window.x : 0, y: (layout.window ? layout.window.sill : 1) + 0.06, z: -layout.room.depth / 2 - 0.14 }, t: 0 };
    this._birdRng = this.rng.fork('bird');
    this._birdNext = this._birdRng.range(40, 100);
    this._birdLeave = 0;
    this._birdChirp = 0;
    this.player = {
      tool: /** @type {import('./types.js').ToolName} */ ('hand'),
      throwable: /** @type {import('./types.js').ThrowableKind} */ ('ball'),
      /** @type {{x:number,y:number,z:number}|null} */
      hand: null,
      /** @type {{ cat: Cat, zone: string, point: {x:number,y:number,z:number}, speed: number }|null} */
      petting: null,
      treats: { count: TREAT_MAX, max: TREAT_MAX, cooldown: 0 },
      catnip: { cooldown: 0 },
      /** @type {import('./toys/toys.js').Toy|null} the toy the hand is carrying */
      held: null,
    };
    this._hand = { x: 0, y: 0, z: 0 };
    this._pet = { cat: null, zone: 'back', point: { x: 0, y: 0, z: 0 }, speed: 0 };
    this._petAt = 0;
    this.toys = new ToyBox(this);
    /** @type {Cat[]} */
    this.cats = [];
    roster.forEach((entry, i) => this.cats.push(new Cat(this, entry, i)));
    // [play] stimulus bus, per-cat focus, presence point; gives every cat its .attn, .hunt, .pet and .nip state
    this.attention = new Attention(this);
    // [life] friendship caps (must exist before Moments, which pays +5 through it)
    this.friendship = new Friendship(this);
    this.moments = new Moments(this, moments, save && save.moments);
    if (save) this._restore(save);
    // [life] the room director: creates cat.life, stages the opening (no save) or a rested room (save)
    this.director = new Director(this, save);
  }

  /** @returns {Cat|null} */
  catById(id) {
    return this.cats.find((c) => c.id === id) || null;
  }

  // ------------------------------------------------------------------------------------------- update

  /** Advances the simulation. dt is clamped to [0, 0.05] seconds. */
  update(dt) {
    if (!(dt > 0)) return;
    if (dt > MAX_DT) dt = MAX_DT;
    this.time += dt;
    const pl = this.player;
    if (pl.treats.count < pl.treats.max) {
      pl.treats.cooldown -= dt;
      if (pl.treats.cooldown <= 0) {
        pl.treats.count++;
        pl.treats.cooldown = pl.treats.count < pl.treats.max ? TREAT_REGEN : 0;
      }
    }
    if (pl.catnip.cooldown > 0) pl.catnip.cooldown = Math.max(0, pl.catnip.cooldown - dt);
    if (pl.petting && this.time - this._petAt > PET_TIMEOUT) pl.petting = null;
    this.toys.update(dt);
    this.director.update(dt); // [life]
    for (let i = 0; i < this.cats.length; i++) this.cats[i].update(dt);
    separateCats(this.cats, dt);
    this.attention.update(dt); // [play] after the cats: the overlay is the last writer of ears / eyes / lookAt
    this._updateBird(dt);
  }

  _updateBird(dt) {
    const b = this.bird;
    if (b.present) {
      b.t += dt;
      if (this.time >= this._birdChirp) {
        this._birdChirp = this.time + this._birdRng.range(4, 10);
        this.bus.emit('bird:chirp', { pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z } });
      }
      if (this.time >= this._birdLeave) {
        b.present = false;
        b.t = 0;
        this._birdNext = this.time + this._birdRng.range(90, 240);
        this.bus.emit('bird:leave', {});
      }
    } else if (this.time >= this._birdNext) {
      if (this.env.mode !== 'day') {
        this._birdNext = this.time + 30;
        return;
      }
      const w = this.world.layout.window;
      b.present = true;
      b.t = 0;
      if (w) b.pos.x = w.x + this._birdRng.range(-0.4, 0.4) * w.width;
      this._birdLeave = this.time + this._birdRng.range(20, 40);
      this._birdChirp = this.time + this._birdRng.range(1, 4);
      this.bus.emit('bird:arrive', { pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z } });
    }
  }

  // ------------------------------------------------------------------------------------------- commands

  /** @param {import('./types.js').ToolName} tool */
  setTool(tool) {
    const pl = this.player;
    if (!TOOLS.includes(tool) || tool === pl.tool) return;
    const prev = pl.tool;
    if (prev === 'laser') this.pointLaser(null);
    if (prev === 'wand') this.moveWand(null);
    if (prev === 'hand') {
      this.stopPetting();
      if (pl.held) this.releaseToy();
    }
    pl.tool = tool;
    this.bus.emit('tool:change', { tool, prev });
  }

  /** @param {import('./types.js').ThrowableKind} kind */
  setThrowable(kind) {
    if (THROWABLES.includes(kind)) this.player.throwable = kind;
  }

  /** @param {'day'|'evening'} mode */
  setMode(mode) {
    if ((mode !== 'day' && mode !== 'evening') || mode === this.env.mode) return;
    this.env.mode = mode;
    this.bus.emit('env:mode', { mode });
  }

  /** The laser dot is at this world point (null switches it off). */
  pointLaser(point, normal = UP) {
    const was = this.toys.laser.on;
    if (!finite3(point)) {
      this.toys.setLaser(null);
      if (was) this.bus.emit('laser:off', {});
      return;
    }
    this.toys.setLaser(point, finite3(normal) ? normal : UP);
    if (!was) this.bus.emit('laser:on', { pos: { x: point.x, y: point.y, z: point.z } });
  }

  /** Where the wand's rod tip is (null puts it away). */
  moveWand(point) {
    const was = this.toys.wand.active;
    if (!finite3(point)) {
      this.toys.setWand(null);
      if (was) this.bus.emit('wand:off', {});
      return;
    }
    this.toys.setWand(point);
    if (!was) this.bus.emit('wand:on', {});
  }

  _inRoom(p, margin = 0.06) {
    const r = this.world.room;
    return { x: clamp(p.x, -r.width / 2 + margin, r.width / 2 - margin), y: clamp(p.y, margin, r.height - margin), z: clamp(p.z, -r.depth / 2 + margin, r.depth / 2 - margin) };
  }

  _clampVel(v) {
    if (!finite3(v)) return { x: 0, y: 0, z: 0 };
    const s = Math.hypot(v.x, v.y, v.z);
    const k = s > MAX_THROW_SPEED ? MAX_THROW_SPEED / s : 1;
    return { x: v.x * k, y: v.y * k, z: v.z * k };
  }

  /** @returns {import('./toys/toys.js').Toy|null} */
  throwToy(kind, from, velocity) {
    if (!THROWABLES.includes(kind) || !finite3(from)) return null;
    const v = this._clampVel(velocity);
    const toy = this.toys.spawn(kind, this._inRoom(from), v);
    this.bus.emit('toy:throw', { toy, pos: { ...toy.pos }, speed: Math.hypot(v.x, v.y, v.z) });
    return toy;
  }

  /** Drops a treat at a point (it falls from a little above). Up to 5 in hand; one regenerates every 20 s. */
  dropTreat(point) {
    const tr = this.player.treats;
    if (!finite3(point) || tr.count <= 0) return null;
    if (tr.count === tr.max) tr.cooldown = TREAT_REGEN;
    tr.count--;
    const p = this._inRoom({ x: point.x, y: point.y + 0.25, z: point.z });
    const toy = this.toys.spawn('treat', p, { x: 0, y: 0, z: 0 });
    // who it was dropped for: the nearest awake cat within reach (the Treat thief Moment)
    let near = null;
    for (const c of this.cats) if (!c.asleep && c.distTo(p) < 0.9 && (!near || c.distTo(p) < near.distTo(p))) near = c;
    toy.forCat = near;
    this.bus.emit('treat:drop', { pos: { x: p.x, y: point.y, z: p.z } });
    return toy;
  }

  /** @returns {boolean} false while on the 60 s cooldown */
  sprinkleCatnip(point) {
    const c = this.player.catnip;
    if (!finite3(point) || c.cooldown > 0) return false;
    c.cooldown = CATNIP_COOLDOWN;
    const p = this._inRoom(point, 0);
    this.toys.addCatnip(p);
    this.bus.emit('catnip:drop', { pos: p });
    return true;
  }

  /** The player calls the cats to a point; each decides for itself whether to come. */
  callCats(point) {
    const pos = finite3(point) ? this._inRoom(point, 0) : { x: 0, y: 0, z: 0.5 };
    this.bus.emit('call', { pos });
    this.attention.call(pos); // [play] conditioned recall: probability x callTrust, refusal tokens for the rest
  }

  /** [play] Where the player watches from (the camera position): cats look here when the hand has been still. */
  setCamera(point) {
    this.attention.setCamera(point);
    this.director.setCamera(point); // [life] the same point feeds the director's presence
  }

  /** [play] The player slow-blinks at a cat (Hand tool, hover on the head). @returns {boolean} whether the cat may answer */
  slowBlink(cat) {
    const c = typeof cat === 'string' ? this.catById(cat) : cat;
    return c ? this.attention.slowBlink(c) : false;
  }

  /** Where the player's hand cursor is in the world (null = not over the room). */
  setHand(point) {
    if (!finite3(point)) {
      this.player.hand = null;
      return;
    }
    this._hand.x = point.x;
    this._hand.y = point.y;
    this._hand.z = point.z;
    this.player.hand = this._hand;
  }

  /** Call every frame while stroking. cat: a Cat or its id. speed: hand speed over the fur in m/s. */
  petCat(cat, zone, point, speed = 0.3) {
    const c = typeof cat === 'string' ? this.catById(cat) : cat;
    if (!c || !finite3(point)) return;
    const p = this._pet;
    p.cat = c;
    p.zone = zone;
    p.point.x = point.x;
    p.point.y = point.y;
    p.point.z = point.z;
    p.speed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    this._petAt = this.time;
    this.player.petting = p;
  }

  stopPetting() {
    this.player.petting = null;
  }

  /** The hand picks up a toy. @returns {boolean} */
  grabToy(toy) {
    const pl = this.player;
    if (!toy || toy.removed || toy.heldBy || pl.held) return false;
    toy.heldBy = 'hand';
    toy.resting = false;
    toy.vel.x = toy.vel.y = toy.vel.z = 0;
    pl.held = toy;
    return true;
  }

  /** Moves the held toy. */
  dragToy(point) {
    const toy = this.player.held;
    if (!toy || !finite3(point)) return;
    const p = this._inRoom(point, toy.radius);
    toy.pos.x = p.x;
    toy.pos.y = p.y;
    toy.pos.z = p.z;
    toy.lastMovedAt = this.time;
  }

  /** Lets go of the held toy, optionally with a throw velocity. @returns {import('./toys/toys.js').Toy|null} */
  releaseToy(velocity = null) {
    const pl = this.player;
    const toy = pl.held;
    if (!toy) return null;
    pl.held = null;
    if (toy.removed) return null;
    const v = this._clampVel(velocity);
    toy.heldBy = null;
    this.toys.kick(toy, v.x, v.y, v.z);
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed > 1) this.bus.emit('toy:throw', { toy, pos: { ...toy.pos }, speed });
    return toy;
  }

  // ------------------------------------------------------------------------------------------- friendship, save

  /**
   * Adds friendship points (never negative); emits cat:friendship when the level changes.
   * [life] optional `source` (a key of SOURCES in friendship.js) applies that source's cap; opts.initiated doubles
   * what the cat started itself. Without a source the points are granted as given.
   */
  addFriendship(cat, points, source = null, opts = null) {
    if (!cat || !(points > 0)) return;
    if (source) points = this.friendship.filter(cat, points, source, opts);
    if (!(points > 0)) return;
    const f = cat.friendship;
    f.points += points;
    const prevLevel = f.level;
    const l = friendshipLevel(f.points);
    f.level = l.level;
    f.progress = l.progress;
    if (l.level !== prevLevel) this.bus.emit('cat:friendship', { cat, level: l.level, prevLevel });
    if (points >= 2) cat.emote('heart'); // [life] one of the four bubbles that stay: a real friendship gain
  }

  /** @returns {object} a plain JSON-safe snapshot of what should survive a reload (not transient physics) */
  serialize() {
    return {
      simVersion: SIM_SAVE_VERSION,
      time: this.time,
      env: { mode: this.env.mode },
      player: { tool: this.player.tool, throwable: this.player.throwable, treats: this.player.treats.count, catnip: this.player.catnip.cooldown },
      // favouriteShown: the "<cat> loves <toy>" reveal happens once, not once per reload
      cats: this.cats.map((c) => ({ id: c.id, needs: { ...c.needs }, friendship: c.friendship.points, favouriteShown: !!c.hunt.favouriteShown })),
      room: { bowl: this.director.bowl.meals, hints: { ...this.director.hints } },
      moments: this.moments.serialize(),
    };
  }

  _restore(save) {
    if (!save || typeof save !== 'object') return;
    // an absurd clock (1e15: time + dt === time) would freeze every timer in the room
    if (Number.isFinite(save.time) && save.time >= 0 && save.time < MAX_SAVED_TIME) this.time = save.time;
    if (save.env && (save.env.mode === 'day' || save.env.mode === 'evening')) this.env.mode = save.env.mode;
    const p = save.player;
    if (p && typeof p === 'object') {
      if (TOOLS.includes(p.tool)) this.player.tool = p.tool;
      if (THROWABLES.includes(p.throwable)) this.player.throwable = p.throwable;
      if (Number.isFinite(p.treats)) {
        this.player.treats.count = clamp(Math.round(p.treats), 0, TREAT_MAX);
        this.player.treats.cooldown = this.player.treats.count < TREAT_MAX ? TREAT_REGEN : 0;
      }
      // a reload does not refill the catnip jar
      if (Number.isFinite(p.catnip)) this.player.catnip.cooldown = clamp(p.catnip, 0, CATNIP_COOLDOWN);
    }
    if (Array.isArray(save.cats)) {
      for (const s of save.cats) {
        const cat = s && this.catById(s.id);
        if (!cat) continue;
        if (s.needs && typeof s.needs === 'object') {
          for (const k of Object.keys(cat.needs)) if (Number.isFinite(s.needs[k])) cat.needs[k] = clamp01(s.needs[k]);
        }
        if (s.favouriteShown === true && cat.hunt) cat.hunt.favouriteShown = true;
        if (Number.isFinite(s.friendship) && s.friendship > 0) {
          cat.friendship.points = s.friendship;
          const l = friendshipLevel(s.friendship);
          cat.friendship.level = l.level;
          cat.friendship.progress = l.progress;
        }
      }
    }
    // bird and other timers are relative to now
    this._birdNext += this.time;
  }
}
