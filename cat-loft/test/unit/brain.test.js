import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../src/sim/sim.js';
import { DEFAULT_ROSTER } from '../../src/sim/cats/roster.js';
import { MOMENTS } from '../../src/sim/moments.js';

const DT = 1 / 60;

/** A sim with one cat and a hand-made behaviour list. `want` holds the score each fake behaviour returns. */
function fakeSim(defs) {
  const want = {};
  const log = [];
  const behaviours = defs.map((d) => {
    want[d.name] = d.want ?? 0;
    return {
      label: `doing ${d.name}`,
      score: () => want[d.name],
      enter: (cat) => log.push(`enter ${d.name}`),
      update: (cat, sim) => (d.lasts !== undefined ? sim.time - cat.brain.since >= d.lasts : false),
      exit: (cat, sim, interrupted) => log.push(`exit ${d.name} ${interrupted ? 'interrupted' : 'finished'}`),
      ...d,
    };
  });
  const sim = new Sim({ seed: 4, roster: [DEFAULT_ROSTER[0]], behaviours });
  const run = (s) => {
    for (let i = 0; i < Math.round(s / DT); i++) sim.update(DT);
  };
  return { sim, cat: sim.cats[0], want, log, run };
}

test('brain: picks the best score, sets activity and memory, emits cat:behaviour', () => {
  const { sim, cat, want, log, run } = fakeSim([{ name: 'a', want: 0.2 }, { name: 'b', want: 0.5 }, { name: 'c', want: 0 }]);
  const events = [];
  sim.bus.on('cat:behaviour', (e) => events.push([e.prev, e.name]));
  run(0.5);
  assert.equal(cat.behaviour, 'b');
  assert.equal(cat.activity, 'doing b');
  assert.deepEqual(cat.memory.b, {});
  assert.deepEqual(events, [[null, 'b']]);
  // a small edge is not enough to switch (inertia), a clear one is
  want.a = 0.6;
  run(1);
  assert.equal(cat.behaviour, 'b');
  want.a = 0.8;
  run(1);
  assert.equal(cat.behaviour, 'a');
  assert.deepEqual(log, ['enter b', 'exit b interrupted', 'enter a']);
  assert.deepEqual(events[1], ['b', 'a']);
});

test('brain: minTime holds off everything but reflexes; finished behaviours cool down', () => {
  const { cat, want, log, run } = fakeSim([
    { name: 'idle', want: 0.2 },
    { name: 'busy', want: 0.5, minTime: 3 },
    { name: 'urge', want: 0 },
    { name: 'once', want: 0, lasts: 1, cooldown: 5 },
  ]);
  run(0.5);
  assert.equal(cat.behaviour, 'busy');
  want.urge = 0.9;
  run(1.5);
  assert.equal(cat.behaviour, 'busy', 'protected by minTime');
  want.urge = 1.3;
  run(0.5);
  assert.equal(cat.behaviour, 'urge', 'a reflex pre-empts');
  want.urge = 0;
  want.busy = 0;
  want.once = 0.7;
  run(0.5);
  assert.equal(cat.behaviour, 'once');
  run(1.2);
  assert.equal(cat.behaviour, 'idle', 'finished, and cooling down');
  assert.ok(log.includes('exit once finished'));
  run(3);
  assert.equal(cat.behaviour, 'idle');
  run(2.0);
  assert.equal(cat.behaviour, 'once', 'available again after the cooldown');
  // force and disable
  assert.ok(cat.brain.force('busy'));
  assert.equal(cat.behaviour, 'busy');
  assert.ok(!cat.brain.force('nonsense'));
  cat.brain.clear();
  cat.brain.enabled = false;
  const n = log.length;
  run(1);
  assert.equal(log.length, n, 'a disabled brain runs nothing');
});

test('moments: unlock once, name the cat, survive serialize', () => {
  const sim = new Sim({ seed: 2 });
  const got = [];
  sim.bus.on('moment', (m) => got.push(m));
  const cat = sim.cats[1];
  sim.bus.emit('cat:pounce', { cat, target: null, pos: cat.pos });
  sim.bus.emit('cat:pounce', { cat: sim.cats[0], target: null, pos: cat.pos });
  sim.bus.emit('cat:bite', { cat, what: 'kibble', pos: cat.pos });
  assert.equal(got.length, 1);
  assert.equal(got[0].id, 'firstPounce');
  assert.equal(got[0].cat, cat);
  assert.ok(got[0].text.includes('Inkwell') && got[0].title);
  assert.equal(sim.moments.count, 1);
  assert.equal(sim.moments.total, MOMENTS.length);
  const list = sim.moments.list();
  assert.equal(list.length, MOMENTS.length);
  assert.deepEqual(list.find((m) => m.id === 'firstPounce').catName, 'Inkwell');
  assert.ok(list.every((m) => m.title && m.text && m.hint));
  const again = new Sim({ seed: 2, save: JSON.parse(JSON.stringify(sim.serialize())) });
  assert.ok(again.moments.isUnlocked('firstPounce'));
  let repeats = 0;
  again.bus.on('moment', () => repeats++);
  again.bus.emit('cat:pounce', { cat: again.cats[0], target: null, pos: cat.pos });
  assert.equal(repeats, 0);
});

test('the bird visits now and then', () => {
  const sim = new Sim({ seed: 6, roster: [] });
  const seen = { 'bird:arrive': 0, 'bird:leave': 0, 'bird:chirp': 0 };
  for (const k of Object.keys(seen)) sim.bus.on(k, () => seen[k]++);
  let present = 0;
  for (let i = 0; i < 20 * 60 * 20; i++) {
    sim.update(0.05);
    if (sim.bird.present) {
      present += 0.05;
      assert.ok(sim.bird.pos.z < -sim.world.room.depth / 2, 'outside the glass');
    }
  }
  assert.ok(seen['bird:arrive'] >= 3 && seen['bird:chirp'] >= seen['bird:arrive']);
  assert.ok(seen['bird:arrive'] - seen['bird:leave'] <= 1);
  const visit = present / seen['bird:arrive'];
  assert.ok(visit >= 15 && visit <= 41, `average visit ${visit}`);
});
