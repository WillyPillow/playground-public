// Invariants every cat must satisfy on every tick. Shared by the unit tests and tools/soak.mjs.
import { POSTURES, ACTIONS, TAIL_MOODS, EAR_MOODS } from '../../src/sim/types.js';
import { CAT_RADIUS } from '../../src/sim/world/world.js';

const POSE_NUM = ['speed', 'turnRate', 'stalk', 'eyeOpen', 'pupil', 'mouthOpen', 'purr', 'arousal', 'wiggle', 'lean'];
const JUMP_PHASES = ['prep', 'air', 'land'];
const JUMP_STYLES = ['hop', 'leap', 'pounce', 'drop'];
const fin = Number.isFinite;

/**
 * @returns {string|null} a description of the first broken invariant, or null when the cat is fine
 */
export function checkCat(sim, cat) {
  const p = cat.pos;
  const pose = cat.pose;
  if (!fin(p.x) || !fin(p.y) || !fin(p.z) || !fin(cat.yaw)) return `NaN position/yaw (${p.x}, ${p.y}, ${p.z}, ${cat.yaw})`;
  if (!fin(cat.vel.x) || !fin(cat.vel.y) || !fin(cat.vel.z)) return 'NaN velocity';
  for (const k of Object.keys(cat.needs)) if (!fin(cat.needs[k]) || cat.needs[k] < 0 || cat.needs[k] > 1) return `need ${k} = ${cat.needs[k]}`;
  if (!fin(cat.friendship.points) || !fin(cat.friendship.progress)) return 'NaN friendship';
  const room = sim.world.room;
  const m = CAT_RADIUS - 0.03;
  // on the floor a cat keeps its radius from the walls; on furniture against a wall it only has to be inside the room
  const wm = cat.motor.surface || cat.motor.jump ? 0 : m;
  if (Math.abs(p.x) > room.width / 2 - wm || Math.abs(p.z) > room.depth / 2 - wm || p.y < -1e-6 || p.y > room.height) return `out of the room at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;
  const j = cat.motor.jump;
  const airborne = j && j.phase === 'air';
  if (!airborne) {
    const s = cat.motor.surface;
    if (s) {
      if (p.x < s.minX - 0.01 || p.x > s.maxX + 0.01 || p.z < s.minZ - 0.01 || p.z > s.maxZ + 0.01 || Math.abs(p.y - s.y) > 1e-6) return `off its surface ${s.id} at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;
    } else {
      for (const b of sim.world.solids) {
        if (!b.blocksFloor) continue;
        if (p.x > b.minX - m && p.x < b.maxX + m && p.z > b.minZ - m && p.z < b.maxZ + m) return `inside solid ${b.id} at (${p.x.toFixed(3)}, ${p.z.toFixed(3)})`;
      }
      if (p.y > 0.2) return `floating at y ${p.y.toFixed(3)} with no surface`;
    }
  }
  if (!POSTURES.includes(pose.posture)) return `posture "${pose.posture}" not in the contract`;
  if (!TAIL_MOODS.includes(pose.tail)) return `tail "${pose.tail}"`;
  if (!EAR_MOODS.includes(pose.ears)) return `ears "${pose.ears}"`;
  for (const k of POSE_NUM) if (!fin(pose[k])) return `pose.${k} = ${pose[k]}`;
  if (pose.speed < 0 || pose.speed > 8.001) return `pose.speed ${pose.speed}`;
  // the unit-range pose fields stay in range whatever the behaviours and the attention overlay write
  for (const k of ['eyeOpen', 'pupil', 'mouthOpen', 'purr', 'arousal', 'wiggle']) if (k in pose && (pose[k] < 0 || pose[k] > 1)) return `pose.${k} = ${pose[k]} out of 0..1`;
  if (pose.action) {
    const def = ACTIONS[pose.action.name];
    if (!def) return `action "${pose.action.name}" not in the contract`;
    if (!fin(pose.action.t) || pose.action.t < 0 || (!def.loop && pose.action.t > 1)) return `action ${pose.action.name} t = ${pose.action.t}`;
    if (pose.action.target && !(fin(pose.action.target.x) && fin(pose.action.target.y) && fin(pose.action.target.z))) return 'NaN action target';
  }
  if (pose.jump) {
    const jp = pose.jump;
    if (!JUMP_PHASES.includes(jp.phase) || !JUMP_STYLES.includes(jp.style)) return `jump ${jp.phase}/${jp.style}`;
    if (!fin(jp.t) || jp.t < 0 || jp.t > 1 || !fin(jp.vy) || !fin(jp.pitch)) return `jump numbers ${jp.t} ${jp.vy} ${jp.pitch}`;
  }
  if (pose.lookAt && !(fin(pose.lookAt.x) && fin(pose.lookAt.y) && fin(pose.lookAt.z))) return 'NaN lookAt';
  if (pose.petted && !(fin(pose.petted.liking) && fin(pose.petted.point.x))) return 'NaN petted';
  if (typeof pose.asleep !== 'boolean' || typeof pose.carrying !== 'boolean') return 'pose flags';
  if (typeof cat.activity !== 'string' || !cat.activity) return 'no activity label';
  return null;
}

/** Checks every toy: finite and inside the room. @returns {string|null} */
export function checkToys(sim) {
  const room = sim.world.room;
  for (const t of sim.toys.items) {
    const p = t.pos;
    if (!fin(p.x) || !fin(p.y) || !fin(p.z) || !fin(t.vel.x + t.vel.y + t.vel.z)) return `toy ${t.id} NaN`;
    if (Math.abs(p.x) > room.width / 2 + 1e-6 || Math.abs(p.z) > room.depth / 2 + 1e-6 || p.y < -1e-6 || p.y > room.height + 1e-6) return `toy ${t.id} left the room (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
  }
  const f = sim.toys.wand.feather.pos;
  if (!fin(f.x) || !fin(f.y) || !fin(f.z)) return 'feather NaN';
  if (!fin(sim.toys.laser.speed)) return 'laser speed NaN';
  return null;
}
