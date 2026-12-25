import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { BattleLinePOI } from './battleLine';
import { SharedPropAssets } from '../props';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';
import { GAS_START_RADIUS, WorldParams } from '../types';

export interface RailSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
}

const STEEL = '#6f6763';
const RUST = '#96705d';
const DARK = '#4a4341';
const POLE = '#57504c';
const CONCRETE = '#8a8482';
const TIMBER = '#8d7a6b';
const GRAVEL = '#8f7d70';

/** The two tracks lie this far left and right of the middle, and their rails this far apart. */
const TRACK = 3.7;
const GAUGE = 1.8;
/** The yard, along z in the depot's own space. It joins the line to the gun at its far end. */
const YARD_FROM = -46;
const YARD_TO = 26;
/** Masts of the overhead line: meters apart, their height, and where the wire hangs. */
const MAST_GAP = 19;
const MAST = 10.4;
const WIRE = 7.6;

/** A point on the railway: where it is, how high the ground is there, and which way the track runs. */
interface Along {
  p: THREE.Vector3;
  yaw: number;
}

/**
 * The Train Depot (`Train Depot.jpg`): two tracks running dead straight into the haze under a line of bent masts, a
 * signal tower standing alone beside them, and a train that never left. The line goes on to the railway gun.
 */
export class TrainDepotPOI {
  public readonly center: Vec2;
  public readonly gustavLink: Vec2;
  public readonly forward: Vec2; // Unit vector along depot track pointing toward the Gustav Gun
  public readonly yaw: number;
  public readonly clearRadius = 46;
  public groundY: number;
  public readonly railSamples: RailSample[] = [];

  private lamp: THREE.PointLight | null = null;

  constructor(
    battleLine: BattleLinePOI,
    baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number },
    params: WorldParams
  ) {
    // Rear tip of the Gustav Gun's twin tracks (local z = -45 - 36 = -81)
    const rearDist = 81;
    this.gustavLink = {
      x: battleLine.center.x - battleLine.obeliskDir.x * rearDist,
      z: battleLine.center.z - battleLine.obeliskDir.z * rearDist,
    };

    const baseAngle = Math.atan2(-battleLine.obeliskDir.x, -battleLine.obeliskDir.z);
    const maxSafeR = GAS_START_RADIUS - 54;

    // Try straight behind the Gustav Gun first; if close to the gas perimeter, curve inward cleanly
    const angleOffsets = [0, 0.55, -0.55, 1.05, -1.05, 1.45, -1.45, Math.PI * 0.65, -Math.PI * 0.65];
    const distOptions = [148, 128, 112, 96];

    let chosenCenter: Vec2 | null = null;
    for (const d of distOptions) {
      for (const aOff of angleOffsets) {
        const ang = baseAngle + aOff;
        const cx = this.gustavLink.x + Math.sin(ang) * d;
        const cz = this.gustavLink.z + Math.cos(ang) * d;
        if (Math.hypot(cx, cz) > maxSafeR) continue;
        const s = baseSample(cx, cz, params);
        if (s.riverFactor > 0.2) continue;
        chosenCenter = { x: cx, z: cz };
        break;
      }
      if (chosenCenter) break;
    }

    if (!chosenCenter) {
      // Safe inward fallback toward map center if Gustav sits very close to perimeter
      const toCenterAng = Math.atan2(-this.gustavLink.x, -this.gustavLink.z);
      chosenCenter = {
        x: this.gustavLink.x + Math.sin(toCenterAng) * 120,
        z: this.gustavLink.z + Math.cos(toCenterAng) * 120,
      };
    }

    this.center = chosenCenter;
    const dx = this.gustavLink.x - this.center.x;
    const dz = this.gustavLink.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);

    const sCenter = baseSample(this.center.x, this.center.z, params);
    this.groundY = Math.max(sCenter.height, params.waterLevel + 1.2);

    // Build smooth Catmull-Rom railway connecting Depot -> Gustav Gun rear track
    const midPt = new THREE.Vector3(
      (this.center.x + this.gustavLink.x) * 0.5 + this.forward.z * 14,
      0,
      (this.center.z + this.gustavLink.z) * 0.5 - this.forward.x * 14
    );
    const startAlign = new THREE.Vector3(
      this.center.x + this.forward.x * 26,
      0,
      this.center.z + this.forward.z * 26
    );
    const endAlign = new THREE.Vector3(
      this.gustavLink.x - battleLine.obeliskDir.x * 14,
      0,
      this.gustavLink.z - battleLine.obeliskDir.z * 14
    );

    const curve = new THREE.CatmullRomCurve3([
      startAlign,
      midPt,
      endAlign,
      new THREE.Vector3(this.gustavLink.x, 0, this.gustavLink.z),
    ]);
    const pts = curve.getSpacedPoints(48);
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      this.railSamples.push({
        x: pts[i].x,
        z: pts[i].z,
        dirX: tx / tl,
        dirZ: tz / tl,
      });
    }
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.clearRadius + margin;
  }

  /** Returns 0..1 weight along the connecting railway corridor so trees/spikes stay off the track */
  public getTrackFactor(x: number, z: number): number {
    let bestDistSq = Infinity;
    for (let i = 0; i < this.railSamples.length; i += 2) {
      const rs = this.railSamples[i];
      const dx = x - rs.x;
      const dz = z - rs.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) bestDistSq = dSq;
    }
    const dist = Math.sqrt(bestDistSq);
    if (dist > 11.5) return 0;
    return 1.0 - smoothstep(6.0, 11.5, dist);
  }

  public buildGroup(
    assets: SharedPropAssets,
    seed: number,
    groundHeight: (x: number, z: number) => number,
    waterLevel: number,
    collisions?: CollisionWorld
  ): THREE.Group {
    const random = seeded(seed + 313);
    const materials = new PoiMaterials(assets);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);
    const solid = (x: number, z: number, w: number, d: number, top: number, turn = 0): void => {
      const at = toWorld(x, z);
      collisions?.addBox(at.x, at.z, w, d, this.yaw + turn, this.groundY + top);
    };

    // The whole line, from where it sinks into the ash behind the depot to the gun
    const line: Along[] = [];
    for (let z = YARD_FROM; z < YARD_TO - 1; z += 3) {
      const w = toWorld(0, z);
      line.push({ p: V(w.x, this.groundY, w.z), yaw: this.yaw });
    }
    for (const s of this.railSamples) {
      line.push({ p: V(s.x, Math.max(groundHeight(s.x, s.z), waterLevel + 0.55), s.z), yaw: Math.atan2(s.dirX, s.dirZ) });
    }
    this.buildTracks(kit, line, random);
    this.buildMasts(kit, line, random);

    kit.at({ x: this.center.x, y: this.groundY, z: this.center.z, ry: this.yaw }, () => {
      this.buildTower(kit, random);
      this.buildPlatform(kit, random);
      kit.at({ x: TRACK, y: 0.7, z: 11 }, () => buildLocomotive(kit));
      kit.at({ x: TRACK, y: 0.7, z: -2.6 }, () => buildBoxcar(kit, random));
      // One wagon thrown off the other track and onto its side
      kit.at({ x: -9.4, y: 1.55, z: 9, ry: 0.42, rz: 1.45 }, () => kit.at({ y: -2.1 }, () => buildBoxcar(kit, random)));
      this.buildYard(kit, random);
    });
    solid(TRACK, 11, 3.4, 13.4, 5.2);
    solid(TRACK, -2.6, 3.3, 11, 4.6);
    solid(-9.4, 9, 4.6, 10.6, 3.2, 0.42);
    solid(TOWER.x, TOWER.z, 5.8, 5.8, 15);
    solid(PLATFORM.x, PLATFORM.z, PLATFORM.w, PLATFORM.d, 1.3);

    const root = kit.build(materials);
    // One lamp is still burning in the tower
    const lamp = new THREE.PointLight(new THREE.Color('#ff8e4a'), 26, 34, 1.4);
    const at = toWorld(TOWER.x + 4.4, TOWER.z + 2);
    lamp.position.set(at.x, this.groundY + 12.4, at.z);
    root.add(lamp);
    this.lamp = lamp;
    return root;
  }

  private buildTracks(kit: PoiKit, line: Along[], random: Random): void {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const mid = a.p.clone().lerp(b.p, 0.5);
      const flat = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z);
      const length = a.p.distanceTo(b.p);
      kit.at({ x: mid.x, y: mid.y, z: mid.z, ry: Math.atan2(b.p.x - a.p.x, b.p.z - a.p.z), rx: -Math.atan2(b.p.y - a.p.y, flat) }, () => {
        // Low shoulders of gravel, deep enough that no gap shows under them on a slope
        kit.quad('mud', GRAVEL, V(-6.6, -0.2, length / 2 + 0.1), V(-5.4, 0.2, length / 2 + 0.1), V(-5.4, 0.2, -length / 2 - 0.1), V(-6.6, -0.2, -length / 2 - 0.1));
        kit.quad('mud', GRAVEL, V(5.4, 0.2, length / 2 + 0.1), V(6.6, -0.2, length / 2 + 0.1), V(6.6, -0.2, -length / 2 - 0.1), V(5.4, 0.2, -length / 2 - 0.1));
        kit.quad('mud', GRAVEL, V(-5.4, 0.2, length / 2 + 0.1), V(5.4, 0.2, length / 2 + 0.1), V(5.4, 0.2, -length / 2 - 0.1), V(-5.4, 0.2, -length / 2 - 0.1));
        for (const s of [-1, 1]) {
          const n = Math.max(1, Math.round(length / 0.95));
          for (let k = 0; k < n; k++) {
            if (random() < 0.05) continue;
            kit.box('wood', TIMBER, s * TRACK + (random() - 0.5) * 0.12, 0.24, ((k + 0.5) / n - 0.5) * length, 2.9, 0.2, 0.34, { ry: (random() - 0.5) * 0.06 });
          }
          for (const r of [-1, 1]) {
            const x = s * TRACK + (r * GAUGE) / 2;
            // Foot, web and head, so the rail has a bright edge
            kit.box('metal', DARK, x, 0.37, 0, 0.24, 0.05, length + 0.06);
            kit.box('metal', DARK, x, 0.45, 0, 0.07, 0.16, length + 0.06);
            kit.box('metal', '#a59b96', x, 0.55, 0, 0.14, 0.07, length + 0.06);
          }
        }
      });
    }
  }

  /** One mast per track, each reaching over its own with a bent arm, and the ladder of wires between them. */
  private buildMasts(kit: PoiKit, line: Along[], random: Random): void {
    const last: Array<THREE.Vector3 | null> = [null, null];
    let since = MAST_GAP * 0.6;
    for (let i = 1; i < line.length; i++) {
      since += line[i].p.distanceTo(line[i - 1].p);
      if (since < MAST_GAP) continue;
      since = 0;
      const { p, yaw } = line[i];
      for (const [k, s] of [-1, 1].entries()) {
        const fallen = random() < 0.08;
        kit.at({ x: p.x, y: p.y, z: p.z, ry: yaw }, () => {
          kit.at({ x: s * 7.1, y: -0.4, rz: (random() - 0.5) * 0.09 + (fallen ? s * 0.5 : 0), rx: (random() - 0.5) * 0.07 }, () => {
            const arm = -s * 3.9;
            kit.tube('metal', POLE, [V(0, 0, 0), V(0, MAST * 0.6, 0), V(0, MAST, 0)], [0.27, 0.22, 0.16], 8);
            kit.box('concrete', CONCRETE, 0, 0.35, 0, 0.95, 0.7, 0.95);
            kit.box('metal', POLE, 0, MAST + 0.05, 0, 0.5, 0.55, 0.42);
            // Arm, brace and the curved stay under it
            kit.beam('metal', POLE, V(-arm * 0.12, MAST - 0.15, 0), V(arm * 1.15, MAST - 0.35, 0), 0.16);
            kit.beam('metal', POLE, V(0, MAST - 3.3, 0), V(arm * 0.96, MAST - 0.4, 0), 0.13);
            const bend = [V(0, MAST - 3.4, 0), V(arm * 0.18, MAST - 3.5, 0), V(arm * 0.3, MAST - 3, 0), V(arm * 0.32, MAST - 2.4, 0)];
            kit.tube('metal', POLE, bend, bend.map(() => 0.04), 4);
            kit.beam('metal', POLE, V(arm * 0.45, MAST - 2, 0), V(arm * 1.02, WIRE + 0.55, 0), 0.08);
            kit.tube('cloth', '#2a2422', [V(arm, MAST - 0.4, 0), V(arm, MAST - 0.95, 0)], [0.13, 0.13], 6);
          });
        });
        // Wires stay with the arm's end, wherever that has gone
        const end = V(s * 7.1 - s * 3.9, 0, 0).applyAxisAngle(V(0, 1, 0), yaw).add(p);
        if (fallen) {
          const from = last[k];
          if (from) kit.cable(from.clone().setY(from.y + MAST - 1.4), end.clone().setY(end.y + 0.3), 0.4, 6);
          last[k] = null;
          continue;
        }
        const from = last[k];
        if (from) catenary(kit, from, end, random);
        last[k] = end;
      }
    }
  }

  private buildTower(kit: PoiKit, random: Random): void {
    kit.at({ x: TOWER.x, z: TOWER.z }, () => {
      const wall = CONCRETE;
      kit.box('concrete', wall, 0, 4.9, 0, 5.4, 10.6, 5.4);
      kit.box('concrete', wall, -3.9, 1.6, 0.6, 3.2, 4, 4);
      kit.box('concrete', '#a09a98', -3.9, 3.7, 0.6, 3.6, 0.25, 4.4);
      // The cabin hangs out over the tracks
      kit.box('concrete', wall, 0.75, 12.1, 0, 7.3, 4.2, 6.6);
      kit.box('concrete', '#a09a98', 0.75, 10.1, 0, 7.6, 0.3, 6.9);
      for (const z of [-2, 2]) kit.beam('concrete', wall, V(2.6, 8.4, z), V(4.2, 10, z), 0.45);
      kit.box('concrete', '#a09a98', 0.75, 14.35, 0, 8.6, 0.36, 7.9);
      kit.box('metal', DARK, 0.75, 14.6, 0, 8.2, 0.14, 7.5);
      // A band of windows, black but for one lit pane
      const pane = (x: number, z: number, side: boolean, lit: boolean): void => {
        kit.box(lit ? 'glow' : 'cloth', lit ? '#c4743a' : '#0d0b0b', x, 12.75, z, side ? 0.08 : 1.02, 1.5, side ? 1.02 : 0.08);
      };
      for (let i = 0; i < 5; i++) {
        const o = -2.36 + i * 1.18;
        pane(4.42, o, true, i === 3);
        pane(0.75 + o, 3.32, false, false);
        pane(0.75 + o, -3.32, false, false);
        kit.box('metal', POLE, 4.46, 12.75, o - 0.59, 0.12, 1.6, 0.1);
        for (const z of [-3.36, 3.36]) kit.box('metal', POLE, 0.75 + o - 0.59, 12.75, z, 0.1, 1.6, 0.12);
      }
      kit.box('metal', POLE, 4.46, 12.75, 0, 0.1, 0.08, 6);
      // Balcony over the tracks
      kit.box('metal', DARK, 5.1, 10.2, 0, 1.4, 0.14, 6.4);
      for (const h of [0.55, 1.1]) kit.beam('metal', POLE, V(5.75, 10.2 + h, -3.2), V(5.75, 10.2 + h, 3.2), 0.07);
      for (let z = -3.2; z <= 3.21; z += 1.28) kit.beam('metal', POLE, V(5.75, 10.2, z), V(5.75, 11.3, z), 0.07);
      // Small windows down the shaft, a door, the letters' plate, mast and aerial
      for (const [y, z] of [[3.4, -1.2], [6.4, 1.1], [8.6, -0.9]]) kit.box('cloth', '#0d0b0b', 2.72, y, z, 0.08, 1.15, 0.8);
      kit.box('metal', DARK, 2.72, 1, 1.4, 0.1, 2.2, 1.1);
      kit.tube('metal', POLE, [V(-1.6, 14.5, -1.4), V(-1.6, 18.6, -1.4)], [0.07, 0.03], 5);
      kit.tube('metal', POLE, [V(3, 14.5, 2), V(3, 16, 2)], [0.05, 0.03], 5);
      for (const y of [16.2, 17.2]) kit.beam('metal', POLE, V(-2.3, y, -1.4), V(-0.9, y, -1.4), 0.05);
      // Where a shell took the corner off
      for (let i = 0; i < 9; i++) kit.chunk('concrete', wall, 3.5 + random() * 2.6, 0.1, -3.5 + random() * 2.5, 0.25 + random() * 0.55, random, 0.7);
    });
  }

  private buildPlatform(kit: PoiKit, random: Random): void {
    const { x, z, w, d } = PLATFORM;
    kit.at({ x, z }, () => {
      const n = 12;
      for (let i = 0; i < n; i++) kit.box('concrete', CONCRETE, 0, 0.3 - random() * 0.09, ((i + 0.5) / n - 0.5) * d, w, 1.9, d / n - 0.05);
      kit.box('concrete', '#a09a98', -w / 2 + 0.3, 1.24, 0, 0.6, 0.1, d);
      // Shed roof on trusses, half of it stripped
      for (let i = 0; i <= 5; i++) {
        const pz = -d / 2 + 3 + i * 6.6;
        for (const s of [-1, 1]) {
          kit.beam('metal', POLE, V(s * 2.9, 1.2, pz), V(s * 2.9, 6.2, pz), 0.28);
          kit.beam('metal', POLE, V(s * 2.9, 5, pz), V(s * 1.6, 6.4, pz), 0.14);
        }
        kit.beam('metal', POLE, V(-4.5, 6.1, pz), V(0, 7.7, pz), 0.18);
        kit.beam('metal', POLE, V(4.5, 6.1, pz), V(0, 7.7, pz), 0.18);
        kit.beam('metal', POLE, V(-4.2, 6.15, pz), V(4.2, 6.15, pz), 0.14);
        for (const o of [-1.5, 1.5]) kit.beam('metal', POLE, V(o, 6.15, pz), V(o * 0.75, 7.4, pz), 0.1);
        if (i === 5) continue;
        for (const s of [-1, 1]) {
          for (const t of [0.02, 0.5, 0.98]) kit.beam('metal', POLE, V(s * 4.5 * (1 - t), 6.15 + 1.6 * t, pz), V(s * 4.5 * (1 - t), 6.15 + 1.6 * t, pz + 6.6), 0.1);
          for (let k = 0; k < 6; k++) {
            if (random() < 0.2 + i * 0.13) continue;
            const slope = Math.atan2(1.6, 4.5);
            kit.box('metal', random() < 0.5 ? RUST : STEEL, s * 2.3, 7 + (random() - 0.5) * 0.06, pz + 0.55 + k * 1.1, 4.9, 0.06, 1.04, { rz: -s * slope, ry: random() < 0.15 ? 0.12 : 0 });
          }
        }
      }
      // Freight that was never picked up
      for (let i = 0; i < 12; i++) kit.box('wood', TIMBER, (random() - 0.5) * 4.6, 1.75, -d / 2 + 3 + random() * (d - 6), 1 + random() * 0.5, 1.1, 1 + random() * 0.4, { ry: random() * 3 });
      for (let i = 0; i < 6; i++) kit.tube('metal', RUST, [V(1.6 + random(), 1.2, 6 + i * 0.8), V(1.6 + random() * 0.1, 2.2, 6 + i * 0.8)], [0.36, 0.36], 10);
    });
  }

  private buildYard(kit: PoiKit, random: Random): void {
    // Square boards on short posts, like the ones in the reference
    for (const [x, z, h, w] of [[0.2, 21, 2.6, 1.1], [-7.8, -14, 1.5, 1.5], [0, -20, 2.4, 1], [7.4, -29, 1.7, 1.4], [-7.6, 23, 1.4, 1.3]]) {
      kit.at({ x, z, ry: Math.PI + (random() - 0.5) * 0.4, rz: (random() - 0.5) * 0.24, rx: (random() - 0.5) * 0.15 }, () => {
        kit.beam('wood', DARK, V(0, -0.4, 0), V(0, h + w * 0.4, 0), 0.16);
        kit.box('metal', RUST, 0, h, 0.12, w, w, 0.08);
      });
    }
    // Buffers at the dead end
    for (const s of [-1, 1]) {
      kit.at({ x: s * TRACK, z: YARD_FROM + 2, rz: s * 0.05 }, () => {
        for (const o of [-0.9, 0.9]) {
          kit.beam('metal', DARK, V(o, 0, 0), V(o, 1.7, 0), 0.26);
          kit.beam('metal', DARK, V(o, 0, -1.7), V(o, 1.5, 0), 0.2);
        }
        kit.box('wood', TIMBER, 0, 1.35, 0.15, 2.7, 0.5, 0.35);
      });
    }
    // A semaphore with its arm down
    kit.at({ x: -7.3, z: -27, rz: 0.06 }, () => {
      kit.tube('metal', POLE, [V(0, -0.3, 0), V(0, 8, 0)], [0.16, 0.1], 7);
      kit.box('metal', RUST, 0.85, 6.9, 0.12, 1.9, 0.36, 0.06, { rz: -0.7 });
      for (let y = 0.6; y < 7; y += 0.5) kit.beam('metal', POLE, V(-0.2, y, -0.2), V(0.2, y, -0.2), 0.04);
    });
    // Planks, sleepers and rails lying about
    for (let i = 0; i < 46; i++) {
      const s = random() < 0.62 ? -1 : 1;
      const x = s * (7.5 + random() * 22);
      const z = -36 + random() * 66;
      if (s > 0 && x < 18) continue;
      kit.at({ x, y: 0.12, z, ry: random() * 3.1, rz: (random() - 0.5) * 0.22 }, () => {
        if (i % 7 === 0) kit.box('metal', RUST, 0, 0, 0, 5 + random() * 3, 0.14, 0.16);
        else kit.box('wood', TIMBER, 0, 0, 0, 1.8 + random() * 2.4, 0.13, 0.3 + random() * 0.15);
      });
    }
    for (let i = 0; i < 20; i++) kit.chunk('concrete', CONCRETE, -8 - random() * 22, 0.05, -34 + random() * 60, 0.3 + random() * 0.6, random, 0.5);
  }

  public update(elapsed: number): void {
    if (this.lamp) this.lamp.intensity = 26 * (0.86 + Math.sin(elapsed * 3.1) * 0.08 + Math.sin(elapsed * 17) * 0.04);
  }
}

const TOWER = { x: -15, z: -9 };
const PLATFORM = { x: 12.6, z: -8, w: 8.4, d: 39 };

/** The upper wire sags, the lower one runs nearly level, and thin droppers tie them together like the rungs of a ladder. */
function catenary(kit: PoiKit, a: THREE.Vector3, b: THREE.Vector3, random: Random): void {
  const n = 9;
  const torn = random() < 0.1;
  const upper: THREE.Vector3[] = [];
  const lower: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    upper.push(p.clone().setY(p.y + MAST - 1.4 - 1.35 * 4 * t * (1 - t)));
    lower.push(p.clone().setY(p.y + WIRE - 0.12 * 4 * t * (1 - t) - (torn ? 5.6 * Math.max(0, t - 0.35) : 0)));
  }
  kit.tube('cloth', '#1c1816', upper, upper.map(() => 0.045), 3);
  kit.tube('cloth', '#1c1816', lower, lower.map(() => 0.045), 3);
  if (!torn) for (let i = 1; i < n; i++) kit.beam('cloth', '#1c1816', upper[i], lower[i], 0.045);
}

function wheel(kit: PoiKit, x: number, y: number, z: number, radius: number, spokes: number): void {
  kit.at({ x, y, z, rz: Math.PI / 2 }, () => {
    kit.ring('metal', DARK, 0, radius, 0.12, 18, 5);
    kit.tube('metal', STEEL, [V(0, -0.14, 0), V(0, 0.14, 0)], [radius * 0.24, radius * 0.24], 8);
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      kit.beam('metal', STEEL, V(0, 0, 0), V(Math.cos(a) * radius, 0, Math.sin(a) * radius), 0.1);
    }
  });
}

/** An armored steam engine, its nose towards +z. Its wheels stand on y = 0. */
function buildLocomotive(kit: PoiKit): void {
  kit.box('metal', DARK, 0, 1.25, 0, 2.3, 0.7, 12.6);
  kit.tube('metal', RUST, [V(0, 2.75, -1.6), V(0, 2.75, 5.6)], [1.28, 1.28], 18);
  kit.tube('metal', DARK, [V(0, 2.75, 5.5), V(0, 2.75, 6.2)], [1.4, 1.4], 18);
  kit.tube('metal', STEEL, [V(0, 2.75, 6.15), V(0, 2.75, 6.34)], [0.95, 0.8], 14);
  for (const z of [-0.6, 1.2, 3, 4.6]) kit.at({ y: 2.75, z, rx: Math.PI / 2 }, () => kit.ring('metal', DARK, 0, 1.3, 0.06, 18, 4));
  // Funnel, domes, safety valve
  kit.tube('metal', DARK, [V(0, 3.8, 5), V(0, 4.9, 5), V(0, 5.3, 5)], [0.36, 0.38, 0.56], 12);
  kit.tube('metal', STEEL, [V(0, 3.8, 2.6), V(0, 4.4, 2.6), V(0, 4.65, 2.6)], [0.58, 0.5, 0.15], 12);
  kit.tube('metal', STEEL, [V(0, 3.8, 0.5), V(0, 4.3, 0.5), V(0, 4.5, 0.5)], [0.48, 0.42, 0.12], 12);
  // Cab
  kit.box('metal', RUST, 0, 2.6, -3.9, 2.9, 2.4, 3.8);
  for (const s of [-1, 1]) {
    kit.box('metal', RUST, s * 1.4, 4.2, -5.3, 0.1, 1.1, 1);
    kit.box('metal', RUST, s * 1.4, 4.2, -2.4, 0.1, 1.1, 0.8);
    kit.box('metal', DARK, s * 1.42, 1.75, 1.8, 0.2, 0.2, 8);
    // Boiler plates hung on as armor
    for (let i = 0; i < 4; i++) kit.box('metal', STEEL, s * 1.5, 2.45, -0.7 + i * 1.75, 0.09, 1.45, 1.6, { rz: s * 0.05 });
    kit.tube('metal', STEEL, [V(s * 1.35, 0.95, 4.9), V(s * 1.35, 0.95, 6.3)], [0.42, 0.42], 10);
    kit.beam('metal', '#a59b96', V(s * 1.32, 0.8, 5), V(s * 1.32, 0.62, -1), 0.14, 0.2);
    for (const z of [-1, 0.95, 2.9]) wheel(kit, s * 0.9, 0.86, z, 0.84, 10);
    wheel(kit, s * 0.9, 0.5, 5.2, 0.48, 8);
    wheel(kit, s * 0.9, 0.55, -4.6, 0.52, 8);
  }
  kit.box('metal', DARK, 0, 4.9, -3.9, 3.3, 0.16, 4.5);
  kit.box('cloth', '#0c0a0a', 0, 4.25, -3.9, 2.5, 0.95, 3.4);
  // Dead headlamp and the plough
  kit.tube('metal', STEEL, [V(0, 4.3, 5.9), V(0, 4.3, 6.4)], [0.32, 0.36], 10);
  for (const s of [-1, 1]) kit.quad('metal', DARK, V(s < 0 ? -1.4 : 0, 0.2, s < 0 ? 6.5 : 7.7), V(s < 0 ? 0 : 1.4, 0.2, s < 0 ? 7.7 : 6.5), V(s < 0 ? 0 : 1.4, 1.5, s < 0 ? 7 : 6.4), V(s < 0 ? -1.4 : 0, 1.5, s < 0 ? 6.4 : 7));
}

/** A covered goods wagon of planks and iron straps, on y = 0. */
function buildBoxcar(kit: PoiKit, random: Random): void {
  kit.box('metal', DARK, 0, 1.15, 0, 2.5, 0.35, 10.2);
  kit.box('cloth', '#0c0a0a', 0, 2.7, 0, 2.6, 2.6, 9.8);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      // Planks have come off here and there
      const y = 1.5 + i * 0.3;
      for (const [z, w] of [[-3.15, 3.7], [3.15, 3.7]]) if (random() > 0.07) kit.box('wood', TIMBER, s * 1.36, y, z, 0.08, 0.28, w, { rx: random() < 0.06 ? 0.08 : 0 });
    }
    kit.box('wood', '#776558', s * 1.45, 2.7, 0.25, 0.08, 2.65, 2.5);
    kit.beam('metal', DARK, V(s * 1.5, 1.5, -0.9), V(s * 1.5, 3.9, 1.4), 0.1);
    for (const z of [-5, -3.2, -1.35, 1.35, 3.2, 5]) kit.box('metal', DARK, s * 1.43, 2.7, z, 0.1, 2.75, 0.16);
    for (const z of [-3.4, 3.4]) {
      wheel(kit, s * 0.9, 0.5, z, 0.48, 8);
      kit.box('metal', DARK, s * 1.12, 0.75, z, 0.2, 0.5, 1.2);
    }
  }
  for (const z of [-5, 5]) kit.box('wood', TIMBER, 0, 2.75, z, 2.75, 2.75, 0.1);
  for (const s of [-1, 1]) kit.box('metal', RUST, s * 0.75, 4.2, 0, 1.6, 0.08, 10.4, { rz: -s * 0.2 });
}
