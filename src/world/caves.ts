import type { WorldSampler } from './biomes';
import { Cells } from './cells';
import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { Hole, LandPoint, Landform, PoiId } from './places';
import type { KeepOpenFn, Walls } from './rockWalls';
import { CAVES as C } from './terrainConfig';
import type { WorldParams } from './types';

interface Cell extends Vec2 {
  /** Solid rock from floor to roof, or an open hall with columns in it. */
  solid: boolean;
}

interface Column extends Vec2 {
  radius: number;
}

/** A dome of its own over one spot. */
interface Dome extends Vec2 {
  radius: number;
  height: number;
}

const vault = (u: number): number => Math.sqrt(Math.max(0, 1 - u * u));

/**
 * Halls under the ground, held up by columns that spread into arches. One nave runs from the breach to the Obelisk,
 * and its roof climbs all the way there: the Obelisk has broken up through the rock and stands in its own shaft of
 * light, so it shows from everywhere the columns let you see it.
 */
export class CaveLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];
  public readonly holes: Hole[] = [];

  private readonly cells: Cells<Cell>;
  private readonly columns: Column[] = [];
  private readonly domes: Dome[] = [];
  private readonly pools: Simplex2D;
  private readonly rough: Simplex2D;
  private readonly rand: () => number;
  private readonly length: number;
  private readonly dir: Vec2;

  constructor(seed: number, private readonly params: WorldParams) {
    this.cells = new Cells(seed + 2501, C.winding, C.windingFrequency);
    this.pools = new Simplex2D(seed + 2502);
    this.rough = new Simplex2D(seed + 2503);
    const rand = (this.rand = mulberry32(seed + 2504));
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());

    const heading = rand() * Math.PI * 2;
    const turn = heading + pick(C.obeliskTurn) * (rand() < 0.5 ? 1 : -1);
    this.spawn = { x: -Math.cos(heading) * C.spawnRadius, z: -Math.sin(heading) * C.spawnRadius };
    this.obelisk = { x: Math.cos(turn) * C.obeliskRadius, z: Math.sin(turn) * C.obeliskRadius };
    const dx = this.obelisk.x - this.spawn.x;
    const dz = this.obelisk.z - this.spawn.z;
    this.length = Math.hypot(dx, dz);
    this.dir = { x: dx / this.length, z: dz / this.length };
    const side = rand() < 0.5 ? 1 : -1;
    for (const [along, off] of C.road) this.road.push(this.beside(along * this.length, side * off));

    this.cells.scatter(rand, C.tries, C.sitesTo, C.siteGap, (p) => ({ ...p, solid: rand() < C.solidShare && this.offNave(p.x, p.z) > C.naveClear }));

    // The nave's own columns stand in pairs. The rest hold up the halls beside it
    for (let along = C.pairFrom; along < this.length - C.pairEnd; along += pick(C.pairGap)) {
      for (const s of [-1, 1]) this.columns.push({ ...this.beside(along + (rand() - 0.5) * 9, s * pick(C.pairOffset)), radius: pick(C.pairRadius) });
    }
    for (let k = 0; k < C.columnTries; k++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * C.ringInner;
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r, radius: pick(C.columnRadius) };
      if (this.offNave(p.x, p.z) < C.pairOffset[1] + 14) continue;
      if (this.columns.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < C.columnGap + o.radius + p.radius)) continue;
      if (this.cells.nearest(p.x, p.z).solid && this.cells.toEdge(p.x, p.z) > -C.columnGap) continue;
      this.columns.push(p);
    }
    this.domes.push({ ...this.obelisk, radius: C.domeRadius, height: C.domeHeight });
    this.holes.push({ ...this.obelisk, radius: C.shaftRadius, up: C.shaftUp });
  }

  private beside(along: number, side: number): Vec2 {
    return { x: this.spawn.x + this.dir.x * along - this.dir.z * side, z: this.spawn.z + this.dir.z * along + this.dir.x * side };
  }

  private along(x: number, z: number): number {
    return (x - this.spawn.x) * this.dir.x + (z - this.spawn.z) * this.dir.z;
  }

  /** Meters to the middle of the nave. */
  private offNave(x: number, z: number): number {
    const t = Math.max(0, Math.min(this.length, this.along(x, z)));
    return Math.hypot(x - this.spawn.x - this.dir.x * t, z - this.spawn.z - this.dir.z * t);
  }

  public rock(x: number, z: number): number {
    let d = -Infinity;
    for (const c of this.columns) d = Math.max(d, c.radius - Math.hypot(c.x - x, c.z - z));
    if (Math.hypot(x, z) < C.ringInner && this.cells.nearest(x, z).solid) d = Math.max(d, this.cells.toEdge(x, z) - C.tunnelHalf);
    return d;
  }

  /** Up into the roof and out of sight. */
  public rockHeight(x: number, z: number, depth: number): number {
    return smoothstep(0, C.wallSlope, depth) * (this.crown(x, z) * C.spring + 11);
  }

  /** How high the roof would be here with no rock near. */
  private crown(x: number, z: number): number {
    let h = lerp(C.hall[0], C.hall[1], 0.5 + 0.5 * this.rough.noise(x * 0.009, z * 0.009));
    const along = this.along(x, z);
    if (along > -60 && along < this.length + 20) {
      // Above the line from the player's eye to the tip of the Obelisk
      const line = Math.max(C.naveLow, (C.obeliskTop * along) / this.length + C.naveRoom);
      const side = Math.abs((z - this.spawn.z) * this.dir.x - (x - this.spawn.x) * this.dir.z);
      h = Math.max(h, line * vault(side / (C.naveHalf + line * 0.34)));
    }
    for (const d of this.domes) h = Math.max(h, d.height * vault(Math.hypot(x - d.x, z - d.z) / d.radius));
    return h;
  }

  public roof(x: number, z: number, distance: number): number {
    const crown = this.crown(x, z);
    let h: number;
    if (distance <= 0) h = crown * C.spring + distance * 2.4;
    else {
      // Out of the rock like the arch of a vault
      const k = Math.min(1, distance / (C.archReach + crown * 0.2));
      h = crown * lerp(C.spring, 1, vault(1 - k));
      h += this.rough.fbm(x * 0.05, z * 0.05, 2) * C.roofRough * Math.min(1, k * 3) - this.rough.ridged(x * 0.022 + 7, z * 0.022, 2) * crown * 0.07;
      h = Math.max(C.lowest, h);
    }
    for (const o of this.holes) {
      const d = Math.hypot(x - o.x, z - o.z) - o.radius;
      if (d < C.shaftLip) h += (1 - Math.max(0, d) / C.shaftLip) ** 2 * o.up;
    }
    return h;
  }

  /** 0 on the bed of a pool, 1 on dry rock. */
  private dry(x: number, z: number): number {
    return smoothstep(C.poolFrom, C.poolTo, this.pools.fbm(x * C.poolFrequency, z * C.poolFrequency, 2));
  }

  public at(x: number, z: number): LandPoint {
    const dry = this.dry(x, z);
    const start = 1 - smoothstep(12, 46, Math.hypot(x - this.spawn.x, z - this.spawn.z));
    return {
      height: this.params.waterLevel + lerp(-C.poolDepth, C.floorHeight, Math.max(dry, start)) + start * C.sill,
      swell: dry,
      river: 0,
      biomes: { tundra: 0, burned: 0.6, spikes: 0.4, trenches: 0, dominant: 'spikes' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, x: number, z: number): number {
    return (1 - this.dry(x, z)) * -12 - Math.max(0, 90 - this.offNave(x, z)) * 0.5;
  }

  public placeProws(_layout: ObeliskPathLayout): void {}

  /** Room above the POIs, the hole the airship fell through, and a few cracks that let the sky in. */
  public finish(walls: Walls, free: KeepOpenFn, sampler: WorldSampler): void {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    for (const p of sampler.pois) {
      const wreck = p === sampler.crashedAirship;
      this.domes.push({ ...p.center, radius: wreck ? 86 : 64, height: wreck ? C.wreckDome : C.poiDome });
      if (wreck) this.holes.push({ ...p.center, radius: C.wreckHole, up: 26 });
    }
    for (let k = 0; k < 400 && this.holes.length < C.cracks + 2; k++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (C.ringInner - 30);
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      if (walls.distance(p.x, p.z) < 16 || free(p.x, p.z) < 0 || this.offNave(p.x, p.z) < 90) continue;
      if (this.holes.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 130)) continue;
      this.holes.push({ ...p, radius: pick(C.crackRadius), up: 24 });
    }
  }
}
