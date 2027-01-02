// A scripted robot player for soak runs and tests: drives the Sim's commands from its own seeded Rng,
// so a (seed, mode, dt) triple always produces the same command stream.
import { Rng } from '../../src/core/rng.js';

export const ROBOT_MODES = ['idle', 'laser', 'wand', 'throw', 'mixed', 'pet']; // [play] 'pet': strokes one cat after another

/**
 * @param {import('../../src/sim/sim.js').Sim} sim
 * @param {'idle'|'laser'|'wand'|'throw'|'mixed'} mode
 * @param {number} [seed]
 * @returns {{ step: (dt: number) => void, mode: string }}
 */
export function makeRobot(sim, mode = 'mixed', seed = 1) {
  const rng = new Rng(seed * 7919 + 13);
  const room = sim.world.room;
  const hw = room.width / 2 - 0.3;
  const hd = room.depth / 2 - 0.3;
  let t = 0;
  let phase = mode === 'mixed' ? 'idle' : mode;
  let phaseEnd = mode === 'mixed' ? 5 : Infinity;
  let aim = { x: 0, z: 0.4 };
  let cur = { x: 0, z: 0.4 };
  let pauseUntil = 0;
  let nextThrow = 2;
  let nextExtra = 20;
  let petCat = null;
  const pickAim = () => ({ x: rng.range(-hw, hw), z: rng.range(-hd, hd) });

  function endPhase() {
    if (phase === 'laser') sim.pointLaser(null);
    if (phase === 'wand') sim.moveWand(null);
    if (phase === 'pet') sim.stopPetting();
  }

  function step(dt) {
    t += dt;
    if (mode === 'mixed' && t >= phaseEnd) {
      endPhase();
      phase = rng.pick(['laser', 'wand', 'throw', 'pet', 'idle', 'laser', 'wand']);
      phaseEnd = t + rng.range(12, 40);
      sim.setTool(phase === 'pet' || phase === 'idle' ? 'hand' : phase);
      petCat = rng.pick(sim.cats);
    }
    if (mode === 'mixed' && t >= nextExtra) {
      nextExtra = t + rng.range(15, 45);
      const r = rng.next();
      const p = pickAim();
      if (r < 0.35) sim.dropTreat({ x: p.x, y: 0, z: p.z });
      else if (r < 0.5) sim.sprinkleCatnip({ x: p.x, y: 0, z: p.z });
      else if (r < 0.75) sim.callCats({ x: p.x, y: 0, z: p.z });
      else if (r < 0.85) sim.setMode(sim.env.mode === 'day' ? 'evening' : 'day');
      else if (r < 0.93) sim.setThrowable(rng.pick(['ball', 'yarn', 'mouse']));
      else sim.slowBlink(rng.pick(sim.cats)); // [play] the slow blink verb
    }
    if (phase === 'laser' || phase === 'wand') {
      // prey-like movement: dart to a point, pause, dart again
      if (t >= pauseUntil) {
        const dx = aim.x - cur.x;
        const dz = aim.z - cur.z;
        const d = Math.hypot(dx, dz);
        const sp = phase === 'laser' ? 2.2 : 1.6;
        if (d < sp * dt) {
          cur = aim;
          aim = pickAim();
          pauseUntil = t + (rng.chance(0.5) ? rng.range(0.2, 1.6) : 0);
        } else {
          cur = { x: cur.x + (dx / d) * sp * dt, z: cur.z + (dz / d) * sp * dt };
        }
      }
      if (phase === 'laser') {
        const hit = sim.world.raycast({ x: cur.x, y: room.height - 0.05, z: cur.z }, { x: 0, y: -1, z: 0 });
        sim.pointLaser(hit ? hit.point : { x: cur.x, y: 0, z: cur.z }, hit ? hit.normal : undefined);
      } else {
        sim.moveWand({ x: cur.x, y: 0.75 + 0.3 * Math.sin(t * 2.3), z: cur.z });
      }
    } else if (phase === 'throw') {
      if (t >= nextThrow) {
        nextThrow = t + rng.range(3, 9);
        const a = rng.range(0, Math.PI * 2);
        const sp = rng.range(2, 9);
        sim.throwToy(mode === 'mixed' ? sim.player.throwable : rng.pick(['ball', 'yarn', 'mouse']), { x: rng.range(0.5, 1.8), y: rng.range(0.8, 1.5), z: rng.range(0.8, 1.8) }, { x: Math.sin(a) * sp, y: rng.range(0, 3), z: Math.cos(a) * sp });
      }
    } else if (phase === 'pet') {
      // [play] strokes head to tail at a hand speed that changes every few seconds; in 'pet' mode it moves on to
      // another cat every 40 s and lifts the hand for 3 s out of every 12 (let the cat choose)
      if (mode === 'pet') petCat = sim.cats[Math.floor(t / 40) % sim.cats.length];
      if (petCat) {
        const zones = ['head', 'chin', 'cheek', 'back', 'rump', 'belly'];
        const zone = mode === 'pet' ? zones[Math.floor(t / 8) % zones.length] : zones[Math.floor(t / 3) % zones.length];
        const speed = mode === 'pet' ? [0.3, 0.2, 0.3, 0.6, 0.3, 1.5][Math.floor(t / 5) % 6] : 0.3;
        const along = ((t * speed) % 0.3) - 0.15;
        const p = { x: petCat.pos.x - Math.sin(petCat.yaw) * along, y: petCat.pos.y + 0.3, z: petCat.pos.z - Math.cos(petCat.yaw) * along };
        sim.setHand(p);
        if (mode === 'pet' && t % 12 > 9) sim.stopPetting();
        else sim.petCat(petCat, zone, p, speed);
      }
    }
  }
  return { step, mode };
}
