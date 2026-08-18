import * as THREE from 'three';
import { TAU, lerp, clamp01 } from '../lib/mathx.js';

/* ----------------------------------------------------------------- *
 * Geometry builders. Everything the box is made of is generated from *
 * profiles and shapes here — no meshes are loaded from anywhere.     *
 * ----------------------------------------------------------------- */

/** A box with softened edges, built as an extruded rounded rectangle. */
export function roundedBoxGeometry(w, h, d, r = 0.3, curveSeg = 3) {
  const shape = new THREE.Shape();
  const x = w / 2 - r, y = d / 2 - r;
  shape.moveTo(-x - r, -y);
  shape.lineTo(-x - r, y);
  shape.quadraticCurveTo(-x - r, y + r, -x, y + r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x + r, y + r, x + r, y);
  shape.lineTo(x + r, -y);
  shape.quadraticCurveTo(x + r, -y - r, x, -y - r);
  shape.lineTo(-x, -y - r);
  shape.quadraticCurveTo(-x - r, -y - r, -x - r, -y);

  const bevel = Math.min(r * 0.8, h * 0.22);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: h - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: curveSeg,
    curveSegments: curveSeg,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

/**
 * Sweeps a 2D moulding profile around a rounded-rectangle path — this is what
 * gives the plinth and top rim their ogee/cavetto silhouette.
 * profile: array of [outwardOffset, height] pairs, ordered bottom to top.
 */
export function mouldingGeometry(w, d, cornerR, profile, segPerCorner = 5) {
  // Build the rounded-rect centre path as a list of points + outward normals.
  const path = [];
  const hx = w / 2 - cornerR, hz = d / 2 - cornerR;
  const corners = [
    [hx, hz, 0], [-hx, hz, Math.PI / 2], [-hx, -hz, Math.PI], [hx, -hz, -Math.PI / 2],
  ];
  for (let c = 0; c < 4; c++) {
    const [cx, cz, a0] = corners[c];
    for (let i = 0; i <= segPerCorner; i++) {
      const a = a0 + (i / segPerCorner) * (Math.PI / 2);
      const nx = Math.cos(a), nz = Math.sin(a);
      path.push({ x: cx + nx * cornerR, z: cz + nz * cornerR, nx, nz });
    }
  }

  const P = path.length, Q = profile.length;
  // Arc length along the profile, so the moulding's UVs stay in world units.
  const profLen = [0];
  for (let j = 1; j < profile.length; j++) {
    profLen.push(profLen[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
  }
  const pos = new Float32Array(P * Q * 3);
  const uv = new Float32Array(P * Q * 2);
  const idx = [];
  let totalLen = 0;
  const lens = [0];
  for (let i = 1; i <= P; i++) {
    const a = path[i - 1], b = path[i % P];
    totalLen += Math.hypot(b.x - a.x, b.z - a.z);
    lens.push(totalLen);
  }

  for (let i = 0; i < P; i++) {
    const p = path[i];
    for (let j = 0; j < Q; j++) {
      const [off, hy] = profile[j];
      const k = (i * Q + j) * 3;
      pos[k] = p.x + p.nx * off;
      pos[k + 1] = hy;
      pos[k + 2] = p.z + p.nz * off;
      // UVs in world units, so every part shares one grain scale via repeat.
      uv[(i * Q + j) * 2] = lens[i];
      uv[(i * Q + j) * 2 + 1] = profLen[j];
    }
  }
  for (let i = 0; i < P; i++) {
    const i2 = (i + 1) % P;
    for (let j = 0; j < Q - 1; j++) {
      const a = i * Q + j, b = i2 * Q + j, c = i2 * Q + j + 1, dd = i * Q + j + 1;
      idx.push(a, b, c, a, c, dd);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Spur gear with trapezoidal teeth, a hub and pierced spokes. Built as a Shape
 * with holes and extruded, so it takes a real bevel on the tooth faces.
 */
export function gearGeometry(radius, teeth, thickness, {
  toothDepth = radius * 0.16,
  boreR = radius * 0.13,
  spokes = 0,
  hubR = radius * 0.3,
} = {}) {
  const shape = new THREE.Shape();
  const rRoot = radius - toothDepth;
  const pts = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * TAU;
    const step = TAU / teeth;
    // root -> flank -> tip -> tip -> flank -> root
    const key = [
      [a0 + step * 0.00, rRoot],
      [a0 + step * 0.14, rRoot],
      [a0 + step * 0.26, radius],
      [a0 + step * 0.46, radius],
      [a0 + step * 0.58, rRoot],
      [a0 + step * 0.86, rRoot],
    ];
    for (const [a, r] of key) pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, boreR, 0, TAU, true);
  shape.holes.push(bore);

  if (spokes > 0) {
    const rIn = hubR + radius * 0.06, rOut = rRoot - radius * 0.10;
    for (let s = 0; s < spokes; s++) {
      const a = (s / spokes) * TAU;
      const half = (TAU / spokes) * 0.30;
      const h = new THREE.Path();
      h.absarc(0, 0, rOut, a - half, a + half, true);
      h.absarc(0, 0, rIn, a + half, a - half, false);
      h.closePath();
      shape.holes.push(h);
    }
  }

  const bev = Math.min(thickness * 0.22, radius * 0.02);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - bev * 2,
    bevelEnabled: true,
    bevelThickness: bev,
    bevelSize: bev,
    bevelSegments: 1,
    curveSegments: 8,
  });
  g.translate(0, 0, -thickness / 2 + bev);
  g.computeVertexNormals();
  return g;
}

/**
 * A tube of varying radius swept along a curve. Used for every limb on the
 * ballerina and for the mainspring, so they taper like turned porcelain.
 */
export function taperedTubeGeometry(curve, radiusFn, tubularSegments = 24, radialSegments = 12, closed = false) {
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), V = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]); B.copy(frames.binormals[i]);
    const r = radiusFn(t);
    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * TAU;
      const sn = Math.sin(v), cs = -Math.cos(v);
      V.set(cs * N.x + sn * B.x, cs * N.y + sn * B.y, cs * N.z + sn * B.z);
      nor.push(V.x, V.y, V.z);
      pos.push(P.x + r * V.x, P.y + r * V.y, P.z + r * V.z);
      uv.push(t, j / radialSegments);
    }
  }
  for (let i = 1; i <= tubularSegments; i++) {
    for (let j = 1; j <= radialSegments; j++) {
      const a = (radialSegments + 1) * (i - 1) + (j - 1);
      const b = (radialSegments + 1) * i + (j - 1);
      const c = (radialSegments + 1) * i + j;
      const d = (radialSegments + 1) * (i - 1) + j;
      idx.push(a, b, d, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Lathe a profile given as [radius, y] pairs. */
export function latheGeometry(profile, segments = 32) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y));
  const g = new THREE.LatheGeometry(pts, segments);
  g.computeVertexNormals();
  return g;
}

/** Resamples a profile with smooth interpolation so lathed parts read as turned. */
export function smoothProfile(keys, samples = 40) {
  const curve = new THREE.SplineCurve(keys.map(([r, y]) => new THREE.Vector2(r, y)));
  const out = [];
  for (let i = 0; i <= samples; i++) {
    const p = curve.getPoint(i / samples);
    out.push([p.x, p.y]);
  }
  return out;
}

/** Rectangular picture-frame ring (for the lid), extruded with a bevel. */
export function frameGeometry(w, d, rail, h, cornerR = 0.4) {
  const outer = new THREE.Shape();
  const rr = cornerR;
  const ox = w / 2, oz = d / 2;
  outer.moveTo(-ox + rr, -oz);
  outer.lineTo(ox - rr, -oz);
  outer.quadraticCurveTo(ox, -oz, ox, -oz + rr);
  outer.lineTo(ox, oz - rr);
  outer.quadraticCurveTo(ox, oz, ox - rr, oz);
  outer.lineTo(-ox + rr, oz);
  outer.quadraticCurveTo(-ox, oz, -ox, oz - rr);
  outer.lineTo(-ox, -oz + rr);
  outer.quadraticCurveTo(-ox, -oz, -ox + rr, -oz);

  const ix = ox - rail, iz = oz - rail, ir = Math.max(0.05, rr * 0.5);
  const hole = new THREE.Path();
  hole.moveTo(-ix + ir, -iz);
  hole.quadraticCurveTo(-ix, -iz, -ix, -iz + ir);
  hole.lineTo(-ix, iz - ir);
  hole.quadraticCurveTo(-ix, iz, -ix + ir, iz);
  hole.lineTo(ix - ir, iz);
  hole.quadraticCurveTo(ix, iz, ix, iz - ir);
  hole.lineTo(ix, -iz + ir);
  hole.quadraticCurveTo(ix, -iz, ix - ir, -iz);
  hole.closePath();
  outer.holes.push(hole);

  const bev = Math.min(h * 0.3, rail * 0.3);
  const g = new THREE.ExtrudeGeometry(outer, {
    depth: h - bev * 2,
    bevelEnabled: true,
    bevelThickness: bev,
    bevelSize: bev,
    bevelSegments: 2,
    curveSegments: 4,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** Slotted screw head — tiny, but they sell the "real movement" read. */
export function screwGeometry(r = 0.16, h = 0.09) {
  const head = new THREE.CylinderGeometry(r, r * 0.94, h, 16);
  const slot = new THREE.BoxGeometry(r * 2.1, h * 0.5, r * 0.28);
  slot.translate(0, h * 0.34, 0);
  return mergeGeometries([head, slot]);
}

/** Minimal geometry merge (positions/normals/uv only) to keep draw calls low. */
export function mergeGeometries(geoms, transforms = null) {
  const list = geoms.map((g, i) => {
    const c = g.clone();
    if (transforms && transforms[i]) c.applyMatrix4(transforms[i]);
    return c.index ? c.toNonIndexed() : c;
  });
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    pos.set(p.array.subarray(0, p.count * 3), o * 3);
    if (n) nor.set(n.array.subarray(0, n.count * 3), o * 3);
    if (u) uv.set(u.array.subarray(0, u.count * 2), o * 2);
    o += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeVertexNormals();
  return out;
}

/** Helper: a Matrix4 from position / euler / scale, for merge transforms. */
export function mat(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(s, s, s),
  );
}

/** Rescale a geometry's UVs into 0..1 over their own bounds. */
export function normalizeUV(geometry) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (u < u0) u0 = u; if (u > u1) u1 = u;
    if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  const du = Math.max(1e-6, u1 - u0), dv = Math.max(1e-6, v1 - v0);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - u0) / du, (uv.getY(i) - v0) / dv);
  }
  uv.needsUpdate = true;
  return geometry;
}

/** Flat scalloped disc used for the doily under the box. */
export function doilyGeometry(rOuter, rInner, scallops = 24, seg = 240) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    const r = rOuter - Math.abs(Math.sin(a * scallops * 0.5)) * (rOuter - rInner);
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(shape, 1);
  g.rotateX(-Math.PI / 2);
  // Planar UVs centred on the disc so the lace texture lines up.
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) / rOuter + 1) / 2;
    uv[i * 2 + 1] = (p.getZ(i) / rOuter + 1) / 2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export { clamp01, lerp };
