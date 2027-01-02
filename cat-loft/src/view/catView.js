// One drawable cat: owns a CatBody and keeps it on the simulation's cat.
// Bodies are deterministic, so update() must be given the same dt the simulation was stepped with.
import { createCatBody } from './cat/body.js';

/**
 * @param {{ cat: import('../sim/cats/cat.js').Cat }} opts
 */
export function createCatView({ cat }) {
  const body = createCatBody(cat.genome);
  const env = { time: 0, groundY: 0, motion: /** @type {'full'|'reduced'} */ ('full') };
  body.root.name = `cat:${cat.id}`;

  function place() {
    body.root.position.set(cat.pos.x, cat.pos.y, cat.pos.z);
    body.root.rotation.y = cat.yaw;
  }
  place();

  return {
    cat,
    body,
    root: body.root,
    /** @param {number} dt @param {number} time simulation time @param {boolean} reduced */
    update(dt, time, reduced) {
      place();
      env.time = time;
      env.groundY = cat.pos.y;
      env.motion = reduced ? 'reduced' : 'full';
      body.update(dt, cat.pose, env);
    },
    /** @param {import('three').Raycaster} raycaster */
    pick(raycaster) {
      return body.pick(raycaster);
    },
    /** World position of a named body anchor as of the last update. */
    anchor(name, out) {
      return body.getAnchor(name, out);
    },
    dispose() {
      if (body.root.parent) body.root.parent.remove(body.root);
      body.dispose();
    },
  };
}
