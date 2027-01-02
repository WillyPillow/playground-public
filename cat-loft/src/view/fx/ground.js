// Where things visibly lie. The simulation's floor is y = 0 everywhere, but the layout's soft floor zones
// (the rug) are drawn with a thickness (zone.y) and have no collision, so anything that lies ON the floor
// there - a contact shadow, the laser dot, catnip, a resting toy - has to be lifted onto the zone's top or
// it disappears inside the rug.

/**
 * @param {import('../../sim/world/world.js').World} world
 * @param {boolean} [zoneLift]  false: plain sim ground (use when the room draws its zones flat)
 * @returns {{ at: (x: number, z: number, maxY?: number) => number, zoneTop: (x: number, z: number) => number }}
 */
export function makeGround(world, zoneLift = true) {
  const zones = zoneLift && world.layout && world.layout.zones ? world.layout.zones.filter((zn) => zn.y > 0) : [];
  /** Top of the floor zone under (x, z); 0 outside every zone. */
  function zoneTop(x, z) {
    let y = 0;
    for (let i = 0; i < zones.length; i++) {
      const zn = zones[i];
      if (zn.y > y && x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) y = zn.y;
    }
    return y;
  }
  /** Highest visible top at or below maxY under (x, z). */
  function at(x, z, maxY = Infinity) {
    const g = world.groundHeight(x, z, maxY);
    if (!zones.length) return g;
    const zt = zoneTop(x, z);
    return zt > g ? zt : g;
  }
  return { at, zoneTop };
}
