import test from 'node:test';
import assert from 'node:assert/strict';

import { MusicBoxAudio } from '../src/audio/synth.js';

/* No AudioContext exists under node, so these cover the guards that keep the
 * synth inert before the first user gesture — the state every page load starts
 * in, and the one path that must never throw. */

test('a fresh synth is silent, unbuilt and holds no buffers', () => {
  const a = new MusicBoxAudio();
  assert.equal(a.ctx, null);
  assert.equal(a.ready, false);
  assert.equal(a.muted, false);
  assert.equal(a.buffers.size, 0);
  assert.equal(a.now, 0, 'time reads 0 without a context');
});

test('resume without an AudioContext fails quietly', async () => {
  const a = new MusicBoxAudio();
  const had = 'window' in globalThis;
  globalThis.window = {};
  try {
    assert.equal(await a.resume(), false);
    assert.equal(a.ctx, null);
    assert.equal(a.ready, false);
  } finally {
    if (!had) delete globalThis.window;
  }
});

test('every sound-making entry point is a no-op until the context is running', () => {
  const a = new MusicBoxAudio();
  assert.doesNotThrow(() => {
    a.prepare([60, 62, 64]);
    a.note(60, 1, 0, 0.5);
    a.setWhirr(0.5, 0.5);
    a.ratchet(1);
    a.hinge(true);
    a.hinge(false);
    a.windDown();
    a.setLid(0.5);
  });
  assert.equal(a.buffers.size, 0, 'nothing may be rendered without a context');
});

test('setVolume clamps into 0..1 without a context', () => {
  const a = new MusicBoxAudio();
  a.setVolume(0.4);
  assert.equal(a._volume, 0.4);
  a.setVolume(3);
  assert.equal(a._volume, 1);
  a.setVolume(-2);
  assert.equal(a._volume, 0);
});

test('setMuted records the flag without a context', () => {
  const a = new MusicBoxAudio();
  a.setMuted(true);
  assert.equal(a.muted, true);
  a.setMuted(false);
  assert.equal(a.muted, false);
});
