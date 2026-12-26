import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import type { ObeliskPathLayout } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { buildMachineCabinet } from '../statMachine';
import { GRAVES } from '../terrainConfig';
import type { WorldParams } from '../types';
import { deadFigure, POSES, rag } from './deadFigures';
import type { PoiSlot } from './poiAllocator';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';
import { RoadsidePoi } from './roadsidePoi';

const WOOD = '#8a796c';
const WOOD_DARK = '#6b5c51';
const IRON = '#6d6a6c';
const PAINTED = '#8d979c';
const STONE = '#9a9088';
const EARTH = '#7d6a5e';

/** In the yard's own space, where +z is the way in from the road. */
const CRATE = { x: -3.6, z: -1.4 };
const MACHINE = { x: 6.2, z: -3.8, yaw: -0.4 };
const LAMP = { x: 1.9, y: 2.75, z: -4.4 };
const CROSSES = 34;

/**
 * The Roadside Graves (`Grave Sites.jpg`): leaning three-barred crosses, a railed plot and a wooden pole with its
 * cables down. The first stop of every run, beside the road: a crate where a coffin should be, and a stat machine.
 */
export class RoadsideGraves extends RoadsidePoi {
  public readonly clearRadius = GRAVES.radius;
  protected readonly trailEnd = 5;
  /** Where things that outlive the map go, in the world. */
  public readonly crate: { x: number; z: number };
  public readonly machine: { x: number; z: number; yaw: number };
  public readonly lamp: { x: number; y: number; z: number };

  constructor(slot: PoiSlot) {
    super(slot);
    const toWorld = localToWorld(this.center, this.yaw);
    this.crate = toWorld(CRATE.x, CRATE.z);
    this.machine = { ...toWorld(MACHINE.x, MACHINE.z), yaw: this.yaw + MACHINE.yaw };
    this.lamp = { ...toWorld(LAMP.x, LAMP.z), y: this.groundY + LAMP.y };
  }

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 1409);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);
    const post = (x: number, z: number, radius: number, top: number): void => {
      const p = toWorld(x, z);
      collisions?.addCircle(p.x, p.z, radius, this.groundY + top);
    };

    buildPlot(kit, random, (x, z, w, d) => {
      const p = toWorld(x, z);
      collisions?.addBox(p.x, p.z, w, d, this.yaw, this.groundY + 1.15);
    });
    post(CRATE.x, CRATE.z - 3, 0.35, 7);
    buildPole(kit);
    for (const x of [-1.3, 1.3]) post(x + 0.8, -11.4, 0.22, 9);
    kit.at({ x: MACHINE.x, z: MACHINE.z, ry: MACHINE.yaw }, () => buildMachineCabinet(kit));
    buildLamp(kit);
    post(LAMP.x - 0.7, LAMP.z, 0.14, 3);

    const graves = [{ x: 1.6, z: -8, yaw: 0.25 }, { x: -9.2, z: 5, yaw: -0.5 }, { x: 8.6, z: 3.6, yaw: 0.4 }];
    graves.forEach((g, i) => kit.at({ x: g.x, z: g.z, ry: g.yaw }, () => openGrave(kit, random, i !== 0)));
    const taken = graves.map((g) => ({ x: g.x, z: g.z, r: 2.1 }));
    taken.push({ ...LAMP, r: 1.2 }, { x: MACHINE.x, z: MACHINE.z, r: 3.2 }, { x: CRATE.x, z: CRATE.z, r: 5 });
    for (let i = 0, tries = 0; i < CROSSES && tries < 900; tries++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * (GRAVES.radius - 0.8);
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      // The way in, and the view from it to the machine
      if (z > -2 && x > -2.4 && x < 2.6 + Math.max(0, 3.4 - z)) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r)) continue;
      taken.push({ x, z, r: 1.45 });
      i++;
      const kind = random();
      kit.at({ x, z, ry: (random() - 0.5) * 0.8 }, () => {
        if (kind < 0.14) headstone(kit, random);
        // Two of them tower over the rest, thin and painted
        else cross(kit, random, i % 13 === 5 ? 3.9 : 1.7 + random() * 1.3, i % 13 === 5 || kind > 0.88);
      });
      if (random() < 0.45) kit.chunk('mud', EARTH, x, -0.14, z + 0.95, 0.8, random, 0.35);
    }
    for (let i = 0; i < 13; i++) {
      const a = random() * Math.PI * 2;
      if (Math.cos(a) > 0.75) continue;
      const r = GRAVES.radius * (0.72 + random() * 0.3);
      kit.at({ x: Math.sin(a) * r, z: Math.cos(a) * r, ry: random() * 6 }, () => bush(kit, random));
    }
    // Low posts with a chain between them, on both sides of the way in
    for (const s of [-1, 1]) {
      let last: THREE.Vector3 | null = null;
      for (let k = 0; k < 4; k++) {
        const x = s * (3.4 + k * 2.3);
        const z = 11.3 - k * k * 0.42;
        kit.box('metal', IRON, x, 0.4, z, 0.16, 0.95, 0.16, { rx: (random() - 0.5) * 0.3, rz: (random() - 0.5) * 0.3 });
        const at = V(x, 0.8, z);
        if (last) chain(kit, last, at, 0.32);
        last = at;
      }
    }
    return kit.build(new PoiMaterials(assets), root);
  }
}

/** The one spot beside the first stretch of road with room, level ground and nothing in the way, or null. */
export function findGravesSlot(
  layout: ObeliskPathLayout, params: WorldParams,
  sample: (x: number, z: number) => { height: number; riverFactor: number },
  blocked: (x: number, z: number, room: number) => boolean
): PoiSlot | null {
  const R = GRAVES.radius;
  let best: PoiSlot | null = null;
  let bestScore = -Infinity;
  for (let d = GRAVES.along[0]; d <= GRAVES.along[1]; d += 8) {
    const road = layout.samplePathAtDist(d);
    for (const side of [-1, 1]) {
      for (let off = GRAVES.offRoad[0]; off <= GRAVES.offRoad[1]; off += 4) {
        const x = road.x - road.dirZ * side * off;
        const z = road.z + road.dirX * side * off;
        // The road may bend back towards it
        if (layout.getPathInfo(x, z).dist < GRAVES.offRoad[0] - 1) continue;
        const vx = x - layout.spawnPos.x;
        const vz = z - layout.spawnPos.z;
        const { sightlineDir: view, sightlineLen } = layout;
        const ahead = (vx * view.x + vz * view.z) / sightlineLen;
        const aside = Math.abs(vx * view.z - vz * view.x);
        if (ahead < 0.06 || aside < 8.5 + ahead * 11.5 + R * 0.85 || blocked(x, z, R)) continue;
        let sum = 0;
        let lo = Infinity;
        let hi = -Infinity;
        let wet = 0;
        for (let k = 0; k < 16; k++) {
          const a = (k / 8) * Math.PI * 2;
          const r = k < 8 ? R : R * 0.5;
          const s = sample(x + Math.cos(a) * r, z + Math.sin(a) * r);
          sum += s.height / 16;
          lo = Math.min(lo, s.height);
          hi = Math.max(hi, s.height);
          wet = Math.max(wet, s.riverFactor);
        }
        const dry = Math.max(0, params.waterLevel + GRAVES.aboveWater - lo);
        const score = -(hi - lo) * 9 - dry * 6 - wet * 30 - Math.abs(d - GRAVES.along[0]) * 0.25 - (off - GRAVES.offRoad[0]) * 0.8;
        if (score <= bestScore) continue;
        bestScore = score;
        // It opens towards whoever comes from the breach
        const link = layout.samplePathAtDist(Math.max(0, d - GRAVES.turnBack));
        best = { center: { x, z }, roadLink: { x: link.x, z: link.z }, groundY: Math.max(sum, params.waterLevel + GRAVES.aboveWater) };
      }
    }
  }
  return best;
}

function chain(kit: PoiKit, a: THREE.Vector3, b: THREE.Vector3, sag: number): void {
  const steps = Math.max(5, Math.round(a.distanceTo(b) / 0.2));
  const at = (t: number): THREE.Vector3 => a.clone().lerp(b, t).add(V(0, -sag * 4 * t * (1 - t), 0));
  for (let i = 0; i < steps; i++) kit.beam('metal', IRON, at((i + 0.05) / steps), at((i + 0.95) / steps), i % 2 ? 0.09 : 0.03, i % 2 ? 0.03 : 0.09);
}

/** `tall` meters, with a bolt where the bars meet. Some have lost a bar, or it hangs from its last nail. */
function cross(kit: PoiKit, random: Random, tall: number, painted: boolean): void {
  const surface = painted ? 'metal' : 'wood';
  const tint = painted ? PAINTED : random() < 0.5 ? WOOD : WOOD_DARK;
  const k = painted && tall > 3 ? 0.1 : 0.19;
  kit.at({ rx: (random() - 0.5) * 0.3, rz: (random() - 0.5) * 0.42 }, () => {
    kit.box(surface, tint, 0, tall / 2 - 0.3, 0, k, tall + 0.6, k * 0.85);
    const arm = tall * 0.68;
    kit.box(surface, tint, 0, arm, k * 0.7, Math.min(2.1, tall * 0.62), k, k * 0.7, { rz: random() < 0.15 ? 0.55 : (random() - 0.5) * 0.08 });
    if (random() < 0.7) kit.box(surface, tint, 0, tall * 0.84, k * 0.7, Math.min(1.1, tall * 0.34), k * 0.85, k * 0.65);
    if (random() < 0.8) kit.box(surface, tint, 0, tall * 0.36, k * 0.7, Math.min(1.5, tall * 0.48), k * 0.9, k * 0.65, { rz: -0.5 - random() * 0.2 });
    kit.box('metal', IRON, 0, arm, k * 1.15, 0.08, 0.08, 0.05);
  });
}

function headstone(kit: PoiKit, random: Random): void {
  const s = new THREE.Shape();
  s.moveTo(-0.45, -0.3);
  s.lineTo(0.45, -0.3);
  s.lineTo(0.45, 1);
  s.quadraticCurveTo(0.4, 1.35, 0, 1.4);
  s.quadraticCurveTo(-0.4, 1.35, -0.45, 1);
  s.closePath();
  kit.at({ rx: (random() - 0.6) * 0.35, rz: (random() - 0.5) * 0.25, scale: 0.9 + random() * 0.4 }, () => kit.slab('stone', STONE, s, 0.22, 5));
  kit.box('stone', STONE, 0, 0.05, 0, 1.3, 0.2, 0.6);
}

/** Dug up from below: a black pit almost flush with the ground, its earth beside it, and someone on the way out. */
function openGrave(kit: PoiKit, random: Random, climbing: boolean): void {
  kit.quad('cloth', '#060404', V(-0.6, 0.05, 1.2), V(0.6, 0.05, 1.2), V(0.6, 0.05, -1.2), V(-0.6, 0.05, -1.2));
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2;
    kit.chunk('mud', EARTH, Math.cos(a) * 0.85, 0, Math.sin(a) * 1.45, 0.26 + random() * 0.14, random, 0.5);
  }
  for (let i = 0; i < 6; i++) kit.chunk('mud', EARTH, 1.5 + random() * 0.6, 0.02, -1 + i * 0.4, 0.5 + random() * 0.2, random, 0.6);
  if (climbing) kit.at({ y: 0.05, z: 0.3, scale: 1.3 }, () => deadFigure(kit, POSES.trapped, random));
  else kit.at({ x: 1.5, y: 0.3, z: 0.4, rx: -0.2, rz: 0.24 }, () => {
    // The digger's spade
    kit.tube('wood', WOOD, [V(0, 0, 0), V(0, 1.35, 0)], [0.035, 0.035], 5);
    kit.box('metal', IRON, 0, -0.1, 0, 0.26, 0.4, 0.04);
    kit.box('wood', WOOD, 0, 1.37, 0, 0.24, 0.05, 0.05);
  });
}

/** Rails on three sides of the crate, trodden down in places, and the great cross it is chained to. */
function buildPlot(kit: PoiKit, random: Random, solid: (x: number, z: number, w: number, d: number) => void): void {
  const { x: cx, z: cz } = CRATE;
  const rail = (ax: number, az: number, bx: number, bz: number, fallen: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    kit.at({ x: ax, z: az, ry: Math.atan2(-(bz - az), bx - ax), rx: fallen }, () => {
      for (const y of [0.25, 0.95]) kit.beam('metal', PAINTED, V(0, y, 0), V(len, y, 0), 0.05);
      for (let d = 0; d <= len + 0.01; d += 0.27) {
        if (random() < 0.12) continue;
        kit.beam('metal', PAINTED, V(d, 0, 0), V(d + (random() - 0.5) * 0.1, 1.12, 0), 0.035);
      }
      for (const d of [0, len]) kit.box('metal', PAINTED, d, 0.62, 0, 0.13, 1.35, 0.13);
    });
  };
  const back = cz - 3.6;
  rail(cx - 4, back, cx - 0.6, back, 0);
  rail(cx + 0.6, back, cx + 3.6, back, 0);
  rail(cx - 4, back, cx - 4, cz + 0.4, 0);
  rail(cx - 4.1, cz + 0.7, cx - 4.1, cz + 3.2, -1.35);
  rail(cx + 3.6, back, cx + 3.6, back + 2.1, 0.12);
  solid(cx - 2.3, back, 3.5, 0.2);
  solid(cx + 2.1, back, 3.1, 0.2);
  solid(cx - 4, (back + cz + 0.4) / 2, 0.2, 4);
  solid(cx + 3.6, back + 1.05, 0.2, 2.1);

  // Paving under the crate, and candles burned down around it
  for (let i = 0; i < 9; i++) kit.box('stone', STONE, cx - 2 + (i % 3) * 2, 0.02, cz - 1.5 + Math.floor(i / 3) * 1.5, 1.9, 0.12, 1.4, { ry: (random() - 0.5) * 0.08 });

  const z = cz - 3;
  const lean = V(0.35, 7.2, -0.25);
  const top = V(cx + lean.x, lean.y, z + lean.z);
  const along = (t: number): THREE.Vector3 => V(cx, -0.5, z).lerp(top, t);
  kit.beam('wood', WOOD_DARK, along(0), along(1), 0.42, 0.36);
  const bar = (t: number, half: number, tilt: number): [THREE.Vector3, THREE.Vector3] => {
    const c = along(t).add(V(0, 0, 0.28));
    const ends: [THREE.Vector3, THREE.Vector3] = [c.clone().add(V(-half, -tilt, 0)), c.clone().add(V(half, tilt, 0))];
    kit.beam('wood', WOOD_DARK, ends[0], ends[1], 0.36, 0.3);
    return ends;
  };
  const arms = bar(0.72, 2.3, 0.12);
  bar(0.88, 1.15, 0.06);
  bar(0.42, 1.5, 0.75);
  rag(kit, '#4e1713', arms[0].clone().add(V(0.15, 0.05, 0.2)), arms[0].clone().add(V(1.5, 0.1, 0.2)), 2.6, random, 0.35);
  rag(kit, '#2c2522', arms[1].clone().add(V(-1.1, 0.05, 0.2)), arms[1].clone().add(V(-0.15, 0.1, 0.2)), 1.9, random, 0.3);
  // Hauled up by the corners
  chain(kit, arms[0].clone().add(V(0.3, -0.1, 0.1)), V(cx - 2, 0.15, cz + 0.2), 0.35);
  chain(kit, arms[1].clone().add(V(-0.3, -0.1, 0.1)), V(cx + 2, 0.15, cz + 0.2), 0.35);
}

/** The two-legged pole behind the graves. Its cables came down across them. */
function buildPole(kit: PoiKit): void {
  const x = 0.8;
  const z = -11.4;
  const top = V(x + 0.3, 9.6, z);
  for (const s of [-1, 1]) kit.tube('wood', WOOD_DARK, [V(x + s * 1.3, -0.4, z), top.clone().add(V(s * 0.12, 0, 0))], [0.19, 0.13], 7);
  kit.beam('wood', WOOD_DARK, V(x - 0.85, 3.4, z), V(x + 0.95, 3.6, z), 0.13);
  const arm = top.clone().add(V(0, -0.5, 0));
  kit.beam('wood', WOOD_DARK, arm.clone().add(V(-1.5, 0.12, 0)), arm.clone().add(V(1.5, -0.12, 0)), 0.16);
  const down = [V(-10, 0.05, -6), V(10.5, 0.05, -5), V(12, 0.05, 2)];
  [-1.4, 0, 1.4].forEach((o, i) => {
    const from = arm.clone().add(V(o, 0.32, 0));
    kit.tube('concrete', '#8a8482', [from.clone().add(V(0, -0.24, 0)), from], [0.08, 0.05], 6);
    kit.cable(from, down[i], 1.6, 12);
  });
}

function buildLamp(kit: PoiKit): void {
  const { x, y, z } = LAMP;
  kit.tube('metal', IRON, [V(x - 0.7, -0.2, z), V(x - 0.7, y + 0.35, z), V(x - 0.45, y + 0.72, z), V(x, y + 0.6, z)], [0.06, 0.05, 0.04, 0.035], 6);
  kit.box('metal', IRON, x, y + 0.33, z, 0.4, 0.08, 0.4);
  kit.box('metal', IRON, x, y - 0.27, z, 0.36, 0.06, 0.36);
  kit.box('glow', '#b87432', x, y + 0.03, z, 0.22, 0.44, 0.22);
  for (const [ox, oz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) kit.beam('metal', IRON, V(x + ox, y - 0.27, z + oz), V(x + ox, y + 0.33, z + oz), 0.03);
}

function bush(kit: PoiKit, random: Random): void {
  for (let i = 0; i < 9; i++) {
    const a = random() * Math.PI * 2;
    const h = 0.9 + random() * 1.1;
    const tip = V(Math.cos(a) * h * 0.55, h, Math.sin(a) * h * 0.55);
    const mid = tip.clone().multiplyScalar(0.55).add(V((random() - 0.5) * 0.25, 0, (random() - 0.5) * 0.25));
    kit.tube('wood', '#5b4d44', [V(0, -0.1, 0), mid, tip], [0.035, 0.022, 0.006], 3);
    for (let k = 0; k < 2; k++) kit.tube('wood', '#5b4d44', [mid, mid.clone().add(V((random() - 0.5) * 0.7, 0.3 + random() * 0.4, (random() - 0.5) * 0.7))], [0.016, 0.004], 3);
  }
}
