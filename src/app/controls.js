import * as THREE from 'three';
import { clamp, damp, TAU, angleDelta } from '../lib/mathx.js';

/**
 * Pointer handling for both mouse and touch. Three modes, decided on
 * pointerdown by a raycast: orbit the camera, turn the key, or tap the lid.
 */
export class Controls {
  constructor(camera, dom, hooks) {
    this.camera = camera;
    this.dom = dom;
    this.hooks = hooks;

    // Front of the case is -Z, so the default three-quarter view sits at
    // theta ~ PI, swung so the winding key falls on the right of the screen.
    this.target = new THREE.Vector3(0, 10.4, 0);
    this.sph = { radius: 66, theta: Math.PI + 0.40, phi: 0.90 };
    this.goal = { ...this.sph };
    this.minPhi = 0.26; this.maxPhi = 1.44;
    this.minRadius = 24; this.maxRadius = 92;

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.hover = null;
    this.mode = null;
    this.enabled = true;
    this.autoSpin = 0;
    this.idle = 0;

    this._pointers = new Map();
    this._last = new THREE.Vector2();
    this._downAt = 0;
    this._moved = 0;
    this._pinch = 0;
    this._keyAngle = 0;
    this._keySign = 1;

    this._bind();
    this.apply(true);
  }

  _bind() {
    const d = this.dom;
    d.style.touchAction = 'none';
    d.addEventListener('pointerdown', this._onDown = (e) => this.onDown(e));
    window.addEventListener('pointermove', this._onMove = (e) => this.onMove(e));
    window.addEventListener('pointerup', this._onUp = (e) => this.onUp(e));
    window.addEventListener('pointercancel', this._onUp);
    d.addEventListener('wheel', this._onWheel = (e) => this.onWheel(e), { passive: false });
    d.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _setNDC(e) {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    return this.ndc;
  }

  /** Screen-space angle of the pointer about a projected world point. */
  _screenAngle(worldPoint, e) {
    const r = this.dom.getBoundingClientRect();
    const p = worldPoint.clone().project(this.camera);
    const cx = r.left + (p.x * 0.5 + 0.5) * r.width;
    const cy = r.top + (-p.y * 0.5 + 0.5) * r.height;
    return Math.atan2(e.clientY - cy, e.clientX - cx);
  }

  /**
   * Which way does a positive turn about the key's axis read on screen right
   * now? Measured, not assumed, so the key always follows the drag.
   */
  _keyScreenSign(origin, axis) {
    const r = this.dom.getBoundingClientRect();
    const up = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(axis, up).normalize().multiplyScalar(1.5);
    const q = new THREE.Quaternion().setFromAxisAngle(axis, 0.15);
    const a = origin.clone().add(u).project(this.camera);
    const b = origin.clone().add(u.clone().applyQuaternion(q)).project(this.camera);
    const o = origin.clone().project(this.camera);
    const toPx = (v) => new THREE.Vector2((v.x * 0.5 + 0.5) * r.width, (-v.y * 0.5 + 0.5) * r.height);
    const O = toPx(o), A = toPx(a), B = toPx(b);
    const angA = Math.atan2(A.y - O.y, A.x - O.x);
    const angB = Math.atan2(B.y - O.y, B.x - O.x);
    const d = angleDelta(angA, angB);
    if (Math.abs(d) < 1e-4) return this._keySign;
    return Math.sign(d);
  }

  onDown(e) {
    if (!this.enabled) return;
    this.dom.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.idle = 0;

    if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      this._pinch = Math.hypot(a.x - b.x, a.y - b.y);
      this.mode = 'pinch';
      return;
    }

    this._setNDC(e);
    const hit = this.hooks.pick(this.ndc);
    this._last.set(e.clientX, e.clientY);
    this._downAt = performance.now();
    this._moved = 0;
    this._hitKind = hit && hit.kind;

    if (hit && hit.kind === 'key') {
      this.mode = 'wind';
      this._keyOrigin = hit.origin.clone();
      this._keyAxis = hit.axis.clone().normalize();
      this._keySign = this._keyScreenSign(this._keyOrigin, this._keyAxis);
      this._keyAngle = this._screenAngle(this._keyOrigin, e);
      this.hooks.onWindStart?.();
    } else {
      this.mode = 'orbit';
    }
  }

  onMove(e) {
    if (this._pointers.has(e.pointerId)) this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (!this.mode) {
      if (!this.enabled) return;
      this._setNDC(e);
      const hit = this.hooks.pick(this.ndc);
      const kind = hit ? hit.kind : null;
      if (kind !== this.hover) {
        this.hover = kind;
        this.dom.style.cursor = kind === 'key' ? 'grab' : kind ? 'pointer' : 'default';
        this.hooks.onHover?.(kind);
      }
      return;
    }
    this.idle = 0;

    if (this.mode === 'pinch' && this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this._pinch > 0) {
        this.goal.radius = clamp(this.goal.radius * (this._pinch / Math.max(d, 1)), this.minRadius, this.maxRadius);
      }
      this._pinch = d;
      return;
    }

    const dx = e.clientX - this._last.x, dy = e.clientY - this._last.y;
    this._moved += Math.hypot(dx, dy);
    this._last.set(e.clientX, e.clientY);

    if (this.mode === 'wind') {
      const a = this._screenAngle(this._keyOrigin, e);
      const d = angleDelta(this._keyAngle, a);
      this._keyAngle = a;
      // Only the winding direction bites; the ratchet slips the other way.
      const turn = d * this._keySign;
      if (Math.abs(turn) < 1.0) this.hooks.onWind(turn);
      this.dom.style.cursor = 'grabbing';
    } else if (this.mode === 'orbit') {
      this.goal.theta -= dx * 0.0055;
      this.goal.phi = clamp(this.goal.phi - dy * 0.0045, this.minPhi, this.maxPhi);
    }
  }

  onUp(e) {
    this._pointers.delete(e.pointerId);
    if (this._pointers.size === 0) {
      const wasMode = this.mode;
      const quick = performance.now() - this._downAt < 380 && this._moved < 9;
      this.mode = null;
      this.dom.style.cursor = this.hover === 'key' ? 'grab' : this.hover ? 'pointer' : 'default';
      if (wasMode === 'wind') this.hooks.onWindEnd?.();
      if (quick && wasMode !== 'pinch') this.hooks.onTap?.(this._hitKind, this.ndc);
    } else if (this._pointers.size === 1) {
      const [p] = [...this._pointers.values()];
      this._last.set(p.x, p.y);
      this.mode = 'orbit';
    }
  }

  onWheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    this.idle = 0;
    const k = Math.exp(clamp(e.deltaY, -120, 120) * 0.0016);
    this.goal.radius = clamp(this.goal.radius * k, this.minRadius, this.maxRadius);
  }

  frame(dt) {
    this.idle += dt;
    if (this.mode === null && this.idle > 22 && this.autoSpin !== 0) {
      this.goal.theta += this.autoSpin * dt;
    }
    const k = 7.5;
    this.sph.theta = damp(this.sph.theta, this.goal.theta, k, dt);
    this.sph.phi = damp(this.sph.phi, this.goal.phi, k, dt);
    this.sph.radius = damp(this.sph.radius, this.goal.radius, k, dt);
    this.apply();
  }

  apply(instant = false) {
    if (instant) Object.assign(this.sph, this.goal);
    const { radius, theta, phi } = this.sph;
    const sp = Math.sin(phi);
    this.camera.position.set(
      this.target.x + radius * sp * Math.sin(theta),
      this.target.y + radius * Math.cos(phi),
      this.target.z + radius * sp * Math.cos(theta),
    );
    this.camera.lookAt(this.target);
  }

  frameOn(target, radius) {
    this.goal.radius = clamp(radius, this.minRadius, this.maxRadius);
    this.target.copy(target);
  }

  dispose() {
    this.dom.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    this.dom.removeEventListener('wheel', this._onWheel);
  }
}

export { TAU };
