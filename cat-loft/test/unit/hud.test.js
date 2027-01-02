import test from 'node:test';
import assert from 'node:assert/strict';
import { takeToast, edgeChip, deriveWant, nextThrowable, quant, isDark, TOOL_ORDER, TOOL_META, LEVEL_NAMES, NEXT_TEASER } from '../../src/ui/hud-logic.js';
import { TOOLS, THROWABLES } from '../../src/sim/types.js';

test('hud: tool tables match the contract', () => {
  assert.deepEqual([...TOOL_ORDER], [...TOOLS]);
  for (const t of TOOLS) assert.ok(TOOL_META[t].name && TOOL_META[t].how);
  assert.equal(LEVEL_NAMES.length, 6);
  assert.equal(NEXT_TEASER.length, 6);
});

test('hud: throwables cycle in contract order', () => {
  assert.equal(nextThrowable('ball'), 'yarn');
  assert.equal(nextThrowable('yarn'), 'mouse');
  assert.equal(nextThrowable('mouse'), 'ball');
  assert.equal(nextThrowable(THROWABLES[2]), THROWABLES[0]);
});

test('hud: toasts come one at a time and more than three collapse', () => {
  const q = [{ kind: 'tip', text: 'a' }, { kind: 'moment', text: 'b' }];
  assert.equal(takeToast(q).text, 'a');
  assert.equal(takeToast(q).text, 'b');
  assert.equal(takeToast(q), null);
  const many = [1, 2, 3, 4].map((i) => ({ kind: 'moment', text: 'm' + i }));
  const t = takeToast(many);
  assert.equal(t.text, '+4 moments');
  assert.equal(many.length, 0);
  // tips and refusals are never folded into a summary (review: a burst swallowed "New toy!" and refusals)
  const mixed = [{ kind: 'tip', text: 'x' }, ...[1, 2, 3].map((i) => ({ kind: 'moment', text: 'm' + i }))];
  assert.equal(takeToast(mixed).text, 'x');
  assert.equal(takeToast(mixed).text, 'm1');
  const burst = [{ kind: 'tip', text: 'New toy! Treats' }, { kind: 'moment', text: 'a' }, { kind: 'moment', text: 'b' }, { kind: 'tip', text: 'New toy! Catnip' }, { kind: 'moment', text: 'c' }, { kind: 'moment', text: 'd' }, { kind: 'refuse', text: 'no' }];
  assert.deepEqual([1, 2, 3, 4].map(() => takeToast(burst).text), ['New toy! Treats', '+4 moments', 'New toy! Catnip', 'no']);
  assert.equal(takeToast(burst), null);
});

test('hud: edge chips clamp to the band and point outward', () => {
  const band = { left: 40, top: 100, right: 360, bottom: 500 };
  const right = edgeChip(900, 300, band);
  assert.deepEqual(right, { x: 360, y: 300, angle: 0 });
  const up = edgeChip(200, -400, band);
  assert.equal(up.y, 100);
  assert.equal(up.angle, -90);
});

test('hud: wants come from the explicit field, else from the emptiest need', () => {
  assert.equal(deriveWant({ want: 'play' }), 'play');
  assert.equal(deriveWant({ want: null, needs: { energy: 0, food: 0, fun: 0, affection: 0 } }), null);
  assert.equal(deriveWant({ needs: { energy: 0.9, food: 0.1, fun: 0.2, affection: 0.8 } }), 'treat');
  assert.equal(deriveWant({ needs: { energy: 0.9, food: 0.9, fun: 0.9, affection: 0.8 } }), null);
});

test('hud: small helpers', () => {
  assert.equal(quant(0.501, 50), 0.5);
  assert.equal(quant(-1, 50), 0);
  assert.equal(isDark('#2c2c2c'), true);
  assert.equal(isDark('#fff6e6'), false);
});
