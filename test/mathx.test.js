import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TAU, clamp, clamp01, lerp, invLerp, smoothstep, smootherstep, damp,
  easeOutCubic, easeInOutCubic, easeOutBack, easeOutElastic, angleDelta, rng,
} from '../src/lib/mathx.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('TAU is a full turn', () => {
  close(TAU, Math.PI * 2);
});

test('clamp holds values inside the range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
  assert.equal(clamp(-5, -10, -1), -5);
});

test('clamp01 saturates at the unit range', () => {
  assert.equal(clamp01(0.25), 0.25);
  assert.equal(clamp01(-0.4), 0);
  assert.equal(clamp01(1.4), 1);
});

test('lerp interpolates and extrapolates linearly', () => {
  assert.equal(lerp(0, 10, 0), 0);
  assert.equal(lerp(0, 10, 1), 10);
  assert.equal(lerp(0, 10, 0.25), 2.5);
  assert.equal(lerp(4, 4, 0.7), 4);
  assert.equal(lerp(0, 10, 2), 20);
  assert.equal(lerp(0, 10, -1), -10);
});

test('invLerp is the inverse of lerp, and 0 on a degenerate range', () => {
  assert.equal(invLerp(2, 6, 4), 0.5);
  assert.equal(invLerp(2, 6, 2), 0);
  assert.equal(invLerp(2, 6, 8), 1.5);
  assert.equal(invLerp(3, 3, 7), 0, 'a === b must not divide by zero');
  for (const t of [0, 0.13, 0.5, 1]) close(invLerp(-2, 9, lerp(-2, 9, t)), t, 1e-12);
});

test('smoothstep is clamped, symmetric and flat at both ends', () => {
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 2), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  close(smoothstep(0, 1, 0.25) + smoothstep(0, 1, 0.75), 1);
  // Monotonic across the ramp.
  let prev = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const v = smoothstep(2, 4, 2 + (i / 20) * 2);
    assert.ok(v >= prev);
    prev = v;
  }
});

test('smootherstep matches smoothstep at the ends and midpoint', () => {
  assert.equal(smootherstep(0, 1, -0.5), 0);
  assert.equal(smootherstep(0, 1, 1.5), 1);
  assert.equal(smootherstep(0, 1, 0.5), 0.5);
  // Flatter than smoothstep near the ends.
  assert.ok(smootherstep(0, 1, 0.2) < smoothstep(0, 1, 0.2));
});

test('damp approaches the target without overshooting', () => {
  assert.equal(damp(0, 10, 5, 0), 0, 'dt of 0 must not move');
  const step = damp(0, 10, 5, 0.016);
  assert.ok(step > 0 && step < 10);

  let v = 0;
  for (let i = 0; i < 400; i++) v = damp(v, 10, 5, 0.016);
  close(v, 10, 1e-6);

  // Frame-rate independence: one big step ~= many small ones.
  let fine = 0;
  for (let i = 0; i < 60; i++) fine = damp(fine, 1, 4, 1 / 60);
  const coarse = damp(0, 1, 4, 1);
  close(fine, coarse, 1e-12);
});

test('easing curves are anchored at 0 and 1', () => {
  for (const fn of [easeOutCubic, easeInOutCubic, easeOutElastic]) {
    assert.equal(fn(0), 0);
    assert.equal(fn(1), 1);
  }
  close(easeOutBack(0), 0, 1e-12);
  close(easeOutBack(1), 1, 1e-12);
  close(easeInOutCubic(0.5), 0.5);
  assert.ok(easeOutCubic(0.5) > 0.5, 'ease-out is ahead of linear at the midpoint');
  assert.ok(easeOutBack(0.75) > 1, 'ease-out-back overshoots before settling');
  // Elastic rings around 1 on the way out but stays bounded.
  const elastic = Array.from({ length: 19 }, (_, i) => easeOutElastic((i + 1) / 20));
  assert.ok(elastic.some((v) => v > 1) && elastic.some((v) => v < 1), 'elastic must ring');
  for (const v of elastic) assert.ok(v > -0.5 && v < 2, `${v} out of range`);
  close(easeInOutCubic(0.25), 0.0625);
});

test('angleDelta returns the shortest signed turn', () => {
  close(angleDelta(0, 0), 0);
  close(angleDelta(0, 1), 1);
  close(angleDelta(0, -1), -1);
  close(angleDelta(0.2, 0.2 + TAU), 0, 1e-12);
  // Just past half a turn the short way round is negative.
  close(angleDelta(0, Math.PI + 0.1), -(Math.PI - 0.1), 1e-12);
  close(angleDelta(0, -Math.PI - 0.1), Math.PI - 0.1, 1e-12);
  for (const [a, b] of [[0, 3], [1, -1], [5, 0.2], [-7, 7], [TAU * 3, 0.5]]) {
    const d = angleDelta(a, b);
    assert.ok(d > -Math.PI && d <= Math.PI, `${d} out of range`);
    close(Math.cos(a + d), Math.cos(b), 1e-12);
    close(Math.sin(a + d), Math.sin(b), 1e-12);
  }
});

test('rng is deterministic, seed-dependent and in [0, 1)', () => {
  const a = rng(1234), b = rng(1234), c = rng(1235);
  const seqA = Array.from({ length: 8 }, a);
  const seqB = Array.from({ length: 8 }, b);
  const seqC = Array.from({ length: 8 }, c);
  assert.deepEqual(seqA, seqB, 'same seed must replay exactly');
  assert.notDeepEqual(seqA, seqC, 'different seeds must diverge');
  for (const v of seqA) assert.ok(v >= 0 && v < 1, `${v} out of range`);

  // Rough uniformity over a decent sample — guards against a broken mix.
  const r = rng(7);
  const bins = new Array(10).fill(0);
  const N = 20000;
  for (let i = 0; i < N; i++) bins[Math.floor(r() * 10)]++;
  for (const n of bins) assert.ok(Math.abs(n - N / 10) < N / 10 * 0.2, `skewed bin ${n}`);
});

test('rng coerces its seed to uint32', () => {
  assert.deepEqual(Array.from({ length: 4 }, rng(-1)), Array.from({ length: 4 }, rng(0xffffffff)));
  assert.deepEqual(Array.from({ length: 4 }, rng(2.7)), Array.from({ length: 4 }, rng(2)));
});
