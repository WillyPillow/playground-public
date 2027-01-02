// Wander: stroll to a random reachable point, sometimes up onto furniture.

/** @type {import('../../brain.js').Behaviour} */
export const wander = {
  name: 'wander',
  label: (cat) => (cat.memory.wander.surface ? 'exploring the furniture' : 'strolling about'),
  minTime: 1,
  cooldown: 5,
  score: (cat) => 0.16 + 0.12 * cat.needs.energy + 0.06 * cat.personality.bold,
  enter(cat, sim) {
    const m = cat.memory.wander;
    const world = sim.world;
    m.surface = null;
    m.failed = false;
    let ok = false;
    if (cat.rng.chance(0.3)) {
      const s = cat.rng.pick(world.surfaces);
      m.surface = s.id;
      ok = cat.goTo(world.randomPoint(cat.rng, { surfaceId: s.id }), { gait: 'walk', surface: s.id });
    }
    if (!ok) {
      m.surface = null;
      ok = cat.goTo(world.randomPoint(cat.rng), { gait: cat.rng.chance(0.2) ? 'trot' : 'walk' });
    }
    m.failed = !ok;
    cat.express({ tail: cat.rng.chance(0.5) ? 'up' : 'neutral', ears: 'neutral' });
    cat.look(null);
  },
  update(cat) {
    const m = cat.memory.wander;
    return m.failed || !cat.moving;
  },
  exit(cat, sim, interrupted) {
    if (interrupted) cat.stop();
    cat.express({ tail: 'neutral' });
  },
};
