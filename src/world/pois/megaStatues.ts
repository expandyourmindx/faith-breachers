import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { PoiSlot } from './poiAllocator';
import { PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';

export interface MegaStatuesBird {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  zOff: number;
  yBase: number;
  speed: number;
  flapPhase: number;
}

const ROBE = '#8b7f78';
const HOOD = '#83776f';
const VOID = '#0b0807';
const SKULL = '#8a7461';
const HAND = '#5f4f43';

/** Giants per side, and meters between them. */
const COUNT = 6;
const SPACING = 64 / COUNT;
/** The robes stand this far from the middle of the floor. Their backs come down where the collider ends. */
const FRONT_X = 9.9;
const BACK_X = 21.4;
/** How far their shoulders lean in over the player. */
const LEAN = 2.9;

interface Giant {
  z: number;
  /** Height of the shoulders. */
  top: number;
  hands: boolean;
}

/**
 * The Mega Statues (`Mega Statues.jpg`): two rows of hooded giants whose robes have grown together into walls of
 * folds. They bend over whoever walks between them, and only their skulls and hands come out of the stone.
 */
export class MegaStatuesPOI {
  public readonly center: Vec2;
  public readonly entrance: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2; // Unit vector from center -> entrance (out the mouth)
  public readonly yaw: number;
  public readonly length = 64;
  public readonly corridorHalfWidth = 9.0; // 18m wide canyon floor between the robes
  public groundY: number;

  public birds: MegaStatuesBird[] = [];
  public emberLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];

  constructor(slot: PoiSlot) {
    this.center = slot.center;
    this.roadLink = slot.roadLink;

    const dx = this.roadLink.x - this.center.x;
    const dz = this.roadLink.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);

    this.entrance = {
      x: this.center.x + this.forward.x * (this.length * 0.5),
      z: this.center.z + this.forward.z * (this.length * 0.5),
    };

    this.groundY = slot.groundY;
  }

  /** Returns true if (x, z) is inside the Mega Statues canyon/plaza footprint */
  public isInside(x: number, z: number, margin = 0): boolean {
    const dx = x - this.center.x;
    const dz = z - this.center.z;
    const along = dx * this.forward.x + dz * this.forward.z;
    const perp = Math.abs(-dx * this.forward.z + dz * this.forward.x);
    return Math.abs(along) <= this.length * 0.5 + 8 + margin && perp <= this.corridorHalfWidth + 16 + margin;
  }

  /** Whether (x, z) lies in the robes to either side of the corridor. */
  public inRobes(x: number, z: number): boolean {
    const dx = x - this.center.x;
    const dz = z - this.center.z;
    const along = dx * this.forward.x + dz * this.forward.z;
    const perp = Math.abs(-dx * this.forward.z + dz * this.forward.x);
    return Math.abs(along) <= this.length / 2 + 2 && perp > this.corridorHalfWidth && perp < this.corridorHalfWidth + 16;
  }

  /** Returns 0..1 weight for the short worn spur trail linking the main road to the canyon mouth */
  public getSpurPathFactor(x: number, z: number): number {
    const vx = this.entrance.x - this.roadLink.x;
    const vz = this.entrance.z - this.roadLink.z;
    const len = Math.hypot(vx, vz) || 1;
    const ux = vx / len;
    const uz = vz / len;
    const px = x - this.roadLink.x;
    const pz = z - this.roadLink.z;
    const proj = px * ux + pz * uz;
    if (proj < -2 || proj > len + 6) return 0;
    const t = Math.max(0, Math.min(1, proj / len));
    const cx = this.roadLink.x + ux * (t * len);
    const cz = this.roadLink.z + uz * (t * len);
    const dist = Math.hypot(x - cx, z - cz);
    return 1.0 - smoothstep(2.4, 5.2, dist);
  }

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 921);
    const kit = new PoiKit();

    // Worn slabs, all but level: nothing here may trip a fast player
    const deep = this.length + 12;
    for (let i = 0; i < 12; i++) {
      kit.box('stone', '#8a7d74', 0, -1.05 - random() * 0.03, ((i + 0.5) / 12 - 0.5) * deep, this.corridorHalfWidth * 2 + 4, 2.4, deep / 12 - 0.06);
    }

    for (const side of [-1, 1]) {
      // Tallest at the far end, stepping down to the mouth, never in even steps
      const giants: Giant[] = Array.from({ length: COUNT }, (_, i) => ({
        z: -this.length / 2 + (i + 0.5) * SPACING,
        top: 40 - (i / (COUNT - 1)) * 15 + ((i + (side > 0 ? 1 : 0)) % 2 ? 3.2 : -2.2) + (random() - 0.5) * 3,
        hands: (i + (side > 0 ? 0 : 1)) % 3 === 1,
      }));
      this.buildRobes(kit, side, giants, random() * 50);
      for (const g of giants) {
        // Each stands facing the floor between them: its own +z points at the player
        kit.at({ x: side * FRONT_X, z: g.z, ry: (-side * Math.PI) / 2 }, () => {
          kit.at({ x: (random() - 0.5) * 1.2, y: g.top + 0.5, z: LEAN + 0.5, rx: 0.42 + random() * 0.2, ry: (random() - 0.5) * 0.5, rz: (random() - 0.5) * 0.22, scale: 1.12 + random() * 0.16 }, () => buildHead(kit, random));
          if (g.hands) prayingHands(kit, g.top);
        });
      }
      // One of them reaches across, over the way in
      if (side > 0) {
        const g = giants[1];
        kit.at({ x: side * FRONT_X, z: g.z, ry: (-side * Math.PI) / 2 }, () => reachingArm(kit, g.top));
      }

      const localX = side * (this.corridorHalfWidth + 6.2);
      const wx = this.center.x + localX * Math.cos(this.yaw);
      const wz = this.center.z - localX * Math.sin(this.yaw);
      collisions?.addBox(wx, wz, 13.0, this.length + 4, this.yaw, this.groundY + 45);
    }

    // Two fires on the floor, so the giants are lit from below
    this.emberLights = [];
    for (const [bx, bz] of [[-7.6, this.length / 2 - 1], [7.6, 5]]) {
      kit.at({ x: bx, z: bz }, () => {
        kit.tube('metal', '#5d5450', [V(0, 0, 0), V(0, 0.9, 0), V(0, 1.25, 0), V(0, 1.75, 0)], [0.55, 0.22, 0.5, 0.95], 10);
        for (let i = 0; i < 9; i++) kit.chunk(i % 3 ? 'mud' : 'glow', i % 3 ? '#2a2320' : '#c4501c', (random() - 0.5) * 1.1, 1.72, (random() - 0.5) * 1.1, 0.2 + random() * 0.14, random, 0.7);
      });
      const light = new THREE.PointLight(new THREE.Color('#ff7233'), 58, 60, 1.2);
      light.position.set(bx * 0.8, 3.4, bz);
      root.add(light);
      this.emberLights.push({ light, base: 58, phase: bx });
      const bWorldX = this.center.x + bx * Math.cos(this.yaw) + bz * Math.sin(this.yaw);
      const bWorldZ = this.center.z - bx * Math.sin(this.yaw) + bz * Math.cos(this.yaw);
      collisions?.addCircle(bWorldX, bWorldZ, 0.9, this.groundY + 2.2);
    }
    kit.build(new PoiMaterials(assets), root);

    // Crows circling between the hoods
    const birdGeo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      0, 0, 0.28, -0.75, 0.14, -0.2, 0, 0, -0.1,
      0, 0, 0.28, 0, 0, -0.1, 0.75, 0.14, -0.2,
    ]);
    birdGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const birdMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#090809'), side: THREE.DoubleSide });

    this.birds = [];
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(birdGeo, birdMat);
      mesh.scale.setScalar(1.0 + (i % 3) * 0.22);
      root.add(mesh);
      this.birds.push({
        mesh,
        angle: (i / 16) * Math.PI * 2,
        radius: 6 + (i % 5) * 2.2,
        zOff: ((i % 6) - 2.5) * 9.0,
        yBase: 34 + (i % 4) * 5,
        speed: 0.35 + (i % 3) * 0.08,
        flapPhase: i * 0.9,
      });
    }

    return root;
  }

  /**
   * The robes of one row as a single skin around all six: folds that run from the ground to the shoulders in front,
   * and rougher rock behind.
   */
  private buildRobes(kit: PoiKit, side: number, giants: Giant[], phase: number): void {
    const half = this.length / 2 + 1;
    const top = (z: number): number => {
      let best = 0;
      for (const g of giants) best = Math.max(best, g.top * (1 - 0.13 * Math.min(1.4, Math.abs(z - g.z) / (SPACING / 2)) ** 2.4));
      return best;
    };
    // How far a fold stands out, from 0 in the crease to 1
    const fold = (along: number, y: number): number => {
      const big = Math.abs(Math.sin(along * 0.62 + phase + Math.sin(y * 0.09 + along * 0.05) * 0.7)) ** 0.75;
      const small = Math.abs(Math.sin(along * 1.55 + phase * 2 + Math.sin(y * 0.16) * 0.5));
      return big * 0.68 + small * 0.32;
    };

    // Once around the row: in front finely, the rest coarsely. `out` points away from the rock
    const loop: Array<{ x: number; z: number; ox: number; oz: number; along: number }> = [];
    const line = (x0: number, z0: number, x1: number, z1: number, ox: number, oz: number, step: number): void => {
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step);
      for (let i = 0; i < n; i++) loop.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, ox, oz, along: 0 });
    };
    line(FRONT_X, -half, FRONT_X, half, -1, 0, 0.36);
    line(FRONT_X, half, BACK_X, half, 0, 1, 0.6);
    line(BACK_X, half, BACK_X, -half, 1, 0, 1.1);
    line(BACK_X, -half, FRONT_X, -half, 0, -1, 0.6);
    for (let i = 1; i < loop.length; i++) loop[i].along = loop[i - 1].along + Math.hypot(loop[i].x - loop[i - 1].x, loop[i].z - loop[i - 1].z);

    // Rows: share of the height, and how far the skin has closed over the shoulders
    const rows: Array<[number, number]> = [];
    for (let i = 0; i <= 20; i++) rows.push([(i / 20) * 0.95, 0]);
    rows.push([0.985, 0.22], [1, 0.55], [1.005, 1]);

    const count = loop.length;
    const pos = new Float32Array(count * rows.length * 3);
    const depth = new Float32Array(count * rows.length);
    let o = 0;
    for (const [v, close] of rows) {
      for (const p of loop) {
        const near = giants.reduce((best, g) => Math.min(best, Math.abs(p.z - g.z)), 99) / (SPACING / 2);
        const y = v * top(p.z);
        const front = p.ox < 0;
        const f = fold(p.along, y);
        // Deep at the hem, shallow over the shoulders. Each giant bulges a little out of the wall
        const stand = f * (0.95 - v * 0.45) + (front ? (1 - Math.min(1, near) ** 2) * (0.5 + v * 0.9) : 0) - 0.95;
        const lean = front ? -LEAN * v ** 2.6 : p.ox > 0 ? -8 * v ** 1.5 : -LEAN * v ** 2.6 * (1 - (p.x - FRONT_X) / (BACK_X - FRONT_X)) - 8 * v ** 1.5 * ((p.x - FRONT_X) / (BACK_X - FRONT_X));
        const x = p.x + lean + p.ox * stand;
        const z = p.z + p.oz * stand;
        const mid = 10.6;
        pos[o * 3] = side * (x + (mid - x) * close);
        pos[o * 3 + 1] = y - 0.5;
        pos[o * 3 + 2] = z + (Math.sign(z) * (half - 3) - z) * close * (p.oz ? 1 : 0);
        depth[o++] = f;
      }
    }
    const index: number[] = [];
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < count; i++) {
        const a = r * count + i;
        const b = r * count + ((i + 1) % count);
        const c = a + count;
        const d = b + count;
        if (side > 0) index.push(a, b, c, b, d, c);
        else index.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    // Creases hold the dark
    kit.geo('concrete', ROBE, g, depth.map((f) => 0.16 + f ** 1.4 * 0.95));
  }

  public update(dt: number, elapsed: number): void {
    for (const e of this.emberLights) {
      e.light.intensity = e.base * (0.8 + Math.sin(elapsed * 6.8 + e.phase) * 0.2);
    }

    for (const b of this.birds) {
      b.angle += b.speed * dt;
      const x = Math.cos(b.angle) * b.radius;
      const z = b.zOff + Math.sin(b.angle) * (b.radius * 0.7);
      const y = b.yBase + Math.sin(elapsed * 1.3 + b.flapPhase) * 1.4;
      b.mesh.position.set(x, y, z);

      const nx = Math.cos(b.angle + 0.1) * b.radius;
      const nz = b.zOff + Math.sin(b.angle + 0.1) * (b.radius * 0.7);
      b.mesh.lookAt(nx, y, nz);
      b.mesh.rotateZ(Math.sin(elapsed * 7.2 + b.flapPhase) * 0.22);
    }
  }
}

/** A hood with a skull deep inside it, looking along +z. */
function buildHead(kit: PoiKit, random: Random): void {
  const SIDES = 42;
  // From the hem of the hood to the back of the neck: where the ring is, how wide and high, how far it peaks
  const rings: Array<[number, number, number, number, number]> = [
    [2.5, 0.1, 2.5, 3.3, 0.5],
    [3.0, 0.15, 2.95, 3.75, 0.75],
    [2.6, 0.2, 3.35, 4.1, 0.9],
    [1.2, 0.1, 3.7, 4.2, 0.8],
    [-0.8, -0.5, 3.8, 3.9, 0.5],
    [-2.8, -1.9, 3.7, 3.4, 0.2],
    [-4.6, -3.8, 3.2, 2.8, 0],
  ];
  const hang = random() * 6;
  const point = (r: number, k: number, shrink = 1): THREE.Vector3 => {
    const [z, y, w, h, peak] = rings[r];
    const a = (k / SIDES) * Math.PI * 2;
    const up = Math.cos(a);
    // Below, the cloth falls straight down onto the chest
    const drop = up < 0 ? 1 + 0.35 * -up : 1;
    const crease = 1 + Math.sin(a * 7 + hang) * 0.05 * Math.min(1, 0.35 + r * 0.4);
    return V(Math.sin(a) * w * crease * shrink, y + (up * h * drop + peak * Math.max(0, up) ** 6) * crease * shrink, z);
  };
  const skinOf = (from: number, to: number, shrink: number, surface: 'concrete' | 'cloth', tint: string, inward: boolean): void => {
    const pos: number[] = [];
    const shades: number[] = [];
    const index: number[] = [];
    for (let r = from; r <= to; r++) for (let k = 0; k <= SIDES; k++) {
      pos.push(...point(r, k, shrink).toArray());
      // Inside, the light gives out within the first ring or two
      shades.push(inward ? [0.5, 0.3, 0.06, 0.01, 0][r] : 0.72 + Math.sin((k / SIDES) * Math.PI * 14 + hang) * 0.26);
    }
    for (let r = 0; r < to - from; r++) {
      for (let k = 0; k < SIDES; k++) {
        const a = r * (SIDES + 1) + k;
        const c = a + SIDES + 1;
        if (inward) index.push(a, c, a + 1, a + 1, c, c + 1);
        else index.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    kit.geo(surface, tint, g, shades);
  };
  skinOf(0, rings.length - 1, 1, 'concrete', HOOD, false);
  skinOf(0, 4, 0.94, 'concrete', HOOD, true);
  // The dark behind the skull
  for (let k = 0; k < SIDES; k++) kit.tri('cloth', VOID, V(0, 0, -1), point(4, k + 1, 0.95), point(4, k, 0.95));
  kit.at({ y: -0.35, z: 1.25, rx: 0.06, scale: 2.45 }, () => buildSkull(kit));
}

/** A skull about two units high, facing +z: a ball with its eyes, nose and cheeks pushed in. */
function buildSkull(kit: PoiKit): void {
  const COLS = 44;
  const ROWS = 34;
  const bump = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
  const pos: number[] = [];
  const shades: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const lat = (j / ROWS) * Math.PI;
    for (let i = 0; i <= COLS; i++) {
      const lon = (i / COLS) * Math.PI * 2;
      const y = Math.cos(lat);
      const x = Math.sin(lat) * Math.sin(lon);
      const z = Math.sin(lat) * Math.cos(lon);
      const ax = Math.abs(x);
      let r = 1;
      let h = 0;
      if (z > 0) {
        const eye = bump(ax, y, 0.35, -0.02, 0.17, 0.155);
        const nose = bump(ax, y, 0.05, -0.36, 0.09, 0.13);
        r -= eye * 0.5 + nose * 0.34;
        r += bump(ax, y, 0.32, 0.2, 0.3, 0.07) * 0.06 + bump(ax, y, 0.55, -0.25, 0.13, 0.09) * 0.09;
        r -= bump(ax, y, 0.55, -0.58, 0.14, 0.17) * 0.2;
        h = Math.max(eye, nose);
      }
      // Narrow, long face below the cheeks
      const low = Math.max(0, -y - 0.2) / 0.8;
      const wide = 0.86 - low * 0.26;
      pos.push(x * r * wide, y * r * (1 + low * 0.32), z * r * (z > 0 ? 0.92 - low * 0.02 : 1.1 - low * 0.5));
      // Black in the holes, dim towards the hood, stained below the cheeks
      const hole = (1 - Math.min(1, h * 1.75)) ** 1.5;
      const deep = Math.min(1, Math.max(0, z * 1.5 - 0.05));
      const stain = 0.78 + Math.sin(x * 9 + y * 4) * 0.08 + Math.sin(y * 17 + x * 5) * 0.08;
      const mouth = z > 0 ? 1 - 0.85 * bump(ax, y, 0, -0.71, 0.36, 0.1) : 1;
      shades.push(hole * mouth * deep * stain * (1 - Math.max(0, y - 0.25) * 0.75) * (1 - low * 0.35));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const index: number[] = [];
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i;
      const c = a + COLS + 1;
      index.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  g.setIndex(index);
  g.computeVertexNormals();
  kit.geo('bone', SKULL, g, shades);
  // Clenched teeth in a dark gap
  for (let i = -5; i <= 5; i++) {
    const a = i * 0.125;
    const [x, z] = [Math.sin(a) * 0.5, Math.cos(a) * 0.645];
    kit.box('bone', '#6b5848', x, -0.795, z, 0.052, 0.12, 0.05, { ry: a });
    kit.box('bone', '#57473a', x, -0.93, z - 0.035, 0.046, 0.11, 0.05, { ry: a });
  }
}

/** One long bony hand with its fingers along +y and its palm towards +x. `curl` bends the fingers, `spread` parts them. */
function hand(kit: PoiKit, curl: number, spread: number): void {
  kit.tube('bone', HAND, [V(0, -2.2, 0), V(0, -0.6, 0), V(0, 0.4, 0), V(0, 1.2, 0)], [0.42, 0.5, 0.72, 0.62], 9);
  for (let f = 0; f < 4; f++) {
    const z = (f - 1.5) * 0.4;
    const long = [2.5, 3, 2.85, 2.2][f];
    const pts = [V(0, 0.9, z * 0.85)];
    let a = 0;
    for (let k = 0; k < 3; k++) {
      a += curl * (0.7 + k * 0.4);
      const last = pts[k];
      pts.push(V(last.x + Math.sin(a) * long * 0.36, last.y + Math.cos(a) * long * 0.36, z * (1 + (k + 1) * spread)));
    }
    kit.tube('bone', HAND, pts, [0.25, 0.2, 0.17, 0.06], 6);
    // Knuckles
    for (const k of [1, 2]) kit.at({ x: pts[k].x, y: pts[k].y, z: pts[k].z }, () => kit.geo('bone', HAND, new THREE.IcosahedronGeometry(0.24, 1)));
  }
  kit.tube('bone', HAND, [V(0, -0.2, 0.5), V(0.25, 0.7, 1), V(0.35, 1.6, 0.95)], [0.27, 0.22, 0.07], 6);
}

/** Hands pressed together in front of the chest, out of two wide sleeves. */
function prayingHands(kit: PoiKit, top: number): void {
  const y = top * 0.74 - 1.5;
  for (const s of [-1, 1]) {
    kit.tube('concrete', HOOD, [V(s * 3.6, y + 2.4, 1.2), V(s * 3.4, y - 2.6, 2.5), V(s * 1.9, y - 2.4, 4), V(s * 0.75, y - 0.9, 5.1)], [1.5, 1.75, 1.6, 1.15], 12);
    // Cloth hanging from the forearm
    kit.tube('concrete', ROBE, [V(s * 2, y - 2.4, 3.8), V(s * 2.1, y - 6, 3), V(s * 2.2, y - 10.5, 2)], [1.3, 0.9, 0.25], 9);
    kit.at({ x: s * 0.42, y: y + 0.9, z: 5.3, rx: 0.3, rz: s * 0.14, ry: s > 0 ? Math.PI : 0, scale: 1.05 }, () => hand(kit, 0.05, -0.09));
  }
}

/** An arm stretched out over the gap, its hand hanging open. */
function reachingArm(kit: PoiKit, top: number): void {
  const y = top * 0.76;
  kit.tube('concrete', HOOD, [V(-3, y + 1.5, 0.5), V(-3.2, y - 0.6, 3.6), V(-3, y - 0.9, 7), V(-2.8, y - 0.7, 9.6)], [1.9, 1.85, 1.55, 1.25], 12);
  kit.tube('concrete', ROBE, [V(-3, y - 1.2, 8.6), V(-3, y - 4.6, 7.6), V(-3, y - 9, 6)], [1.2, 0.8, 0.2], 9);
  kit.at({ x: -2.8, y: y - 0.9, z: 11.4, rx: 1.75, ry: 0, scale: 1.1 }, () => kit.at({ ry: -Math.PI / 2 }, () => hand(kit, 0.3, 0.09)));
}
