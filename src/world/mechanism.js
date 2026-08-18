import * as THREE from 'three';
import { gearGeometry, latheGeometry, smoothProfile, mergeGeometries, mat, screwGeometry } from '../gfx/geo.js';
import { D } from './dims.js';
import { TAU, clamp01, lerp } from '../lib/mathx.js';

const MAX_TINES = 26;
const PIN_CAP = 200;

// Where the comb tip meets the cylinder, as an angle in the cylinder's frame.
const CONTACT_ANGLE = Math.atan2(D.comb.tipZ - D.cyl.z, D.comb.y - D.cyl.y);

/* Gear ratios of the real train, used for both motion and the fly's speed. */
const RATIO_B = -(D.gearA.teeth / D.gearB.teethP);
const RATIO_C = -RATIO_B * (D.gearB.teeth / D.gearC.teethP);
const RATIO_D = -RATIO_C * (D.gearC.teeth / D.gearD.teethP);

export function buildMechanism(M) {
  const root = new THREE.Group();
  const api = { root, tines: [], contactAngle: CONTACT_ANGLE, flyRatio: RATIO_D };

  const mesh = (g, mtl, cast = true, receive = true) => {
    const m = new THREE.Mesh(g, mtl);
    m.castShadow = cast; m.receiveShadow = receive;
    return m;
  };

  /* ---------------------------- bedplate ---------------------------- */
  const bedW = D.bed.x * 2, bedD = D.bed.z1 - D.bed.z0;
  const bedGeo = new THREE.BoxGeometry(bedW, D.bed.h, bedD);
  const bed = mesh(bedGeo, M.brassDark);
  bed.position.set(0, D.bed.y + D.bed.h / 2, (D.bed.z0 + D.bed.z1) / 2);
  root.add(bed);

  const screws = [];
  const sx = [], sxf = [];
  for (const px of [-8.4, -4.2, 0, 4.2, 8.4]) {
    for (const pz of [D.bed.z0 + 0.5, D.bed.z1 - 0.5]) {
      sx.push(screwGeometry(0.20, 0.10));
      sxf.push(mat(px, D.bed.y + D.bed.h + 0.03, pz));
    }
  }
  root.add(mesh(mergeGeometries(sx, sxf), M.steelDull, false, false));

  /* -------------------------- the cylinder -------------------------- */
  const cylGroup = new THREE.Group();
  cylGroup.position.set(0, D.cyl.y, D.cyl.z);
  root.add(cylGroup);
  api.cylinder = cylGroup;

  const cylLen = D.cyl.x1 - D.cyl.x0;
  const cylMid = (D.cyl.x0 + D.cyl.x1) / 2;
  const barrelGeo = new THREE.CylinderGeometry(D.cyl.r, D.cyl.r, cylLen, 40, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  barrelGeo.translate(cylMid, 0, 0);
  const cylBody = mesh(barrelGeo, M.brass);
  cylGroup.add(cylBody);

  // Turned end caps and the arbor running through the whole movement.
  const capProfile = smoothProfile([
    [0, 0], [D.cyl.r * 0.98, 0], [D.cyl.r * 1.06, 0.12], [D.cyl.r * 0.94, 0.30],
    [D.cyl.r * 0.5, 0.42], [0.30, 0.48], [0.28, 0.6], [0, 0.62],
  ], 22);
  for (const [px, s] of [[D.cyl.x0, -1], [D.cyl.x1, 1]]) {
    const cap = mesh(latheGeometry(capProfile, 30), M.brass);
    cap.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2;
    cap.position.x = px;
    cylGroup.add(cap);
  }
  const arbor = mesh(new THREE.CylinderGeometry(0.24, 0.24, cylLen + 4.4, 14), M.steel);
  arbor.rotation.z = Math.PI / 2;
  arbor.position.x = cylMid;
  cylGroup.add(arbor);

  // Pins. Rebuilt whenever a cylinder is swapped in.
  const pinGeo = new THREE.CylinderGeometry(0.046, 0.032, 0.17, 5);
  pinGeo.translate(0, 0.085, 0);
  const pins = new THREE.InstancedMesh(pinGeo, M.steel, PIN_CAP);
  pins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pins.castShadow = false;
  pins.receiveShadow = false;
  pins.count = 0;
  cylGroup.add(pins);
  api.pins = pins;

  /* ----------------------------- the comb ---------------------------- */
  const combGroup = new THREE.Group();
  root.add(combGroup);

  const combLen = D.comb.x1 - D.comb.x0;
  const combMidX = (D.comb.x0 + D.comb.x1) / 2;
  const baseGeo = mergeGeometries([
    new THREE.BoxGeometry(combLen + 1.3, 0.78, 0.86),
    new THREE.BoxGeometry(combLen + 1.9, 0.30, 1.45),
  ], [mat(0, 0, 0), mat(0, -0.54, 0.10)]);
  const combBase = mesh(baseGeo, M.steelDull);
  combBase.position.set(combMidX, D.comb.y - 0.06, D.comb.z - 0.46);
  combGroup.add(combBase);

  const combScrews = [], combXf = [];
  for (const px of [-4.6, 0, 4.6]) {
    combScrews.push(screwGeometry(0.22, 0.12));
    combXf.push(mat(combMidX + px, D.comb.y + 0.34, D.comb.z - 0.46));
  }
  combGroup.add(mesh(mergeGeometries(combScrews, combXf), M.steel, false, false));

  // One unit tooth, hinged at its root and reaching toward the cylinder.
  const toothGeo = new THREE.BoxGeometry(1, 1, 1);
  toothGeo.translate(0, 0, 0.5);
  const teeth = new THREE.InstancedMesh(toothGeo, M.steel, MAX_TINES);
  teeth.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  teeth.castShadow = true;
  teeth.receiveShadow = true;
  teeth.count = 0;
  combGroup.add(teeth);

  const weightGeo = new THREE.BoxGeometry(1, 1, 1);
  weightGeo.translate(0, -0.5, 0.5);
  const weights = new THREE.InstancedMesh(weightGeo, M.steelDull, MAX_TINES);
  weights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  weights.count = 0;
  combGroup.add(weights);

  api.teeth = teeth;
  api.weights = weights;

  /* --------------------------- going train --------------------------- */
  const X = D.trainX;
  const OUT = Math.sign(X) || 1;   // which way the train's plates face outward
  const mkGear = (r, t, th, extra = {}) => {
    const g = gearGeometry(r, t, th, extra);
    g.rotateY(Math.PI / 2);
    return g;
  };

  const gearA = mesh(mkGear(D.gearA.r, D.gearA.teeth, D.gearA.th, { spokes: 5, boreR: 0.30, hubR: 0.72 }), M.brass);
  gearA.position.set(X, D.gearA.y, D.gearA.z);
  root.add(gearA);

  const gearB = new THREE.Group();
  gearB.position.set(X, D.gearB.y, D.gearB.z);
  gearB.add(mesh(mkGear(D.gearB.r, D.gearB.teeth, D.gearB.th, { spokes: 4, boreR: 0.16, hubR: 0.48 }), M.brass));
  const pinB = mesh(mkGear(D.gearB.rp, D.gearB.teethP, 0.36, { boreR: 0.10, toothDepth: D.gearB.rp * 0.42 }), M.steel);
  pinB.position.x = -0.34 * OUT;
  gearB.add(pinB);
  root.add(gearB);

  const gearC = new THREE.Group();
  gearC.position.set(X, D.gearC.y, D.gearC.z);
  gearC.add(mesh(mkGear(D.gearC.r, D.gearC.teeth, D.gearC.th, { spokes: 4, boreR: 0.15, hubR: 0.42 }), M.brass));
  const pinC = mesh(mkGear(D.gearC.rp, D.gearC.teethP, 0.34, { boreR: 0.09, toothDepth: D.gearC.rp * 0.42 }), M.steel);
  pinC.position.x = -0.32 * OUT;
  gearC.add(pinC);
  root.add(gearC);

  // The governor: a butterfly fly on the last pinion, spinning fast enough
  // to smear into a disc when the spring is fully wound.
  const gearD = new THREE.Group();
  gearD.position.set(X, D.gearD.y, D.gearD.z);
  gearD.add(mesh(mkGear(D.gearD.rp, D.gearD.teethP, 0.32, { boreR: 0.08, toothDepth: D.gearD.rp * 0.44 }), M.steel));
  const vaneGeo = new THREE.BoxGeometry(0.05, D.fly.span, 0.52);
  for (const s of [0, 1]) {
    const v = mesh(vaneGeo, M.brass, false, false);
    v.position.x = 0.34 * OUT;
    v.rotation.x = s * Math.PI / 2;
    gearD.add(v);
  }
  const flyHub = mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.9, 12), M.steel, false, false);
  flyHub.rotation.z = Math.PI / 2;
  flyHub.position.x = 0.34 * OUT;
  gearD.add(flyHub);
  root.add(gearD);

  api.gears = { A: gearA, B: gearB, C: gearC, D: gearD };

  // Bridge plate carrying the train's upper pivots.
  const bridgeShape = new THREE.Shape();
  bridgeShape.moveTo(D.gearA.z - 0.9, D.gearA.y - 2.6);
  bridgeShape.lineTo(D.gearD.z + 0.9, D.gearD.y - 1.1);
  bridgeShape.lineTo(D.gearD.z + 0.9, D.gearD.y + 0.9);
  bridgeShape.lineTo(D.gearA.z - 0.9, D.gearA.y + 0.6);
  bridgeShape.closePath();
  const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
    depth: 0.24, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1,
  });
  bridgeGeo.rotateY(-Math.PI / 2);
  const bridge = mesh(bridgeGeo, M.brassDark);
  bridge.position.x = X + 0.62 * OUT;
  root.add(bridge);

  const pivots = [], pxf = [];
  for (const g of [D.gearB, D.gearC, D.gearD]) {
    pivots.push(new THREE.CylinderGeometry(0.24, 0.24, 0.30, 10));
    pxf.push(mat(X + 0.62 * OUT, g.y, g.z, 0, 0, Math.PI / 2));
  }
  root.add(mesh(mergeGeometries(pivots, pxf), M.steel, false, false));

  /* -------------------------- spring barrel -------------------------- */
  const spring = new THREE.Group();
  spring.position.set(D.barrel.x, D.barrel.y, D.barrel.z);
  root.add(spring);
  const drumGeo = new THREE.CylinderGeometry(D.barrel.r, D.barrel.r, D.barrel.w, 32);
  drumGeo.rotateZ(Math.PI / 2);
  spring.add(mesh(drumGeo, M.brass));
  const ratchet = mesh(gearGeometry(D.barrel.r * 0.62, 24, 0.22, { boreR: 0.28, toothDepth: 0.18 }), M.steel);
  ratchet.rotation.y = Math.PI / 2;
  ratchet.position.x = -(D.barrel.w / 2 + 0.16);
  spring.add(ratchet);
  const drumCapProfile = smoothProfile([
    [0, 0], [D.barrel.r * 1.02, 0], [D.barrel.r * 1.06, 0.10], [D.barrel.r * 0.8, 0.20],
    [D.barrel.r * 0.35, 0.26], [0.3, 0.3], [0, 0.32],
  ], 18);
  for (const [px, s] of [[-D.barrel.w / 2, -1], [D.barrel.w / 2, 1]]) {
    const cap = mesh(latheGeometry(drumCapProfile, 28), M.brass);
    cap.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2;
    cap.position.x = px;
    spring.add(cap);
  }
  api.spring = spring;

  // Click spring holding the ratchet — nudges as each tooth passes.
  const click = new THREE.Group();
  click.position.set(D.barrel.x - (D.barrel.w / 2 + 0.16), D.barrel.y + D.barrel.r * 0.62 + 0.5, D.barrel.z);
  const clickArm = mesh(new THREE.BoxGeometry(0.16, 0.16, 1.5), M.steel, false, false);
  clickArm.position.z = -0.55;
  click.add(clickArm);
  root.add(click);
  api.click = click;

  /* ---------------------------- the dais ----------------------------- */
  const daisLift = new THREE.Group();
  daisLift.position.set(D.dais.x, D.dais.yDown, D.dais.z);
  root.add(daisLift);

  const daisSpin = new THREE.Group();
  daisLift.add(daisSpin);

  const daisTop = mesh(latheGeometry(smoothProfile([
    [0, 0], [D.dais.r * 0.9, 0], [D.dais.r, 0.10], [D.dais.r * 0.96, 0.26],
    [D.dais.r * 0.72, 0.34], [D.dais.r * 0.5, 0.30], [0, 0.28],
  ], 24), 40), M.brassBump);
  daisSpin.add(daisTop);

  const daisRing = mesh(new THREE.TorusGeometry(D.dais.r * 0.98, 0.09, 8, 44), M.brass, true, false);
  daisRing.rotation.x = Math.PI / 2;
  daisRing.position.y = 0.10;
  daisSpin.add(daisRing);

  // Telescoping post the dancer rides up on.
  const post = mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.2, 16), M.brass);
  post.position.y = -1.1;
  daisLift.add(post);
  const collar = mesh(latheGeometry(smoothProfile([
    [0, 0], [1.0, 0], [1.05, 0.12], [0.85, 0.26], [0.62, 0.30], [0, 0.30],
  ], 16), 24), M.brassBump);
  collar.position.set(D.dais.x, D.floorY - 0.02, D.dais.z);
  root.add(collar);

  api.daisLift = daisLift;
  api.daisSpin = daisSpin;

  /* ------------------------------ setup ------------------------------ */
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();

  api.tineX = [];
  api.tineState = [];

  /** Lay out the comb for the pitch set of a cylinder. */
  api.setTines = (pitches) => {
    const n = Math.min(pitches.length, MAX_TINES);
    api.tineX.length = 0;
    api.tineState.length = 0;
    const usableStart = D.comb.x0, usableEnd = D.comb.x1;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = lerp(usableStart, usableEnd, t);
      const w = lerp(0.60, 0.24, t);
      const th = lerp(0.17, 0.085, t);
      const len = D.comb.tipZ - D.comb.z;
      api.tineX.push(x);
      api.tineState.push({ amp: 0, phase: 0, freq: lerp(46, 122, t), w, th, len });

      _p.set(x, D.comb.y, D.comb.z);
      _q.setFromEuler(_e.set(0, 0, 0));
      _s.set(w, th, len);
      teeth.setMatrixAt(i, _m.compose(_p, _q, _s));

      // Lead tuning weights on the bass half of the comb.
      const weighted = t < 0.45;
      _p.set(x, D.comb.y - th * 0.5, D.comb.z + len * 0.56);
      _s.set(weighted ? w * 1.02 : 0.0001, weighted ? lerp(0.34, 0.09, t / 0.45) : 0.0001, len * 0.42);
      weights.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    teeth.count = n;
    weights.count = n;
    teeth.instanceMatrix.needsUpdate = true;
    weights.instanceMatrix.needsUpdate = true;
  };

  /** Rebuild the pin pattern so it literally encodes the tune. */
  api.setPins = (events, loopBeats, midiToTine) => {
    const n = Math.min(events.length, PIN_CAP);
    const R = D.cyl.r;
    for (let i = 0; i < n; i++) {
      const e = events[i];
      const tine = midiToTine.get(e.midi);
      if (tine == null) { _s.set(0.0001, 0.0001, 0.0001); pins.setMatrixAt(i, _m.compose(_p.set(0, 0, 0), _q.identity(), _s)); continue; }
      const phi = CONTACT_ANGLE - (e.beat / loopBeats) * TAU;
      _p.set(api.tineX[tine], Math.cos(phi) * R, Math.sin(phi) * R);
      _q.setFromEuler(_e.set(phi, 0, 0));
      _s.set(1, 1, 1);
      pins.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    pins.count = n;
    pins.instanceMatrix.needsUpdate = true;
  };

  /** A pin lets a tooth go: set it ringing. */
  api.strike = (tine, vel) => {
    const s = api.tineState[tine];
    if (!s) return;
    s.amp = Math.min(0.14, 0.055 + vel * 0.07);
    s.phase = 0;
  };

  api.updateTines = (dt) => {
    let dirty = false;
    for (let i = 0; i < api.tineState.length; i++) {
      const s = api.tineState[i];
      if (s.amp < 0.0004) { if (s.amp !== 0) { s.amp = 0; dirty = true; } else continue; }
      s.phase += dt * s.freq;
      s.amp *= Math.exp(-dt * 5.5);
      const bend = Math.sin(s.phase) * s.amp;
      _p.set(api.tineX[i], D.comb.y, D.comb.z);
      _q.setFromEuler(_e.set(bend, 0, 0));
      _s.set(s.w, s.th, s.len);
      teeth.setMatrixAt(i, _m.compose(_p, _q, _s));
      _p.set(api.tineX[i], D.comb.y - s.th * 0.5, D.comb.z + s.len * 0.56);
      const wOn = i / Math.max(1, api.tineState.length - 1) < 0.45;
      _s.set(wOn ? s.w * 1.02 : 0.0001, wOn ? lerp(0.34, 0.09, (i / Math.max(1, api.tineState.length - 1)) / 0.45) : 0.0001, s.len * 0.42);
      weights.setMatrixAt(i, _m.compose(_p, _q, _s));
      dirty = true;
    }
    if (dirty) {
      teeth.instanceMatrix.needsUpdate = true;
      weights.instanceMatrix.needsUpdate = true;
    }
  };

  /** Drive the whole train from the cylinder's angle. */
  api.setRotation = (alpha) => {
    cylGroup.rotation.x = alpha;
    gearA.rotation.x = alpha;
    gearB.rotation.x = alpha * RATIO_B;
    gearC.rotation.x = alpha * RATIO_C;
    gearD.rotation.x = alpha * RATIO_D;
    spring.rotation.x = alpha * 0.42;
  };

  return api;
}

export { CONTACT_ANGLE, RATIO_D };
