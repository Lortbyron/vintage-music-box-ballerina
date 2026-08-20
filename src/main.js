import * as THREE from 'three';

import { bakeEnvironment, bakeBackdrop } from './gfx/textures.js';
import { PostFX } from './gfx/post.js';
import { buildDust } from './gfx/dust.js';
import { MaterialLibrary } from './world/materials.js';
import { FINISHES, DANCERS } from './world/finishes.js';
import { buildBox } from './world/box.js';
import { buildMechanism } from './world/mechanism.js';
import { buildBallerina } from './world/ballerina.js';
import { D } from './world/dims.js';
import { Controls } from './app/controls.js';
import { MusicBoxAudio } from './audio/synth.js';
import { TUNES } from './audio/tunes.js';
import { clamp, clamp01, lerp, damp, smoothstep, TAU } from './lib/mathx.js';

/* ================================ state =============================== */

const WIND_TURNS = 3.5;                    // full turns of the key to full wind
const WIND_SPAN = WIND_TURNS * TAU;
const FULL_SECONDS = 84;                   // play time from a full wind
const UNWIND_RATE = WIND_SPAN / FULL_SECONDS;

const S = {
  wind: 0,
  keyAngle: 0,
  playing: false,
  winding: false,
  lidTarget: 1, lidAngle: D.lidOpenAngle, lidVel: 0,
  tuneIndex: 0, tune: null, pitchToTine: new Map(),
  visBeat: 0, schedTo: 0, evIdx: 0,
  spin: 0, energy: 0,
  muted: false,
  ready: false,
  ratchetMark: 0,
  everWound: false,
  nudge: 0,
};

const visualQueue = [];

/* Spring behaviour: near-constant while there is torque, then a long taper. */
const baseSpeed = (w) => clamp(0.34 + 1.10 * w, 0.34, 1);
const speedMul = (w) => baseSpeed(w) * smoothstep(0.0, 0.024, w);
const volMul = (w) => lerp(0.34, 1.0, smoothstep(0.0, 0.42, w));

/* ================================ boot ================================ */

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  stencil: false,
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;      // handled in the composite
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.6, 400);

const audio = new MusicBoxAudio();
const post = new PostFX(renderer);
post.exposure = 1.95;
post.bloomStrength = 0.40;
post.bloomThreshold = 1.70;

let mats, box, mech, dancer, dust, controls, ui;
let keyLight, practical, mechLight;
const pickList = [];

const bootEl = document.getElementById('boot');
const bootMsg = document.getElementById('bootMsg');
/**
 * Yield long enough for the boot message to paint — but never wait on rAF
 * alone: a backgrounded tab throttles it to 1 Hz and the build would appear
 * to hang. Whichever fires first wins.
 */
const nextFrame = () => new Promise((resolve) => {
  let done = false;
  const fin = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => requestAnimationFrame(fin));
  setTimeout(fin, 120);
});

async function boot() {
  const marks = [];
  let mark = performance.now();
  const say = async (t) => {
    const now = performance.now();
    if (marks.length || bootMsg.textContent) marks.push(`${bootMsg.textContent}: ${Math.round(now - mark)}ms`);
    mark = now;
    bootMsg.textContent = t;
    await nextFrame();
  };

  resize();
  await say('lighting the window…');
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envSrc = bakeEnvironment();
  const envRT = pmrem.fromEquirectangular(envSrc);
  const envMap = envRT.texture;
  envSrc.dispose();
  pmrem.dispose();
  scene.environment = envMap;

  scene.background = bakeBackdrop();
  scene.fog = new THREE.Fog(0x0f0b09, 44, 140);

  await say('turning the wood…');
  mats = new MaterialLibrary(envMap);
  mats.setFinish(TUNES[0].finish);

  await say('fitting the movement…');
  box = buildBox(mats);
  scene.add(box.root);
  scene.add(box.doily);

  mech = buildMechanism(mats);
  box.root.add(mech.root);

  await say('threading the lace…');
  dancer = buildBallerina(mats);
  dancer.root.position.y = 0.30;
  dancer.root.scale.setScalar(1.12);
  mech.daisSpin.add(dancer.root);

  const table = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), mats.table);
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.02;
  table.receiveShadow = true;
  scene.add(table);

  dust = buildDust(mats.dustSprite, 320, { x: 54, y: 34, z: 46 });
  dust.position.y = -1;
  scene.add(dust);

  buildLights();

  // Pick targets.
  tagPick(box.keyPivot, 'key');
  tagPick(box.lid, 'lid');
  tagPick(dancer.root, 'dancer');
  tagPick(box.shell, 'case');

  controls = new Controls(camera, canvas, {
    pick, onWind, onWindStart, onWindEnd, onTap, onHover,
  });
  controls.autoSpin = 0.015;

  ui = buildUI();
  selectTune(0, true);

  await say('ready');
  if (location.search.includes('debug')) console.log('[music-box] boot', marks.join('  |  '));
  S.ready = true;
  bootEl.classList.add('gone');
  setTimeout(() => bootEl.remove(), 900);
  showHint('Drag the brass key on the right to wind it up.', 7000);

  window.__bx = {
    get frames() { return frameCount; },
    S, Q, renderer, scene, camera, post, box, mech, dancer, controls, audio,
    step: (n = 1, dt = 1 / 60) => {
      stepDt = dt;
      for (let i = 0; i < n; i++) frame();
      stepDt = null;
    },
  };
  revealAt = performance.now();
  clock.start();
  renderer.setAnimationLoop(() => frame());
}

function buildLights() {
  scene.add(new THREE.HemisphereLight(0x8098b4, 0x2a1a0e, 0.72));

  keyLight = new THREE.DirectionalLight(0xffd7a4, 3.6);
  keyLight.position.set(-34, 40, -16);
  keyLight.target.position.set(0, 7, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  const sc = keyLight.shadow.camera;
  sc.left = -30; sc.right = 30; sc.top = 34; sc.bottom = -18; sc.near = 10; sc.far = 130;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.22;
  keyLight.shadow.radius = 3.2;
  scene.add(keyLight, keyLight.target);

  const fill = new THREE.DirectionalLight(0x9db4d6, 0.60);
  fill.position.set(32, 18, -30);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffe8c8, 0.85);
  rim.position.set(16, 22, 44);
  scene.add(rim);

  // Practicals: one warming the interior, one raking the movement.
  practical = new THREE.PointLight(0xffc98a, 62, 46, 2);
  practical.position.set(2.5, 17.5, -6.5);
  scene.add(practical);

  mechLight = new THREE.PointLight(0xffd7a0, 16, 24, 2);
  mechLight.position.set(-2.0, 9.4, 3.2);
  scene.add(mechLight);
}

function tagPick(obj, kind) {
  obj.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh) {
      o.userData.pick = kind;
      pickList.push(o);
    }
  });
}

/* ============================== tune swap ============================= */

const _tmpColor = new THREE.Color();

function selectTune(i, instant = false) {
  const t = TUNES[i];
  S.tuneIndex = i;
  S.tune = t;

  mats.setFinish(t.finish);
  const dp = DANCERS[t.dancer];
  mats.setDancer(dp);
  dancer.setPose(dp.pose, instant);

  mech.setTines(t.pitches);
  const map = new Map();
  t.pitches.forEach((p, idx) => map.set(p, idx));
  S.pitchToTine = map;
  mech.setPins(t.events, t.loop, map);

  S.visBeat = 0;
  S.evIdx = 0;
  S.schedTo = 0;
  visualQueue.length = 0;

  const F = FINISHES[t.finish];
  _tmpColor.set(F.ambient);
  practical.color.copy(_tmpColor);
  mechLight.color.copy(_tmpColor);
  keyLight.color.set(F.id === 'ebony' ? 0xffdcb4 : 0xffd7a4);

  if (audio.ready) audio.prepare(t.pitches);
  ui?.setTune(i);
}

/* Whole turns per revolution of the dancer, always a whole number of bars. */
function sixteenthsPerRev(t) {
  return t.barLength * Math.max(2, Math.round(24 / t.barLength));
}

/* ============================== playback ============================== */

function startPlaying() {
  if (S.wind <= 0.01) return;
  S.playing = true;
  S.everWound = true;
  if (audio.ready) {
    S.schedTo = S.visBeat;
    audio.prepare(S.tune.pitches);
  }
}

function stopPlaying(natural) {
  if (!S.playing) return;
  S.playing = false;
  visualQueue.length = 0;
  if (natural) {
    audio.windDown();
    showHint('The mainspring has let down. Wind it again.', 8000);
  }
}

const LOOKAHEAD = 0.14;   // seconds of notes handed to WebAudio in advance

/**
 * `visBeat` is the single source of truth for musical position: it is
 * integrated from real time at the spring's current speed, and the scheduler
 * simply hands WebAudio whatever falls inside the next LOOKAHEAD seconds.
 * Nothing feeds back the other way, so the tempo can only ever follow the
 * spring — an earlier design let the scheduler nudge the clock and the two
 * chased each other into running *faster* as the box wound down.
 */
function schedule(now) {
  if (!audio.ready || !S.playing) return;
  const t = S.tune;
  const N = t.events.length;
  const spb = (60 / (t.bpm * 4)) / Math.max(0.04, speedMul(S.wind));
  const target = S.visBeat + LOOKAHEAD / spb;
  if (target <= S.schedTo) return;

  const vm = volMul(S.wind);
  let guard = 0;
  while (guard++ < 128) {
    const ev = t.events[S.evIdx % N];
    const evBeat = Math.floor(S.evIdx / N) * t.loop + ev.beat;
    if (evBeat > target) break;
    const at = now + Math.max(0, evBeat - S.visBeat) * spb;
    const tine = S.pitchToTine.get(ev.midi);
    const pan = tine == null ? 0 : (tine / Math.max(1, t.pitches.length - 1) - 0.5) * 0.62;
    audio.note(ev.midi, ev.vel * vm, at, pan);
    visualQueue.push({ t: at, tine, vel: ev.vel * vm });
    S.evIdx++;
  }
  S.schedTo = target;
}

function drainVisual(now) {
  while (visualQueue.length && visualQueue[0].t <= now + 0.004) {
    const e = visualQueue.shift();
    if (e.tine != null) mech.strike(e.tine, e.vel);
  }
}

/** Silent fallback: keep the comb moving even before audio is unlocked. */
function walkSilently() {
  const t = S.tune, N = t.events.length;
  let guard = 0;
  while (guard++ < 96) {
    const ev = t.events[S.evIdx % N];
    const evBeat = Math.floor(S.evIdx / N) * t.loop + ev.beat;
    if (evBeat > S.visBeat) break;
    const tine = S.pitchToTine.get(ev.midi);
    if (tine != null) mech.strike(tine, ev.vel);
    S.evIdx++;
  }
}

/* ============================ interaction ============================= */

const raycaster = new THREE.Raycaster();

function pick(ndc) {
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickList, false);
  for (const h of hits) {
    if (!h.object.visible) continue;
    const kind = h.object.userData.pick;
    if (!kind) continue;
    if (kind === 'key') {
      const origin = new THREE.Vector3();
      box.keyPivot.getWorldPosition(origin);
      const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(box.keyPivot.getWorldQuaternion(new THREE.Quaternion()));
      return { kind, origin, axis, point: h.point };
    }
    return { kind, point: h.point };
  }
  return null;
}

function onWindStart() {
  S.winding = true;
  audio.resume().then((ok) => { if (ok) audio.prepare(S.tune.pitches); });
}

function onWind(turn) {
  if (!Number.isFinite(turn) || turn === 0) return;
  // Forgiving on a touchscreen: either direction takes up the spring, and the
  // key follows the finger exactly.
  S.keyAngle += turn;
  const gain = Math.abs(turn) / WIND_SPAN;
  const before = S.wind;
  S.wind = clamp01(S.wind + gain);
  if (S.wind >= 0.999 && before < 0.999) showHint('Fully wound.', 2200);

  const step = TAU / 18;
  const mark = Math.floor(S.keyAngle / step);
  if (mark !== S.ratchetMark) {
    S.ratchetMark = mark;
    audio.ratchet(0.55 + S.wind * 0.65);
  }
  hideHint();
}

function onWindEnd() {
  S.winding = false;
  if (S.wind > 0.015) startPlaying();
}

function onTap(kind) {
  audio.resume().then((ok) => { if (ok) audio.prepare(S.tune.pitches); });
  if (kind === 'lid') toggleLid();
  else if (kind === 'dancer') {
    dancer._armPhase += 0.9;
    showHint(DANCERS[S.tune.dancer].label + ' — ' + S.tune.title, 2600);
  } else if (kind === 'key') {
    showHint('Hold the key and drag it round in a circle.', 4200);
  } else if (kind === 'case' && !S.playing) {
    showHint('The key is on the right-hand side of the case.', 4200);
  }
}

function onHover() { /* cursor handled inside Controls */ }

function toggleLid() {
  S.lidTarget = S.lidTarget > 0.5 ? 0 : 1;
  audio.hinge(S.lidTarget > 0.5);
}

/* ================================ UI ================================== */

/** Element with text, built without ever parsing markup. */
function el(tag, text) {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}

function buildUI() {
  const rail = document.getElementById('rail');
  const np = document.getElementById('np');
  const fill = document.getElementById('fill');
  const pct = document.getElementById('pct');
  const soundBtn = document.getElementById('sound');
  const helpBtn = document.getElementById('help');
  const sheet = document.getElementById('sheet');
  const closeSheet = document.getElementById('closeSheet');

  const buttons = TUNES.map((t, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === 0));
    b.append(t.title, el('small', FINISHES[t.finish].label));
    b.addEventListener('click', () => {
      if (i === S.tuneIndex) return;
      selectTune(i);
      audio.resume().then((ok) => { if (ok) audio.prepare(TUNES[i].pitches); });
      if (S.playing) { S.schedTo = 0; }
      showHint(`${TUNES[i].title} — ${TUNES[i].composer}`, 3200);
    });
    rail.appendChild(b);
    return b;
  });

  soundBtn.addEventListener('click', () => {
    S.muted = !S.muted;
    audio.setMuted(S.muted);
    soundBtn.textContent = S.muted ? '⨯' : '♪';
    soundBtn.title = S.muted ? 'Unmute' : 'Mute';
    if (!S.muted) audio.resume();
  });

  const openSheet = () => sheet.classList.add('on');
  helpBtn.addEventListener('click', openSheet);
  closeSheet.addEventListener('click', () => sheet.classList.remove('on'));
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.classList.remove('on'); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') sheet.classList.remove('on');
    if (e.key === ' ' && !e.repeat) { e.preventDefault(); toggleLid(); }
  });

  return {
    setTune(i) {
      buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      const t = TUNES[i];
      np.replaceChildren(el('b', t.title), '\u00a0 ', el('span', `${t.composer}, ${t.year}`));
    },
    setReserve(w) {
      fill.style.transform = `scaleX(${w.toFixed(3)})`;
      pct.textContent = Math.round(w * 100) + '%';
    },
  };
}

const hintEl = document.getElementById('hint');
let hintTimer = 0;
function showHint(text, ms = 4000) {
  hintEl.textContent = text;
  hintEl.classList.add('on');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hintEl.classList.remove('on'), ms);
}
function hideHint() {
  hintEl.classList.remove('on');
  clearTimeout(hintTimer);
}

/* ============================== quality =============================== */

const Q = {
  level: 0,
  maxDPR: Math.min(window.devicePixelRatio || 1, 2),
  acc: 0, frames: 0, sinceChange: 0,
  presets: [
    { dpr: 1.00, bloom: true, mirror: 768, mirrorEvery: 1, shadow: 2048 },
    { dpr: 0.86, bloom: true, mirror: 640, mirrorEvery: 1, shadow: 2048 },
    { dpr: 0.74, bloom: true, mirror: 512, mirrorEvery: 2, shadow: 1024 },
    { dpr: 0.62, bloom: false, mirror: 384, mirrorEvery: 2, shadow: 1024 },
  ],
};

function applyQuality() {
  const p = Q.presets[Q.level];
  const dpr = Math.max(0.7, Q.maxDPR * p.dpr);
  renderer.setPixelRatio(dpr);
  post.enabled = p.bloom;
  post.setSize(window.innerWidth, window.innerHeight, dpr);
  if (box?.mirror) box.mirror.setResolution(renderer, p.mirror);
  if (keyLight && keyLight.shadow.mapSize.x !== p.shadow) {
    keyLight.shadow.mapSize.set(p.shadow, p.shadow);
    keyLight.shadow.map?.dispose();
    keyLight.shadow.map = null;
  }
  if (dust) dust.material.uniforms.uPixelRatio.value = dpr;
}

function trackQuality(dtMs) {
  // A hidden or throttled tab reports 1000 ms frames; that says nothing about
  // how fast this machine actually is, so it must not drive the quality down.
  if (document.hidden || dtMs > 90 || dtMs <= 0) return;
  Q.acc += dtMs; Q.frames++; Q.sinceChange += dtMs;
  if (Q.frames < 30) return;
  const avg = Q.acc / Q.frames;
  Q.acc = 0; Q.frames = 0;
  if (Q.sinceChange < 1400) return;
  if (avg > 19.5 && Q.level < Q.presets.length - 1) {
    Q.level++; Q.sinceChange = 0; applyQuality();
  } else if (avg < 12.5 && Q.level > 0 && Q.sinceChange > 4000) {
    Q.level--; Q.sinceChange = 0; applyQuality();
  }
}

/* =============================== resize =============================== */

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  // Widen the lens on tall screens so the whole casket still frames up.
  camera.fov = clamp(34 + (1 - clamp01(camera.aspect / 1.5)) * 21, 34, 55);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  applyQuality();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 220));

/* =============================== frame ================================ */

const clock = {
  prev: 0, running: false,
  start() { this.prev = performance.now() / 1000; this.running = true; },
  delta() {
    const t = performance.now() / 1000;
    const d = this.running ? t - this.prev : 0;
    this.prev = t;
    return d;
  },
};
let fade = 0;
let stepDt = null;          // set only by the debug stepper
let audioClockPrev = null;
let revealAt = performance.now();

/** Seconds of musical time since the last frame, taken from the audio clock. */
function musicDelta(visualDt) {
  if (!audio.ready || stepDt != null) { audioClockPrev = null; return visualDt; }
  const t = audio.now;
  if (audioClockPrev === null) { audioClockPrev = t; return visualDt; }
  const d = t - audioClockPrev;
  audioClockPrev = t;
  return clamp(d, 0, 0.25);
}
let mirrorTick = 0;
let frameCount = 0;

function frame() {
  const dtRaw = stepDt != null ? stepDt : clock.delta();
  const dt = Math.min(dtRaw, 0.05);
  const dtMs = dtRaw * 1000;
  const now = audio.ready ? audio.now : performance.now() / 1000;

  // Musical time comes off the audio hardware clock, never off the frame
  // rate. A stutter, a slow machine or a 120 Hz display must not change the
  // tempo — only the mainspring may do that.
  const dtMusic = musicDelta(dt);

  /* ---- spring ---- */
  if (S.playing) {
    S.wind = Math.max(0, S.wind - dtMusic * baseSpeed(S.wind) / FULL_SECONDS);
    if (!S.winding) S.keyAngle -= dt * UNWIND_RATE * baseSpeed(S.wind);
    if (S.wind <= 0.0008) { S.wind = 0; stopPlaying(true); }
  }
  ui.setReserve(S.wind);

  /* ---- clock ---- */
  const t = S.tune;
  const secPer16 = 60 / (t.bpm * 4);
  if (S.playing) {
    S.visBeat += dtMusic * speedMul(S.wind) / secPer16;
    if (audio.ready) {
      schedule(now);
      drainVisual(now);
    } else {
      walkSilently();
    }
  }

  mech.setRotation((S.visBeat / t.loop) * TAU);
  mech.updateTines(dt);
  S.spin = -(S.visBeat / sixteenthsPerRev(t)) * TAU;
  mech.daisSpin.rotation.y = S.spin;

  /* ---- dais, dancer ---- */
  const daisTarget = S.playing ? D.dais.yUp : D.dais.yDown;
  mech.daisLift.position.y = damp(mech.daisLift.position.y, daisTarget, 4.5, dt);
  S.energy = damp(S.energy, S.playing ? clamp01(0.35 + S.wind * 0.9) : 0, 2.2, dt);
  dancer.update(dt, { energy: S.energy, spin: S.spin, playing: S.playing });

  /* ---- gentle nudge until it has been wound once ---- */
  if (!S.everWound && !S.winding) {
    S.nudge += dt;
    if (S.nudge > 24) {
      S.nudge = 0;
      showHint('Drag the brass key on the right to wind it up.', 6500);
    }
  }

  /* ---- winding key ---- */
  // Until it has been wound once the key rocks gently, which is the only
  // hint most people need to find it.
  const invite = (!S.everWound && !S.winding && S.wind < 0.01)
    ? Math.sin(performance.now() / 1000 * 2.1) * 0.075
    : 0;
  box.keyPivot.rotation.x = S.keyAngle + invite;
  mech.click.rotation.x = Math.sin(S.keyAngle * 18) * 0.06 * (S.winding ? 1 : 0.15);

  /* ---- lid ---- */
  const lidGoal = S.lidTarget * D.lidOpenAngle;
  S.lidVel += (lidGoal - S.lidAngle) * 110 * dt;
  S.lidVel *= Math.exp(-13 * dt);
  S.lidAngle = clamp(S.lidAngle + S.lidVel * dt, -0.02, D.lidOpenAngle * 1.06);
  box.lidPivot.rotation.x = S.lidAngle;
  const openness = clamp01(S.lidAngle / D.lidOpenAngle);
  audio.setLid(openness);

  /* ---- ambience ---- */
  audio.setWhirr(S.playing ? 0.55 + speedMul(S.wind) * 0.45 : 0, speedMul(S.wind));
  practical.intensity = 52 + S.energy * 26;
  mechLight.intensity = 12 + speedMul(S.wind) * (S.playing ? 8 : 0);

  controls.frame(dt);
  dust.material.uniforms.uTime.value = performance.now() / 1000;

  /* ---- reflection ---- */
  mirrorTick++;
  const every = Q.presets[Q.level].mirrorEvery;
  if (openness > 0.10 && mirrorTick % every === 0) {
    box.mirror.visible = true;
    box.mirror.update(renderer, scene, camera, [dust]);
  } else if (openness <= 0.10) {
    box.mirror.visible = false;
  }

  // Wall-clock, not frame-count: a slow or throttled first second must not
  // leave the scene sitting in the dark.
  fade = clamp01((performance.now() - revealAt) / 850);
  post.render(scene, camera, performance.now() / 1000, fade * fade);

  frameCount++;
  trackQuality(dtMs);
}

/* Pause the movement's clock while the tab is hidden. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { clock.delta(); }
});

boot().catch((err) => {
  console.error(err);
  bootMsg.textContent = 'This browser could not start WebGL.';
});
