// Idle: sit or stand and be a cat. Mostly the player is the most interesting thing in the room, so the head keeps
// coming back to them; in between come the small things that make a body read as a cat: an ear flick toward a
// sound, a look at another cat walking past, a yawn, a stretch, a slow blink (friends blink first), a short wash.
// The mood shows in tail, ears and eyes (appendix A), never in a bubble.
import { MOODS } from './common.js';
import { LEVEL } from '../../../friendship.js';
import { energyBand, itch, mark } from '../../needs.js';

/** @type {import('../../brain.js').Behaviour} */
export const idle = {
  name: 'idle',
  label: (cat) => (cat.action === 'groom' ? 'having a quick wash' : cat.posture === 'sit' ? 'sitting and watching' : 'looking around'),
  inertia: 0.1,
  score: (cat, sim) => 0.2 * sim.director.quietMod(cat, 'idle'),
  enter(cat, sim) {
    const m = cat.memory.idle;
    m.until = sim.time + cat.rng.range(4, 10);
    m.nextAct = sim.time + cat.rng.range(1.2, 3.5);
    m.nextLook = sim.time + cat.rng.range(0.2, 1.0);
    cat.stop();
    cat.relax();
    const band = energyBand(cat);
    // the base mood: hungry cats hold the tail up and watch you; tired ones droop; bored ones look for trouble
    cat.express(band === 'flop' || band === 'spent' ? MOODS.sleepy : cat.needs.food < 0.3 ? MOODS.asking : cat.needs.fun < 0.25 && cat.personality.playful > 0.6 ? MOODS.curious : MOODS.content);
    if (cat.posture === 'stand' || cat.posture === 'crouch') cat.setPosture(cat.rng.chance(0.65) ? 'sit' : 'stand');
    if (cat.posture === 'sit' && cat.pose.tail === 'neutral') cat.express({ tail: 'tucked' }); // the sit wrap
  },
  update(cat, sim) {
    const m = cat.memory.idle;
    const dir = sim.director;
    if (sim.time >= m.nextLook) {
      m.nextLook = sim.time + cat.rng.range(1.5, 4);
      const r = cat.rng.next();
      // someone walking past wins, then the player, then somewhere in the room
      let passer = null;
      for (const o of sim.cats) if (o !== cat && o.pose.speed > 0.3 && cat.distTo(o.pos) < 2) passer = o;
      if (passer && r < 0.6) cat.look({ x: passer.pos.x, y: passer.pos.y + 0.25, z: passer.pos.z });
      else if (r < 0.5 || dir.opening.active) cat.look(dir.presence);
      else if (r < 0.65) cat.look(null);
      else {
        const p = sim.world.randomPoint(cat.rng);
        cat.look({ x: p.x, y: cat.rng.range(0, 0.6), z: p.z });
      }
      // ears first: forward when something has its attention, a radar flick to the side now and then
      cat.express({ ears: passer || r < 0.5 ? 'forward' : r > 0.92 ? 'side' : 'neutral' });
    }
    if (sim.time >= m.nextAct && !cat.action) {
      m.nextAct = sim.time + cat.rng.range(3, 7);
      const r = cat.rng.next();
      const tired = cat.needs.energy < 0.4;
      if (r < 0.3 && (cat.posture === 'sit' || cat.posture === 'sphinx' || cat.posture === 'side')) cat.play('groom', { duration: cat.rng.range(2.5, 5) });
      else if (r < (tired ? 0.6 : 0.42)) {
        cat.play('yawn');
        if (cat.rng.chance(0.4)) cat.say('yawn', 0.4);
      } else if (r < 0.6 && cat.posture === 'stand') cat.play('stretch');
      else if (r < 0.8 && cat.posture !== 'curl') {
        // friends blink at you first, every 20-40 s; strangers only now and then
        if (cat.friendship.level >= LEVEL.blinkFirst ? itch(cat, sim, 'blink', 20) >= 1 : r < 0.66) {
          cat.look(dir.presence);
          cat.play('slowBlink');
          mark(cat, sim, 'blink');
        }
      } else if (r < 0.9) cat.express({ tail: cat.pose.tail === 'twitch' ? 'neutral' : 'twitch' });
      else if (cat.rng.chance(cat.personality.chatty * 0.6)) cat.say(cat.needs.food < 0.35 ? 'meow' : cat.friendship.level >= LEVEL.tailUp ? 'trill' : 'mrrp', 0.4);
    }
    return (sim.time >= m.until && !cat.action) || dir.cutShort(cat);
  },
  exit(cat) {
    cat.stopAction();
    cat.look(null);
    cat.express({ ears: 'neutral', tail: 'neutral' });
  },
};
