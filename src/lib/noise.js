import { rng } from './mathx.js';

/**
 * Seeded 2D value noise with quintic interpolation, plus fBm and a couple of
 * derived patterns used by the procedural texture bakers. Everything here runs
 * once at texture-bake time, never per frame.
 */
export function makeNoise(seed = 1) {
  const rand = rng(seed);
  const SIZE = 256, MASK = 255;
  const perm = new Uint8Array(SIZE * 2);
  const grad = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) { perm[i] = i; grad[i] = rand(); }
  for (let i = SIZE - 1; i > 0; i--) {
    const j = (rand() * (i + 1)) | 0;
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < SIZE; i++) perm[i + SIZE] = perm[i];

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const at = (xi, yi) => grad[perm[(perm[xi & MASK] + (yi & MASK)) & MASK]];

  function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }

  function fbm(x, y, octaves = 5, lacunarity = 2.03, gain = 0.5) {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2(x * freq, y * freq);
      norm += amp; amp *= gain; freq *= lacunarity;
    }
    return sum / norm;
  }

  /** Ridged fBm — good for fine wood pores and metal micro-scratch. */
  function ridged(x, y, octaves = 4) {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * (1 - Math.abs(noise2(x * freq, y * freq) * 2 - 1));
      norm += amp; amp *= 0.5; freq *= 2.07;
    }
    return sum / norm;
  }

  return { noise2, fbm, ridged, rand };
}
