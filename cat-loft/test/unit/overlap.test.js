// Locks in the fix for "things are janky if objects move atop of each other": the overlap meter
// (tools/overlap.mjs) run for a few simulated minutes under robot players must stay within the targets,
// with a little margin for the short runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure } from '../../tools/overlap.mjs';

const RUNS = [
  { player: 'throw', seed: 1 },
  { player: 'laser', seed: 2 },
  { player: 'mixed', seed: 3 },
  { player: 'idle', seed: 2 },
];

for (const run of RUNS) {
  test(`no bodies inside bodies: ${run.player} player, seed ${run.seed}, 4 minutes`, () => {
    const m = measure({ minutes: 4, ...run });
    const at = JSON.stringify(m);
    assert.ok(m.catCatPct < 1.2, `cat inside cat ${m.catCatPct} % of frames (${at})`);
    assert.ok(m.catCatDeepPct < 0.3, `cat deep inside cat ${m.catCatDeepPct} %`);
    assert.ok(m.toyToyPct < 0.4, `toy inside toy ${m.toyToyPct} %`);
    assert.ok(m.toyCatPct < 1.2, `toy inside a cat ${m.toyCatPct} %`);
    assert.ok(m.propCatPct < 0.4, `prop inside a cat ${m.propCatPct} %`);
    assert.ok(m.catSolidPct < 1.8, `cat inside furniture or a wall ${m.catSolidPct} % (${JSON.stringify(m.catSolidWhere)})`);
    assert.ok(m.slidePct < 1, `sideways slide ${m.slidePct} % of awake time`);
    assert.ok(m.reversalsPerMin <= 1, `back-and-forth jitter ${m.reversalsPerMin} per minute`);
    // keeping apart must not cost walking in place: the motor moving while the body stays put for over 1 s
    assert.ok(m.stallMax < 3.5 && m.stallTime < 15, `walking in place: ${m.stalls} times, ${m.stallTime} s, worst ${m.stallMax} s`);
    // and no one-frame teleports: a body pushed out of furniture or another cat slides out over a few frames
    assert.ok(m.pops <= 1 && m.popMax < 0.06, `pops: ${m.pops}, worst ${m.popMax} m in one frame`);
  });
}
