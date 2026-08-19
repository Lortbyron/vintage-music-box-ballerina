/**
 * The demo reel choreography, injected into the page by the renderer.
 *
 * Everything here runs against window.__bx, the debug handle the app already
 * exposes. It never touches app source: notes are collected by wrapping
 * mech.strike, and the audio is rendered afterwards by re-instantiating the
 * synth's prototype on an OfflineAudioContext.
 */
(() => {
  const B = window.__bx;
  const { S, controls, mech, dancer, box, post, Q, renderer } = B;

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  /** Ease that starts and ends still — for camera moves that must not snap. */
  const smooth = (t) => t * t * (3 - 2 * t);

  /* ------------------------- the shot list ------------------------- */
  const SHOTS = [
    // t,  distancia, azimut,            polar, punto de mira
    { t: 0.0,  r: 88, th: Math.PI + 0.26, ph: 1.00, tgt: [0, 8.6, 0] },
    { t: 5.0,  r: 66, th: Math.PI + 0.30, ph: 1.00, tgt: [0, 9.0, 0] },
    { t: 8.5,  r: 57, th: Math.PI + 0.44, ph: 0.94, tgt: [0, 10.4, 0] },
    { t: 12.4, r: 25, th: Math.PI + 0.74, ph: 1.04, tgt: [-8.6, 6.4, 2.6] },
    { t: 19.0, r: 55, th: Math.PI + 0.30, ph: 0.92, tgt: [0, 10.0, 0] },
    { t: 25.5, r: 21, th: Math.PI + 0.08, ph: 1.16, tgt: [1.0, 6.8, 2.6] },
    { t: 32.0, r: 31, th: Math.PI + 0.42, ph: 1.02, tgt: [0, 13.2, -1.0] },
    { t: 38.5, r: 54, th: Math.PI + 0.34, ph: 0.88, tgt: [0, 10.2, 0] },
    { t: 44.0, r: 61, th: Math.PI + 0.66, ph: 0.92, tgt: [0, 9.6, 0] },
    { t: 46.0, r: 65, th: Math.PI + 0.72, ph: 0.96, tgt: [0, 9.2, 0] },
  ];


  function camAt(time) {
    let i = 0;
    while (i < SHOTS.length - 2 && time >= SHOTS[i + 1].t) i++;
    const a = SHOTS[i], b = SHOTS[i + 1];
    const k = smooth(clamp01((time - a.t) / (b.t - a.t)));
    return {
      r: lerp(a.r, b.r, k),
      th: lerp(a.th, b.th, k),
      ph: lerp(a.ph, b.ph, k),
      tgt: [0, 1, 2].map((j) => lerp(a.tgt[j], b.tgt[j], k)),
    };
  }

  /* --------------------------- note capture ------------------------- */
  const notes = [];
  // Everything the movement does that is not a comb tooth: the ratchet
  // clicking under the key, the hinge, the governor's whirr, the final thunk.
  const mech_ = [];
  const volMul = (w) => lerp(0.34, 1.0, smooth(clamp01(w / 0.42)));
  let simTime = 0;

  const origStrike = mech.strike;
  mech.strike = (tine, vel) => {
    const pitches = S.tune.pitches;
    const midi = pitches[tine];
    if (midi != null) {
      notes.push({
        t: simTime,
        midi,
        vel: vel * volMul(S.wind),
        pan: (tine / Math.max(1, pitches.length - 1) - 0.5) * 0.62,
      });
    }
    return origStrike(tine, vel);
  };

  /* ---------------------------- staging ----------------------------- */
  // Offline render: nothing to protect, so pin the top quality preset.
  /* Take the wheel. The app drives itself from setAnimationLoop, and if that
   * keeps running it advances the simulation with real-world dt between our
   * calls and repaints the canvas after our frame — giving a render that is
   * both double-stepped and non-deterministic. Nothing may move here except
   * when the director says so. */
  renderer.setAnimationLoop(null);

  Q.level = 0;
  Q.presets[0].mirrorEvery = 1;
  window.dispatchEvent(new Event('resize'));   // re-applies the preset cleanly
  controls.autoSpin = 0;
  controls.enabled = false;

  /* Grain off for the render. It re-rolls at every pixel on every frame,
   * which is the pathological case for an inter-frame codec: it drove the
   * bitrate from single digits to seventy megabits for texture that h264
   * mangles anyway. The encoder's own dithering does a better job of keeping
   * the flat wood from banding. */
  post.grain = 0.0;

  /* Two effects run off performance.now(), which is right in the live app and
   * wrong in an offline render: there, a frame takes ~85 ms of wall time
   * instead of 16.7 ms, so the dust would race five times too fast and the
   * grain would reseed unpredictably. Both are pinned to simulation time here,
   * which also stops them from inflating the bitrate with noise nobody asked
   * for. The app itself is left alone — its behaviour is correct when live. */
  let simClock = 0;
  const dust = B.scene.children.find((o) => o.isPoints);
  if (dust) {
    Object.defineProperty(dust.material.uniforms.uTime, 'value', {
      get: () => simClock,
      set: () => {},
      configurable: true,
    });
  }
  // The tabletop reads a touch bright at these framings and pulls the eye off
  // the object; take it down so the casket sits in its own pool of light.
  const table = B.scene.children.find(
    (o) => o.isMesh && o.geometry.type === 'PlaneGeometry' && o.geometry.parameters.width >= 100,
  );
  if (table) table.material.color.multiplyScalar(0.62);

  const postRender = post.render.bind(post);
  post.render = (sc, cam, _t, fade) => postRender(sc, cam, simClock, fade);

  // Open on a shut, unwound casket.
  S.lidTarget = 0; S.lidAngle = 0; S.lidVel = 0;
  S.wind = 0; S.playing = false; S.everWound = true;
  S.visBeat = 0; S.evIdx = 0; S.schedTo = 0;
  mech.daisLift.position.y = 4.0 - 0.22;
  document.querySelector('.hud')?.style.setProperty('opacity', '0');
  document.getElementById('boot')?.remove();

  let windTurns = 0;
  let swapped = false;
  let ratchetMark = 0;
  let lastLid = 0;
  let whirrAt = -1;
  let stopped = false;
  const RATCHET_STEP = Math.PI * 2 / 18;   // same tooth spacing as the live app

  window.__director = {
    duration: 46.0,
    notes,
    mech: mech_,

    /**
     * Advance the world by exactly one frame and hand back the pixels.
     *
     * The canvas must be read in the same turn as the draw: the renderer runs
     * with preserveDrawingBuffer off, so once the compositor has taken the
     * frame the back buffer is gone and an out-of-band screenshot captures
     * either a stale frame or nothing at all.
     */
    frame(index, fps, format) {
      const dt = 1 / fps;
      const time = index * dt;
      simTime = time;
      simClock = time;

      const c = camAt(time);
      controls.target.set(c.tgt[0], c.tgt[1], c.tgt[2]);
      controls.goal.radius = c.r; controls.goal.theta = c.th; controls.goal.phi = c.ph;
      controls.sph.radius = c.r; controls.sph.theta = c.th; controls.sph.phi = c.ph;
      controls.apply(true);

      // 2 — the lid swings up
      if (time >= 5.0 && S.lidTarget === 0 && time < 43.0) S.lidTarget = 1;
      if (S.lidTarget !== lastLid) {
        mech_.push({ kind: 'hinge', t: time, opening: S.lidTarget === 1 });
        lastLid = S.lidTarget;
      }

      // 3 — the key turns itself, three and a half times
      if (time >= 8.6 && time < 12.4) {
        const k = (time - 8.6) / (12.4 - 8.6);
        const turns = ease(clamp01(k)) * 3.5;
        const d = turns - windTurns;
        windTurns = turns;
        S.keyAngle += d * Math.PI * 2;
        S.wind = clamp01(S.wind + d / 3.5);
        S.winding = true;

        // One click per ratchet tooth the key passes, exactly as dragging it
        // by hand would produce.
        const mark = Math.floor(S.keyAngle / RATCHET_STEP);
        for (let m = ratchetMark + 1; m <= mark; m++) {
          const frac = (m * RATCHET_STEP - (S.keyAngle - d * Math.PI * 2)) / Math.max(1e-6, d * Math.PI * 2);
          mech_.push({ kind: 'ratchet', t: time + clamp01(frac) * dt, strength: 0.55 + S.wind * 0.65 });
        }
        ratchetMark = mark;
      } else if (S.winding) {
        S.winding = false;
        S.playing = S.wind > 0.015;
      }

      // 7 — swap cylinder under the camera move
      if (!swapped && time >= 34.0) {
        swapped = true;
        const keep = { beat: S.visBeat, wind: S.wind };
        document.querySelectorAll('#rail button')[1].click();
        S.visBeat = keep.beat; S.wind = keep.wind; S.playing = true;
      }

      // 8 — let the spring down hard enough to hear it die on camera
      if (time >= 38.5 && time < 43.5) S.wind = Math.max(0, S.wind - dt * 0.30);

      // 9 — shut the lid
      if (time >= 43.0) S.lidTarget = 0;

      // Governor bed: sample the whirr envelope four times a second rather
      // than every frame — it is a slow ramp, not an event.
      if (time - whirrAt >= 0.25) {
        whirrAt = time;
        const sm = S.playing ? Math.min(1, Math.max(0.34, 0.34 + 1.10 * S.wind)) : 0;
        mech_.push({ kind: 'whirr', t: time, level: S.playing ? 0.55 + sm * 0.45 : 0, rate: sm });
      }
      if (!stopped && S.everWound && !S.playing && S.wind <= 0.001 && time > 20) {
        stopped = true;
        mech_.push({ kind: 'windDown', t: time });
      }

      B.step(1, dt);   // simulate + render one frame

      // Fade in from black and out again at the tail. The app's own reveal
      // fade has long since finished, so re-composite only across the two
      // stretches where our value actually differs from 1.
      const fade = Math.min(clamp01(time / 1.6), 1 - clamp01((time - 44.6) / 1.4));
      if (fade < 0.999) post.render(B.scene, B.camera, time, fade);

      if (!format) return null;
      const canvas = renderer.domElement;
      return format === 'png'
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.96);
    },
  };

  return true;
})();
