/* One source of truth for the cabinet's dimensions. 1 unit ~= 1 cm.
 *
 * The case is deliberately low and the lid is a glazed vitrine: that way the
 * movement is in plain sight over the front wall, and the dancer can stand
 * proud of the rim without the lid ever fouling her.
 */
export const D = {
  W: 21.6, DEP: 14.6,
  footH: 0.9,
  plinth: { y0: 0.9, y1: 2.3, w: 23.4, d: 16.4 },
  body: { y0: 2.3, y1: 8.2 },
  rim: { y0: 8.2, y1: 9.3, w: 22.9, d: 15.9 },
  wall: 1.35,
  floorY: 3.5,

  // Glazed lid: bottom rail, four glass panes, then a frame carrying the mirror.
  lid: {
    y: 9.32, w: 22.9, d: 15.9, hingeZ: 7.95,
    railH: 0.45, glassH: 3.30, topH: 1.30, topRail: 2.70,
    get h() { return this.railH + this.glassH + this.topH; },   // 5.05
    get mirrorY() { return this.railH + this.glassH + 0.12; },  // just under the roof
  },
  // Standing near-upright is not just prettier: it is what aims the mirror
  // down the front of the case, where the dancer is, instead of straight
  // down onto the movement.
  lidOpenAngle: 1.48,          // ~85 degrees

  get inX() { return this.W / 2 - this.wall; },   // 9.45
  get inZ() { return this.DEP / 2 - this.wall; }, // 5.95

  // Movement, laid across the back half where it can be seen over the wall.
  bed: { y: 3.5, h: 0.38, z0: 0.20, z1: 5.60, x: 9.1 },
  cyl: { x0: -6.4, x1: 5.4, r: 1.45, y: 5.90, z: 3.30 },
  comb: { z: 0.53, y: 5.40, tipZ: 1.86, x0: -6.1, x1: 5.1 },
  barrel: { x: -7.3, r: 1.60, w: 1.70, y: 5.90, z: 3.30 },

  // Three-step going train, outboard of the comb on the far side from the
  // key, climbing toward the viewer.
  trainX: 7.15,
  gearA: { y: 5.90, z: 3.30, r: 1.95, teeth: 60, th: 0.28 },
  gearB: { y: 7.40, z: 1.68, r: 1.56, teeth: 48, rp: 0.26, teethP: 8, th: 0.24 },
  gearC: { y: 8.65, z: 0.36, r: 1.30, teeth: 40, rp: 0.26, teethP: 8, th: 0.22 },
  gearD: { y: 9.70, z: -0.75, rp: 0.23, teethP: 7, th: 0.20 },
  fly: { y: 9.70, z: -0.75, span: 1.90 },

  key: { x: -11.9, y: 5.90, z: 3.30, wing: 1.45 },

  dais: { x: 0, z: -3.25, r: 2.45, yDown: 3.78, yUp: 5.28 },
  dancerHeight: 6.6,
};
