import * as THREE from 'three';
import { taperedTubeGeometry, latheGeometry, smoothProfile, mergeGeometries, mat } from '../gfx/geo.js';
import { TAU, lerp, damp, clamp01 } from '../lib/mathx.js';

/* ------------------------------------------------------------------ *
 * The figurine. Legs are sculpted per pose as swept tubes; arms are    *
 * jointed so she can keep a slow port de bras going while she turns.   *
 * ------------------------------------------------------------------ */

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const H = {
  toe: 0.00, ankle: 0.62, knee: 2.05, hip: 3.55,
  waist: 4.12, bust: 4.88, shoulder: 5.16, neck: 5.46,
  head: 6.02, headR: 0.44, crown: 6.72,
  shoulderX: 0.40, hipX: 0.34,
};

/** Leg centre-lines per pose. Front of the box is -Z, so "behind" is +Z. */
const LEG_PATHS = {
  passe: {
    support: [V(0.30, H.hip, 0.02), V(0.31, H.knee + 0.05, 0.10), V(0.30, H.ankle, 0.02), V(0.28, 0.16, -0.10)],
    working: [V(-0.32, H.hip, 0.0), V(-1.30, 2.62, 0.28), V(-0.52, 2.16, 0.52), V(-0.16, 1.96, 0.36)],
    supportSide: 1,
  },
  arabesque: {
    support: [V(0.28, H.hip, 0.02), V(0.30, H.knee + 0.05, 0.12), V(0.29, H.ankle, 0.02), V(0.27, 0.16, -0.10)],
    working: [V(-0.34, H.hip, 0.06), V(-0.62, 3.18, 1.30), V(-0.78, 2.84, 2.72), V(-0.84, 2.66, 3.46)],
    supportSide: 1,
  },
  first: {
    support: [V(0.26, H.hip, 0.0), V(0.30, H.knee, 0.10), V(0.28, H.ankle, 0.0), V(0.26, 0.16, -0.10)],
    working: [V(-0.26, H.hip, 0.0), V(-0.30, H.knee, 0.10), V(-0.28, H.ankle, 0.0), V(-0.26, 0.16, -0.10)],
    supportSide: 0,
  },
  attitude: {
    support: [V(0.30, H.hip, 0.02), V(0.32, H.knee + 0.05, 0.10), V(0.30, H.ankle, 0.02), V(0.28, 0.16, -0.10)],
    working: [V(-0.34, H.hip, 0.05), V(-1.02, 3.10, 1.28), V(-1.16, 3.42, 2.44), V(-0.98, 3.16, 3.02)],
    supportSide: 1,
  },
  crown: {
    support: [V(0.24, H.hip, 0.0), V(0.34, H.knee, 0.14), V(0.28, H.ankle, 0.0), V(0.26, 0.16, -0.10)],
    working: [V(-0.24, H.hip, 0.0), V(-0.34, H.knee, 0.14), V(-0.28, H.ankle, 0.0), V(-0.26, 0.16, -0.10)],
    supportSide: 0,
  },
};

/** Arm joint targets, written for the right arm and mirrored for the left. */
const ARM_POSES = {
  passe: { R: { sh: [0.16, 0, 2.34], el: [0.42, 0, -0.52] }, L: { sh: [0.22, 0, -1.32], el: [0.38, 0, 0.44] }, tilt: 0.10, lean: 0.03 },
  arabesque: { R: { sh: [1.48, 0, 0.38], el: [0.30, 0, -0.18] }, L: { sh: [-0.88, 0, -0.52], el: [0.26, 0, 0.20] }, tilt: -0.16, lean: 0.14 },
  first: { R: { sh: [1.02, 0, 0.46], el: [0.60, 0, -0.40] }, L: { sh: [1.02, 0, -0.46], el: [0.60, 0, 0.40] }, tilt: 0.06, lean: 0.0 },
  attitude: { R: { sh: [0.24, 0, 2.28], el: [0.44, 0, -0.44] }, L: { sh: [0.30, 0, -1.56], el: [0.40, 0, 0.36] }, tilt: 0.12, lean: -0.05 },
  crown: { R: { sh: [0.12, 0, 2.52], el: [0.34, 0, -0.56] }, L: { sh: [0.12, 0, -2.52], el: [0.34, 0, 0.56] }, tilt: 0.04, lean: 0.0 },
};

function limbGeometry(points, r0, r1, mid = 1.0, seg = 22) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
  return taperedTubeGeometry(curve, (t) => {
    const bulge = Math.sin(t * Math.PI) * (mid - 1) * 0.5 + 1;
    return lerp(r0, r1, t) * bulge;
  }, seg, 10);
}

export function buildBallerina(M) {
  const root = new THREE.Group();
  const api = { root, _armPhase: 0, _lagged: [] };

  const mesh = (g, mtl, cast = true) => {
    const m = new THREE.Mesh(g, mtl);
    m.castShadow = cast; m.receiveShadow = true;
    return m;
  };

  /* ------------------------------ legs ------------------------------ */
  const legGroup = new THREE.Group();
  root.add(legGroup);
  api.legGroup = legGroup;

  const legCache = {};
  for (const key of Object.keys(LEG_PATHS)) {
    const P = LEG_PATHS[key];
    legCache[key] = {
      support: limbGeometry(P.support, 0.30, 0.115, 1.10),
      working: limbGeometry(P.working, 0.30, 0.115, 1.10),
    };
  }

  const legA = mesh(legCache.first.support, M.porcelain);
  const legB = mesh(legCache.first.working, M.porcelain);
  legGroup.add(legA, legB);
  api._legMeshes = [legA, legB];
  api._legCache = legCache;

  // Pointe shoes: satin box plus the ribbon crossing the ankle.
  const shoeGeo = mergeGeometries([
    latheGeometry(smoothProfile([
      [0, 0], [0.20, 0.0], [0.22, 0.10], [0.19, 0.30], [0.15, 0.52], [0.13, 0.66], [0, 0.70],
    ], 18), 16),
    new THREE.TorusGeometry(0.17, 0.035, 6, 16),
  ], [mat(0, 0, 0), mat(0, 0.60, 0, Math.PI / 2, 0, 0)]);
  const shoeA = mesh(shoeGeo, M.satin);
  const shoeB = mesh(shoeGeo, M.satin);
  legGroup.add(shoeA, shoeB);
  api._shoes = [shoeA, shoeB];

  /* ------------------------------ torso ----------------------------- */
  const hips = new THREE.Group();
  root.add(hips);
  api.hips = hips;

  const torsoGeo = latheGeometry(smoothProfile([
    [0.02, H.hip - 0.55], [0.52, H.hip - 0.42], [0.62, H.hip - 0.10], [0.60, H.hip + 0.18],
    [0.47, H.waist], [0.53, H.waist + 0.34], [0.62, H.bust - 0.10], [0.58, H.bust + 0.16],
    [0.44, H.shoulder], [0.27, H.neck], [0.19, H.neck + 0.20],
  ], 44), 30);
  hips.add(mesh(torsoGeo, M.porcelain));

  // Satin bodice: boned, close to the body, finishing in a low sweetheart.
  // Every radius here must clear the porcelain torso beneath it, or the
  // bodice simply disappears inside her.
  const bodiceGeo = latheGeometry(smoothProfile([
    [0.655, H.hip + 0.02], [0.645, H.hip + 0.20], [0.525, H.waist], [0.580, H.waist + 0.32],
    [0.665, H.bust - 0.10], [0.630, H.bust + 0.14], [0.470, H.shoulder - 0.06],
  ], 34), 28);
  hips.add(mesh(bodiceGeo, M.satin));

  // Shoulder straps.
  for (const s of [1, -1]) {
    const strap = mesh(new THREE.TorusGeometry(0.32, 0.035, 5, 14, Math.PI * 0.9), M.satin);
    strap.position.set(s * 0.25, H.bust + 0.14, 0);
    strap.rotation.set(0.22, 0, s * 0.34);
    hips.add(strap);
  }

  const sash = mesh(new THREE.TorusGeometry(0.545, 0.058, 8, 30), M.ribbon);
  sash.position.y = H.waist;
  sash.rotation.x = Math.PI / 2;
  sash.scale.set(1, 1, 0.92);
  hips.add(sash);

  /* --------------------------- tutu layers -------------------------- */
  const tutu = new THREE.Group();
  tutu.position.y = H.hip + 0.30;
  hips.add(tutu);
  api.tutu = tutu;
  api.tutuLayers = [];

  const mkSkirt = (inner, outer, droop, seg = 96) => {
    const g = new THREE.RingGeometry(inner, outer, seg, 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const r = Math.hypot(x, y);
      const t = clamp01((r - inner) / (outer - inner));
      p.setZ(i, -droop * t * t);
    }
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  };

  for (let i = 0; i < 5; i++) {
    const layer = new THREE.Group();
    const t = i / 4;
    const outer = lerp(1.86, 1.16, t);
    const g = mkSkirt(0.54, outer, lerp(0.34, 0.62, t), 96);
    const m = new THREE.Mesh(g, M.laceMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.position.y = -t * 0.30;
    layer.add(m);
    layer.rotation.y = i * 0.37;
    layer.userData.lag = 0.10 + i * 0.055;
    layer.userData.base = i * 0.37;
    tutu.add(layer);
    api.tutuLayers.push(layer);
  }

  // Stiff top plate of the pancake tutu, in satin rather than net.
  const plate = mesh(mkSkirt(0.52, 0.86, 0.05, 48), M.satin);
  plate.position.y = 0.06;
  tutu.add(plate);

  /* ------------------------------ chest ----------------------------- */
  const chest = new THREE.Group();
  chest.position.y = H.bust;
  hips.add(chest);
  api.chest = chest;

  const neckHead = new THREE.Group();
  neckHead.position.y = H.neck - H.bust;
  chest.add(neckHead);
  api.head = neckHead;

  const headY = H.head - H.neck;
  const headGeo = new THREE.SphereGeometry(H.headR, 28, 22);
  headGeo.scale(0.86, 1.08, 0.92);
  const headM = mesh(headGeo, M.porcelain);
  headM.position.y = headY;
  neckHead.add(headM);

  // Hair, swept back off the face: a shallow crown cap plus a fuller nape,
  // rather than one sphere that swallows the whole head.
  const crown = new THREE.SphereGeometry(H.headR * 1.05, 26, 18, 0, TAU, 0, Math.PI * 0.44);
  crown.scale(0.90, 1.06, 0.98);
  const nape = new THREE.SphereGeometry(H.headR * 0.98, 22, 16, 0, TAU, Math.PI * 0.14, Math.PI * 0.52);
  nape.scale(0.86, 1.0, 0.92);
  nape.translate(0, -0.02, 0.13);
  const hairM = mesh(mergeGeometries([crown, nape]), M.hair);
  hairM.position.set(0, headY + 0.055, 0.015);
  hairM.rotation.x = -0.10;
  neckHead.add(hairM);

  const bun = mesh(new THREE.SphereGeometry(0.185, 16, 12), M.hair);
  bun.position.set(0, headY + 0.16, 0.40);
  bun.scale.set(1, 0.84, 0.92);
  neckHead.add(bun);

  const bunRibbon = mesh(new THREE.TorusGeometry(0.205, 0.038, 6, 18), M.ribbon);
  bunRibbon.position.copy(bun.position);
  bunRibbon.rotation.x = 0.5;
  neckHead.add(bunRibbon);

  // A painted face — two lash strokes and a rosebud mouth. Nothing more:
  // porcelain figurines never say more than that.
  const eyeGeo = new THREE.SphereGeometry(0.052, 10, 8);
  eyeGeo.scale(1.5, 0.55, 0.4);
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, M.hair);
    eye.position.set(s * 0.145, headY + 0.025, -0.345);
    eye.rotation.set(0.1, s * 0.20, s * -0.12);
    eye.castShadow = false;
    neckHead.add(eye);
  }
  const mouthGeo = new THREE.SphereGeometry(0.048, 10, 8);
  mouthGeo.scale(1.25, 0.85, 0.5);
  const mouth = new THREE.Mesh(mouthGeo, M.ribbon);
  mouth.position.set(0, headY - 0.155, -0.352);
  mouth.castShadow = false;
  neckHead.add(mouth);

  const tiara = mesh(new THREE.TorusGeometry(H.headR * 0.80, 0.028, 6, 22, Math.PI * 1.05), M.brass);
  tiara.position.set(0, headY + 0.20, 0.03);
  tiara.rotation.set(-0.42, 0, Math.PI * 0.975);
  neckHead.add(tiara);

  /* ------------------------------ arms ------------------------------ */
  const upperGeo = limbGeometry([V(0, 0, 0), V(0.02, -0.36, 0.05), V(0.03, -0.76, 0.05), V(0.02, -1.06, 0.01)], 0.135, 0.092, 1.12, 16);
  const foreGeo = limbGeometry([V(0, 0, 0), V(0.01, -0.32, 0.04), V(0.01, -0.68, 0.03), V(0, -0.94, 0)], 0.088, 0.055, 1.08, 16);
  const handGeo = new THREE.SphereGeometry(0.088, 12, 10);
  handGeo.scale(0.78, 1.65, 0.42);
  handGeo.translate(0, -0.12, 0);

  api.arms = {};
  for (const side of ['R', 'L']) {
    const s = side === 'R' ? 1 : -1;
    const shoulder = new THREE.Group();
    shoulder.position.set(s * H.shoulderX, H.shoulder - H.bust, 0);
    chest.add(shoulder);

    const cap = mesh(new THREE.SphereGeometry(0.19, 14, 10), M.porcelain);
    cap.scale.set(1, 0.9, 1);
    shoulder.add(cap);

    const upper = mesh(upperGeo, M.porcelain);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -1.06;
    shoulder.add(elbow);
    elbow.add(mesh(foreGeo, M.porcelain));

    const hand = mesh(handGeo, M.porcelain);
    hand.position.y = -0.94;
    hand.rotation.z = s * 0.25;
    elbow.add(hand);

    api.arms[side] = { shoulder, elbow };
  }

  /* --------------------------- pose state --------------------------- */
  api.pose = 'first';
  api._cur = {
    shR: new THREE.Vector3(), elR: new THREE.Vector3(),
    shL: new THREE.Vector3(), elL: new THREE.Vector3(),
    tilt: 0, lean: 0,
  };
  api._tgt = {
    shR: new THREE.Vector3(), elR: new THREE.Vector3(),
    shL: new THREE.Vector3(), elL: new THREE.Vector3(),
    tilt: 0, lean: 0,
  };

  const applyTarget = (poseId) => {
    const P = ARM_POSES[poseId] || ARM_POSES.first;
    api._tgt.shR.fromArray(P.R.sh);
    api._tgt.elR.fromArray(P.R.el);
    api._tgt.shL.fromArray(P.L.sh);
    api._tgt.elL.fromArray(P.L.el);
    api._tgt.tilt = P.tilt;
    api._tgt.lean = P.lean;
  };

  api.setPose = (poseId, instant = false) => {
    if (!LEG_PATHS[poseId]) poseId = 'first';
    api.pose = poseId;
    const g = legCache[poseId];
    legA.geometry = g.support;
    legB.geometry = g.working;

    const P = LEG_PATHS[poseId];
    const place = (shoe, pts) => {
      const toe = pts[pts.length - 1], ankle = pts[pts.length - 2];
      shoe.position.copy(toe);
      const dir = new THREE.Vector3().subVectors(toe, ankle).normalize();
      shoe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.multiplyScalar(-1));
    };
    place(shoeA, P.support);
    place(shoeB, P.working);

    applyTarget(poseId);
    if (instant) {
      api._cur.shR.copy(api._tgt.shR); api._cur.elR.copy(api._tgt.elR);
      api._cur.shL.copy(api._tgt.shL); api._cur.elL.copy(api._tgt.elL);
      api._cur.tilt = api._tgt.tilt; api._cur.lean = api._tgt.lean;
    }
  };

  /**
   * energy 0..1 drives how much life is in the port de bras; beatPhase keeps
   * the breathing tied to the music rather than to wall-clock time.
   */
  api.update = (dt, { energy = 0, beatPhase = 0, spin = 0, playing = false } = {}) => {
    const c = api._cur, t = api._tgt;
    const k = 3.2;
    c.shR.lerp(t.shR, 1 - Math.exp(-k * dt));
    c.elR.lerp(t.elR, 1 - Math.exp(-k * dt));
    c.shL.lerp(t.shL, 1 - Math.exp(-k * dt));
    c.elL.lerp(t.elL, 1 - Math.exp(-k * dt));
    c.tilt = damp(c.tilt, t.tilt, k, dt);
    c.lean = damp(c.lean, t.lean, k, dt);

    api._armPhase += dt * (0.55 + energy * 0.35);
    const br = Math.sin(api._armPhase * TAU * 0.32);
    const br2 = Math.sin(api._armPhase * TAU * 0.32 + 1.1);
    const amp = 0.055 + energy * 0.075;

    const R = api.arms.R, L = api.arms.L;
    R.shoulder.rotation.set(c.shR.x + br * amp * 0.6, c.shR.y, c.shR.z + br * amp);
    R.elbow.rotation.set(c.elR.x + br2 * amp * 0.8, c.elR.y, c.elR.z);
    L.shoulder.rotation.set(c.shL.x + br2 * amp * 0.6, c.shL.y, c.shL.z - br * amp);
    L.elbow.rotation.set(c.elL.x + br * amp * 0.8, c.elL.y, c.elL.z);

    // Head follows the turn a beat late, the way a dancer spots.
    const spotting = Math.sin(spin * 1.0) * 0.10 * energy;
    api.head.rotation.set(c.tilt + br * 0.035, spotting, br2 * 0.05 * (0.4 + energy));
    api.chest.rotation.set(c.lean * 0.5 + br * 0.02, 0, br2 * 0.022);
    api.hips.rotation.z = br * 0.012;
    api.hips.position.y = Math.sin(api._armPhase * TAU * 0.64) * 0.022 * (0.3 + energy);

    // Net skirt trails the turn, then settles when she stops.
    for (const layer of api.tutuLayers) {
      const target = layer.userData.base - spin * layer.userData.lag * (playing ? 1 : 0.25);
      layer.rotation.y = damp(layer.rotation.y, target, 3.5 + layer.userData.lag * 8, dt);
    }
  };

  api.setPose('first', true);
  return api;
}

export { LEG_PATHS, ARM_POSES };
