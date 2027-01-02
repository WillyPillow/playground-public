// Treats: tap to drop one where you point (a pouch of five that refills), hold to shake the bag and call the cats.
// A drag still turns the camera ('taps' claim).

export function createTreatTool(ctx) {
  const { sim } = ctx;
  const point = { x: 0, y: 0, z: 0, clamped: false };

  /** Where a treat would land: the top of whatever is under the pointer, else the floor. */
  function target(ev) {
    const hit = ctx.surfaceAt(ev.x, ev.y);
    if (hit && hit.normal.y > 0.5) {
      point.x = hit.point.x;
      point.y = hit.point.y;
      point.z = hit.point.z;
      point.clamped = false;
      return point;
    }
    return ctx.floorAt(ev.x, ev.y, point);
  }

  return {
    name: 'treat',
    cursor: 'crosshair',
    claim: () => 'taps',
    tap(ev) {
      const p = target(ev);
      if (!p) return;
      if (sim.dropTreat(p)) {
        ctx.markers.pulse(p, 'ok');
        return;
      }
      ctx.refuse('The pouch is empty. Another treat is on its way', p);
    },
    longPress(ev) {
      const p = target(ev);
      if (!p) return;
      sim.callCats(p);
      ctx.markers.pulse(p, 'call', 0.9);
    },
    hover(ev) {
      const p = target(ev);
      ctx.markers.aim(p, !!(p && p.clamped));
    },
    hoverEnd() {
      ctx.markers.aim(null);
    },
    deactivate() {
      ctx.markers.aim(null);
    },
  };
}
