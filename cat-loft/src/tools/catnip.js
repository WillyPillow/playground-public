// Catnip: tap (or press and drag) to sprinkle a pinch on the floor; the jar then needs a minute to refill.

export function createCatnipTool(ctx) {
  const { sim } = ctx;
  const point = { x: 0, y: 0, z: 0, clamped: false };

  function sprinkle(x, y) {
    const p = ctx.floorAt(x, y, point);
    if (!p) return;
    if (sim.sprinkleCatnip(p)) {
      ctx.markers.pulse(p, 'catnip', 0.8);
      return;
    }
    // no countdown in the text: the dock's cooldown ring shows it, and a constant line is said once, not six times
    ctx.refuse('The catnip jar is refilling', p);
  }

  return {
    name: 'catnip',
    cursor: 'crosshair',
    claim: () => 'press',
    tap(ev) {
      sprinkle(ev.x, ev.y);
    },
    down(ev) {
      sprinkle(ev.x0, ev.y0);
    },
    hover(ev) {
      ctx.markers.aim(ctx.floorAt(ev.x, ev.y, point), point.clamped);
    },
    hoverEnd() {
      ctx.markers.aim(null);
    },
    deactivate() {
      ctx.markers.aim(null);
    },
  };
}
