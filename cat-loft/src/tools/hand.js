// Hand: the pointer is the player's hand. Rub a cat to stroke it, pick a toy up and carry or flick it,
// tap the floor to call the cats.
import { createCarry, flickVelocity } from './common.js';

const BOOP_TIME = 0.4;
/** hold the hand still over a cat's face this long (without touching) and it reads as a slow blink */
const BLINK_HOLD = 1.2;
const BLINK_AGAIN = 6;
/** moving the cursor more than this between two hover events is not "holding still" */
const BLINK_STILL_PX = 6;
/** a stroke survives this long with the pointer off the fur (a slip at the edge), then the hand lets go */
const OFF_FUR_GRACE = 0.3;
const FACE = new Set(['head', 'chin', 'cheek']);
/** a tap this close to the food bowl fills it */
const BOWL_RADIUS = 0.35;

export function createHandTool(ctx) {
  const { sim, rig } = ctx;
  const carry = createCarry(ctx);
  /** what the press that is being judged landed on (set in claim) */
  let pressed = null;
  let mode = null; // 'pet' | 'carry' | null
  let cat = null;
  let view = null;
  let zone = 'back';
  const point = { x: 0, y: 0, z: 0 };
  const floor = { x: 0, y: 0, z: 0, clamped: false };
  const vel = { x: 0, y: 0, z: 0 };
  let pathPx = 0;
  let strokePx = 0; // smoothed px/s
  let boop = 0;
  let touching = false;
  let gazeCat = null;
  let gazeFor = 0;
  let blinkAt = -BLINK_AGAIN;
  let hoverX = 0;
  let hoverY = 0;
  let px = 0; // where the pointer is during a stroke
  let py = 0;
  let offFur = 0;
  /** a long press that was used up (the touch slow blink): its release is not a tap */
  let heldDone = false;

  function pressTarget(x, y, type) {
    const c = ctx.pickCat(x, y, type);
    const t = ctx.pickToy(x, y, type);
    if (c && t) return t.distance < c.distance ? t : c;
    return c || t;
  }
  function setPoint(p) {
    point.x = p.x;
    point.y = p.y;
    point.z = p.z;
  }
  function startPet(hit, ev) {
    mode = 'pet';
    cat = hit.cat;
    view = hit.view;
    zone = hit.zone;
    setPoint(hit.point);
    px = ev.x;
    py = ev.y;
    offFur = 0;
    boop = 0;
    ctx.setCursor('grabbing');
    sim.petCat(cat, zone, point, 0.3);
  }
  function stopPet() {
    if (mode === 'pet' || boop > 0) sim.stopPetting();
    if (mode === 'pet') mode = null;
    boop = 0;
    cat = null;
    view = null;
  }
  function dropHeld(velocity) {
    carry.end();
    if (sim.player.held) sim.releaseToy(velocity);
    if (mode === 'carry') mode = null;
  }

  return {
    name: 'hand',
    cursor: 'default',
    claim(x, y, type) {
      pressed = pressTarget(x, y, type);
      return pressed ? 'press' : 'none';
    },
    down(ev) {
      touching = ev.pointerType === 'touch';
      const hit = pressed || pressTarget(ev.x0, ev.y0, ev.pointerType);
      pressed = null;
      if (!hit) return;
      if (hit.cat) {
        // a press that was already resting on this cat carries on as the same stroke
        const resting = mode === 'pet' && cat === hit.cat;
        startPet(hit, ev);
        pathPx = Math.hypot(ev.x - ev.x0, ev.y - ev.y0);
        if (!resting) strokePx = 220;
      } else if (hit.toy && sim.grabToy(hit.toy)) {
        mode = 'carry';
        carry.begin(hit.toy, ev);
        ctx.setCursor('grabbing');
      }
    },
    move(ev) {
      if (mode === 'pet') {
        pathPx += Math.hypot(ev.dx, ev.dy);
        px = ev.x;
        py = ev.y;
      } else if (mode === 'carry') carry.aimAt(ev);
    },
    // A press held still on a cat is a touch too (a fingertip scratch): the stroke starts with the press, not
    // with the first few pixels of rubbing. On touch, a still finger on the face is the slow blink instead.
    longPress(ev) {
      touching = ev.pointerType === 'touch';
      heldDone = false;
      const hit = pressed || pressTarget(ev.x, ev.y, ev.pointerType);
      if (!hit || !hit.cat) return;
      if (touching && FACE.has(hit.zone)) {
        heldDone = true;
        if (sim.time - blinkAt >= BLINK_AGAIN) {
          blinkAt = sim.time;
          sim.slowBlink(hit.cat);
        }
        return;
      }
      startPet(hit, ev);
      strokePx = 0;
      pathPx = 0;
    },
    longPressEnd(ev) {
      if (ev.reason === 'drag') return; // toolDown follows and carries the stroke on
      const was = mode;
      const used = heldDone;
      heldDone = false;
      if (ev.reason === 'up' && was !== 'pet' && !used) {
        this.tap(ev);
        return;
      }
      stopPet();
      mode = null;
      pressed = null;
      if (touching || ev.reason !== 'up') sim.setHand(null);
      ctx.setCursor('default');
    },
    up(ev) {
      if (mode === 'carry') dropHeld(flickVelocity(ctx, ev, vel));
      stopPet();
      mode = null;
      if (touching) sim.setHand(null);
      ctx.setCursor('default');
    },
    cancel() {
      dropHeld(null);
      stopPet();
      mode = null;
      pressed = null;
      sim.setHand(null);
      ctx.setCursor('default');
    },
    hover(ev) {
      const hit = pressTarget(ev.x, ev.y, ev.pointerType);
      // resting the hand over a cat's face is the slow blink; any other hover starts the count again
      const face = hit && hit.cat && FACE.has(hit.zone) ? hit.cat : null;
      if (face !== gazeCat) {
        gazeCat = face;
        gazeFor = 0;
      } else if (Math.hypot(ev.x - hoverX, ev.y - hoverY) > BLINK_STILL_PX) gazeFor = 0;
      hoverX = ev.x;
      hoverY = ev.y;
      if (hit) {
        ctx.setCursor('grab');
        sim.setHand(hit.point);
      } else {
        ctx.setCursor('default');
        const s = ctx.surfaceAt(ev.x, ev.y);
        sim.setHand(s ? s.point : null);
      }
    },
    hoverEnd() {
      sim.setHand(null);
      gazeCat = null;
      gazeFor = 0;
    },
    tap(ev) {
      const hit = ev.claim === 'none' ? null : pressed || pressTarget(ev.x, ev.y, ev.pointerType);
      pressed = null;
      if (hit && hit.cat) {
        // boop: a short touch, and come closer when the cat is small on screen
        cat = hit.cat;
        view = hit.view;
        zone = hit.zone;
        setPoint(hit.point);
        boop = BOOP_TIME;
        sim.petCat(cat, zone, point, 0.3);
        if (rig.pixelsPerMetre(cat.pos) * 0.6 < 110) {
          // a camera that is following another cat would drag the glide back to that one
          const followed = ctx.followedCat ? ctx.followedCat() : null;
          if (followed && followed !== cat.id) ctx.focusCat(null);
          rig.glideTo(cat.pos, { stop: 'close' });
        }
        return;
      }
      if (hit && hit.toy) {
        // nudge it away from the camera
        if (sim.grabToy(hit.toy)) {
          const yaw = rig.state.yaw;
          vel.x = -Math.sin(yaw) * 1.4;
          vel.y = 1.3;
          vel.z = -Math.cos(yaw) * 1.4;
          sim.releaseToy(vel);
        }
        return;
      }
      if (!ctx.floorAt(ev.x, ev.y, floor)) return;
      // the food bowl: a tap fills it (and thanks whoever was asking)
      const bowl = sim.world.spots.food;
      if (bowl && Math.hypot(floor.x - bowl.x, floor.z - bowl.z) < BOWL_RADIUS) {
        if (sim.director.refillBowl()) ctx.markers.pulse(floor, 'ok', 0.6);
        return;
      }
      // one cooldown shared with the bell button and the Space key
      if (!ctx.call(floor)) {
        ctx.markers.pulse(floor, 'ok', 0.3);
        return;
      }
      ctx.markers.pulse(floor, 'call', 0.8);
    },
    doubleTap(ev) {
      const hit = ctx.pickCat(ev.x, ev.y, ev.pointerType);
      if (hit) ctx.focusCat(hit.cat.id);
    },
    update(dt) {
      if (mode === 'pet' && cat) {
        // Re-read what is under the pointer every frame: the cat moves under a resting hand, and a pointer
        // that has left the cat (not a slip at the edge of the fur) is no longer touching it.
        const hit = ctx.pickOn(view, px, py, touching ? 'touch' : 'mouse');
        if (hit) {
          zone = hit.zone;
          setPoint(hit.point);
          offFur = 0;
        } else if ((offFur += dt) > OFF_FUR_GRACE) {
          stopPet();
          ctx.setCursor('default');
          return;
        }
        strokePx += (pathPx / dt - strokePx) * (1 - Math.exp(-dt / 0.15));
        pathPx = 0;
        const ppm = rig.pixelsPerMetre(cat.pos);
        sim.petCat(cat, zone, point, ppm > 1 ? strokePx / ppm : 0.3);
        sim.setHand(point);
      } else if (boop > 0 && cat) {
        boop -= dt;
        if (boop > 0) sim.petCat(cat, zone, point, 0.3);
        else stopPet();
      }
      carry.update(dt);
      if (gazeCat && !mode && boop <= 0) {
        gazeFor += dt;
        if (gazeFor >= BLINK_HOLD && sim.time - blinkAt >= BLINK_AGAIN) {
          blinkAt = sim.time;
          gazeFor = 0;
          sim.slowBlink(gazeCat);
        }
      } else gazeFor = 0;
    },
    deactivate() {
      heldDone = false;
      gazeCat = null;
      gazeFor = 0;
      dropHeld(null);
      stopPet();
      mode = null;
      pressed = null;
      sim.setHand(null);
    },
  };
}
