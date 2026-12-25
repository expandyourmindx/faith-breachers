import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { LandPoint, Landform, PoiId, Trunk } from './places';
import { FOREST as F } from './terrainConfig';
import { GAS_START_RADIUS, type WorldParams } from './types';

/** Meters apart to measure how fast the lane noise changes. */
const STEP = 2;

/**
 * Burned-out woods on ash. One straight cut runs from the breach to the Obelisk; everywhere else sight ends after a
 * few trunks. Winding lanes run through it, each a closed loop, so there is always a way around.
 */
export class ForestLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];

  private readonly folds: Simplex2D;
  private readonly lanes: Simplex2D;
  private readonly patches: Simplex2D;
  private readonly rand: () => number;

  constructor(seed: number, private readonly params: WorldParams) {
    this.folds = new Simplex2D(seed + 2201);
    this.lanes = new Simplex2D(seed + 2202);
    this.patches = new Simplex2D(seed + 2203);
    const rand = (this.rand = mulberry32(seed + 2204));
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());

    const heading = rand() * Math.PI * 2;
    const turn = heading + pick(F.obeliskTurn) * (rand() < 0.5 ? 1 : -1);
    this.spawn = { x: -Math.cos(heading) * F.spawnRadius, z: -Math.sin(heading) * F.spawnRadius };
    this.obelisk = { x: Math.cos(turn) * F.obeliskRadius, z: Math.sin(turn) * F.obeliskRadius };

    // The road starts down the cut, then leaves it and winds through the trees
    const dx = this.obelisk.x - this.spawn.x;
    const dz = this.obelisk.z - this.spawn.z;
    const side = rand() < 0.5 ? 1 : -1;
    for (const [along, off] of [[F.roadStraight, 0], [0.42, side * pick(F.roadSwing)], [0.62, side * -pick(F.roadSwing)]]) {
      const l = Math.hypot(dx, dz);
      this.road.push({ x: this.spawn.x + dx * along - (dz / l) * off, z: this.spawn.z + dz * along + (dx / l) * off });
    }
  }

  /** Meters to the middle of the nearest lane, near lanes. The lanes are where the noise crosses zero. */
  private laneDistance(x: number, z: number): number {
    const f = F.laneFrequency;
    const n = this.lanes.noise(x * f, z * f);
    const gx = (this.lanes.noise((x + STEP) * f, z * f) - n) / STEP;
    const gz = (this.lanes.noise(x * f, (z + STEP) * f) - n) / STEP;
    return Math.abs(n) / Math.max(1e-4, Math.hypot(gx, gz));
  }

  /** Meters to the middle line of the cut from the breach to the Obelisk. */
  private cutDistance(x: number, z: number): number {
    const vx = this.obelisk.x - this.spawn.x;
    const vz = this.obelisk.z - this.spawn.z;
    const t = Math.max(0, Math.min(1, ((x - this.spawn.x) * vx + (z - this.spawn.z) * vz) / (vx * vx + vz * vz)));
    return Math.hypot(x - this.spawn.x - vx * t, z - this.spawn.z - vz * t);
  }

  /** 1 where shells and wind left only stumps, 0 in the standing forest. The cut always has tall trees along it. */
  private broken(x: number, z: number, cut: number): number {
    return smoothstep(F.cutEdge, F.cutEdge * 2, cut) * smoothstep(F.brokenFrom, F.brokenTo, this.patches.fbm(x * F.patchFrequency, z * F.patchFrequency, 2));
  }

  public at(x: number, z: number): LandPoint {
    const fold = this.folds.fbm(x * F.foldFrequency, z * F.foldFrequency, 2);
    const tundra = 0.12;
    return {
      height: this.params.waterLevel + F.groundHeight + fold * F.foldHeight,
      swell: 1,
      river: 0,
      biomes: { tundra, burned: 1 - tundra, spikes: 0, trenches: 0, dominant: 'burned' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, x: number, z: number, radius: number): number {
    let drop = 0;
    const middle = this.at(x, z).height;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      drop = Math.max(drop, Math.abs(this.at(x + Math.cos(a) * radius * 1.5, z + Math.sin(a) * radius * 1.5).height - middle));
    }
    return -drop * 5;
  }

  public placeProws(_layout: ObeliskPathLayout): void {}

  public placeTrunks(free: (x: number, z: number) => number): Trunk[] {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    const out: Trunk[] = [];
    // Trunks by cell, so the gap between two of them can be kept: a player must fit through anywhere
    const cell = F.trunkGap;
    const cells = new Map<number, Trunk>();
    const key = (i: number, j: number): number => (i + 4096) * 8192 + j;
    const R = GAS_START_RADIUS + F.pastTheEdge;
    for (let k = 0; k < F.tries; k++) {
      let x = (rand() * 2 - 1) * R;
      let z = (rand() * 2 - 1) * R;
      if (k < F.cutTries) {
        // The edges of the cut first, so they close up like a wall
        const along = rand();
        x = lerp(this.spawn.x, this.obelisk.x, along) + (rand() * 2 - 1) * F.cutEdge;
        z = lerp(this.spawn.z, this.obelisk.z, along) + (rand() * 2 - 1) * F.cutEdge;
      }
      if (Math.hypot(x, z) > R) continue;
      const i = Math.floor(x / cell);
      const j = Math.floor(z / cell);
      let crowded = false;
      for (let oi = -1; oi <= 1 && !crowded; oi++) {
        for (let oj = -1; oj <= 1; oj++) {
          const o = cells.get(key(i + oi, j + oj));
          if (o && (o.x - x) ** 2 + (o.z - z) ** 2 < cell * cell) {
            crowded = true;
            break;
          }
        }
      }
      if (crowded || this.laneDistance(x, z) < F.laneHalfWidth || free(x, z) < 0) continue;

      const cut = this.cutDistance(x, z);
      const lining = cut < F.cutEdge;
      const broken = this.broken(x, z, cut);
      if (rand() < broken * F.brokenThinning) continue;
      const kind = rand() < (lining ? F.snappedShare * 0.4 : lerp(F.snappedShare, 0.94, broken)) ? 'snapped' : rand() < 0.4 ? 'forked' : 'spar';
      const height = pick(kind === 'snapped' ? F.snappedHeight : F.trunkHeight) * (kind === 'snapped' ? 1 - broken * 0.35 : lining ? F.cutTaller : 1);
      const t: Trunk = {
        x, z, kind, height,
        radius: pick(F.trunkRadius),
        yaw: rand() * Math.PI * 2,
        lean: (rand() < F.leaningShare ? pick(F.leanFar) : rand() * F.lean),
      };
      cells.set(key(i, j), t);
      out.push(t);
      // Fallen ones lie flat and low enough to run over
      if (rand() < lerp(F.fallenShare, F.fallenShareBroken, broken)) {
        const yaw = rand() * Math.PI * 2;
        const length = pick(F.fallenLength);
        const ex = x + Math.cos(yaw) * length;
        const ez = z + Math.sin(yaw) * length;
        if (free(ex, ez) > 0) out.push({ x, z, kind: 'fallen', height: length, radius: pick(F.fallenRadius), yaw, lean: 0 });
      }
    }
    return out;
  }
}
