import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  roundedBoxGeometry, mouldingGeometry, gearGeometry, taperedTubeGeometry,
  latheGeometry, smoothProfile, frameGeometry, screwGeometry, mergeGeometries,
  mat, normalizeUV, doilyGeometry,
} from '../src/gfx/geo.js';

const bounds = (g) => {
  g.computeBoundingBox();
  return g.boundingBox;
};
const finite = (g) => {
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i++) {
    if (!Number.isFinite(p[i])) return false;
  }
  return true;
};
const close = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('roundedBoxGeometry is centred in x/z and stands h tall', () => {
  const w = 4, h = 2, d = 6, r = 0.3;
  const g = roundedBoxGeometry(w, h, d, r);
  assert.ok(finite(g));
  const b = bounds(g);
  // The extrude bevel rounds the horizontal edges outward a little.
  const bevelSize = Math.min(r * 0.8, h * 0.22) * 0.85;
  close(b.min.x, -(w / 2 + bevelSize)); close(b.max.x, w / 2 + bevelSize);
  close(b.min.z, -(d / 2 + bevelSize)); close(b.max.z, d / 2 + bevelSize);
  close(b.max.y - b.min.y, h);
  assert.ok(g.attributes.normal, 'normals must be computed');
});

test('roundedBoxGeometry adds detail with more corner segments', () => {
  const coarse = roundedBoxGeometry(4, 2, 6, 0.4, 1);
  const fine = roundedBoxGeometry(4, 2, 6, 0.4, 6);
  assert.ok(fine.attributes.position.count > coarse.attributes.position.count);
});

test('mouldingGeometry sweeps the profile around the rounded rectangle', () => {
  const profile = [[0, 0], [0.4, 0.3], [0.2, 0.8], [0, 1]];
  const segPerCorner = 5;
  const g = mouldingGeometry(10, 6, 0.5, profile, segPerCorner);
  assert.ok(finite(g));

  const ring = 4 * (segPerCorner + 1);
  assert.equal(g.attributes.position.count, ring * profile.length);
  assert.equal(g.index.count, ring * (profile.length - 1) * 6, 'the sweep must close on itself');

  const b = bounds(g);
  close(b.min.y, 0); close(b.max.y, 1, 1e-6);
  // Widest point of the profile pushes the silhouette outward by that offset.
  close(b.max.x, 5 + 0.4, 1e-6);
  close(b.max.z, 3 + 0.4, 1e-6);
});

test('mouldingGeometry UVs run in world units along the sweep and profile', () => {
  const g = mouldingGeometry(10, 6, 0.5, [[0, 0], [0, 1]], 4);
  const uv = g.attributes.uv;
  let maxU = 0, maxV = 0;
  for (let i = 0; i < uv.count; i++) {
    maxU = Math.max(maxU, uv.getX(i));
    maxV = Math.max(maxV, uv.getY(i));
  }
  assert.ok(maxU > 20 && maxU < 32, `perimeter-ish U expected, got ${maxU}`);
  close(maxV, 1, 1e-6);
});

test('gearGeometry cuts the requested teeth, bore and spokes', () => {
  const teeth = 24, r = 2;
  const thickness = 0.3;
  const g = gearGeometry(r, teeth, thickness);
  assert.ok(finite(g));
  const bev = Math.min(thickness * 0.22, r * 0.02);
  const b = bounds(g);
  assert.ok(b.max.x > r && b.max.x <= r + bev + 1e-6, `tip circle at ${b.max.x}`);
  close(b.min.x, -b.max.x);
  close(b.max.y, b.max.x, 1e-6);
  close(b.max.z - b.min.z, thickness, 1e-6);

  // No vertex may sit inside the bore.
  const boreR = r * 0.13;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i), p.getY(i));
    assert.ok(d >= boreR - bev - 1e-3, `vertex at ${d} inside the ${boreR} bore`);
    assert.ok(d <= r + bev * 2, `vertex at ${d} outside the ${r} tip circle`);
  }

  const spoked = gearGeometry(r, teeth, 0.3, { spokes: 5 });
  assert.ok(spoked.attributes.position.count > g.attributes.position.count,
    'piercing spokes adds geometry');
  const many = gearGeometry(r, teeth * 2, 0.3);
  assert.ok(many.attributes.position.count > g.attributes.position.count);
});

test('taperedTubeGeometry follows the curve and the radius function', () => {
  const curve = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 10, 0));
  const tub = 8, rad = 6;
  const g = taperedTubeGeometry(curve, () => 1, tub, rad);
  assert.ok(finite(g));
  assert.equal(g.attributes.position.count, (tub + 1) * (rad + 1));
  assert.equal(g.index.count, tub * rad * 6);

  const b = bounds(g);
  close(b.min.y, 0, 1e-6); close(b.max.y, 10, 1e-6);
  close(Math.max(b.max.x, b.max.z), 1, 1e-6);

  // A taper narrows the far end.
  const taper = taperedTubeGeometry(curve, (t) => 1 - 0.9 * t, tub, rad);
  const p = taper.attributes.position;
  const radiusAt = (i) => Math.hypot(p.getX(i), p.getZ(i));
  assert.ok(radiusAt(0) > radiusAt(p.count - 1), 'the tube must taper along the curve');
  close(radiusAt(p.count - 1), 0.1, 1e-6);
});

test('latheGeometry revolves a profile and guards against a zero radius', () => {
  const g = latheGeometry([[0, 0], [1, 1], [0.5, 2]], 16);
  assert.ok(finite(g));
  const b = bounds(g);
  close(b.min.y, 0, 1e-6); close(b.max.y, 2, 1e-6);
  close(b.max.x, 1, 1e-3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.hypot(p.getX(i), p.getZ(i)) <= 1 + 1e-6);
  }
  assert.ok(latheGeometry([[16, 0], [8, 4]], 8).attributes.position.count > 0);
});

test('smoothProfile resamples the keys through their endpoints', () => {
  const keys = [[0, 0], [1, 1], [0.4, 2]];
  const out = smoothProfile(keys, 12);
  assert.equal(out.length, 13);
  for (const [r, y] of out) {
    assert.ok(Number.isFinite(r) && Number.isFinite(y));
  }
  close(out[0][0], keys[0][0], 1e-6);
  close(out[0][1], keys[0][1], 1e-6);
  close(out[out.length - 1][0], keys[2][0], 1e-6);
  close(out[out.length - 1][1], keys[2][1], 1e-6);
  // y rises monotonically, so the lathe never folds back on itself.
  for (let i = 1; i < out.length; i++) assert.ok(out[i][1] >= out[i - 1][1] - 1e-9);
  assert.equal(smoothProfile(keys).length, 41, 'default sample count');
});

test('frameGeometry is a hollow ring h tall', () => {
  const w = 10, d = 6, rail = 1, h = 0.8;
  const g = frameGeometry(w, d, rail, h, 0.4);
  assert.ok(finite(g));
  const bev = Math.min(h * 0.3, rail * 0.3);
  const b = bounds(g);
  close(b.min.x, -(w / 2 + bev)); close(b.max.x, w / 2 + bev);
  close(b.min.z, -(d / 2 + bev)); close(b.max.z, d / 2 + bev);
  close(b.max.y - b.min.y, h);

  // Nothing may cross the glazing aperture.
  const p = g.attributes.position;
  let inAperture = 0;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < w / 2 - rail - bev - 1e-3
      && Math.abs(p.getZ(i)) < d / 2 - rail - bev - 1e-3) {
      inAperture++;
    }
  }
  assert.equal(inAperture, 0, 'the frame must stay clear of its own opening');
});

test('screwGeometry merges a head and a slot into one buffer', () => {
  const g = screwGeometry(0.2, 0.1);
  assert.ok(finite(g));
  assert.equal(g.index, null, 'merged output is non-indexed');
  const b = bounds(g);
  close(b.max.x, 0.2 * 2.1 / 2, 1e-6);
  assert.ok(b.max.y > 0.1 / 2, 'the slot rides proud of the head');
  for (const k of ['position', 'normal', 'uv']) assert.ok(g.attributes[k], `missing ${k}`);
});

test('mergeGeometries concatenates vertices and applies transforms', () => {
  const a = new THREE.BoxGeometry(1, 1, 1);
  const b = new THREE.BoxGeometry(1, 1, 1);
  const expected = a.toNonIndexed().attributes.position.count * 2;

  const plain = mergeGeometries([a.clone(), b.clone()]);
  assert.equal(plain.attributes.position.count, expected);
  close(bounds(plain).max.x, 0.5);

  const moved = mergeGeometries([a.clone(), b.clone()], [null, mat(10, 0, 0)]);
  assert.equal(moved.attributes.position.count, expected);
  const mb = bounds(moved);
  close(mb.min.x, -0.5);
  close(mb.max.x, 10.5);

  const scaled = mergeGeometries([a.clone()], [mat(0, 0, 0, 0, 0, 0, 3)]);
  close(bounds(scaled).max.x, 1.5);
});

test('mat composes position, rotation and uniform scale', () => {
  const m = mat(1, 2, 3, 0, Math.PI / 2, 0, 2);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  m.decompose(pos, quat, scl);
  close(pos.x, 1); close(pos.y, 2); close(pos.z, 3);
  close(scl.x, 2); close(scl.y, 2); close(scl.z, 2);
  const spun = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
  close(spun.x, 0, 1e-6); close(spun.z, -1, 1e-6);
  assert.ok(mat().equals(new THREE.Matrix4()), 'defaults give the identity');
});

test('normalizeUV rescales UVs into 0..1 over their own bounds', () => {
  const g = new THREE.PlaneGeometry(1, 1);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7 + 3, uv.getY(i) * 4 - 2);

  const version = uv.version;
  assert.equal(normalizeUV(g), g);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    u0 = Math.min(u0, uv.getX(i)); u1 = Math.max(u1, uv.getX(i));
    v0 = Math.min(v0, uv.getY(i)); v1 = Math.max(v1, uv.getY(i));
  }
  close(u0, 0); close(u1, 1); close(v0, 0); close(v1, 1);
  assert.ok(uv.version > version, 'the attribute must be flagged for upload');
});

test('normalizeUV survives a degenerate span and a missing attribute', () => {
  const flat = new THREE.PlaneGeometry(1, 1);
  const uv = flat.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.5);
  normalizeUV(flat);
  for (let i = 0; i < uv.count; i++) {
    assert.ok(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)));
  }

  const bare = new THREE.BufferGeometry();
  assert.equal(normalizeUV(bare), bare, 'no UVs is a no-op');
});

test('doilyGeometry scallops a flat disc with planar UVs in 0..1', () => {
  const rOuter = 12, rInner = 10;
  const g = doilyGeometry(rOuter, rInner, 24, 240);
  assert.ok(finite(g));
  const b = bounds(g);
  close(b.min.y, 0, 1e-9); close(b.max.y, 0, 1e-9);
  assert.ok(b.max.x <= rOuter + 1e-6 && b.max.x > rInner);

  const p = g.attributes.position, uv = g.attributes.uv;
  assert.equal(uv.count, p.count);
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i), p.getZ(i));
    assert.ok(d <= rOuter + 1e-6, `vertex at ${d} beyond the rim`);
    assert.ok(uv.getX(i) >= -1e-6 && uv.getX(i) <= 1 + 1e-6);
    assert.ok(uv.getY(i) >= -1e-6 && uv.getY(i) <= 1 + 1e-6);
  }
  // The scallops actually bite: some of the rim pulls in toward rInner.
  let minRim = Infinity;
  for (let i = 0; i < p.count; i++) minRim = Math.min(minRim, Math.hypot(p.getX(i), p.getZ(i)));
  assert.ok(minRim <= rInner + 1e-6, `scallops only reach ${minRim}`);
});
