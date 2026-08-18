import * as THREE from 'three';
import {
  roundedBoxGeometry, mouldingGeometry, frameGeometry, latheGeometry,
  smoothProfile, mergeGeometries, mat, screwGeometry, doilyGeometry, normalizeUV,
} from '../gfx/geo.js';
import { MirrorSurface } from '../gfx/mirror.js';
import { D } from './dims.js';
import { TAU } from '../lib/mathx.js';

/**
 * The cabinet: plinth, carcass, mouldings, feet, brass mounts, the glazed lid
 * with its antique mirror, and the winding key.
 */
export function buildBox(M) {
  const root = new THREE.Group();
  const parts = {};

  const mkMesh = (geo, material, cast = true, receive = true) => {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = cast; m.receiveShadow = receive;
    return m;
  };

  /* ------------------------------- feet ------------------------------- */
  const footProfile = smoothProfile([
    [0.95, 0], [1.15, 0.12], [1.05, 0.34], [0.72, 0.55],
    [0.80, 0.72], [0.66, 0.88], [0.52, 1.0],
  ], 26);
  const footGeo = latheGeometry(footProfile, 20);
  const feet = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const f = mkMesh(footGeo, M.brass);
    f.position.set(sx * (D.plinth.w / 2 - 1.9), 0, sz * (D.plinth.d / 2 - 1.9));
    feet.add(f);
  }
  root.add(feet);

  /* ------------------------ plinth + mouldings ------------------------ */
  // Ogee plinth: a proper swept profile so the silhouette catches the light.
  const plinthProfile = [
    [0.0, D.plinth.y0 - 0.02], [0.42, D.plinth.y0 + 0.10], [0.55, D.plinth.y0 + 0.30],
    [0.30, D.plinth.y0 + 0.62], [0.12, D.plinth.y0 + 0.92], [0.22, D.plinth.y0 + 1.12],
    [0.06, D.plinth.y0 + 1.42], [-0.86, D.plinth.y1], [-0.90, D.plinth.y1 + 0.02],
  ];
  const plinth = mkMesh(
    mouldingGeometry(D.plinth.w - 1.1, D.plinth.d - 1.1, 1.0, plinthProfile, 6),
    M.wood,
  );
  root.add(plinth);

  const plinthCore = mkMesh(
    roundedBoxGeometry(D.plinth.w - 1.6, D.plinth.y1 - D.plinth.y0 + 0.1, D.plinth.d - 1.6, 0.3),
    M.wood,
  );
  plinthCore.position.y = D.plinth.y0 + (D.plinth.y1 - D.plinth.y0) / 2;
  root.add(plinthCore);

  /* ------------------------------ carcass ----------------------------- */
  const bodyH = D.body.y1 - D.body.y0;
  const shellGeo = buildShell(D.W, bodyH, D.DEP, D.wall, D.floorY - D.body.y0, 0.28);
  const shell = mkMesh(shellGeo, M.wood);
  shell.position.y = D.body.y0;
  root.add(shell);
  parts.shell = shell;

  // Cove moulding under the top rim.
  const rimProfile = [
    [-0.62, D.rim.y0 - 0.02], [-0.10, D.rim.y0 + 0.18], [0.10, D.rim.y0 + 0.42],
    [0.22, D.rim.y0 + 0.72], [0.10, D.rim.y0 + 0.96], [0.20, D.rim.y0 + 1.10],
    [0.12, D.rim.y1], [-0.62, D.rim.y1],
  ];
  const rim = mkMesh(mouldingGeometry(D.W, D.DEP, 0.55, rimProfile, 6), M.wood);
  root.add(rim);

  /* ------------------- engraved panels on all four faces -------------- */
  const panelGroup = new THREE.Group();
  const panelH = (D.body.y1 - D.body.y0) * 0.62;
  const panelY = D.body.y0 + bodyH * 0.48;
  const mkPanel = (w, h, material) => {
    const g = roundedBoxGeometry(w, 0.26, h, 0.16, 2);
    g.rotateX(Math.PI / 2);
    normalizeUV(g);
    return mkMesh(g, material);
  };
  for (const sz of [-1, 1]) {
    const p = mkPanel(D.W - 5.6, panelH, M.woodPanelA);
    p.position.set(0, panelY, sz * (D.DEP / 2 + 0.05));
    p.rotation.y = sz > 0 ? 0 : Math.PI;
    panelGroup.add(p);
  }
  for (const sx of [-1, 1]) {
    const p = mkPanel(D.DEP - 4.6, panelH, M.woodPanelB);
    p.position.set(sx * (D.W / 2 + 0.05), panelY, 0);
    p.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    panelGroup.add(p);
  }
  root.add(panelGroup);

  /* ------------------- pierced brass corner mounts -------------------- */
  const cornerGeo = buildCornerMount(bodyH * 0.86);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const c = mkMesh(cornerGeo, M.brassPierced, true, false);
    c.position.set(sx * (D.W / 2 - 0.02), D.body.y0 + bodyH * 0.08, sz * (D.DEP / 2 - 0.02));
    c.rotation.y = (sx > 0 ? (sz > 0 ? 0 : Math.PI / 2) : (sz > 0 ? -Math.PI / 2 : Math.PI));
    c.scale.set(sx > 0 ? 1 : 1, 1, 1);
    root.add(c);
  }

  /* ---------------------------- escutcheon ---------------------------- *
   * A pierced brass plate and keyhole on the front, purely for looks —    *
   * the working key is on the right-hand side where the barrel sits.      */
  const esc = new THREE.Group();
  const escPlate = mkMesh(latheGeometry(smoothProfile([
    [0, 0], [0.94, 0], [1.00, 0.05], [0.90, 0.13], [0.52, 0.17], [0.34, 0.15], [0, 0.14],
  ], 20), 28), M.brassBump, true, false);
  escPlate.rotation.x = Math.PI / 2;
  esc.add(escPlate);
  const holeGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.19, 0.19, 0.5, 14),
    new THREE.BoxGeometry(0.17, 0.5, 0.42),
  ], [mat(0, 0, 0, Math.PI / 2, 0, 0), mat(0, -0.24, 0, Math.PI / 2, 0, 0)]);
  const hole = new THREE.Mesh(holeGeo, M.woodDark);
  hole.position.z = 0.1;
  esc.add(hole);
  esc.position.set(0, D.body.y0 + bodyH * 0.48, -(D.DEP / 2 + 0.22));
  esc.rotation.y = Math.PI;
  root.add(esc);
  parts.escutcheon = esc;

  /* ---------------------------- interior ------------------------------ */
  const interior = new THREE.Group();
  const floorGeo = new THREE.BoxGeometry(D.inX * 2, 0.22, D.inZ * 2);
  const floor = mkMesh(floorGeo, M.velvet, false, true);
  floor.position.y = D.floorY - 0.11;
  interior.add(floor);

  // Velvet on the inside faces of the four walls.
  const wallH = D.body.y1 - D.floorY;
  const liner = [
    [D.inX * 2, wallH, 0.16, 0, D.floorY + wallH / 2, -D.inZ + 0.08, 0],
    [D.inX * 2, wallH, 0.16, 0, D.floorY + wallH / 2, D.inZ - 0.08, 0],
    [D.inZ * 2, wallH, 0.16, -D.inX + 0.08, D.floorY + wallH / 2, 0, Math.PI / 2],
    [D.inZ * 2, wallH, 0.16, D.inX - 0.08, D.floorY + wallH / 2, 0, Math.PI / 2],
  ];
  for (const [w, h, t, px, py, pz, ry] of liner) {
    const m = mkMesh(new THREE.BoxGeometry(w, h, t), M.velvet, false, true);
    m.position.set(px, py, pz); m.rotation.y = ry;
    interior.add(m);
  }
  root.add(interior);
  parts.interior = interior;

  /* ------------------------------- lid -------------------------------- *
   * A glazed vitrine rather than a flat panel: a bottom rail, four panes of
   * glass, and a moulded roof carrying the mirror on its underside. The
   * dancer can stand proud of the case and the lid still shuts over her.    */
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, D.lid.y, D.lid.hingeZ);
  root.add(lidPivot);
  parts.lidPivot = lidPivot;

  const lid = new THREE.Group();
  lid.position.z = -D.lid.d / 2;
  lidPivot.add(lid);

  const L = D.lid;

  // Bottom rail, which beds down onto the case rim.
  const railGeo = frameGeometry(L.w, L.d, 1.55, L.railH, 0.45);
  normalizeUVKeepWorld(railGeo);
  const rail = mkMesh(railGeo, M.wood);
  rail.position.y = L.railH / 2;
  lid.add(rail);

  // Roof: moulded frame with a bevelled glass pane and the mirror beneath.
  const roofY = L.railH + L.glassH;
  const roofGeo = frameGeometry(L.w, L.d, L.topRail, L.topH, 0.5);
  const roof = mkMesh(roofGeo, M.wood);
  roof.position.y = roofY + L.topH / 2;
  lid.add(roof);

  const roofCove = [
    [-0.30, roofY - 0.02], [0.14, roofY + 0.22], [0.24, roofY + 0.52],
    [0.10, roofY + 0.86], [0.18, roofY + 1.06], [0.02, roofY + L.topH],
  ];
  lid.add(mkMesh(mouldingGeometry(L.w, L.d, 0.5, roofCove, 6), M.wood));

  // Four panes of glass between brass corner posts.
  const glassPane = (w, h) => {
    const g = new THREE.PlaneGeometry(w, h);
    return g;
  };
  const inset = 1.05;
  const paneY = L.railH + L.glassH / 2;
  for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(glassPane(L.w - inset * 2, L.glassH), M.glass);
    p.position.set(0, paneY, sz * (L.d / 2 - 0.45));
    p.rotation.y = sz > 0 ? Math.PI : 0;
    p.renderOrder = 6;
    lid.add(p);
  }
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(glassPane(L.d - inset * 2, L.glassH), M.glass);
    p.position.set(sx * (L.w / 2 - 0.45), paneY, 0);
    p.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    p.renderOrder = 6;
    lid.add(p);
  }
  const postGeo = latheGeometry(smoothProfile([
    [0.34, 0], [0.40, 0.12], [0.30, 0.34], [0.26, L.glassH * 0.5],
    [0.30, L.glassH - 0.34], [0.40, L.glassH - 0.12], [0.34, L.glassH],
  ], 20), 12);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = mkMesh(postGeo, M.brass, true, false);
    post.position.set(sx * (L.w / 2 - 0.62), L.railH, sz * (L.d / 2 - 0.62));
    lid.add(post);
  }

  // Glazed roof panel.
  const paneW = L.w - L.topRail * 2 + 0.9;
  const paneD = L.d - L.topRail * 2 + 0.9;
  const glassTop = new THREE.Mesh(new THREE.PlaneGeometry(paneW, paneD), M.glass);
  glassTop.rotation.x = -Math.PI / 2;
  glassTop.position.y = roofY + L.topH * 0.86;
  glassTop.renderOrder = 6;
  lid.add(glassTop);
  parts.glass = glassTop;

  // Back of the silvering, seen through the roof glass from outside.
  const mBack = new THREE.Mesh(new THREE.PlaneGeometry(paneW, paneD), M.mirrorBack);
  mBack.rotation.x = -Math.PI / 2;
  mBack.position.y = L.mirrorY + 0.10;
  mBack.renderOrder = 4;
  lid.add(mBack);

  // The mirror itself, silvered face down over the dancer.
  const mirrorGeo = new THREE.PlaneGeometry(paneW - 0.15, paneD - 0.15);
  const mirror = new MirrorSurface(mirrorGeo, {
    resolution: 768,
    tint: new THREE.Color(0xdcd8cc),
    foxingMap: M.foxing,
    strength: 1.02,
    blur: 0.18,
  });
  mirror.rotation.x = Math.PI / 2;      // local +Z now points down, into the case
  mirror.position.y = L.mirrorY;
  mirror.renderOrder = 3;
  lid.add(mirror);
  parts.mirror = mirror;

  // Brass fillet framing the mirror plate.
  const filletProfile = [
    [0.0, L.mirrorY - 0.10], [0.30, L.mirrorY + 0.02], [0.34, L.mirrorY + 0.16],
    [0.14, L.mirrorY + 0.28],
  ];
  lid.add(mkMesh(mouldingGeometry(paneW + 0.3, paneD + 0.3, 0.4, filletProfile, 5), M.brassBump, true, false));

  // Hinges at the back of the bottom rail.
  const hingeGeo = buildHinge();
  for (const sx of [-1, 1]) {
    const h = mkMesh(hingeGeo, M.brass, true, false);
    h.position.set(sx * L.w * 0.26, L.railH * 0.5, L.d / 2 - 0.1);
    lid.add(h);
  }

  // Front catch.
  const catchGeo = mergeGeometries([
    new THREE.BoxGeometry(1.9, 0.26, 0.85),
    new THREE.CylinderGeometry(0.20, 0.20, 1.9, 12),
  ], [mat(0, 0, 0), mat(0, -0.09, 0.40, 0, 0, Math.PI / 2)]);
  const catchM = mkMesh(catchGeo, M.brassBump, true, false);
  catchM.position.set(0, L.railH * 0.5, -L.d / 2 + 0.32);
  lid.add(catchM);

  // Finial on the roof.
  const finial = mkMesh(latheGeometry(smoothProfile([
    [0, 0], [0.80, 0.02], [0.74, 0.14], [0.32, 0.28], [0.44, 0.44],
    [0.28, 0.62], [0.38, 0.78], [0.15, 1.00], [0.22, 1.14], [0, 1.30],
  ], 30), 24), M.brass, true, false);
  finial.position.y = L.h;
  lid.add(finial);
  parts.lid = lid;

  /* ------------------------------- key -------------------------------- */
  const keyPivot = new THREE.Group();
  keyPivot.position.set(-(D.W / 2 - 0.1), D.key.y, D.key.z);
  keyPivot.rotation.z = 0;
  root.add(keyPivot);

  const keyGroup = new THREE.Group();
  keyGroup.rotation.z = Math.PI / 2;     // lathe axis Y -> shaft along -X
  keyPivot.add(keyGroup);

  const shaft = mkMesh(latheGeometry(smoothProfile([
    [0, 0], [0.62, 0.0], [0.66, 0.16], [0.50, 0.30], [0.30, 0.42],
    [0.34, 1.10], [0.26, 1.24], [0.30, 1.72], [0.24, 1.86], [0.26, 2.05], [0, 2.10],
  ], 30), 20), M.brass, true, false);
  keyGroup.add(shaft);

  // Two heart-shaped wings, the part you actually grab.
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.bezierCurveTo(0.30, 0.20, 0.86, 0.28, 0.86, 0.86);
  wingShape.bezierCurveTo(0.86, 1.32, 0.42, 1.46, 0.16, 1.16);
  wingShape.bezierCurveTo(0.06, 1.04, 0.04, 0.66, 0, 0);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.13, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10,
  });
  wingGeo.center();
  for (const s of [1, -1]) {
    const wing = mkMesh(wingGeo, M.brassBump, true, false);
    wing.scale.set(s * D.key.wing * 0.9, D.key.wing * 0.9, 1);
    wing.position.set(s * 0.62, 1.72, 0);
    wing.rotation.y = Math.PI / 2;
    keyGroup.add(wing);
  }
  const collar = mkMesh(new THREE.TorusGeometry(0.40, 0.11, 8, 20), M.brass, true, false);
  collar.position.y = 1.34;
  collar.rotation.x = Math.PI / 2;
  keyGroup.add(collar);

  // Winding plate on the side of the case.
  const keyPlate = mkMesh(latheGeometry(smoothProfile([
    [0, 0], [1.30, 0], [1.36, 0.06], [1.20, 0.16], [0.62, 0.20], [0.40, 0.18], [0, 0.18],
  ], 20), 26), M.brassBump, true, false);
  keyPlate.rotation.z = Math.PI / 2;
  keyPlate.position.x = 0.04;
  keyPivot.add(keyPlate);

  parts.keyPivot = keyPivot;
  parts.keyGrab = keyGroup;

  /* ------------------------------ doily ------------------------------- */
  const doily = new THREE.Mesh(doilyGeometry(16.4, 13.6, 26), M.doilyMat);
  doily.position.y = 0.015;
  doily.receiveShadow = true;
  doily.rotation.y = 0.22;

  parts.root = root;
  parts.doily = doily;
  return parts;
}

/* ------------------------------ helpers ------------------------------ */

/** ExtrudeGeometry already gives world-unit UVs; this is just a marker no-op
 *  kept so the intent at the call site is explicit. */
function normalizeUVKeepWorld(g) { return g; }

/** Carcass shell: four walls plus a floor, welded into one geometry. */
function buildShell(w, h, d, wall, floorTop, r) {
  const geoms = [], xforms = [];
  const push = (g, m) => { geoms.push(g); xforms.push(m); };

  push(roundedBoxGeometry(w, floorTop, d, r, 2), mat(0, 0, 0));
  const wallH = h - floorTop;
  const cz = d / 2 - wall / 2;
  const cx = w / 2 - wall / 2;
  push(roundedBoxGeometry(w, wallH, wall, r, 2), mat(0, floorTop, cz));
  push(roundedBoxGeometry(w, wallH, wall, r, 2), mat(0, floorTop, -cz));
  push(roundedBoxGeometry(wall, wallH, d - wall * 2, r, 2), mat(cx, floorTop, 0));
  push(roundedBoxGeometry(wall, wallH, d - wall * 2, r, 2), mat(-cx, floorTop, 0));
  return mergeGeometries(geoms, xforms);
}

/** L-shaped pierced brass mount that wraps a vertical corner. */
function buildCornerMount(height) {
  const w = 1.75, t = 0.11;
  const a = new THREE.BoxGeometry(w, height, t);
  const b = new THREE.BoxGeometry(t, height, w);
  const g = mergeGeometries([a, b], [
    mat(-w / 2, height / 2, t / 2),
    mat(-t / 2, height / 2, -w / 2 + t),
  ]);
  // Planar UVs so the pierced pattern reads the same on both wings.
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv[i * 2] = (Math.abs(x) + Math.abs(z)) / (w * 2) * 0.94 + 0.03;
    uv[i * 2 + 1] = y / height;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function buildHinge() {
  const geoms = [], x = [];
  geoms.push(new THREE.CylinderGeometry(0.28, 0.28, 2.0, 14)); x.push(mat(0, 0, 0, 0, 0, Math.PI / 2));
  geoms.push(new THREE.BoxGeometry(1.5, 0.20, 1.1)); x.push(mat(0, -0.05, -0.55));
  for (const s of [-1, 1]) {
    geoms.push(new THREE.CylinderGeometry(0.30, 0.30, 0.42, 12)); x.push(mat(s * 0.75, 0, 0, 0, 0, Math.PI / 2));
  }
  geoms.push(screwGeometry(0.14, 0.07)); x.push(mat(-0.42, 0.05, -0.78));
  geoms.push(screwGeometry(0.14, 0.07)); x.push(mat(0.42, 0.05, -0.78));
  return mergeGeometries(geoms, x);
}

export { TAU };
