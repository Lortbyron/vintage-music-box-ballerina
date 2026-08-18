import * as THREE from 'three';
import {
  bakeWood, bakeBrass, bakeVelvet, bakeLace, bakeFoxing,
  bakePiercedFiligree, bakeFiligreeBump, bakeTable, bakeDustSprite,
} from '../gfx/textures.js';
import { FINISHES } from './finishes.js';

/**
 * One shared material library. Swapping a cylinder re-tints these in place
 * rather than rebuilding the scene, so a change of finish costs nothing at
 * runtime beyond the first bake of that finish's wood.
 */
export class MaterialLibrary {
  constructor(envMap) {
    this.env = envMap;
    this._woodCache = new Map();
    this._brassCache = new Map();

    const filigreeAlpha = bakePiercedFiligree(512, 5);
    const filigreeBump = bakeFiligreeBump(512, 5);
    this.foxing = bakeFoxing(512, 31);
    this.lace = bakeLace(1024, {});
    // A finer, denser ground for the doily, which is seen much larger.
    this.laceFine = bakeLace(1024, {
      scallops: 40, rings: 76, spokes: 300, motifs: 30, weight: 0.72, tone: '#f3e8d2',
    });
    this.dustSprite = bakeDustSprite(64);

    const E = (m) => { m.envMap = envMap; m.envMapIntensity = 1.0; return m; };

    this.wood = E(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.0, bumpScale: 0.5 }));
    this.woodPanelA = E(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.0, bumpScale: 0.7 }));
    this.woodPanelB = E(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.0, bumpScale: 0.7 }));
    this.woodDark = E(new THREE.MeshStandardMaterial({ color: 0x2a1d13, roughness: 0.55, metalness: 0.0 }));

    this.brass = E(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.25 }));
    this.brass.envMapIntensity = 1.5;

    this.brassBump = E(new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1.0, roughness: 0.26,
      bumpMap: filigreeBump, bumpScale: 0.22,
    }));
    this.brassBump.envMapIntensity = 1.5;

    this.brassPierced = E(new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1.0, roughness: 0.28,
      alphaMap: filigreeAlpha, transparent: true, alphaTest: 0.42,
      side: THREE.DoubleSide,
    }));
    this.brassPierced.envMapIntensity = 1.6;

    this.brassDark = E(new THREE.MeshStandardMaterial({ color: 0x8a7038, metalness: 1.0, roughness: 0.46 }));
    this.brassDark.envMapIntensity = 1.1;

    this.steel = E(new THREE.MeshStandardMaterial({ color: 0xd2d6da, metalness: 1.0, roughness: 0.22 }));
    this.steel.envMapIntensity = 1.5;

    this.steelDull = E(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 1.0, roughness: 0.44 }));

    this.velvet = E(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.0 }));
    this.velvet.envMapIntensity = 0.4;

    // Thin float glass. No transmission pass — a bright Fresnel sheen plus a
    // strong env reflection reads better here and costs a fraction as much.
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xdfeaee, metalness: 0.0, roughness: 0.06,
      transparent: true, opacity: 0.055,
      clearcoat: 0.28, clearcoatRoughness: 0.08,
      ior: 1.52, reflectivity: 0.18,
      side: THREE.DoubleSide, depthWrite: false,
      envMap: envMap, envMapIntensity: 0.30,
    });

    // Back of the antique mirror, seen from outside the lid: smoked silver.
    this.mirrorBack = new THREE.MeshPhysicalMaterial({
      color: 0x4a4842, metalness: 0.92, roughness: 0.30,
      transparent: true, opacity: 0.62,
      alphaMap: null, side: THREE.FrontSide,
      envMap: envMap, envMapIntensity: 1.4,
      roughnessMap: this.foxing,
    });

    this.porcelain = new THREE.MeshPhysicalMaterial({
      color: 0xf4e0d0, roughness: 0.40, metalness: 0.0,
      clearcoat: 0.40, clearcoatRoughness: 0.28,
      sheen: 0.35, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffd9c9),
      envMap: envMap, envMapIntensity: 0.55,
    });

    this.satin = new THREE.MeshPhysicalMaterial({
      color: 0xd1798f, roughness: 0.36, metalness: 0.0,
      sheen: 0.55, sheenRoughness: 0.42, sheenColor: new THREE.Color(0xffe8ee),
      clearcoat: 0.18, clearcoatRoughness: 0.25,
      envMap: envMap, envMapIntensity: 0.55,
    });

    this.hair = new THREE.MeshStandardMaterial({
      color: 0x4a2c1c, roughness: 0.42, metalness: 0.0,
      envMap: envMap, envMapIntensity: 0.6,
    });

    this.laceMat = new THREE.MeshStandardMaterial({
      color: 0xf7dbe3, map: this.lace,
      transparent: true, alphaTest: 0.30,
      side: THREE.DoubleSide, roughness: 0.74, metalness: 0.0,
      envMap: envMap, envMapIntensity: 0.35,
    });

    this.doilyMat = new THREE.MeshStandardMaterial({
      color: 0xcbbb9c, map: this.laceFine,
      transparent: true, alphaTest: 0.30,
      side: THREE.DoubleSide, roughness: 0.85, metalness: 0.0,
      envMap: envMap, envMapIntensity: 0.3,
    });

    const tableTex = bakeTable(1024);
    this.table = new THREE.MeshStandardMaterial({
      map: tableTex, color: 0xffffff, roughness: 0.44, metalness: 0.0,
      envMap: envMap, envMapIntensity: 0.22,
    });

    this.ribbon = new THREE.MeshStandardMaterial({
      color: 0xb8546f, roughness: 0.35, metalness: 0.0,
      envMap: envMap, envMapIntensity: 0.8,
    });

    this.currentFinish = null;
  }

  _woodFor(id) {
    if (this._woodCache.has(id)) return this._woodCache.get(id);
    const F = FINISHES[id];
    const set = {
      body: bakeWood(640, 320, F, { seed: 7, grainScale: 1.0 }),
      panelA: bakeWood(512, 208, F, {
        seed: 13, grainScale: 0.6,
        engrave: { inset: 11, lineScale: 0.85, seed: 3, rosette: true },
      }),
      panelB: bakeWood(320, 208, F, {
        seed: 19, grainScale: 0.5,
        engrave: { inset: 10, lineScale: 1.0, seed: 8, rosette: true },
      }),
    };
    this._woodCache.set(id, set);
    return set;
  }

  _brassFor(id) {
    if (this._brassCache.has(id)) return this._brassCache.get(id);
    const F = FINISHES[id];
    const set = bakeBrass(512, F.brass, 12);
    this._brassCache.set(id, set);
    return set;
  }

  /** Swap the cabinet over to a finish. Bakes on first use, then cached. */
  setFinish(id) {
    if (this.currentFinish === id) return;
    const F = FINISHES[id];
    const w = this._woodFor(id);
    const b = this._brassFor(id);

    const TILE = 1 / 24;   // one wood texture across 24 units of surface
    const assign = (mat, tex, repeat) => {
      mat.map = tex.map; mat.roughnessMap = tex.roughnessMap; mat.bumpMap = tex.bumpMap;
      if (repeat) {
        for (const t of [mat.map, mat.roughnessMap, mat.bumpMap]) {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(repeat[0], repeat[1]);
        }
      }
      mat.needsUpdate = true;
    };
    assign(this.wood, w.body, [TILE, TILE]);
    assign(this.woodPanelA, w.panelA);
    assign(this.woodPanelB, w.panelB);
    for (const t of [w.panelA, w.panelB]) {
      for (const k of ['map', 'roughnessMap', 'bumpMap']) {
        t[k].wrapS = t[k].wrapT = THREE.ClampToEdgeWrapping;
        t[k].repeat.set(1, 1);
      }
    }

    this.woodDark.color.set(F.wood[0]).multiplyScalar(0.8);

    for (const m of [this.brass, this.brassBump, this.brassPierced]) {
      m.map = b.map; m.roughnessMap = b.roughnessMap;
      m.roughness = F.brassRough;
      m.needsUpdate = true;
    }
    this.brassDark.color.set(F.brass).multiplyScalar(0.62);

    this.velvet.map = bakeVelvetCached(F.velvet);
    this.velvet.needsUpdate = true;

    this.currentFinish = id;
    return F;
  }

  setDancer(p) {
    this.porcelain.color.set(p.skin);
    this.satin.color.set(p.bodice);
    this.laceMat.color.set(p.tutu);
    this.hair.color.set(p.hair);
    this.ribbon.color.set(p.ribbon);
  }
}

const _velvetCache = new Map();
function bakeVelvetCached(tint) {
  if (!_velvetCache.has(tint)) _velvetCache.set(tint, bakeVelvet(512, tint));
  return _velvetCache.get(tint);
}
