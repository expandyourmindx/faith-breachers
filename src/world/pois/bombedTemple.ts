import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { SharedPropAssets } from '../props';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';
import { RoadsidePoi } from './roadsidePoi';

const WALL = '#9c8c82';
const SHAFT = '#b9aca8';
const TRIM = '#b5a59a';
const ROOF = '#84766e';
const WOOD = '#6b5a4e';

/** Top of the floor. Low, because everyone walks on the ground beneath it. */
const FLOOR = 0.22;
/** Half the width of the building, and where its front and back stand. */
const HALF = 14;
const FRONT = 17;
const BACK = -19;
/** The colonnade in front. The gap in the middle is the way in. */
const PORTICO_X = [4.9, 9, 13.2];
const PORTICO_H = 10.6;
const EAVES = PORTICO_H + 2.5;
const RIDGE = EAVES + 5.6;
/** The crypt inside: its two rows of columns, the height their arches spring from, and the top of the arcades. */
const NAVE = 5;
const BAYS = [12, 6.2, 0.4, -5.4, -11.2, -17];
const SPRING = 6.6;
const CROWN = 11.6;
/** Where a bomb came through. */
const CRATER = { x: 5, z: 2.5, radius: 8.5 };
/** The disc at the far end. Under the bloom threshold: it is a pale sun, not a lamp. */
const SUN = { y: 4.9, z: -15.6, radius: 1.55, color: '#dcc3b8' };

/**
 * The Bombed Temple (`Bombed out temple.jpg`, `Inside Bombed Temple.jpg`): a dark temple front burning red from
 * within, a pale sun hanging at the end of its nave, and inside it a crypt of carved columns and round arches.
 */
export class BombedTemplePOI extends RoadsidePoi {
  public readonly clearRadius = 38;
  protected readonly trailEnd = 19;

  private sun: THREE.Group | null = null;
  private lights: Array<{ light: THREE.PointLight; base: number }> = [];

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 511);
    const materials = new PoiMaterials(assets);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);
    const circle = (x: number, z: number, r: number, top: number): void => {
      const w = toWorld(x, z);
      collisions?.addCircle(w.x, w.z, r, this.groundY + top);
    };
    const box = (x: number, z: number, w: number, d: number, top: number): void => {
      const at = toWorld(x, z);
      collisions?.addBox(at.x, at.z, w, d, this.yaw, this.groundY + top);
    };
    // Soot gathers under the roof
    kit.shade = (_x, y) => 1 - 0.45 * Math.min(1, Math.max(0, (y - 7) / 9));

    this.buildFloor(kit, random);

    // Front
    for (const s of [-1, 1]) {
      for (const [i, x] of PORTICO_X.entries()) {
        // The one next to the crater has lost its upper half
        const broken = s === 1 && i === 1;
        kit.at({ x: s * x, y: FLOOR, z: FRONT }, () => column(kit, broken ? 6.4 : PORTICO_H - FLOOR, 0.95, true, broken, random));
        circle(s * x, FRONT, 1.15, PORTICO_H);
      }
    }
    this.buildPediment(kit, random);

    // Crypt
    for (const s of [-1, 1]) {
      kit.at({ x: s * NAVE }, () => this.buildArcade(kit));
      for (const [i, z] of BAYS.entries()) {
        if (i === BAYS.length - 1) continue;
        kit.at({ x: s * NAVE, y: FLOOR, z }, () => column(kit, SPRING - FLOOR, 0.62, false, false, random));
        circle(s * NAVE, z, 0.85, SPRING);
        // Arches over the aisles
        if (s === 1 && Math.abs(z - CRATER.z) < 5) continue;
        kit.at({ x: s * (NAVE + (HALF - NAVE) / 2), z }, () => arch(kit, (HALF - NAVE) / 2 - 0.6, SPRING, 9.9, 0.7, HALF - NAVE));
      }
    }
    for (const [i, z] of BAYS.entries()) {
      if (i === 1) continue;
      kit.at({ z }, () => arch(kit, NAVE - 0.62, SPRING, CROWN + 0.6, 0.9, NAVE * 2));
    }
    this.buildVault(kit, random);

    // Side walls, blown open on both sides so nobody is ever trapped in here
    const walls: Array<[number, number, number, number]> = [
      // side, from z, to z, height
      [-1, BACK, -6.5, EAVES], [-1, 0.5, 13.5, 9.5],
      [1, BACK, -8, EAVES], [1, 6, 13.5, 6.5],
    ];
    for (const [s, from, to, height] of walls) {
      const w = 1.25;
      const n = Math.max(1, Math.round((to - from) / w));
      for (let i = 0; i < n; i++) {
        const z = from + ((i + 0.5) / n) * (to - from);
        // Bitten off towards the breach
        const edge = Math.min(1, (from === BACK ? to - z : z - from) / 5);
        const h = height * (0.35 + 0.65 * edge ** 0.6) - (edge < 1 ? random() * 1.6 : random() * 0.25);
        kit.box('stone', WALL, s * HALF, h / 2, z, 1.5, h, (to - from) / n + 0.02);
      }
      box(s * HALF, (from + to) / 2, 1.5, to - from, height * 0.8);
      // Pilasters outside
      for (let z = from + 2; z < to - 1.5; z += 4) if (from === BACK || z > from + 4) kit.box('stone', TRIM, s * (HALF + 0.85), Math.min(height * 0.7, 8) / 2, z, 0.5, Math.min(height * 0.7, 8), 1.1);
    }

    this.buildSanctuary(kit, random);
    box(0, BACK, HALF * 2 + 1.5, 1.8, EAVES);
    box(0, -13.9, 3.2, 1.5, 1.7);

    this.buildRoof(kit, random);
    this.buildRubble(kit, random, box);
    this.buildGraves(kit, random);
    kit.build(materials, root);

    const sun = new PoiKit();
    sun.geo('glow', SUN.color, new THREE.SphereGeometry(SUN.radius, 28, 20));
    this.sun = sun.build(materials);
    this.sun.position.set(0, SUN.y, SUN.z);
    root.add(this.sun);

    // One light burns in the nave, the other stains the front of the temple from below
    this.lights = [];
    for (const [y, z, base, reach] of [[5, -12.2, 85, 52], [2.2, 26.5, 110, 50]]) {
      const light = new THREE.PointLight(new THREE.Color('#ff2a18'), base, reach, 1.35);
      light.position.set(0, y, z);
      root.add(light);
      this.lights.push({ light, base });
    }
    return root;
  }

  private buildFloor(kit: PoiKit, random: Random): void {
    kit.box('concrete', WALL, 0, FLOOR - 1.6, -1, HALF * 2 + 3, 3.2, FRONT - BACK + 5);
    // Worn steps along the front
    for (let s = 1; s <= 2; s++) kit.box('concrete', WALL, 0, FLOOR - 1.6 - s * 0.09, FRONT + 1.6 + s * 0.5, HALF * 2 + 3 + s, 3.2, 1.2);
    for (let i = 0; i < 26; i++) {
      kit.box('concrete', TRIM, (random() - 0.5) * 24, FLOOR + 0.02, BACK + 4 + random() * 32, 1.2 + random() * 1.4, 0.1, 1.2 + random() * 1.4, { ry: random() < 0.7 ? 0 : random(), rx: (random() - 0.5) * 0.06, rz: (random() - 0.5) * 0.06 });
    }
  }

  private buildPediment(kit: PoiKit, random: Random): void {
    const z = FRONT;
    // Architrave, frieze and cornice, gone above the broken column
    kit.box('stone', TRIM, 0, PORTICO_H + 0.45, z, HALF * 2 + 1, 0.9, 2.4);
    kit.box('stone', WALL, 0, PORTICO_H + 1.35, z, HALF * 2 + 0.6, 0.95, 2.1);
    kit.box('stone', TRIM, -0.5, EAVES - 0.4, z, HALF * 2 + 2.6, 0.5, 3.4);
    for (let x = -HALF; x <= HALF; x += 2) {
      for (const o of [-0.26, 0, 0.26]) kit.box('stone', TRIM, x + o, PORTICO_H + 1.38, z + 1.1, 0.17, 0.85, 0.16);
      kit.box('stone', TRIM, x, EAVES - 0.75, z + 1.35, 0.8, 0.22, 0.5);
    }
    // The gable, its top shot to pieces
    const gable = new THREE.Shape();
    const slope = (x: number): number => (RIDGE - EAVES) * (1 - Math.abs(x) / (HALF + 0.6));
    gable.moveTo(-HALF - 0.6, 0);
    gable.lineTo(HALF + 0.6, 0);
    for (let x = HALF; x > -HALF; x -= 0.8 + random() * 0.5) {
      const bite = x > 0.5 && x < 8.5 ? 1.2 + random() * 1.9 : Math.abs(x) < 3.5 ? random() * 1.1 : random() * 0.18;
      gable.lineTo(x, Math.max(0.1, slope(x) - bite));
      gable.lineTo(x - 0.35, Math.max(0.1, slope(x - 0.35) - bite * (0.6 + random() * 0.6)));
    }
    gable.closePath();
    kit.at({ y: EAVES - 0.15, z: z - 0.35 }, () => kit.slab('stone', WALL, gable, 1.3));
    kit.beam('stone', TRIM, V(-HALF - 1.4, EAVES - 0.1, z + 0.1), V(-3.4, EAVES + slope(3.4) + 0.25, z + 0.1), 3, 0.55);
    kit.beam('stone', TRIM, V(HALF + 1.4, EAVES - 0.1, z + 0.1), V(8.8, EAVES + slope(8.8) + 0.25, z + 0.1), 3, 0.55);
    for (let i = 0; i < 15; i++) {
      const x = -4 + random() * 13;
      kit.chunk('stone', WALL, x, EAVES + Math.max(0.2, slope(x) - 1.3 * random()), z - 0.4 + (random() - 0.5) * 1.4, 0.3 + random() * 0.55, random, 0.9);
    }
    // Figures of the frieze, worn down to stumps
    for (let i = 0; i < 9; i++) {
      const x = -9.5 + i * 1.9;
      const h = Math.max(0.6, slope(x) * 0.55) * (x > 1 ? 0.5 : 0.9);
      kit.tube('stone', TRIM, [V(x, EAVES, z + 0.5), V(x + (random() - 0.5) * 0.3, EAVES + h * 0.7, z + 0.55), V(x, EAVES + h, z + 0.6)], [0.42, 0.3, 0.2], 6, 0.3, random);
    }
  }

  /** The wall above one row of the crypt's columns, resting on round arches. Runs along z at x = 0. */
  private buildArcade(kit: PoiKit): void {
    const wall = new THREE.Shape();
    const first = BAYS[0];
    const last = BAYS[BAYS.length - 1];
    const foot = 0.62;
    wall.moveTo(-first - foot, SPRING);
    for (let i = 0; i < BAYS.length - 1; i++) {
      const a = -BAYS[i] + foot;
      const b = -BAYS[i + 1] - foot;
      wall.lineTo(a, SPRING);
      wall.absarc((a + b) / 2, SPRING, (b - a) / 2, Math.PI, 0, true);
    }
    wall.lineTo(-last + foot, SPRING);
    wall.lineTo(-last + foot, CROWN);
    // The crater has taken a bite out of it
    wall.lineTo(1.5, CROWN);
    wall.lineTo(0.6, 10.4);
    wall.lineTo(-2.4, 9.9);
    wall.lineTo(-4.6, 10.8);
    wall.lineTo(-first - foot, CROWN - 0.5);
    wall.closePath();
    kit.at({ ry: Math.PI / 2 }, () => kit.slab('stone', WALL, wall, 1.05, 10));
  }

  /** The barrel vault over the nave, whole at the back and torn open towards the front. */
  private buildVault(kit: PoiKit, random: Random): void {
    const r = NAVE - 0.3;
    const at = (a: number, z: number): THREE.Vector3 => V(Math.cos(a) * r, SPRING + 0.35 + Math.sin(a) * r, z);
    const across = 12;
    const step = 1.15;
    for (let z = BAYS[BAYS.length - 1]; z < BAYS[0]; z += step) {
      for (let i = 0; i < across; i++) {
        const a = (i / across) * Math.PI;
        const mid = at(a + Math.PI / across / 2, z + step / 2);
        const hole = Math.hypot(mid.x - CRATER.x * 0.5, mid.z - CRATER.z) / CRATER.radius;
        if (hole < 0.55 + random() * 0.5) continue;
        const b = ((i + 1) / across) * Math.PI;
        // Seen from below, and with a top so no light shows through from above
        kit.quad('stone', WALL, at(a, z), at(b, z), at(b, z + step), at(a, z + step));
        kit.quad('stone', ROOF, at(a, z).setY(at(a, z).y + 0.35), at(a, z + step).setY(at(a, z + step).y + 0.35), at(b, z + step).setY(at(b, z + step).y + 0.35), at(b, z).setY(at(b, z).y + 0.35));
      }
    }
    // Ceilings of the aisles
    for (const s of [-1, 1]) {
      for (let z = BACK + 1; z < BAYS[0]; z += 2) {
        for (let k = 0; k < 3; k++) {
          const x = s * (NAVE + 1.7 + k * 2.9);
          if (Math.hypot(x - CRATER.x, z - CRATER.z) < CRATER.radius * (0.9 + random() * 0.25)) continue;
          kit.box('stone', WALL, x, 10, z + 1, 2.9, 0.4, 2);
        }
      }
    }
  }

  private buildSanctuary(kit: PoiKit, random: Random): void {
    // Back wall with a round niche, and the sun in front of it
    const wall = new THREE.Shape();
    wall.moveTo(-HALF - 0.7, -0.5);
    wall.lineTo(HALF + 0.7, -0.5);
    wall.lineTo(HALF + 0.7, EAVES);
    wall.lineTo(0, RIDGE);
    wall.lineTo(-HALF - 0.7, EAVES);
    wall.closePath();
    kit.at({ z: BACK }, () => kit.slab('stone', WALL, wall, 1.6));
    const niche = new THREE.Shape();
    niche.moveTo(-4.3, 0);
    niche.lineTo(-4.3, SPRING);
    niche.absarc(0, SPRING, 4.3, Math.PI, 0, true);
    niche.lineTo(4.3, 0);
    niche.lineTo(3.5, 0);
    niche.lineTo(3.5, SPRING);
    niche.absarc(0, SPRING, 3.5, 0, Math.PI, false);
    niche.lineTo(-3.5, 0);
    niche.closePath();
    kit.at({ z: BACK + 1.05 }, () => kit.slab('stone', TRIM, niche, 0.7, 14));
    // Sarcophagi in the aisles and the altar
    const tomb = (x: number, z: number, w: number, d: number): void => {
      kit.box('stone', TRIM, x, FLOOR + 0.12, z, w + 0.4, 0.24, d + 0.4);
      kit.box('stone', SHAFT, x, FLOOR + 0.75, z, w, 1.1, d);
      kit.box('stone', TRIM, x, FLOOR + 1.38, z, w + 0.35, 0.22, d + 0.35, { ry: (random() - 0.5) * 0.08 });
    };
    tomb(0, -13.9, 3, 1.3);
    tomb(-9.6, BACK + 2.4, 3, 1.4);
    tomb(9.6, BACK + 2.4, 3, 1.4);
  }

  private buildRoof(kit: PoiKit, random: Random): void {
    const rise = RIDGE - EAVES;
    const run = HALF + 1;
    const tilt = Math.atan2(rise, run);
    const length = Math.hypot(rise, run);
    const rows = 8;
    const step = 1.7;
    for (const s of [-1, 1]) {
      for (let z = BACK; z < FRONT - 1.5; z += step) {
        for (let i = 0; i < rows; i++) {
          const t = (i + 0.5) / rows;
          const x = s * run * (1 - t);
          const hole = Math.hypot(x - CRATER.x, (z - CRATER.z) * 0.85) / (CRATER.radius * 1.25);
          if (hole < 0.75 + random() * 0.45 || random() < 0.03) continue;
          kit.box('stone', ROOF, x, EAVES + rise * t + (random() - 0.5) * 0.12, z + step / 2, length / rows + 0.12, 0.24, step - 0.06, { rz: -s * tilt });
        }
      }
      // Rafters stick out into the hole
      for (let z = BACK + 2; z < FRONT - 2; z += 2.9) {
        const near = Math.abs(z - CRATER.z) < CRATER.radius;
        const reach = near && s === 1 ? 0.25 + random() * 0.4 : near ? 0.6 + random() * 0.4 : 1;
        kit.beam('wood', WOOD, V(s * run, EAVES - 0.2, z), V(s * run * (1 - reach), EAVES - 0.2 + rise * reach, z), 0.34, 0.42);
      }
    }
  }

  private buildRubble(kit: PoiKit, random: Random, solid: (x: number, z: number, w: number, d: number, top: number) => void): void {
    // Under the crater and out through the breach on the right
    for (let i = 0; i < 90; i++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * 7.5;
      const x = CRATER.x + 6 + Math.cos(a) * r * 1.1;
      const z = CRATER.z - 3 + Math.sin(a) * r;
      kit.chunk('stone', random() < 0.4 ? TRIM : WALL, x, FLOOR * 0.5 + 0.05, z, 0.22 + random() * random() * 0.9, random, 0.6);
    }
    for (let i = 0; i < 40; i++) kit.chunk('stone', WALL, (random() - 0.5) * 34, 0.05, FRONT + 2 + random() * 9, 0.15 + random() * random() * 0.7, random, 0.6);
    // The column that fell out of the portico, in drums
    for (let i = 0; i < 4; i++) {
      const x = 12.5 + i * 2.5;
      const z = FRONT + 5 + i * 0.9;
      kit.at({ x, y: 0.7, z, ry: 0.35 + (random() - 0.5) * 0.3, rz: Math.PI / 2 + (random() - 0.5) * 0.12 }, () => shaft(kit, -1.05, 1.05, 0.9, 0.88, true));
    }
    solid(16.2, FRONT + 6.3, 9.8, 1.7, 1.5);
  }

  /** The three-barred crosses of `Grave Sites.jpg`, on either side of the way in. */
  private buildGraves(kit: PoiKit, random: Random): void {
    for (let i = 0; i < 40; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (7 + random() * 21);
      const z = 27 + random() * 11 - Math.abs(x) * 0.45;
      if (z < FRONT + 4 || (x > 9 && z < FRONT + 10)) continue;
      const size = 0.8 + random() * 0.6;
      kit.at({ x, z, ry: (random() - 0.5) * 0.7, rx: (random() - 0.5) * 0.36, rz: (random() - 0.5) * 0.42, scale: size }, () => {
        kit.box('wood', '#8a796c', 0, 0.75, 0, 0.17, 2.1, 0.15);
        kit.box('wood', '#8a796c', 0, 1.3, 0.05, 1.15, 0.17, 0.12);
        if (random() < 0.7) kit.box('wood', '#8a796c', 0, 1.58, 0.05, 0.55, 0.14, 0.11);
        if (random() < 0.75) kit.box('wood', '#8a796c', 0, 0.72, 0.05, 0.8, 0.15, 0.11, { rz: 0.5 });
      });
      if (random() < 0.5) kit.chunk('mud', '#8a7668', x, -0.12, z + 0.9, 0.75, random, 0.4);
    }
  }

  public update(elapsed: number): void {
    const pulse = 0.93 + Math.sin(elapsed * 1.1) * 0.07;
    for (const l of this.lights) l.light.intensity = l.base * pulse;
    if (this.sun) this.sun.position.y = SUN.y + Math.sin(elapsed * 0.7) * 0.12;
  }
}

/** A shaft along y, with flutes if it is meant to be seen from outside. */
function shaft(kit: PoiKit, from: number, to: number, foot: number, top: number, fluted: boolean): void {
  const flutes = 16;
  const g = new THREE.CylinderGeometry(top, foot, to - from, fluted ? flutes * 2 : 14, 1);
  if (fluted) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const k = Math.cos(a * flutes) > 0 ? 1 : 0.91;
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
    }
    g.computeVertexNormals();
  }
  g.translate(0, (from + to) / 2, 0);
  kit.geo('concrete', SHAFT, g);
}

/** A column `height` meters tall with a carved leaf capital, standing at the origin. */
function column(kit: PoiKit, height: number, radius: number, fluted: boolean, broken: boolean, random: Random): void {
  const r = radius;
  kit.box('concrete', TRIM, 0, r * 0.2, 0, r * 2.7, r * 0.4, r * 2.7);
  kit.ring('concrete', TRIM, r * 0.55, r * 1.02, r * 0.2, 14, 6);
  kit.ring('concrete', TRIM, r * 0.88, r * 0.94, r * 0.12, 14, 6);
  if (broken) {
    shaft(kit, r * 0.4, height, r, r * 0.92, fluted);
    for (let i = 0; i < 6; i++) kit.chunk('concrete', SHAFT, (random() - 0.5) * r * 1.2, height + random() * 0.3, (random() - 0.5) * r * 1.2, r * (0.3 + random() * 0.3), random, 1.1);
    return;
  }
  const cap = r * 2.3;
  const neck = height - cap;
  shaft(kit, r * 0.4, neck, r, r * 0.84, fluted);
  kit.ring('concrete', TRIM, neck, r * 0.86, r * 0.13, 14, 6);
  // Bell
  const bell = new THREE.CylinderGeometry(r * 1.12, r * 0.8, cap * 0.84, 12, 1);
  bell.translate(0, neck + cap * 0.42, 0);
  kit.geo('concrete', SHAFT, bell);
  // Two rows of leaves curling outward, then the scrolls under the corners
  for (const [row, count] of [[0, 8], [1, 8]] as const) {
    for (let i = 0; i < count; i++) {
      const a = ((i + row * 0.5) / count) * Math.PI * 2;
      const y = neck + cap * (0.04 + row * 0.3);
      const h = cap * 0.42;
      const p = (out: number, up: number, side: number): THREE.Vector3 =>
        V(Math.cos(a) * r * out - Math.sin(a) * r * side, y + up * h, Math.sin(a) * r * out + Math.cos(a) * r * side);
      const base = 0.84 + row * 0.1;
      kit.quad('concrete', SHAFT, p(base, 0, -0.26), p(base + 0.16, 0.75, -0.3), p(base + 0.16, 0.75, 0.3), p(base, 0, 0.26));
      kit.quad('concrete', SHAFT, p(base + 0.16, 0.75, -0.3), p(base + 0.44, 1, -0.13), p(base + 0.44, 1, 0.13), p(base + 0.16, 0.75, 0.3));
      kit.quad('concrete', SHAFT, p(base + 0.44, 1, -0.13), p(base + 0.46, 0.78, -0.05), p(base + 0.46, 0.78, 0.05), p(base + 0.44, 1, 0.13));
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const c = V(Math.cos(a) * r * 1.36, neck + cap * 0.72, Math.sin(a) * r * 1.36);
    const side = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(r * 0.2);
    kit.tube('concrete', TRIM, [c.clone().sub(side), c.clone().add(side)], [r * 0.27, r * 0.27], 8);
  }
  kit.box('concrete', TRIM, 0, neck + cap * 0.9, 0, r * 2.75, cap * 0.2, r * 2.75);
}

/** A round arch across x with the wall above it: `radius` wide on each side, springing at `from`, filled up to `top`. */
function arch(kit: PoiKit, radius: number, from: number, top: number, depth: number, width: number): void {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, from);
  s.lineTo(-radius, from);
  s.absarc(0, from, radius, Math.PI, 0, true);
  s.lineTo(width / 2, from);
  s.lineTo(width / 2, top);
  s.lineTo(-width / 2, top);
  s.closePath();
  kit.slab('stone', TRIM, s, depth, 12);
}
