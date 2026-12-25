import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { SharedPropAssets } from '../props';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';
import { RoadsidePoi } from './roadsidePoi';

interface TurningDish {
  head: THREE.Group;
  yaw: number;
  phase: number;
}

const STEEL = '#8d827d';
const PALE = '#a99c95';
const DARK = '#5d5552';
const CONCRETE = '#7f7a7a';

/** Sizes of the biggest dish, in meters. The others are scaled down. */
const DISH = { radius: 17.5, depth: 4.6, solid: 0.56, ribs: 36, rings: 6 };
/** Height of the joint the dish tips on. */
const JOINT = 20.5;
/** Radians the dishes tip away from the zenith. All of them listen to the same thing. */
const TILT = 0.56;
const DISHES = [
  { x: 1, z: 3, scale: 1, yaw: 0.2, tilt: TILT },
  { x: -27, z: -12, scale: 0.72, yaw: -0.65, tilt: TILT + 0.12 },
  { x: 25, z: -17, scale: 0.68, yaw: 0.12, tilt: TILT + 0.06 },
];

/**
 * The Radar Array (`Radar Dish.jpg`): three open steel dishes tipped at the same patch of sky on machinery the size
 * of a house. What makes it is the silhouette, so the dishes are real lattice you can see the sky through.
 */
export class RadarArrayPOI extends RoadsidePoi {
  public readonly clearRadius = 42;
  protected readonly trailEnd = 24;

  private dishes: TurningDish[] = [];

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 77);
    const materials = new PoiMaterials(assets);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);

    this.dishes = [];
    for (const [i, d] of DISHES.entries()) {
      kit.at({ x: d.x, z: d.z, scale: d.scale }, () => buildPedestal(kit, i));
      const w = toWorld(d.x, d.z);
      collisions?.addCircle(w.x, w.z, 6.1 * d.scale, this.groundY + 24 * d.scale);

      const headKit = new PoiKit();
      buildHead(headKit, d.tilt, random);
      const head = headKit.build(materials);
      head.position.set(d.x, JOINT * d.scale, d.z);
      head.scale.setScalar(d.scale);
      root.add(head);
      this.dishes.push({ head, yaw: d.yaw, phase: i * 2.1 });

      // A work lamp left burning on the slab, under the machinery
      const light = new THREE.PointLight(new THREE.Color('#ff4a2c'), 34 * d.scale, 30 * d.scale, 1.4);
      light.position.set(d.x + 1.5 * d.scale, 2.6 * d.scale, d.z + 5.6 * d.scale);
      root.add(light);
    }

    // The stair up to the first gallery
    kit.at({ x: DISHES[0].x, z: DISHES[0].z }, () => buildStair(kit));

    kit.at({ x: -13, z: 20, ry: 0.22 }, () => buildBunker(kit, random));
    const b = toWorld(-13, 20);
    collisions?.addBox(b.x, b.z, 10.4, 7.2, this.yaw + 0.22, this.groundY + 4);

    // Cables run along the ground from the bunker to every dish
    for (const d of DISHES) {
      for (const o of [-0.35, 0, 0.35]) {
        const pts = Array.from({ length: 9 }, (_, i) => {
          const t = i / 8;
          return V(-12 + (d.x + 12) * t + Math.sin(t * 7 + o * 4) * 1.1 + o, 0.05, 17 + (d.z - 17) * t + Math.cos(t * 5 + o * 3) * 0.8);
        });
        kit.tube('cloth', '#1c1918', pts, pts.map(() => 0.09), 5);
      }
    }
    this.buildFence(kit, random);
    for (let i = 0; i < 12; i++) {
      const a = random() * 6.28;
      const r = 13 + random() * 22;
      kit.at({ x: Math.cos(a) * r, y: 0.05, z: Math.sin(a) * r, ry: random() * 6 }, () => {
        if (i % 3 === 0) kit.tube('metal', STEEL, [V(-1.6, 0.4, 0), V(1.6, 0.4, 0)], [0.45, 0.45], 10);
        else kit.box('wood', '#8c7a6b', 0, 0.35, 0, 1.4, 0.8, 0.9);
      });
    }
    kit.build(materials, root);
    return root;
  }

  /** What is left of the fence: leaning posts and slack wire. */
  private buildFence(kit: PoiKit, random: Random): void {
    let last: THREE.Vector3 | null = null;
    for (let i = 0; i <= 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      // Down where the trail comes in, and wherever else it has rusted through
      if (Math.cos(a) > 0.93 || random() < 0.16) {
        last = null;
        continue;
      }
      const foot = V(Math.sin(a) * 38, -0.3, Math.cos(a) * 38);
      const top = foot.clone().add(V((random() - 0.5) * 0.9, 2.7 + random() * 0.3, (random() - 0.5) * 0.9));
      kit.beam('concrete', CONCRETE, foot, top, 0.16);
      if (last) for (const h of [0.35, 0.65, 0.95]) kit.cable(last.clone().setY(last.y * h), top.clone().setY(top.y * h), 0.12 + random() * 0.25, 5);
      last = top;
    }
  }

  public update(elapsed: number): void {
    // A slow search, all of them together
    for (const d of this.dishes) d.head.rotation.y = d.yaw + Math.sin(elapsed * 0.07) * 0.3 + Math.sin(elapsed * 0.19 + d.phase) * 0.03;
  }
}

/** Slab, splayed legs, the cone hanging between them, and the drum with its galleries. */
function buildPedestal(kit: PoiKit, index: number): void {
  kit.box('concrete', CONCRETE, 0, -1.6, 0, 11.6, 4.8, 11.6);
  kit.box('concrete', '#8d8787', 0, 0.85, 0, 10.2, 0.3, 10.2);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const c = V(Math.cos(a), 0, Math.sin(a));
    const foot = c.clone().multiplyScalar(6).setY(0.9);
    const knee = c.clone().multiplyScalar(3.2).setY(8.4);
    kit.tube('metal', PALE, [foot, knee], [0.38, 0.32], 7);
    kit.box('metal', DARK, foot.x, 1.05, foot.z, 1.4, 0.3, 1.4);
    // Each leg is braced against its neighbours
    const b = a + Math.PI / 2;
    const n = V(Math.cos(b), 0, Math.sin(b));
    kit.beam('metal', STEEL, foot.clone().lerp(knee, 0.12), n.clone().multiplyScalar(3.2).setY(8.4), 0.2);
    kit.beam('metal', STEEL, foot.clone().lerp(knee, 0.62), n.clone().multiplyScalar(6).lerp(n.clone().multiplyScalar(3.2), 0.62).setY(5.55), 0.18);
  }
  // The cone and the shaft down into the slab
  kit.tube('metal', DARK, [V(0, 0.9, 0), V(0, 2.4, 0), V(0, 8.2, 0)], [0.55, 0.7, 3.1], 14);
  kit.tube('metal', STEEL, [V(0, 8.1, 0), V(0, 13.6, 0)], [3.35, 3.15], 18);
  kit.tube('metal', STEEL, [V(0, 13.6, 0), V(0, 16.4, 0)], [2.7, 2.6], 18);
  for (const [y, r] of [[8.3, 3.6], [10.9, 3.45], [13.6, 3.4], [16.3, 3]]) kit.ring('metal', DARK, y, r, 0.17, 18, 4);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    kit.beam('metal', DARK, V(Math.cos(a) * 3.38, 8.3, Math.sin(a) * 3.38), V(Math.cos(a) * 3.22, 13.5, Math.sin(a) * 3.22), 0.22);
  }
  // Galleries, each a bit of a different turn around the drum
  for (const [i, y] of [8.5, 11.4, 14.2].entries()) gallery(kit, y, 5.1, i * 0.7 + index, i === 0 ? 1 : 0.62);
  // Ladder from gallery to gallery
  for (const x of [-0.25, 0.25]) kit.beam('metal', PALE, V(x, 8.5, -3.75), V(x, 15.4, -3.75), 0.07);
  for (let y = 8.8; y < 15.3; y += 0.45) kit.beam('metal', PALE, V(-0.25, y, -3.75), V(0.25, y, -3.75), 0.05);
  // Turntable
  kit.tube('metal', DARK, [V(0, 16.4, 0), V(0, 17.3, 0)], [3.5, 3.5], 20);
}

/** A walkway with a railing around `share` of the drum. */
function gallery(kit: PoiKit, y: number, radius: number, from: number, share: number): void {
  const n = 16;
  const steps = Math.round(n * share);
  const at = (i: number, r: number, h: number): THREE.Vector3 => {
    const a = from + (i / n) * Math.PI * 2;
    return V(Math.cos(a) * r, y + h, Math.sin(a) * r);
  };
  for (let i = 0; i < steps; i++) {
    kit.quad('metal', DARK, at(i, 3, 0), at(i + 1, 3, 0), at(i + 1, radius, 0), at(i, radius, 0));
    kit.quad('metal', DARK, at(i, radius, -0.18), at(i + 1, radius, -0.18), at(i + 1, 3, -0.18), at(i, 3, -0.18));
    kit.beam('metal', STEEL, at(i, radius, -0.09), at(i + 1, radius, -0.09), 0.14, 0.24);
    for (const h of [0.6, 1.15]) kit.beam('metal', PALE, at(i, radius, h), at(i + 1, radius, h), 0.07);
    kit.beam('metal', PALE, at(i, radius, 0), at(i, radius, 1.15), 0.08);
    if (i % 2 === 0) kit.beam('metal', STEEL, at(i, radius - 0.2, -0.1), at(i, 3.2, -1.7), 0.14);
  }
  if (share < 1) kit.beam('metal', PALE, at(steps, radius, 0), at(steps, radius, 1.15), 0.08);
}

/** `Stairs Leading somewhere.jpg`: two flights of open steps between bent railings. */
function buildStair(kit: PoiKit): void {
  const a = V(8.6, 0, 8.4);
  const b = V(4.1, 8.5, 2.6);
  const run = b.clone().sub(a);
  const side = V(run.z, 0, -run.x).normalize().multiplyScalar(0.75);
  for (const s of [-1, 1]) {
    const o = side.clone().multiplyScalar(s);
    kit.beam('metal', STEEL, a.clone().add(o), b.clone().add(o), 0.14, 0.42);
    for (const h of [0.6, 1.1]) kit.beam('metal', PALE, a.clone().add(o).setY(h), b.clone().add(o).setY(b.y + h), 0.08);
    for (let i = 0; i <= 6; i++) {
      const p = a.clone().addScaledVector(run, i / 6).add(o);
      kit.beam('metal', PALE, p, p.clone().add(V(0, 1.1, 0)), 0.08);
    }
  }
  for (let i = 0; i < 26; i++) {
    const p = a.clone().addScaledVector(run, (i + 0.5) / 26);
    kit.beam('metal', PALE, p.clone().add(side), p.clone().sub(side), 0.32, 0.06);
  }
}

/** Everything that turns, around the joint at the origin. The dish leans towards -x. */
function buildHead(kit: PoiKit, tilt: number, random: Random): void {
  // Two bent arms, and the motor housings on them
  for (const s of [-1, 1]) {
    const pts = [V(0, -3.2, s * 2.4), V(1.1, -2, s * 2.75), V(1.5, -0.6, s * 2.6), V(0.6, 0.6, s * 2.3)];
    kit.tube('metal', DARK, pts, [1.05, 1.15, 1.05, 0.95], 8);
    kit.tube('metal', STEEL, [V(0.3, 0.2, s * 3.6), V(0.3, 0.2, s * 1.4)], [1.25, 1.25], 14);
    kit.tube('metal', DARK, [V(2.6, -2.2, s * 1.6), V(2.6, 0.4, s * 1.6)], [0.8, 0.7], 10);
  }
  kit.tube('metal', DARK, [V(0.3, 0.2, -3), V(0.3, 0.2, 3)], [0.7, 0.7], 12);
  // Counterweight
  kit.box('metal', DARK, 3.7, -0.8, 0, 2.4, 2.8, 3.4, { rz: -tilt });

  kit.at({ rz: tilt }, () => {
    const { radius, depth, solid, ribs, rings } = DISH;
    const y0 = 1.5;
    const bowl = (t: number, a: number, lift = 0): THREE.Vector3 => V(Math.cos(a) * radius * t, y0 + depth * t * t + lift, Math.sin(a) * radius * t);
    // Hub under the bowl
    kit.tube('metal', DARK, [V(0, 0.1, 0), V(0, y0 + 0.2, 0)], [1.9, 3.4], 16);

    // Plated in the middle, seen from both sides
    const plates = 5;
    for (let k = 0; k < plates; k++) {
      const t0 = (k / plates) * solid;
      const t1 = ((k + 1) / plates) * solid;
      for (let i = 0; i < ribs; i++) {
        const a0 = (i / ribs) * Math.PI * 2;
        const a1 = ((i + 1) / ribs) * Math.PI * 2;
        const tint = random() < 0.12 ? DARK : STEEL;
        kit.quad('skin', tint, bowl(t0, a1), bowl(t0, a0), bowl(t1, a0), bowl(t1, a1));
      }
    }
    // Open lattice further out, with panels missing or left behind
    for (let k = 0; k <= rings; k++) {
      const t = solid + (1 - solid) * (k / rings);
      const thick = k === rings ? 0.36 : k === 0 ? 0.26 : 0.13;
      for (let i = 0; i < ribs; i++) {
        const a0 = (i / ribs) * Math.PI * 2;
        const a1 = ((i + 1) / ribs) * Math.PI * 2;
        kit.beam('metal', k === rings ? PALE : STEEL, bowl(t, a0), bowl(t, a1), thick);
        if (k < rings && random() < 0.05) {
          const t1 = solid + (1 - solid) * ((k + 1) / rings);
          kit.quad('skin', DARK, bowl(t, a1), bowl(t, a0), bowl(t1, a0), bowl(t1, a1));
        }
      }
    }
    for (let i = 0; i < ribs; i++) {
      const a = (i / ribs) * Math.PI * 2;
      const big = i % 6 === 0;
      kit.beam('metal', STEEL, bowl(solid, a), bowl(0.78, a), big ? 0.28 : 0.12);
      kit.beam('metal', STEEL, bowl(0.78, a), bowl(1, a), big ? 0.28 : 0.12);
      if (!big) continue;
      // The heavy trusses behind it, and the blocks where they grip the rim
      const root = V(Math.cos(a) * 2.6, 0.2, Math.sin(a) * 2.6);
      const mid = bowl(0.55, a, -1.5);
      kit.beam('metal', DARK, root, mid, 0.34);
      kit.beam('metal', DARK, mid, bowl(0.98, a, -0.25), 0.3);
      for (const t of [0.3, 0.55, 0.78]) kit.beam('metal', DARK, bowl(t, a), root.clone().lerp(mid, Math.min(1, t / 0.55)).lerp(bowl(0.98, a, -0.25), Math.max(0, (t - 0.55) / 0.43)), 0.16);
      kit.at({ x: Math.cos(a) * radius, y: y0 + depth, z: Math.sin(a) * radius, ry: -a }, () => kit.box('metal', DARK, 0, 0, 0, 1.1, 1.5, 0.9));
    }

    // The long spike in the middle and the lattice booms that hold it
    const tip = V(0, y0 + 15.5, 0);
    kit.tube('metal', DARK, [V(0, y0, 0), V(0, y0 + 9, 0), tip, V(0, y0 + 20, 0)], [0.75, 0.5, 0.3, 0.03], 8);
    kit.tube('metal', STEEL, [V(0, y0 + 11.6, 0), V(0, y0 + 13.6, 0)], [0.95, 0.6], 10);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      latticeBoom(kit, bowl(0.8, a), V(0, y0 + 13.4, 0), 0.5);
    }
  });
}

/** A three-sided truss from a to b. */
function latticeBoom(kit: PoiKit, a: THREE.Vector3, b: THREE.Vector3, width: number): void {
  const dir = b.clone().sub(a).normalize();
  const u = V(0, 1, 0).cross(dir).normalize();
  const v = dir.clone().cross(u);
  const corner = (t: number, k: number): THREE.Vector3 => {
    const w = width * (1 - t * 0.55);
    const ang = (k / 3) * Math.PI * 2;
    return a.clone().lerp(b, t).addScaledVector(u, Math.cos(ang) * w).addScaledVector(v, Math.sin(ang) * w);
  };
  const n = 9;
  for (let k = 0; k < 3; k++) {
    kit.beam('metal', PALE, corner(0, k), corner(1, k), 0.12);
    for (let i = 0; i < n; i++) kit.beam('metal', STEEL, corner(i / n, k), corner((i + 1) / n, (k + 1) % 3), 0.07);
  }
}

function buildBunker(kit: PoiKit, random: Random): void {
  kit.box('concrete', CONCRETE, 0, 1.2, 0, 10, 4.6, 6.8);
  kit.box('concrete', '#8d8787', 0, 3.7, 0, 11.2, 0.55, 8);
  kit.box('concrete', '#8d8787', 0, 4.1, 0, 7, 0.4, 5);
  // Door and firing slits
  kit.box('metal', DARK, 2.6, 1.2, 3.42, 1.5, 2.5, 0.16);
  kit.box('concrete', '#8d8787', 2.6, 2.6, 3.55, 2.1, 0.35, 0.5);
  for (const x of [-3.4, -0.9]) {
    kit.box('cloth', '#0b0908', x, 2.25, 3.42, 1.6, 0.34, 0.1);
    kit.box('concrete', '#8d8787', x, 2.55, 3.55, 2, 0.2, 0.45);
  }
  for (let i = 0; i < 9; i++) kit.box('mud', '#a8967f', -4.6 + i * 0.95, 0.28, 4.1 + (i % 2) * 0.15, 0.95, 0.42, 0.55, { ry: (random() - 0.5) * 0.3 });
  // Mast with its stays
  kit.tube('metal', STEEL, [V(-3.4, 4.2, -1.4), V(-3.4, 12, -1.4)], [0.12, 0.05], 5);
  for (const [x, z] of [[-5, 3.6], [4.6, -1.4], [-5, -3.6]]) kit.cable(V(-3.4, 11, -1.4), V(x, 4, z), 0.15);
  for (const y of [8.5, 9.6, 10.7]) kit.beam('metal', STEEL, V(-4.3, y, -1.4), V(-2.5, y, -1.4), 0.06);
}
