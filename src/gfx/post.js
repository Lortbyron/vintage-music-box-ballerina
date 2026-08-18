import * as THREE from 'three';

/**
 * A small hand-rolled HDR post chain: the scene renders linear into a float
 * buffer, we pull a soft bloom off the highlights, then tonemap, vignette and
 * grain in one composite. Three quarter-res passes — cheap enough to stay
 * inside a 16 ms frame on integrated graphics.
 */

const QUAD = new THREE.PlaneGeometry(2, 2);
const ORTHO = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function makeRT(w, h) {
  const rt = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    stencilBuffer: false,
  });
  rt.texture.minFilter = THREE.LinearFilter;
  rt.texture.magFilter = THREE.LinearFilter;
  rt.texture.generateMipmaps = false;
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt;
}

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.bloomStrength = 0.62;
    this.bloomThreshold = 1.02;
    this.bloomKnee = 0.55;
    this.exposure = 1.0;
    this.vignette = 0.62;
    this.grain = 0.035;

    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(QUAD, null);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.sceneRT = makeRT(2, 2);
    this.sceneRT.depthBuffer = true;
    this.sceneRT.stencilBuffer = false;
    this.bloomA = makeRT(2, 2);
    this.bloomB = makeRT(2, 2);

    this.matBright = new THREE.ShaderMaterial({
      uniforms: {
        tSrc: { value: null },
        uThreshold: { value: this.bloomThreshold },
        uKnee: { value: this.bloomKnee },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */`
        uniform sampler2D tSrc; uniform float uThreshold; uniform float uKnee;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tSrc, vUv).rgb;
          float l = max(c.r, max(c.g, c.b));
          float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
          soft = soft * soft / (4.0 * uKnee + 1e-4);
          float w = max(soft, l - uThreshold) / max(l, 1e-4);
          gl_FragColor = vec4(c * w, 1.0);
        }
      `,
      depthTest: false, depthWrite: false,
    });

    this.matBlur = new THREE.ShaderMaterial({
      uniforms: {
        tSrc: { value: null },
        uDir: { value: new THREE.Vector2(1, 0) },
        uTexel: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */`
        uniform sampler2D tSrc; uniform vec2 uDir; uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          vec2 o = uDir * uTexel;
          vec3 s = texture2D(tSrc, vUv).rgb * 0.2270270270;
          s += texture2D(tSrc, vUv + o * 1.3846153846).rgb * 0.3162162162;
          s += texture2D(tSrc, vUv - o * 1.3846153846).rgb * 0.3162162162;
          s += texture2D(tSrc, vUv + o * 3.2307692308).rgb * 0.0702702703;
          s += texture2D(tSrc, vUv - o * 3.2307692308).rgb * 0.0702702703;
          gl_FragColor = vec4(s, 1.0);
        }
      `,
      depthTest: false, depthWrite: false,
    });

    this.matComposite = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloom: { value: this.bloomStrength },
        uExposure: { value: this.exposure },
        uVignette: { value: this.vignette },
        uGrain: { value: this.grain },
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uFade: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */`
        uniform sampler2D tScene; uniform sampler2D tBloom;
        uniform float uBloom, uExposure, uVignette, uGrain, uTime, uAspect, uFade;
        varying vec2 vUv;

        // Narkowicz ACES fit — filmic shoulder without crushing the warm mids.
        vec3 aces(vec3 x) {
          const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        float hash(vec2 p) {
          p = fract(p * vec2(443.897, 441.423));
          p += dot(p, p + 19.19);
          return fract(p.x * p.y);
        }

        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          col += bloom * uBloom;

          col *= uExposure;
          col = aces(col);

          // Soft elliptical vignette, warm rather than black.
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
          float r = length(q) / length(vec2(uAspect, 1.0) * 0.5);
          float vig = 1.0 - uVignette * smoothstep(0.42, 1.16, r);
          col *= mix(vec3(1.0), vec3(1.02, 0.97, 0.90), (1.0 - vig) * 1.4) * vig;

          // A whisper of film grain keeps the flat wood from banding.
          float g = hash(gl_FragCoord.xy + fract(uTime) * 133.7) - 0.5;
          col += g * uGrain * (0.35 + 0.65 * (1.0 - dot(col, vec3(0.333))));

          col *= uFade;

          gl_FragColor = vec4(max(col, 0.0), 1.0);
          #include <colorspace_fragment>
        }
      `,
      depthTest: false, depthWrite: false,
    });
  }

  setSize(w, h, dpr) {
    const W = Math.max(2, Math.floor(w * dpr));
    const H = Math.max(2, Math.floor(h * dpr));
    if (this._w === W && this._h === H) return;
    this._w = W; this._h = H;
    this.sceneRT.setSize(W, H);
    const bw = Math.max(2, Math.floor(W / 4)), bh = Math.max(2, Math.floor(H / 4));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
    this.matComposite.uniforms.uAspect.value = W / H;
  }

  _blit(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.scene, ORTHO);
  }

  render(scene, camera, time, fade = 1) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);

    const bw = this.bloomA.width, bh = this.bloomA.height;

    this.matBright.uniforms.tSrc.value = this.sceneRT.texture;
    this.matBright.uniforms.uThreshold.value = this.bloomThreshold;
    this.matBright.uniforms.uKnee.value = this.bloomKnee;
    this._blit(this.matBright, this.bloomA);

    const tx = this.matBlur.uniforms.uTexel.value;
    tx.set(1 / bw, 1 / bh);
    for (let i = 0; i < 2; i++) {
      const spread = i === 0 ? 1.0 : 2.4;
      tx.set(spread / bw, spread / bh);
      this.matBlur.uniforms.tSrc.value = this.bloomA.texture;
      this.matBlur.uniforms.uDir.value.set(1, 0);
      this._blit(this.matBlur, this.bloomB);
      this.matBlur.uniforms.tSrc.value = this.bloomB.texture;
      this.matBlur.uniforms.uDir.value.set(0, 1);
      this._blit(this.matBlur, this.bloomA);
    }

    const u = this.matComposite.uniforms;
    u.tScene.value = this.sceneRT.texture;
    u.tBloom.value = this.bloomA.texture;
    u.uBloom.value = this.bloomStrength;
    u.uExposure.value = this.exposure;
    u.uVignette.value = this.vignette;
    u.uGrain.value = this.grain;
    u.uTime.value = time;
    u.uFade.value = fade;
    this._blit(this.matComposite, null);
  }
}
