// Small helpers shared by the life behaviours.
import { clamp } from '../../../../core/math.js';

/** Scale from the reference's utility numbers to this brain's (0.2 pastime, 0.5 want, 0.8 urge, above 1 reflex). */
export const K = 0.6;

/** Starts a phase of a behaviour's little state machine. */
export function begin(m, phase) {
  m.phase = phase;
  m.t = 0;
}

/** A soft surface is one worth kneading. */
export const soft = (surface) => !!surface && surface.comfort >= 0.6;

/** The player's hand as a floor point the cat can walk to, `dist` short of it; null when the hand is not reachable. */
export function nearHand(cat, sim, dist = 0.38) {
  const h = sim.director.hand;
  if (!h.present || h.pos.y > 0.75) return null;
  return nearPoint(cat, sim, h.pos, dist);
}

/** A walkable floor point `dist` from `target` on the cat's side of it. */
export function nearPoint(cat, sim, target, dist) {
  let dx = cat.pos.x - target.x;
  let dz = cat.pos.z - target.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) {
    dx = 0;
    dz = 1;
  } else {
    dx /= d;
    dz /= d;
  }
  const b = sim.world.bounds;
  const x = clamp(target.x + dx * dist, b.minX + 0.2, b.maxX - 0.2);
  const z = clamp(target.z + dz * dist, b.minZ + 0.2, b.maxZ - 0.2);
  return sim.world.clampToWalkable(x, z, null);
}

/** Ground distance between two points. */
export const gdist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The cat is on the floor (not on furniture, not mid-jump). */
export const onFloor = (cat) => !cat.motor.surface && !cat.jumping;

/** True when another cat is using this surface. */
export function taken(cat, sim, surface) {
  for (const o of sim.cats) if (o !== cat && (o.surface === surface || (o.memory._claim === surface.id && o.moving))) return true;
  return false;
}

/** The body-language rows of appendix A that life behaviours use, as express() arguments. */
export const MOODS = Object.freeze({
  content: { tail: 'neutral', ears: 'neutral', eyeOpen: 0.75, pupil: 0.35, arousal: 0.35 },
  greeting: { tail: 'up', ears: 'forward', eyeOpen: 0.8, pupil: 0.4, arousal: 0.6 },
  curious: { tail: 'question', ears: 'forward', eyeOpen: 0.95, pupil: 0.55, arousal: 0.55 },
  asking: { tail: 'up', ears: 'forward', eyeOpen: 0.9, pupil: 0.5, arousal: 0.6 },
  sleepy: { tail: 'tucked', ears: 'neutral', eyeOpen: 0.3, pupil: 0.35, arousal: 0.12 },
  wary: { tail: 'low', ears: 'side', eyeOpen: 1, pupil: 0.75, arousal: 0.7 },
  spooked: { tail: 'puffed', ears: 'flat', eyeOpen: 1, pupil: 1, arousal: 1 },
  bolting: { tail: 'tucked', ears: 'flat', eyeOpen: 1, pupil: 1, arousal: 1 },
  frustrated: { tail: 'lash', ears: 'forward', eyeOpen: 1, pupil: 0.9, arousal: 0.8 },
  watching: { tail: 'twitch', ears: 'forward', eyeOpen: 0.95, pupil: 0.6, arousal: 0.5 },
  zooming: { tail: 'puffed', ears: 'side', eyeOpen: 1, pupil: 1, arousal: 1 },
  smug: { tail: 'swish', ears: 'forward', eyeOpen: 0.6, pupil: 0.4, arousal: 0.4 },
  plotting: { tail: 'twitch', ears: 'forward', eyeOpen: 0.9, pupil: 0.7, arousal: 0.6 },
  sulking: { tail: 'tucked', ears: 'back', eyeOpen: 0.6, pupil: 0.4, arousal: 0.3 },
  playful: { tail: 'question', ears: 'forward', eyeOpen: 1, pupil: 0.85, arousal: 0.8 },
});
