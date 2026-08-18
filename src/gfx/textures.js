import * as THREE from 'three';
import { makeNoise } from '../lib/noise.js';
import { clamp01, TAU, rng } from '../lib/mathx.js';

/* ------------------------------------------------------------------ *
 * Every texture in this project is baked here, in code, at load time. *
 * Nothing is fetched. Colour maps get sRGB, data maps stay linear.    *
 * ------------------------------------------------------------------ */

const _canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};

function hexRGB(hex) {
  const c = new THREE.Color(hex);
  return [c.r * 255, c.g * 255, c.b * 255];
}

function mixRGB(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function toTexture(canvas, { srgb = false, repeat = [1, 1], aniso = 8, wrap = THREE.RepeatWrapping } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = wrap;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/* ============================== WOOD ============================== */

/**
 * Bakes a full wood material set (colour / roughness / bump) at an arbitrary
 * aspect ratio, optionally with chiselled filigree engraved into the surface.
 */
export function bakeWood(w, h, F, { seed = 7, engrave = null, grainScale = 1 } = {}) {
  const N = makeNoise(seed);
  const colC = _canvas(w, h), rghC = _canvas(w, h), bmpC = _canvas(w, h);
  const colX = colC.getContext('2d'), rghX = rghC.getContext('2d'), bmpX = bmpC.getContext('2d');
  const col = colX.createImageData(w, h);
  const rgh = rghX.createImageData(w, h);
  const bmp = bmpX.createImageData(w, h);

  const c0 = hexRGB(F.wood[0]), c1 = hexRGB(F.wood[1]), c2 = hexRGB(F.wood[2]);
  const aspect = w / h;
  const sx = 3.2 * grainScale * aspect, sy = 3.2 * grainScale;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const s = u * sx, t = v * sy;

      // Slow drift so the growth rings are never dead straight.
      const drift = N.fbm(s * 0.42, t * 0.42, 4) - 0.5;
      const figure = N.fbm(s * 1.9 + 11, t * 0.75 + 4, 4);
      const ringPos = t * F.ringFreq + drift * F.ringWarp + figure * F.figure;
      let ring = 0.5 + 0.5 * Math.sin(ringPos * TAU);
      ring = Math.pow(ring, F.ringSharp);

      // Open pores: long thin streaks that follow the grain direction.
      const pore = Math.pow(N.ridged(s * 1.6 + 31, t * 46, 3), 5.0);
      // Broad tonal blotches (medullary rays / chatoyance).
      const blotch = N.fbm(s * 0.8 + 71, t * 2.4 + 17, 3);

      // Compress the ring range: real timber is far subtler than raw fBm.
      let rgbv = mixRGB(c0, c1, 0.42 + ring * 0.58);
      rgbv = mixRGB(rgbv, c2, clamp01((figure - 0.42) * 1.9) * F.figureTint);
      const shade = 1 - pore * 0.55 - (blotch - 0.5) * 0.18;

      let R = rgbv[0] * shade, G = rgbv[1] * shade, B = rgbv[2] * shade;

      let rough = F.rough + (1 - ring) * F.roughVar * 0.7 + pore * 0.18 + (blotch - 0.5) * 0.05;
      let bump = 0.46 + ring * 0.10 - pore * 0.42 + (blotch - 0.5) * 0.08;

      const i = (y * w + x) * 4;
      col.data[i] = R; col.data[i + 1] = G; col.data[i + 2] = B; col.data[i + 3] = 255;
      const rq = clamp01(rough) * 255;
      rgh.data[i] = rq; rgh.data[i + 1] = rq; rgh.data[i + 2] = rq; rgh.data[i + 3] = 255;
      const bq = clamp01(bump) * 255;
      bmp.data[i] = bq; bmp.data[i + 1] = bq; bmp.data[i + 2] = bq; bmp.data[i + 3] = 255;
    }
  }
  colX.putImageData(col, 0, 0);
  rghX.putImageData(rgh, 0, 0);
  bmpX.putImageData(bmp, 0, 0);

  // A hand-cut look: the engraving darkens the colour map and cuts the bump map.
  if (engrave) {
    drawFiligree(colX, w, h, { ...engrave, mode: 'engraveColor' });
    drawFiligree(bmpX, w, h, { ...engrave, mode: 'engraveBump' });
    // Freshly cut wood in the grooves catches a touch more light.
    rghX.globalAlpha = 0.5;
    drawFiligree(rghX, w, h, { ...engrave, mode: 'engraveRough' });
    rghX.globalAlpha = 1;
  }

  return {
    map: toTexture(colC, { srgb: true }),
    roughnessMap: toTexture(rghC),
    bumpMap: toTexture(bmpC),
  };
}

/* ============================ FILIGREE ============================ */

/**
 * Symmetric scrollwork. Drawn once into whatever context is handed in, so the
 * same routine engraves wood, embosses brass and pierces the corner mounts.
 */
export function drawFiligree(ctx, w, h, opts = {}) {
  const {
    mode = 'mask',
    inset = Math.min(w, h) * 0.09,
    lineScale = 1,
    seed = 3,
    rosette = true,
    border = true,
  } = opts;
  const R = rng(seed);
  const lw = Math.max(1.1, Math.min(w, h) * 0.014 * lineScale);

  // Per-mode ink: engraving = dark grooves, emboss = bright ridges.
  let stroke, glow = null, shadowOff = 0;
  if (mode === 'engraveColor') { stroke = 'rgba(24,14,7,0.62)'; glow = 'rgba(255,232,190,0.30)'; shadowOff = -lw * 0.5; }
  else if (mode === 'engraveBump') { stroke = 'rgba(0,0,0,0.85)'; glow = 'rgba(255,255,255,0.55)'; shadowOff = -lw * 0.55; }
  else if (mode === 'engraveRough') { stroke = 'rgba(255,255,255,0.5)'; }
  else if (mode === 'emboss') { stroke = 'rgba(255,255,255,0.9)'; glow = 'rgba(0,0,0,0.5)'; shadowOff = lw * 0.5; }
  else stroke = '#ffffff';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const paint = (fn) => {
    if (glow) {
      ctx.save();
      ctx.translate(0, shadowOff);
      ctx.strokeStyle = glow; ctx.fillStyle = glow; ctx.lineWidth = lw;
      fn();
      ctx.restore();
    }
    ctx.strokeStyle = stroke; ctx.fillStyle = stroke; ctx.lineWidth = lw;
    fn();
  };

  const x0 = inset, y0 = inset, x1 = w - inset, y1 = h - inset;
  const cx = w / 2, cy = h / 2;

  if (border) {
    paint(() => {
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.stroke();
      ctx.beginPath();
      ctx.rect(x0 + lw * 2.6, y0 + lw * 2.6, x1 - x0 - lw * 5.2, y1 - y0 - lw * 5.2);
      ctx.stroke();
    });
    // Beading between the two fillets.
    const beadR = lw * 0.6, gap = lw * 5;
    paint(() => {
      ctx.beginPath();
      for (let x = x0 + gap; x < x1 - gap * 0.5; x += gap) {
        ctx.moveTo(x + beadR, y0 + lw * 1.3); ctx.arc(x, y0 + lw * 1.3, beadR, 0, TAU);
        ctx.moveTo(x + beadR, y1 - lw * 1.3); ctx.arc(x, y1 - lw * 1.3, beadR, 0, TAU);
      }
      for (let y = y0 + gap; y < y1 - gap * 0.5; y += gap) {
        ctx.moveTo(x0 + lw * 1.3 + beadR, y); ctx.arc(x0 + lw * 1.3, y, beadR, 0, TAU);
        ctx.moveTo(x1 - lw * 1.3 + beadR, y); ctx.arc(x1 - lw * 1.3, y, beadR, 0, TAU);
      }
      ctx.fill();
    });
  }

  // One corner spray, mirrored into all four corners.
  const S = Math.min(w, h) * 0.30;
  const corners = [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]];
  for (const [ox, oy, mx, my] of corners) {
    ctx.save();
    ctx.translate(ox + mx * lw * 5.5, oy + my * lw * 5.5);
    ctx.scale(mx, my);
    paint(() => {
      ctx.beginPath();
      ctx.moveTo(0, S * 0.86);
      ctx.bezierCurveTo(S * 0.10, S * 0.42, S * 0.42, S * 0.10, S * 0.86, 0);
      ctx.stroke();
      // Inner volute.
      ctx.beginPath();
      ctx.moveTo(S * 0.10, S * 0.50);
      ctx.bezierCurveTo(S * 0.30, S * 0.46, S * 0.46, S * 0.30, S * 0.50, S * 0.10);
      ctx.stroke();
      // Two spiralling tendrils.
      for (const [tx, ty, rot] of [[S * 0.60, S * 0.16, -0.5], [S * 0.16, S * 0.60, 1.1]]) {
        ctx.save();
        ctx.translate(tx, ty); ctx.rotate(rot);
        ctx.beginPath();
        const rr = S * 0.20;
        for (let a = 0; a <= TAU * 1.35; a += 0.14) {
          const r = rr * (1 - a / (TAU * 1.8));
          const px = Math.cos(a) * r, py = Math.sin(a) * r;
          a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
      // Acanthus leaflets along the sweep.
      for (let k = 0; k < 3; k++) {
        const tt = 0.24 + k * 0.24;
        const px = S * 0.86 * Math.pow(1 - tt, 2.1), py = S * 0.86 * Math.pow(tt, 2.1);
        const leaf = S * (0.13 + R() * 0.05);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + leaf * 0.9, py + leaf * 0.25, px + leaf * 0.35, py + leaf * 1.05);
        ctx.quadraticCurveTo(px + leaf * 0.1, py + leaf * 0.4, px, py);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  if (rosette) {
    const petals = 12, rOut = Math.min(w, h) * 0.17, rIn = rOut * 0.34;
    ctx.save();
    ctx.translate(cx, cy);
    paint(() => {
      ctx.beginPath();
      ctx.arc(0, 0, rIn, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * TAU;
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(rIn, 0);
        ctx.quadraticCurveTo(rOut * 0.72, rOut * 0.30, rOut, 0);
        ctx.quadraticCurveTo(rOut * 0.72, -rOut * 0.30, rIn, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, rIn * 0.42, 0, TAU);
      ctx.fill();
      // Lozenge framing the rosette.
      const d = rOut * 1.62;
      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.quadraticCurveTo(d * 0.55, -d * 0.55, d, 0);
      ctx.quadraticCurveTo(d * 0.55, d * 0.55, 0, d);
      ctx.quadraticCurveTo(-d * 0.55, d * 0.55, -d, 0);
      ctx.quadraticCurveTo(-d * 0.55, -d * 0.55, 0, -d);
      ctx.stroke();
    });
    ctx.restore();
  }
  ctx.restore();
}

/** Pierced-brass openwork: white where metal remains, black where it is cut away. */
export function bakePiercedFiligree(size = 512, seed = 5) {
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, size, size);
  drawFiligree(x, size, size, { mode: 'mask', lineScale: 3.4, seed, inset: size * 0.05 });
  return toTexture(c, { wrap: THREE.ClampToEdgeWrapping });
}

/** Grayscale version used as a bump map on solid brass fittings. */
export function bakeFiligreeBump(size = 512, seed = 5) {
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, size, size);
  drawFiligree(x, size, size, { mode: 'emboss', lineScale: 1.6, seed, inset: size * 0.07 });
  return toTexture(c, { wrap: THREE.ClampToEdgeWrapping });
}

/* ============================== BRASS ============================= */

export function bakeBrass(size = 512, tint = '#c8a24a', seed = 12) {
  const N = makeNoise(seed);
  const colC = _canvas(size, size), rghC = _canvas(size, size);
  const colX = colC.getContext('2d'), rghX = rghC.getContext('2d');
  const col = colX.createImageData(size, size), rgh = rghX.createImageData(size, size);

  const base = hexRGB(tint);
  const patina = hexRGB('#5c6a44');   // green-grey tarnish in the recesses
  const dark = hexRGB('#3a2c12');

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const tarn = Math.pow(N.fbm(u * 5.5, v * 5.5, 5), 2.3);
      const grime = Math.pow(N.fbm(u * 13 + 40, v * 13 + 9, 4), 3.0);
      // Lathe / polishing marks run around the part.
      const brush = N.ridged(u * 2.0, v * 130, 2) * 0.5;

      let c = mixRGB(base, patina, tarn * 0.55);
      c = mixRGB(c, dark, grime * 0.7);
      const lift = 1 + (brush - 0.25) * 0.10;

      const i = (y * size + x) * 4;
      col.data[i] = c[0] * lift; col.data[i + 1] = c[1] * lift; col.data[i + 2] = c[2] * lift; col.data[i + 3] = 255;
      const r = clamp01(0.17 + tarn * 0.46 + grime * 0.30 + brush * 0.12) * 255;
      rgh.data[i] = r; rgh.data[i + 1] = r; rgh.data[i + 2] = r; rgh.data[i + 3] = 255;
    }
  }
  colX.putImageData(col, 0, 0);
  rghX.putImageData(rgh, 0, 0);
  return { map: toTexture(colC, { srgb: true }), roughnessMap: toTexture(rghC) };
}

/* ============================= VELVET ============================= */

export function bakeVelvet(size = 512, tint = '#5b1220', seed = 21) {
  const N = makeNoise(seed);
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  const img = x.createImageData(size, size);
  const base = hexRGB(tint);
  for (let y = 0; y < size; y++) {
    for (let px = 0; px < size; px++) {
      const u = px / size, v = y / size;
      const nap = N.fbm(u * 70, v * 70, 3);
      const crush = N.fbm(u * 6, v * 6, 4);
      const k = 0.72 + nap * 0.34 + (crush - 0.5) * 0.30;
      const i = (y * size + px) * 4;
      img.data[i] = base[0] * k; img.data[i + 1] = base[1] * k; img.data[i + 2] = base[2] * k; img.data[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, repeat: [2, 2] });
}

/* ============================== LACE ============================== */

/**
 * A tutu skirt is a RingGeometry, whose UVs are a straight planar projection,
 * so the lace is drawn as a real annulus and lines up exactly.
 */
export function bakeLace(size = 1024, {
  scallops = 26, tone = '#fff8ef', seed = 9,
  rings = 46, spokes = 150, motifs = 18, weight = 1,
} = {}) {
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  const R = rng(seed);
  const cx = size / 2, cy = size / 2, rOut = size * 0.5;
  x.clearRect(0, 0, size, size);
  x.strokeStyle = tone; x.fillStyle = tone;
  x.lineCap = 'round'; x.lineJoin = 'round';

  const ringAt = (r) => r * rOut;

  // Net ground: a fine hexagonal-ish tulle mesh over the whole skirt.
  x.lineWidth = size * 0.0018 * weight;
  x.globalAlpha = 0.5;
  for (let i = 1; i <= rings; i++) {
    const r = ringAt(0.16 + (i / rings) * 0.84);
    const seg = Math.max(24, Math.round(r * 0.36));
    x.beginPath();
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU;
      const wob = 1 + Math.sin(a * 9 + i * 0.7) * 0.004;
      const px = cx + Math.cos(a) * r * wob, py = cy + Math.sin(a) * r * wob;
      j === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
    }
    x.stroke();
  }
  for (let j = 0; j < spokes; j++) {
    const a = (j / spokes) * TAU + 0.01;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * ringAt(0.16), cy + Math.sin(a) * ringAt(0.16));
    x.lineTo(cx + Math.cos(a) * ringAt(1.0), cy + Math.sin(a) * ringAt(1.0));
    x.stroke();
  }

  // Solid bands: the waistband and two lines of insertion lace.
  x.globalAlpha = 1;
  const band = (r, wgt) => {
    x.lineWidth = size * wgt * weight;
    x.beginPath(); x.arc(cx, cy, ringAt(r), 0, TAU); x.stroke();
  };
  band(0.175, 0.016);
  band(0.46, 0.007);
  band(0.62, 0.0045);

  // Scalloped hem with picot dots.
  x.lineWidth = size * 0.006 * weight;
  const rHem = ringAt(0.93), amp = size * 0.030;
  x.beginPath();
  const steps = scallops * 16;
  for (let j = 0; j <= steps; j++) {
    const a = (j / steps) * TAU;
    const r = rHem - Math.abs(Math.sin(a * scallops * 0.5)) * amp;
    const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    j === 0 ? x.moveTo(px, py) : x.lineTo(px, py);
  }
  x.closePath(); x.stroke();
  for (let j = 0; j < scallops; j++) {
    const a = ((j + 0.5) / scallops) * TAU;
    const r = rHem + size * 0.004;
    x.beginPath(); x.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, size * 0.008, 0, TAU); x.fill();
  }

  // Floral motifs worked into the net between the bands.
  const motif = (a, r, s) => {
    x.save();
    x.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    x.rotate(a + Math.PI / 2);
    x.lineWidth = size * 0.0042 * weight;
    for (let p = 0; p < 6; p++) {
      x.save(); x.rotate((p / 6) * TAU);
      x.beginPath();
      x.moveTo(0, 0);
      x.quadraticCurveTo(s * 0.55, s * 0.30, 0, s);
      x.quadraticCurveTo(-s * 0.55, s * 0.30, 0, 0);
      x.stroke();
      x.restore();
    }
    x.beginPath(); x.arc(0, 0, s * 0.17, 0, TAU); x.fill();
    x.restore();
  };
  for (let j = 0; j < motifs; j++) {
    motif((j / motifs) * TAU + 0.05, ringAt(0.54), size * 0.026 * (0.85 + R() * 0.3));
  }
  const motifs2 = Math.round(motifs * 1.45);
  for (let j = 0; j < motifs2; j++) {
    motif((j / motifs2) * TAU + 0.11, ringAt(0.775), size * 0.030 * (0.85 + R() * 0.3));
  }

  // Punch the middle out so the skirt reads as a ring, not a disc.
  x.globalCompositeOperation = 'destination-out';
  x.beginPath(); x.arc(cx, cy, ringAt(0.155), 0, TAU); x.fill();
  x.globalCompositeOperation = 'source-over';

  return toTexture(c, { srgb: true, wrap: THREE.ClampToEdgeWrapping, aniso: 4 });
}

/* ===================== ANTIQUE MIRROR FOXING ====================== */

/** Black = clear silvering, white = blown/spotted. Drives the mirror shader. */
export function bakeFoxing(size = 512, seed = 31) {
  const N = makeNoise(seed);
  const R = rng(seed + 5);
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  const img = x.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let px = 0; px < size; px++) {
      const u = px / size, v = y / size;
      // Silvering fails from the edges inward.
      const edge = Math.min(u, v, 1 - u, 1 - v);
      const rim = Math.pow(clamp01(1 - edge / 0.13), 2.4);
      const cloud = Math.pow(N.fbm(u * 4.5, v * 4.5, 5), 4.2);
      const fine = Math.pow(N.fbm(u * 26, v * 26, 3), 9.0);
      const k = clamp01(rim * 0.62 + cloud * 0.30 + fine * 0.55);
      const i = (y * size + px) * 4;
      const q = k * 255;
      img.data[i] = q; img.data[i + 1] = q; img.data[i + 2] = q; img.data[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  // A scatter of hard little black specks where the silver has flaked off.
  x.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 70; i++) {
    const px = R() * size, py = R() * size, r = 0.6 + Math.pow(R(), 4) * size * 0.007;
    x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
  }
  return toTexture(c, { wrap: THREE.ClampToEdgeWrapping });
}

/* ======================= LIGHTING ENVIRONMENT ===================== */

/**
 * A tiny equirectangular sketch of the room: warm window on one side, cool
 * bounce opposite, dark floor. PMREM turns it into usable IBL for the brass.
 */
export function bakeEnvironment() {
  const w = 512, h = 256;
  const c = _canvas(w, h);
  const x = c.getContext('2d');

  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.00, '#2a2b30');
  g.addColorStop(0.42, '#4a453f');
  g.addColorStop(0.52, '#241d16');
  g.addColorStop(1.00, '#0b0907');
  x.fillStyle = g; x.fillRect(0, 0, w, h);

  // The window: a big soft warm rectangle with panes, sitting left of centre.
  const wx = w * 0.20, wy = h * 0.10, ww = w * 0.20, wh = h * 0.36;
  const wg = x.createRadialGradient(wx + ww / 2, wy + wh / 2, 2, wx + ww / 2, wy + wh / 2, wh * 1.5);
  wg.addColorStop(0, '#fff3dc');
  wg.addColorStop(0.35, '#ffdca6');
  wg.addColorStop(1, 'rgba(255,190,120,0)');
  x.fillStyle = wg;
  x.fillRect(wx - ww, wy - wh * 0.6, ww * 3, wh * 2.4);
  x.fillStyle = '#fffaf0';
  x.fillRect(wx, wy, ww, wh);
  x.strokeStyle = 'rgba(60,40,25,0.55)';
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(wx + ww / 2, wy); x.lineTo(wx + ww / 2, wy + wh);
  x.moveTo(wx, wy + wh * 0.5); x.lineTo(wx + ww, wy + wh * 0.5);
  x.stroke();

  // Cool bounce from the far wall.
  const bg = x.createRadialGradient(w * 0.78, h * 0.32, 2, w * 0.78, h * 0.32, w * 0.28);
  bg.addColorStop(0, 'rgba(150,168,190,0.55)');
  bg.addColorStop(1, 'rgba(150,168,190,0)');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);

  // A warm lamp glow behind the camera keeps the brass alive from the front.
  const lg = x.createRadialGradient(w * 0.02, h * 0.40, 2, w * 0.02, h * 0.40, w * 0.20);
  lg.addColorStop(0, 'rgba(255,196,124,0.5)');
  lg.addColorStop(1, 'rgba(255,196,124,0)');
  x.fillStyle = lg; x.fillRect(0, 0, w, h);
  x.fillStyle = lg; x.fillRect(w - 1, 0, 1, h);

  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/* ========================== SMALL HELPERS ========================= */

/** Soft round sprite for the dust motes. */
export function bakeDustSprite(size = 64) {
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,240,214,1)');
  g.addColorStop(0.35, 'rgba(255,232,196,0.55)');
  g.addColorStop(1, 'rgba(255,225,180,0)');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  return toTexture(c, { srgb: true, wrap: THREE.ClampToEdgeWrapping, aniso: 1 });
}

/** Polished tabletop, with the table's own soft vignette baked in. */
export function bakeTable(size = 1024, seed = 44) {
  const N = makeNoise(seed);
  const c = _canvas(size, size);
  const x = c.getContext('2d');
  const img = x.createImageData(size, size);
  const a = hexRGB('#2b1a10'), b = hexRGB('#54321c');
  for (let y = 0; y < size; y++) {
    for (let px = 0; px < size; px++) {
      const u = px / size, v = y / size;
      const ring = 0.5 + 0.5 * Math.sin((v * 9 + (N.fbm(u * 1.2, v * 1.2, 4) - 0.5) * 3.5) * TAU);
      const pore = Math.pow(N.ridged(u * 2, v * 60, 2), 4);
      let col = mixRGB(a, b, Math.pow(ring, 1.5));
      const d = Math.hypot(u - 0.5, v - 0.5) * 2;
      const vig = clamp01(1.05 - Math.pow(d, 2.1) * 0.85);
      const k = (1 - pore * 0.5) * vig;
      const i = (y * size + px) * 4;
      img.data[i] = col[0] * k; img.data[i + 1] = col[1] * k; img.data[i + 2] = col[2] * k; img.data[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, wrap: THREE.ClampToEdgeWrapping, repeat: [1, 1] });
}

/** Backdrop gradient used as the scene background. */
export function bakeBackdrop() {
  const w = 8, h = 256;
  const c = _canvas(w, h);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.00, '#0d0c10');
  g.addColorStop(0.34, '#1b1712');
  g.addColorStop(0.60, '#2b2018');
  g.addColorStop(0.80, '#1a1310');
  g.addColorStop(1.00, '#0a0807');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const t = toTexture(c, { srgb: true, wrap: THREE.ClampToEdgeWrapping, aniso: 1 });
  return t;
}

export { toTexture };
