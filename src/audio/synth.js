import { midiToFreq } from './tunes.js';
import { clamp, clamp01, lerp } from '../lib/mathx.js';

/* ------------------------------------------------------------------ *
 * Everything you hear is synthesised.                                 *
 *                                                                     *
 * A comb tooth is a struck cantilever: a strong fundamental with a     *
 * stack of inharmonic partials that die away much faster, plus the     *
 * mechanical tick of the pin letting go. Each pitch of the current     *
 * cylinder is rendered once into an AudioBuffer, so playing a note     *
 * costs a single source node no matter how dense the arrangement.     *
 * ------------------------------------------------------------------ */

// ratio, amplitude, decay multiplier
const PARTIALS = [
  [1.000, 1.000, 1.00],
  [1.0021, 0.34, 0.96],   // the tooth's slight twist mode -> slow beating
  [2.004, 0.300, 0.60],
  [3.013, 0.140, 0.42],
  [4.170, 0.085, 0.30],
  [6.240, 0.052, 0.21],
  [9.120, 0.028, 0.15],
  [13.05, 0.014, 0.10],
];

export class MusicBoxAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.buffers = new Map();     // midi -> AudioBuffer
    this._noise = null;
    this._whirrSrc = null;
    this._volume = 1;
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  async resume() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this._build();
    }
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch (e) { /* ignored */ }
    }
    this.ready = this.ctx.state === 'running';
    return this.ready;
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  _build() {
    const ctx = this.ctx;

    this.bus = ctx.createGain();
    this.bus.gain.value = 1;

    // The lid: closing it drops a low-pass over everything, reverb included.
    this.lidLP = ctx.createBiquadFilter();
    this.lidLP.type = 'lowpass';
    this.lidLP.frequency.value = 18000;
    this.lidLP.Q.value = 0.55;

    this.lidTilt = ctx.createBiquadFilter();
    this.lidTilt.type = 'highshelf';
    this.lidTilt.frequency.value = 2400;
    this.lidTilt.gain.value = 0;

    // A gentle wooden-case resonance: the box itself has a voice.
    this.caseRes = ctx.createBiquadFilter();
    this.caseRes.type = 'peaking';
    this.caseRes.frequency.value = 320;
    this.caseRes.Q.value = 1.1;
    this.caseRes.gain.value = 3.2;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -19;
    this.comp.knee.value = 14;
    this.comp.ratio.value = 2.8;
    this.comp.attack.value = 0.006;
    this.comp.release.value = 0.28;

    this.master = ctx.createGain();
    this.master.gain.value = 0.85;

    this.conv = ctx.createConvolver();
    this.conv.buffer = this._makeIR(2.1);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.30;
    this.send = ctx.createGain();
    this.send.gain.value = 1;

    this.bus.connect(this.caseRes);
    this.caseRes.connect(this.lidTilt);
    this.lidTilt.connect(this.lidLP);
    this.lidLP.connect(this.comp);
    this.lidLP.connect(this.send);
    this.send.connect(this.conv);
    this.conv.connect(this.wet);
    this.wet.connect(this.comp);
    this.comp.connect(this.master);
    this.master.connect(ctx.destination);

    // Shared white noise, reused by the whirr, the ratchet and the hinge.
    const sr = ctx.sampleRate;
    const nb = ctx.createBuffer(1, sr * 2, sr);
    const nd = nb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < nd.length; i++) {
      const w = Math.random() * 2 - 1;
      last = last * 0.72 + w * 0.28;         // slightly brown -> less hissy
      nd[i] = last * 1.6;
    }
    this._noise = nb;

    this._buildWhirr();
  }

  /** Small warm room: early reflections plus a smooth exponential tail. */
  _makeIR(seconds) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    const taps = [[0.011, 0.42], [0.019, 0.31], [0.029, 0.26], [0.041, 0.19], [0.057, 0.15]];
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.pow(1 - i / len, 2.4) * Math.exp(-t * 2.05);
        const w = Math.random() * 2 - 1;
        lp = lp * 0.62 + w * 0.38;           // damp the tail so it stays warm
        d[i] = lp * env * 0.55;
      }
      for (const [tt, g] of taps) {
        const i = Math.floor(tt * sr * (ch ? 1.07 : 1.0));
        if (i < len) d[i] += g * (ch ? -1 : 1);
      }
    }
    return buf;
  }

  /* ----------------------- note rendering ----------------------- */

  /** Renders one struck-tooth sample. Called ~20 times per cylinder swap. */
  _renderNote(midi) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const f = midiToFreq(midi);
    const decay = clamp(2.95 * Math.pow(330 / f, 0.45), 0.42, 3.35);
    const len = Math.ceil(sr * (decay * 1.06 + 0.06));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);

    const phases = PARTIALS.map(() => Math.random() * Math.PI * 2);
    // High partials get scrubbed on the very low notes (heavy leaded teeth).
    const bright = clamp01((midi - 36) / 46) * 0.7 + 0.3;

    for (let p = 0; p < PARTIALS.length; p++) {
      const [ratio, amp, dmul] = PARTIALS[p];
      const pf = f * ratio;
      if (pf > sr * 0.45) continue;
      const a = amp * (p >= 3 ? Math.pow(bright, 1.4) : 1);
      const k = 1 / (decay * dmul);
      const w = 2 * Math.PI * pf / sr;
      const ph = phases[p];

      // Sine by recurrence and decay by repeated multiply: four flops a
      // sample instead of two transcendentals, which keeps a cylinder swap
      // well under a frame's worth of work.
      const c2 = 2 * Math.cos(w);
      let y1 = Math.sin(ph), y2 = Math.sin(ph - w);
      let env = a, dec = Math.exp(-k / sr);
      for (let i = 0; i < len; i++) {
        d[i] += env * y1;
        const y0 = c2 * y1 - y2;
        y2 = y1; y1 = y0;
        env *= dec;
        if (env < 1e-5) break;
      }
    }

    // The pin releasing the tooth: a bright, very short mechanical tick.
    const tickLen = Math.min(len, Math.floor(sr * 0.05));
    let hp = 0, prev = 0;
    for (let i = 0; i < tickLen; i++) {
      const t = i / sr;
      const n = Math.random() * 2 - 1;
      hp = 0.82 * (hp + n - prev); prev = n;                 // crude high-pass
      d[i] += hp * Math.exp(-t * 240) * 0.30 * bright;
    }

    // A soft attack ramp so nothing clicks, and a fade-out at the tail.
    const atk = Math.max(2, Math.floor(sr * 0.0016));
    for (let i = 0; i < atk; i++) d[i] *= i / atk;
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;

    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) {
      const g = 0.92 / peak;
      for (let i = 0; i < len; i++) d[i] *= g;
    }
    return buf;
  }

  /** Pre-renders every pitch a cylinder needs. Returns when done. */
  prepare(midis) {
    if (!this.ctx) return;
    for (const m of midis) {
      if (!this.buffers.has(m)) this.buffers.set(m, this._renderNote(m));
    }
  }

  /** Strike a tooth at an absolute AudioContext time. */
  note(midi, vel = 1, at = 0, pan = 0) {
    if (!this.ready || this.muted) return;
    const buf = this.buffers.get(midi) || this._renderNote(midi);
    if (!this.buffers.has(midi)) this.buffers.set(midi, buf);
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Teeth are never perfectly in tune, and never struck identically.
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.0026;
    const g = ctx.createGain();
    g.gain.value = clamp(vel, 0, 2) * 0.30 * this._volume;
    src.connect(g);
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p); p.connect(this.bus);
    } else {
      g.connect(this.bus);
    }
    src.start(Math.max(at, ctx.currentTime));
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (e) { /* ignored */ } };
  }

  /* ------------------------ mechanism bed ----------------------- */

  _buildWhirr() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1250;
    bp.Q.value = 1.3;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;

    const g = ctx.createGain();
    g.gain.value = 0;

    src.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this.bus);
    src.start();
    this._whirrSrc = src;
    this._whirrGain = g;
    this._whirrBP = bp;
  }

  /** level 0..1, rate 0..1 — the governor spinning behind the music. */
  setWhirr(level, rate, at = null) {
    if (!this.ready) return;
    const t = at ?? this.ctx.currentTime;
    this._whirrGain.gain.setTargetAtTime(level * 0.030, t, 0.12);
    this._whirrBP.frequency.setTargetAtTime(700 + rate * 1500, t, 0.2);
  }

  /** One tooth of the winding ratchet passing the click spring. */
  ratchet(strength = 1, at = null) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = at ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = 1.4 + Math.random() * 0.4;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100 + Math.random() * 900;
    bp.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 * strength * this._volume, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    src.connect(bp); bp.connect(g); g.connect(this.bus);
    src.start(t, Math.random() * 1.5, 0.08);
    src.stop(t + 0.09);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (e) { /* ignored */ } };
  }

  /** Hinge: a short wooden creak plus the brass catch. */
  hinge(opening = true, at = null) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = at ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = 0.5;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 520 : 900, t);
    bp.frequency.exponentialRampToValueAtTime(opening ? 940 : 460, t + 0.4);
    bp.Q.value = 5.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * this._volume, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(bp); bp.connect(g); g.connect(this.bus);
    src.start(t, Math.random(), 0.5);
    src.stop(t + 0.5);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (e) { /* ignored */ } };

    if (!opening) this._thunk(t + 0.36);
  }

  _thunk(at) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(180, at);
    o.frequency.exponentialRampToValueAtTime(70, at + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.10 * this._volume, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    o.connect(g); g.connect(this.bus);
    o.start(at); o.stop(at + 0.2);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) { /* ignored */ } };
  }

  /** The movement coming to rest — last click of the governor. */
  windDown(at = null) {
    if (!this.ready || this.muted) return;
    this._thunk((at ?? this.ctx.currentTime) + 0.02);
  }

  /* ---------------------------- state --------------------------- */

  /** open: 0 (shut) .. 1 (wide) */
  setLid(open) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const f = lerp(760, 18000, Math.pow(clamp01(open), 0.55));
    this.lidLP.frequency.setTargetAtTime(f, t, 0.09);
    this.lidTilt.gain.setTargetAtTime(lerp(-9, 0, clamp01(open)), t, 0.09);
    this.wet.gain.setTargetAtTime(lerp(0.16, 0.30, clamp01(open)), t, 0.12);
  }

  setVolume(v) {
    this._volume = clamp01(v);
    if (this.ready) this.master.gain.setTargetAtTime(0.85 * (this.muted ? 0 : 1), this.ctx.currentTime, 0.05);
  }

  setMuted(m) {
    this.muted = m;
    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
  }
}
