import test from 'node:test';
import assert from 'node:assert/strict';

import { FINISHES, DANCERS } from '../src/world/finishes.js';
import { TUNES } from '../src/audio/tunes.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const luma = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

test('every finish keys itself and carries a label', () => {
  const ids = Object.keys(FINISHES);
  assert.equal(ids.length, 5);
  for (const [key, f] of Object.entries(FINISHES)) {
    assert.equal(f.id, key, `${key} does not match its id`);
    assert.ok(f.label && f.label.length > 2, `${key} has no label`);
  }
  const labels = Object.values(FINISHES).map((f) => f.label);
  assert.equal(new Set(labels).size, labels.length, 'labels must be unique');
});

test('finish colours are all six-digit hex', () => {
  for (const [key, f] of Object.entries(FINISHES)) {
    for (const c of f.wood) assert.match(c, HEX, `${key} wood`);
    for (const k of ['brass', 'velvet', 'accent', 'ambient']) {
      assert.match(f[k], HEX, `${key}.${k}`);
    }
  }
});

test('each wood ramp runs dark to light', () => {
  for (const [key, f] of Object.entries(FINISHES)) {
    assert.equal(f.wood.length, 3, `${key} needs three wood tones`);
    const [a, b, c] = f.wood.map(luma);
    assert.ok(a < b && b < c, `${key} wood ramp is not ordered dark -> light`);
  }
});

test('finish grain and roughness parameters stay in a bakeable range', () => {
  for (const [key, f] of Object.entries(FINISHES)) {
    assert.ok(f.ringFreq > 0 && f.ringFreq < 20, `${key}.ringFreq`);
    assert.ok(f.ringWarp > 0 && f.ringWarp < 10, `${key}.ringWarp`);
    assert.ok(f.ringSharp > 0 && f.ringSharp < 5, `${key}.ringSharp`);
    assert.ok(f.figure >= 0 && f.figure <= 2, `${key}.figure`);
    assert.ok(f.figureTint >= 0 && f.figureTint <= 1, `${key}.figureTint`);
    assert.ok(f.rough > 0 && f.rough <= 1, `${key}.rough`);
    assert.ok(f.roughVar >= 0 && f.roughVar < f.rough + 1, `${key}.roughVar`);
    assert.ok(f.brassRough > 0 && f.brassRough <= 1, `${key}.brassRough`);
  }
});

test('the accent reads brighter than the wood it trims', () => {
  for (const [key, f] of Object.entries(FINISHES)) {
    assert.ok(luma(f.accent) > luma(f.wood[1]), `${key} accent is lost against the wood`);
  }
});

test('every dancer keys herself and is fully dressed', () => {
  const ids = Object.keys(DANCERS);
  assert.equal(ids.length, 5);
  for (const [key, d] of Object.entries(DANCERS)) {
    assert.equal(d.id, key, `${key} does not match its id`);
    assert.ok(d.label, `${key} has no label`);
    for (const k of ['skin', 'bodice', 'tutu', 'ribbon', 'shoe', 'hair', 'sash']) {
      assert.match(d[k].toLowerCase(), HEX, `${key}.${k}`);
    }
  }
});

test('dancer tutus are buildable and the poses are known', () => {
  const POSES = new Set(['passe', 'arabesque', 'first', 'attitude', 'crown']);
  for (const [key, d] of Object.entries(DANCERS)) {
    assert.ok(POSES.has(d.pose), `${key} has an unknown pose ${d.pose}`);
    assert.ok(Number.isInteger(d.tutuLayers) && d.tutuLayers >= 1 && d.tutuLayers <= 5,
      `${key}.tutuLayers`);
    assert.ok(d.tutuFlare > 0.5 && d.tutuFlare < 2, `${key}.tutuFlare`);
  }
  const poses = Object.values(DANCERS).map((d) => d.pose);
  assert.equal(new Set(poses).size, poses.length, 'each dancer gets her own pose');
});

test('the tutu reads lighter than the bodice it sits under', () => {
  for (const [key, d] of Object.entries(DANCERS)) {
    assert.ok(luma(d.tutu) > luma(d.bodice), `${key} tutu does not lift off the bodice`);
    assert.ok(luma(d.ribbon) < luma(d.tutu), `${key} ribbon is lost in the tutu`);
  }
});

test('every cylinder references a real finish and dancer, one each', () => {
  const finishes = TUNES.map((t) => t.finish);
  const dancers = TUNES.map((t) => t.dancer);
  for (const t of TUNES) {
    assert.ok(FINISHES[t.finish], `${t.id} wants missing finish ${t.finish}`);
    assert.ok(DANCERS[t.dancer], `${t.id} wants missing dancer ${t.dancer}`);
  }
  assert.equal(new Set(finishes).size, finishes.length, 'finishes are not shared between cylinders');
  assert.equal(new Set(dancers).size, dancers.length, 'dancers are not shared between cylinders');
  assert.deepEqual([...finishes].sort(), Object.keys(FINISHES).sort(), 'every finish is used');
  assert.deepEqual([...dancers].sort(), Object.keys(DANCERS).sort(), 'every dancer is used');
});
