// The audio engine has to be harmless where there is no Web Audio at all (Node, an old browser, a locked-down
// webview): constructing it, feeding it events and frames, and unlocking must never throw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../../src/core/events.js';
import { createAudio, MAX_VOICES, MIX, SOUNDS, VOCALS } from '../../src/audio/audio.js';
import { VOCAL_KINDS } from '../../src/sim/types.js';

const frame = { mode: 'evening', cats: [{ id: 'a', purr: 0.8, pan: 0.2, gain: 0.9, voice: { pitch: 1.1, rasp: 0.3 }, asleep: false }] };

test('constructs, runs and disposes without Web Audio', async () => {
  assert.equal(globalThis.AudioContext, undefined);
  const bus = new Emitter();
  const audio = createAudio({ bus, locate: () => ({ pan: 0, gain: 1 }) });
  assert.equal(audio.context, null);
  audio.update(1 / 60, frame);
  audio.update(1 / 60, undefined);
  bus.emit('cat:vocal', { cat: { id: 'a', genome: { voice: { pitch: 1, rasp: 0 } } }, kind: 'meow', intensity: 1, pos: { x: 0, y: 0, z: 0 } });
  bus.emit('toy:bounce', {});
  bus.emit('env:mode', { mode: 'evening' });
  audio.ui('click');
  audio.suspend();
  audio.resume();
  assert.equal(await audio.unlock(), false);
  assert.equal(await audio.unlock(), false);
  assert.equal(audio.unlocked, false);
  assert.equal(audio.mode, 'evening');
  assert.deepEqual(audio.stats().voices, 0);
  audio.dispose();
  audio.dispose();
  assert.equal([...bus.listeners.values()].reduce((n, set) => n + set.size, 0), 0);
  assert.equal(await audio.unlock(), false);
});

test('settings are remembered before unlock and clamped', () => {
  const audio = createAudio({ bus: new Emitter() });
  assert.equal(audio.muted, false);
  assert.equal(audio.music, true);
  assert.ok(audio.volume > 0 && audio.volume <= 1);
  audio.setVolume(3);
  assert.equal(audio.volume, 1);
  audio.setVolume(-1);
  assert.equal(audio.volume, 0);
  audio.setVolume(NaN);
  assert.equal(audio.volume, 0);
  audio.setVolume(0.4);
  audio.setMuted(true);
  audio.setMusic(false);
  assert.deepEqual([audio.volume, audio.muted, audio.music], [0.4, true, false]);
  audio.dispose();
});

test('works without a bus or a locator', async () => {
  const audio = createAudio();
  audio.update(0.016, frame);
  assert.equal(await audio.unlock(), false);
  audio.dispose();
});

test('the catalogue covers every vocalisation and the mix keeps cats on top', () => {
  for (const kind of VOCAL_KINDS) assert.equal(typeof VOCALS[kind], 'function', kind);
  for (const [name, s] of Object.entries(SOUNDS)) {
    assert.equal(typeof s.fn, 'function', name);
    assert.ok(s.dur[0] > 0 && s.dur[1] >= s.dur[0], name);
  }
  assert.ok(MIX.voices > MIX.fx && MIX.fx > MIX.ambience && MIX.fx > MIX.music);
  assert.equal(MAX_VOICES, 16);
});
