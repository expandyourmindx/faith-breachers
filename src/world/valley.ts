import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { LandPoint, Landform, PoiId, Prow } from './places';
import { VALLEY as V, type TerrainShape } from './terrainConfig';
import { GAS_START_RADIUS, type WorldParams } from './types';

const RIVER_POINTS = 220;

/**
 * The breach opens on a shelf at the edge of the uplands. Below it a river comes in from one side, winds toward
 * the Obelisk and leaves past it, and the ground rises from the river to the uplands on both sides.
 */
export class ValleyLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows: Prow[] = [];

  private readonly river: Vec2[] = [];
  private readonly dir: Vec2;
  private readonly length: number;
  private readonly depth: number;
  private readonly floorHalf: number;
  private readonly slope: number;
  private readonly folds: Simplex2D;
  private readonly patches: Simplex2D;
  private readonly rand: () => number;

  constructor(seed: number, private readonly params: WorldParams, private readonly terrain: TerrainShape) {
    this.folds = new Simplex2D(seed + 2101);
    this.patches = new Simplex2D(seed + 2102);
    const rand = (this.rand = mulberry32(seed + 2103));
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());

    this.depth = pick(V.depth);
    this.floorHalf = pick(V.floorHalfWidth);
    this.slope = pick(V.slopeWidth);

    const heading = rand() * Math.PI * 2;
    this.dir = { x: Math.cos(heading), z: Math.sin(heading) };
    this.spawn = { x: -this.dir.x * V.spawnRadius, z: -this.dir.z * V.spawnRadius };
    this.obelisk = { x: this.dir.x * V.obeliskRadius, z: this.dir.z * V.obeliskRadius };
    this.length = V.spawnRadius + V.obeliskRadius;

    // Points as [meters toward the Obelisk, meters to the side]. The river comes in on `side` and leaves on `out`
    const side = rand() < 0.5 ? 1 : -1;
    const out = rand() < 0.5 ? 1 : -1;
    const L = this.length;
    const swing = pick(V.riverSwing);
    const swing2 = pick(V.riverSwing);
    const near = pick(V.riverNear);
    const course: Array<[number, number]> = [
      [near - 70, side * 620],
      [near - 60, side * 330],
      [near - 40, side * 160],
      [near + 15, side * swing],
      [near + 85, side * -swing2],
      [L - 165, out * -swing * 0.5],
      [L - 85, out * 82],
      [L + 5, out * V.riverPassObelisk],
      [L + 110, out * (V.riverPassObelisk + 40)],
      [L + 420, out * (V.riverPassObelisk + 120)],
    ];
    this.river = spline(course.map(([s, l]) => this.toWorld(s, l)), RIVER_POINTS);

    // The road keeps to the far side of the river and crosses it once on the way to the Obelisk's hill
    const beside = (s: number, l: number): Vec2 => this.toWorld(s, l);
    this.road.push(
      beside(70, side * -16),
      beside(near + 10, side * (swing - V.roadBesideRiver)),
      beside(near + 100, side * -swing2 + out * V.roadBesideRiver * (out === side ? 1 : -1)),
      beside(L - 150, out * (-swing * 0.5 - V.roadBesideRiver))
    );
  }

  private toWorld(along: number, side: number): Vec2 {
    return {
      x: this.spawn.x + this.dir.x * along - this.dir.z * side,
      z: this.spawn.z + this.dir.z * along + this.dir.x * side,
    };
  }

  private riverDistance(x: number, z: number): number {
    const pts = this.river;
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < pts.length; i += 5) {
      const d = (x - pts[i].x) ** 2 + (z - pts[i].z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    // Distance to the segments, not the points, or the banks come out scalloped
    let d = Infinity;
    for (let i = Math.max(0, at - 5); i < Math.min(pts.length - 1, at + 5); i++) {
      const a = pts[i];
      const vx = pts[i + 1].x - a.x;
      const vz = pts[i + 1].z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1)));
      d = Math.min(d, Math.hypot(x - a.x - vx * t, z - a.z - vz * t));
    }
    return d;
  }

  /** 0 on the valley floor, 1 on the uplands. */
  private rise(x: number, z: number, river: number): number {
    const fold = this.folds.fbm(x * 0.011, z * 0.011, 2) * V.slopeFolds;
    const up = smoothstep(this.floorHalf, this.floorHalf + this.slope, river + fold);
    return up * smoothstep(V.bowlInner, V.bowlOuter, Math.hypot(x - this.obelisk.x, z - this.obelisk.z));
  }

  public at(x: number, z: number): LandPoint {
    const d = this.riverDistance(x, z);
    const up = this.rise(x, z, d);
    const water = this.params.waterLevel;
    let height = water + V.floorHeight + V.floorRise * smoothstep(V.riverBank, this.floorHalf, d) + this.depth * up;
    const bank = 1 - smoothstep(V.riverHalfWidth * 0.4, V.riverBank, d);
    height = lerp(height, water - V.riverDepth, bank);

    const patch = this.patches.fbm(x * 0.009, z * 0.009, 3);
    const spikes = smoothstep(0.35, 0.95, up + patch * 0.45);
    const burned = (1 - spikes) * smoothstep(0.18, 0.5, patch) * 0.8;
    const tundra = Math.max(0, 1 - spikes - burned);
    const dominant = spikes > tundra && spikes > burned ? 'spikes' : burned > tundra ? 'burned' : 'tundra';
    return {
      height,
      // None in the river, or it would run dry in places
      swell: (1 - bank) * (0.45 + 0.75 * up),
      river: 1 - smoothstep(V.riverHalfWidth, V.riverBank * 0.7, d),
      biomes: { tundra, burned, spikes, trenches: 0, dominant },
    };
  }

  public keepOpen(x: number, z: number): number {
    const river = this.riverDistance(x, z);
    // The slopes and the floor belong to the leaning slabs; ordinary walls stand on the uplands
    const open = Math.min(river - V.riverBank, (this.rise(x, z, river) - 0.75) * 100);
    // They stay out of the view from the shelf too
    const vx = x - this.spawn.x;
    const vz = z - this.spawn.z;
    const dist = Math.hypot(vx, vz);
    if (dist < V.viewLength && dist > 1) {
      const facing = (vx * this.dir.x + vz * this.dir.z) / dist;
      if (facing > Math.cos((V.viewHalfAngleDeg * Math.PI) / 180)) return -1;
    }
    return open;
  }

  public siteScore(poi: PoiId, x: number, z: number, radius: number): number | null {
    const d = this.riverDistance(x, z);
    if (d < radius + V.riverHalfWidth + 6) return null;
    // A flat pad cut into a slope leaves a cliff around it, so only level ground will do
    const middle = this.at(x, z).height;
    let drop = 0;
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const r = i % 2 === 0 ? V.siteEdge : radius;
      drop = Math.max(drop, Math.abs(this.at(x + Math.cos(ang) * r, z + Math.sin(ang) * r).height - middle));
    }
    if (drop > V.siteMaxRise) return null;
    const up = this.rise(x, z, d);
    // The airship came down in the valley; the others look out over it
    return (poi === 'crashedAirship' ? 1 - up : up) * 60 - drop * 3;
  }

  public placeProws(layout: ObeliskPathLayout, free: (x: number, z: number) => number): void {
    const { rand, prows } = this;
    prows.length = 0;
    const range = ([least, most]: number[]): number => lerp(least, most, rand());
    const count = Math.round(range(V.prowCount));

    const tryPlace = (x: number, z: number): boolean => {
      const a = range(V.prowLength);
      const b = range(V.prowWidth);
      const reach = a + this.terrain.wallOutlineWarp;
      if (Math.hypot(x, z) > GAS_START_RADIUS - 40) return false;
      if (free(x, z) < b + this.terrain.wallOutlineWarp || this.riverDistance(x, z) < b + V.riverHalfWidth + 8) return false;
      if (prows.some((p) => Math.hypot(p.x - x, p.z - z) < V.prowGap)) return false;

      // They lean in over the valley, a little toward the Obelisk
      const e = 6;
      let dx = this.riverDistance(x - e, z) - this.riverDistance(x + e, z);
      let dz = this.riverDistance(x, z - e) - this.riverDistance(x, z + e);
      const dl = Math.hypot(dx, dz) || 1;
      dx = dx / dl + this.dir.x * 0.45;
      dz = dz / dl + this.dir.z * 0.45;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;
      for (const end of [-1, -0.5, 0.5, 1]) {
        const ex = x + dirX * reach * end;
        const ez = z + dirZ * reach * end;
        if (free(ex, ez) < 0 || this.riverDistance(ex, ez) < V.riverHalfWidth + 4) return false;
      }
      prows.push({ x, z, a, b, dirX, dirZ, height: range(V.prowHeight) * (a / V.prowLength[1]) });
      return true;
    };

    for (const side of [-1, 1]) {
      for (let i = 0; i < 60; i++) {
        const p = this.toWorld(this.length * range(V.gateAlong), side * (range(V.gateSide) + i * 0.6));
        if (tryPlace(p.x, p.z)) break;
      }
    }
    for (let i = 0; i < 700 && prows.length < count; i++) {
      const p = this.toWorld(lerp(90, this.length + 90, rand()), (rand() * 2 - 1) * 230);
      if (Math.hypot(p.x - layout.spawnPos.x, p.z - layout.spawnPos.z) < 95) continue;
      const d = this.riverDistance(p.x, p.z);
      if (d < this.floorHalf + this.slope * 0.75) tryPlace(p.x, p.z);
    }
  }
}

/** Evenly spread points on a smooth curve through `pts`. */
function spline(pts: Vec2[], count: number): Vec2[] {
  const at = (i: number): Vec2 => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const curve = (t: number): Vec2 => {
    const i = Math.min(pts.length - 2, Math.floor(t));
    const u = t - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const f = (p: number, q: number, r: number, s: number): number =>
      0.5 * (2 * q + (r - p) * u + (2 * p - 5 * q + 4 * r - s) * u * u + (3 * q - p - 3 * r + s) * u * u * u);
    return { x: f(a.x, b.x, c.x, d.x), z: f(a.z, b.z, c.z, d.z) };
  };
  const fine = Array.from({ length: count * 4 + 1 }, (_, i) => curve((i / (count * 4)) * (pts.length - 1)));
  let total = 0;
  const along = fine.map((p, i) => (i === 0 ? 0 : (total += Math.hypot(p.x - fine[i - 1].x, p.z - fine[i - 1].z))));
  const out: Vec2[] = [];
  let k = 1;
  for (let i = 0; i < count; i++) {
    const goal = (i / (count - 1)) * total;
    while (k < fine.length - 1 && along[k] < goal) k++;
    const t = (goal - along[k - 1]) / (along[k] - along[k - 1] || 1);
    out.push({ x: lerp(fine[k - 1].x, fine[k].x, t), z: lerp(fine[k - 1].z, fine[k].z, t) });
  }
  return out;
}
