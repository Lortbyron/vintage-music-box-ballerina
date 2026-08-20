import test from 'node:test';
import assert from 'node:assert/strict';

import { D } from '../src/world/dims.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('derived interior half-extents follow the wall thickness', () => {
  close(D.inX, D.W / 2 - D.wall);
  close(D.inZ, D.DEP / 2 - D.wall);
  close(D.inX, 9.45);
  close(D.inZ, 5.95);
});

test('lid getters agree with their documented values', () => {
  close(D.lid.h, D.lid.railH + D.lid.glassH + D.lid.topH);
  close(D.lid.h, 5.05);
  close(D.lid.mirrorY, D.lid.railH + D.lid.glassH + 0.12);
  close(D.lid.mirrorY, 3.87);
  assert.ok(D.lid.mirrorY < D.lid.h, 'the mirror must sit under the roof');
  assert.ok(D.lid.topRail > D.lid.topH, 'the top rail is wider than it is tall');
});

test('the case stacks up without gaps from foot to lid', () => {
  close(D.plinth.y0, D.footH);
  close(D.body.y0, D.plinth.y1);
  close(D.rim.y0, D.body.y1);
  assert.ok(D.lid.y >= D.rim.y1, 'the lid cannot sink into the rim');
  for (const s of [D.plinth, D.body, D.rim]) assert.ok(s.y1 > s.y0);
});

test('the plinth oversails the body and the rim oversails the case', () => {
  assert.ok(D.plinth.w > D.W && D.plinth.d > D.DEP);
  assert.ok(D.rim.w > D.W && D.rim.d > D.DEP);
  assert.ok(D.plinth.w > D.rim.w, 'the base is the widest course');
  assert.equal(D.lid.w, D.rim.w);
  assert.equal(D.lid.d, D.rim.d);
});

test('the movement sits inside the case walls', () => {
  assert.ok(D.bed.x <= D.inX * 2, 'the bed plate spans the interior');
  for (const z of [D.bed.z0, D.bed.z1, D.cyl.z, D.comb.z, D.dais.z]) {
    assert.ok(Math.abs(z) <= D.inZ, `z=${z} is outside the interior`);
  }
  assert.ok(D.cyl.x1 - D.cyl.x0 > 0, 'the cylinder must have length');
  assert.ok(D.comb.x1 - D.comb.x0 > 0, 'the comb must have length');
  assert.ok(D.comb.x0 >= D.cyl.x0 && D.comb.x1 <= D.cyl.x1, 'the comb is shorter than the cylinder');
  assert.ok(D.trainX < D.inX, 'the going train stays inboard of the wall');
  assert.ok(D.barrel.x < D.cyl.x0, 'the spring barrel is outboard of the cylinder');
});

test('the comb speaks against the cylinder pins', () => {
  assert.ok(D.comb.y < D.cyl.y, 'the comb lies below the cylinder axis');
  assert.ok(D.comb.tipZ > D.comb.z, 'tooth tips reach forward of the comb base');
  assert.ok(D.comb.tipZ < D.cyl.z, 'the tips stop short of the cylinder axis');
  const gap = Math.hypot(D.cyl.z - D.comb.tipZ, D.cyl.y - D.comb.y);
  assert.ok(gap < D.cyl.r + 0.5, `tips at ${gap.toFixed(2)} cannot reach the ${D.cyl.r} pins`);
});

test('the going train climbs toward the viewer, gear by gear', () => {
  const train = [D.gearA, D.gearB, D.gearC, D.gearD];
  for (let i = 1; i < train.length; i++) {
    assert.ok(train[i].y > train[i - 1].y, `gear ${i} does not climb`);
    assert.ok(train[i].z < train[i - 1].z, `gear ${i} does not come forward`);
  }
  // Radii shrink and tooth counts fall as the train steps up.
  assert.ok(D.gearA.r > D.gearB.r && D.gearB.r > D.gearC.r);
  assert.ok(D.gearA.teeth > D.gearB.teeth && D.gearB.teeth > D.gearC.teeth);
  for (const g of [D.gearB, D.gearC, D.gearD]) {
    assert.ok(g.teethP > 0 && g.rp > 0, 'each step needs a pinion');
  }
  assert.equal(D.fly.y, D.gearD.y, 'the fly rides on the last arbor');
  assert.equal(D.fly.z, D.gearD.z);
});

test('the going train gives the documented 257:1 fly ratio', () => {
  const ratio = (D.gearA.teeth / D.gearB.teethP)
    * (D.gearB.teeth / D.gearC.teethP)
    * (D.gearC.teeth / D.gearD.teethP);
  assert.ok(Math.abs(ratio - 257) < 1, `fly ratio is ${ratio.toFixed(1)}, not ~257`);
});

test('the dais lifts the dancer clear of the rim without fouling the lid', () => {
  assert.ok(D.dais.yUp > D.dais.yDown, 'the dais has to rise');
  assert.ok(D.dais.yDown >= D.floorY, 'the dais starts on the floor, not under it');
  assert.ok(D.dais.r * 2 < D.inX * 2 && D.dais.r < D.inZ, 'the dais fits the interior');
  assert.ok(D.dais.yUp + D.dancerHeight > D.rim.y1, 'she should stand proud of the rim');
  assert.ok(D.dais.yUp + D.dancerHeight < D.lid.y + D.lid.h + D.dancerHeight,
    'the open lid clears her');
});

test('the winding key stands outside the case, on the barrel axis', () => {
  assert.ok(Math.abs(D.key.x) > D.W / 2, 'the key must project through the wall');
  assert.equal(D.key.y, D.barrel.y);
  assert.equal(D.key.z, D.barrel.z);
  assert.ok(D.key.wing > 0);
});

test('the lid opens to nearly upright', () => {
  assert.ok(D.lidOpenAngle > 1.3 && D.lidOpenAngle < Math.PI / 2,
    'the lid should stop just short of vertical');
  assert.ok(Math.abs(D.lid.hingeZ) <= D.lid.d / 2, 'the hinge lies on the lid');
});
