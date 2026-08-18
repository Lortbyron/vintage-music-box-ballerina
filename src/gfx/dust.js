import * as THREE from 'three';
import { rng } from '../lib/mathx.js';

/**
 * Motes drifting in the window light. Animated entirely on the GPU, so a few
 * hundred of them cost nothing per frame.
 */
export function buildDust(sprite, count = 420, bounds = { x: 46, y: 34, z: 40 }) {
  const R = rng(1234);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (R() - 0.5) * bounds.x;
    pos[i * 3 + 1] = R() * bounds.y - 2;
    pos[i * 3 + 2] = (R() - 0.5) * bounds.z;
    seed[i * 3] = R() * 100;
    seed[i * 3 + 1] = 0.5 + R() * 1.6;
    seed[i * 3 + 2] = 0.35 + R() * 0.9;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));

  const mtl = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: sprite },
      uSize: { value: 3.0 },
      uOpacity: { value: 0.30 },
      uHeight: { value: bounds.y },
      uPixelRatio: { value: 1 },
    },
    vertexShader: /* glsl */`
      attribute vec3 aSeed;
      uniform float uTime, uSize, uHeight, uPixelRatio;
      varying float vFade;
      void main() {
        vec3 p = position;
        float t = uTime;
        p.y = mod(p.y + t * aSeed.z * 0.35 + aSeed.x, uHeight) - 2.0;
        p.x += sin(t * 0.20 * aSeed.y + aSeed.x) * 2.4;
        p.z += cos(t * 0.16 * aSeed.y + aSeed.x * 1.7) * 2.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        // Fade in at the bottom and out at the top so nothing pops.
        float h = (p.y + 2.0) / uHeight;
        vFade = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.72, 1.0, h));
        // Clamped: a mote drifting close to the lens must not become a moon.
        gl_PointSize = clamp(uSize * aSeed.y * uPixelRatio * 30.0 / max(-mv.z, 1.0),
                             0.5, 7.0 * uPixelRatio);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; uniform float uOpacity;
      varying float vFade;
      void main() {
        vec4 c = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(c.rgb, c.a * uOpacity * vFade);
        if (gl_FragColor.a < 0.004) discard;
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(g, mtl);
  points.frustumCulled = false;
  points.renderOrder = 20;
  return points;
}
