import * as THREE from 'three';

/**
 * A real planar reflector: the scene is re-rendered from a camera mirrored
 * through the pane, with an oblique near plane so nothing behind the glass
 * leaks in. The lid swings, so the plane is recomputed every frame.
 *
 * The pane's local +Z is the reflective normal.
 */
export class MirrorSurface extends THREE.Mesh {
  constructor(geometry, {
    resolution = 768,
    tint = new THREE.Color(0xd8d4c8),
    foxingMap = null,
    strength = 0.92,
    blur = 0.0,
  } = {}) {
    const target = new THREE.WebGLRenderTarget(resolution, resolution, {
      type: THREE.HalfFloatType,
      colorSpace: THREE.NoColorSpace,
      samples: 0,
      depthBuffer: true,
    });
    target.texture.minFilter = THREE.LinearFilter;
    target.texture.magFilter = THREE.LinearFilter;
    target.texture.generateMipmaps = false;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: target.texture },
        tFoxing: { value: foxingMap },
        textureMatrix: { value: new THREE.Matrix4() },
        uTint: { value: tint },
        uStrength: { value: strength },
        uBlur: { value: blur },
        uHasFoxing: { value: foxingMap ? 1 : 0 },
        uTexel: { value: new THREE.Vector2(1 / resolution, 1 / resolution) },
      },
      vertexShader: /* glsl */`
        uniform mat4 textureMatrix;
        varying vec4 vCoord;
        varying vec2 vUv;
        varying vec3 vViewDir;
        varying vec3 vNormalW;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vCoord = textureMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        uniform sampler2D tFoxing;
        uniform vec3 uTint;
        uniform float uStrength;
        uniform float uBlur;
        uniform float uHasFoxing;
        uniform vec2 uTexel;
        varying vec4 vCoord;
        varying vec2 vUv;
        varying vec3 vViewDir;
        varying vec3 vNormalW;

        vec3 sampleRefl(vec2 uv, float rad) {
          if (rad < 0.001) return texture2D(tDiffuse, uv).rgb;
          vec3 s = vec3(0.0);
          s += texture2D(tDiffuse, uv).rgb * 0.36;
          s += texture2D(tDiffuse, uv + vec2( uTexel.x, 0.0) * rad).rgb * 0.16;
          s += texture2D(tDiffuse, uv + vec2(-uTexel.x, 0.0) * rad).rgb * 0.16;
          s += texture2D(tDiffuse, uv + vec2(0.0,  uTexel.y) * rad).rgb * 0.16;
          s += texture2D(tDiffuse, uv + vec2(0.0, -uTexel.y) * rad).rgb * 0.16;
          return s;
        }

        void main() {
          vec2 uv = vCoord.xy / max(vCoord.w, 1e-4);
          float fox = uHasFoxing > 0.5 ? texture2D(tFoxing, vUv).r : 0.0;

          // Old silvering scatters: blur and dim where the backing has gone.
          vec3 refl = sampleRefl(uv, uBlur + fox * 1.6);

          // Glass over the silver still has a Fresnel sheen of its own.
          float fres = pow(1.0 - clamp(dot(normalize(vNormalW), normalize(vViewDir)), 0.0, 1.0), 4.0);

          vec3 col = refl * uTint;
          col = mix(col, col * 0.46 + vec3(0.050, 0.042, 0.033), fox * 0.70);
          col *= uStrength;
          col += fres * 0.07 * vec3(1.0, 0.94, 0.84);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    super(geometry, material);
    this.isMirrorSurface = true;
    this.target = target;
    this.resolution = resolution;

    this._camera = new THREE.PerspectiveCamera();
    this._plane = new THREE.Plane();
    this._normal = new THREE.Vector3();
    this._mirrorPos = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._q = new THREE.Vector4();
    this._clipPlane = new THREE.Vector4();
    this._texMatrix = new THREE.Matrix4();
    this.matrixAutoUpdate = true;
  }

  setResolution(renderer, res) {
    if (res === this.resolution) return;
    this.resolution = res;
    this.target.setSize(res, res);
    this.material.uniforms.uTexel.value.set(1 / res, 1 / res);
  }

  /** Returns false when the mirror is edge-on or facing away (skip the pass). */
  update(renderer, scene, camera, hideList = []) {
    const m = this.matrixWorld;
    this._mirrorPos.setFromMatrixPosition(m);
    this._camPos.setFromMatrixPosition(camera.matrixWorld);

    this._rot.extractRotation(m);
    this._normal.set(0, 0, 1).applyMatrix4(this._rot).normalize();

    const view = this._look.subVectors(this._mirrorPos, this._camPos);
    if (view.dot(this._normal) > 0) return false;   // looking at the back of it

    view.reflect(this._normal).negate().add(this._mirrorPos);

    this._rot.extractRotation(camera.matrixWorld);
    this._up.set(0, 1, 0).applyMatrix4(this._rot);
    const lookAtPos = this._target.set(0, 0, -1).applyMatrix4(this._rot).add(this._camPos);
    const target = lookAtPos.sub(this._mirrorPos);
    target.reflect(this._normal).negate().add(this._mirrorPos);

    this._camera.position.copy(view);
    this._camera.up.set(0, 1, 0).applyMatrix4(this._rot);
    this._camera.up.reflect(this._normal);
    this._camera.lookAt(target);
    this._camera.near = camera.near;
    this._camera.far = camera.far;
    this._camera.fov = camera.fov;
    this._camera.aspect = 1;
    this._camera.updateProjectionMatrix();
    this._camera.updateMatrixWorld();

    // Projective texture matrix (NDC -> [0,1] uv).
    this._texMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this._texMatrix.multiply(this._camera.projectionMatrix);
    this._texMatrix.multiply(this._camera.matrixWorldInverse);
    this._texMatrix.multiply(m);
    this.material.uniforms.textureMatrix.value.copy(this._texMatrix);

    // Oblique near-plane clipping so geometry behind the mirror is culled.
    this._plane.setFromNormalAndCoplanarPoint(this._normal, this._mirrorPos);
    this._plane.applyMatrix4(this._camera.matrixWorldInverse);
    this._clipPlane.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);

    const proj = this._camera.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(this._clipPlane.x) + proj.elements[8]) / proj.elements[0];
    q.y = (Math.sign(this._clipPlane.y) + proj.elements[9]) / proj.elements[5];
    q.z = -1.0;
    q.w = (1.0 + proj.elements[10]) / proj.elements[14];
    this._clipPlane.multiplyScalar(2.0 / this._clipPlane.dot(q));
    proj.elements[2] = this._clipPlane.x;
    proj.elements[6] = this._clipPlane.y;
    proj.elements[10] = this._clipPlane.z + 1.0 - 0.0;
    proj.elements[14] = this._clipPlane.w;

    const wasVisible = this.visible;
    this.visible = false;
    const hidden = hideList.map((o) => { const v = o.visible; o.visible = false; return v; });

    const prevTarget = renderer.getRenderTarget();
    const prevXR = renderer.xr.enabled;
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, this._camera);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXR;
    renderer.shadowMap.autoUpdate = prevShadow;

    hideList.forEach((o, i) => { o.visible = hidden[i]; });
    this.visible = wasVisible;
    return true;
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
  }
}
