// The six tools and the switch between them. The gesture arbiter's tool events are routed to the selected one.
//
// ctx (built by the game):
//   sim, rig, markers
//   shortSide()                       the viewport's short side in CSS px
//   surfaceAt(x, y)                   -> { point, normal, kind } | null   static geometry under a screen point
//   floorAt(x, y, out)                -> out | null   floor point clamped into the room; out.clamped says whether it was
//   pickCat(x, y, pointerType)        -> { cat, view, zone, point, distance } | null
//   pickOn(view, x, y)                -> { zone, point } | null            the same cat again while stroking
//   pickToy(x, y, pointerType)        -> { toy, point, distance } | null
//   refuse(text, point)               the action was not possible: say so
//   setCursor(css), focusCat(id)
import { createHandTool } from './hand.js';
import { createLaserTool } from './laser.js';
import { createWandTool } from './wand.js';
import { createThrowTool } from './throw.js';
import { createTreatTool } from './treat.js';
import { createCatnipTool } from './catnip.js';

export function createTools(ctx) {
  const { sim } = ctx;
  const all = {
    hand: createHandTool(ctx),
    laser: createLaserTool(ctx),
    wand: createWandTool(ctx),
    throw: createThrowTool(ctx),
    treat: createTreatTool(ctx),
    catnip: createCatnipTool(ctx),
  };
  let current = all[sim.player.tool] || all.hand;
  let enabled = false;
  const call = (name, ev) => {
    if (enabled && typeof current[name] === 'function') current[name](ev);
  };

  return {
    all,
    get current() {
      return current;
    },
    get enabled() {
      return enabled;
    },
    /** Tools act only while enabled (after Play, with no panel open). Disabling puts everything away. */
    setEnabled(on) {
      if (on === enabled) return;
      if (!on && current.deactivate) current.deactivate();
      enabled = on;
      ctx.setCursor(on ? current.cursor : 'default');
    },
    select(name) {
      const next = all[name];
      if (!next) return false;
      if (next !== current) {
        if (current.deactivate) current.deactivate();
        current = next;
      }
      sim.setTool(name);
      ctx.markers.aim(null);
      ctx.setCursor(enabled ? current.cursor : 'default');
      return true;
    },
    claim(x, y, pointerType) {
      return enabled ? current.claim(x, y, pointerType) : 'none';
    },
    /** Handlers for createGestures. */
    handlers: {
      toolDown: (ev) => call('down', ev),
      toolMove: (ev) => call('move', ev),
      toolUp: (ev) => call('up', ev),
      toolCancel: (ev) => call('cancel', ev),
      hover: (ev) => call('hover', ev),
      hoverEnd: () => call('hoverEnd'),
      tap: (ev) => call('tap', ev),
      doubleTap: (ev) => call('doubleTap', ev),
      longPress: (ev) => call('longPress', ev),
      // A tool with no long-press of its own treats a slow, deliberate press as its tap: the arbiter reports
      // a stationary release after K.LONG_MS as longPressEnd, never as tap.
      longPressEnd: (ev) => {
        if (typeof current.longPress === 'function') call('longPressEnd', ev);
        else if (ev && ev.reason === 'up') call('tap', ev);
      },
    },
    update(dt) {
      if (enabled && current.update) current.update(dt);
    },
  };
}
