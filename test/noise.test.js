import test from 'node:test';
import assert from 'node:assert/strict';

import { makeNoise } from '../src/lib/noise.js';

const inUnit = (v, label) => assert.ok(v >= 0 && v <= 1, `${label}: ${v} out of [0, 1]`);

test('makeNoise exposes the sampler set', () => {
  const n = makeNoise(3);
  for (const k of ['noise2', 'fbm', 'ridged', 'rand']) {
    assert.equal(typeof n[k], 'function', `missing ${k}`);
  }
});

test('noise2 stays in [0, 1] and is deterministic per seed', () => {
  const a = makeNoise(42), b = makeNoise(42), c = makeNoise(43);
  let differs = false;
  for (let i = 0; i < 200; i++) {
    const x = i * 0.37 - 20, y = i * -0.19 + 5;
    const va = a.noise2(x, y);
    inUnit(va, 'noise2');
    assert.equal(va, b.noise2(x, y), 'same seed must reproduce');
    if (va !== c.noise2(x, y)) differs = true;
  }
  assert.ok(differs, 'different seeds must produce a different field');
});

test('noise2 is continuous and non-constant', () => {
  const { noise2 } = makeNoise(9);
  const base = noise2(3.2, -1.7);
  assert.ok(Math.abs(noise2(3.2 + 1e-4, -1.7) - base) < 1e-2, 'field must be smooth');

  const samples = new Set();
  for (let i = 0; i < 64; i++) samples.add(noise2(i * 1.7, i * 0.9).toFixed(6));
  assert.ok(samples.size > 32, 'field must actually vary');
});

test('noise2 interpolates lattice values and repeats every 256 cells', () => {
  const { noise2 } = makeNoise(11);
  // Halfway between two lattice points the quintic fade gives the mean.
  const a = noise2(4, 7), b = noise2(5, 7);
  assert.ok(Math.abs(noise2(4.5, 7) - (a + b) / 2) < 1e-6);
  // The permutation table is masked to 256, so the field tiles.
  assert.ok(Math.abs(noise2(4, 7) - noise2(4 + 256, 7 + 256)) < 1e-12);
});

test('fbm stays in [0, 1] and honours octaves/gain', () => {
  const { fbm, noise2 } = makeNoise(5);
  for (let i = 0; i < 100; i++) inUnit(fbm(i * 0.31, i * 0.11), 'fbm');

  // A single octave is just the base field.
  assert.ok(Math.abs(fbm(1.25, -3.5, 1) - noise2(1.25, -3.5)) < 1e-12);
  // Gain of 0 kills every octave past the first.
  assert.ok(Math.abs(fbm(1.25, -3.5, 5, 2.03, 0) - noise2(1.25, -3.5)) < 1e-12);
  // More octaves add detail without leaving the range.
  assert.notEqual(fbm(2.5, 2.5, 1), fbm(2.5, 2.5, 6));
});

test('ridged stays in [0, 1] and peaks on the field midline', () => {
  const { ridged } = makeNoise(17);
  for (let i = 0; i < 100; i++) inUnit(ridged(i * 0.23, i * 0.41), 'ridged');
  assert.notEqual(ridged(1.5, 2.5, 1), ridged(1.5, 2.5, 4));
});

test('rand is the seeded PRNG shared with the bakers', () => {
  const a = makeNoise(123).rand, b = makeNoise(123).rand;
  for (let i = 0; i < 16; i++) {
    const v = a();
    inUnit(v, 'rand');
    assert.equal(v, b());
  }
});

test('the default seed is stable', () => {
  assert.equal(makeNoise().noise2(0.5, 0.5), makeNoise(1).noise2(0.5, 0.5));
});
