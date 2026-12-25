import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { LandPoint, Landform, PoiId, Pylon } from './places';
import { BOG as B } from './terrainConfig';
import type { WorldParams } from './types';

/**
 * Flooded red moss, flat to the horizon. A long lake runs from the breach at the Obelisk and mirrors it, pools lie
 * everywhere else, and a line of steel pylons wades across. Nothing to hide behind, but the horde is slow in water.
 */
export class BogLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];
  public readonly pylons: Pylon[] = [];

  private readonly pools: Simplex2D;
  private readonly shore: Simplex2D;
  private readonly rand: () => number;
  private readonly length: number;
  private readonly dir: Vec2;
  /** Side of the lake the road takes, as seen from the breach. The pylons take the other. */
  private readonly roadSide: number;

  constructor(seed: number, private readonly params: WorldParams) {
    this.pools = new Simplex2D(seed + 2301);
    this.shore = new Simplex2D(seed + 2302);
    const rand = (this.rand = mulberry32(seed + 2303));
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());

    const heading = rand() * Math.PI * 2;
    const turn = heading + pick(B.obeliskTurn) * (rand() < 0.5 ? 1 : -1);
    this.spawn = { x: -Math.cos(heading) * B.spawnRadius, z: -Math.sin(heading) * B.spawnRadius };
    this.obelisk = { x: Math.cos(turn) * B.obeliskRadius, z: Math.sin(turn) * B.obeliskRadius };
    const dx = this.obelisk.x - this.spawn.x;
    const dz = this.obelisk.z - this.spawn.z;
    this.length = Math.hypot(dx, dz);
    this.dir = { x: dx / this.length, z: dz / this.length };

    this.roadSide = rand() < 0.5 ? 1 : -1;
    for (const [along, off] of B.road) this.road.push(this.beside(along * this.length, this.roadSide * pick(off)));
  }

  /** The point `along` meters down the line from the breach to the Obelisk and `side` meters off it. */
  private beside(along: number, side: number): Vec2 {
    return { x: this.spawn.x + this.dir.x * along - this.dir.z * side, z: this.spawn.z + this.dir.z * along + this.dir.x * side };
  }

  /** 1 in the middle of the lake, 0 at its shore and beyond. */
  private lake(x: number, z: number): number {
    const vx = x - this.spawn.x;
    const vz = z - this.spawn.z;
    const along = vx * this.dir.x + vz * this.dir.z;
    const side = Math.abs(vz * this.dir.x - vx * this.dir.z);
    const width = lerp(B.lakeHalfWidth[0], B.lakeHalfWidth[1], 0.5 + 0.5 * this.shore.noise(x * B.shoreFrequency, z * B.shoreFrequency));
    const ends = smoothstep(B.lakeFrom - 14, B.lakeFrom + 14, along) * (1 - smoothstep(this.length - B.lakeEnd, this.length - B.lakeEnd + 30, along));
    return ends * (1 - smoothstep(width * 0.55, width, side));
  }

  /** How dry a spot is: 0 on the bed of a pool, 1 on firm moss. */
  private dry(x: number, z: number): number {
    const f = B.poolFrequency;
    const n = this.pools.fbm(x * f, z * f, 2) - this.lake(x, z) * B.lakeCut;
    const knoll = 1 - smoothstep(B.knollFlat, B.knollRadius, Math.hypot(x - this.spawn.x, z - this.spawn.z));
    return Math.max(smoothstep(B.poolFrom, B.poolTo, n), knoll);
  }

  public at(x: number, z: number): LandPoint {
    const dry = this.dry(x, z);
    const knoll = 1 - smoothstep(B.knollFlat, B.knollRadius, Math.hypot(x - this.spawn.x, z - this.spawn.z));
    return {
      height: this.params.waterLevel + lerp(-B.poolDepth, B.mossHeight, dry) + knoll * B.knollHeight,
      swell: dry,
      // Not a river: POIs and the road stand on dry banks of their own instead of being cut through
      river: 0,
      biomes: { tundra: 1, burned: 0, spikes: 0, trenches: 0, dominant: 'tundra' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, x: number, z: number, radius: number): number | null {
    let wet = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * radius;
      const pz = z + Math.sin(a) * radius;
      if (this.lake(px, pz) > 0) return null;
      wet += 1 - this.dry(px, pz);
    }
    return -wet * 5;
  }

  /** Runs once POIs and road are placed, so it is where the pylons go too. */
  public placeProws(_layout: ObeliskPathLayout, free: (x: number, z: number) => number): void {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    const start = -this.roadSide * pick(B.pylonStart);
    const end = -this.roadSide * pick(B.pylonEnd);
    for (let along = B.pylonFrom; along < this.length + B.pylonPast; along += B.pylonGap) {
      const p = this.beside(along + (rand() - 0.5) * 8, lerp(start, end, along / this.length));
      if (Math.hypot(p.x, p.z) > B.pylonEdge || free(p.x, p.z) < B.pylonFoot) continue;
      this.pylons.push({
        ...p,
        height: pick(B.pylonHeight),
        // Arms across the line
        yaw: Math.atan2(this.dir.x, this.dir.z) + (rand() - 0.5) * 0.12,
        lean: rand() < B.pylonLeaning ? pick(B.pylonLeanFar) : rand() * 0.03,
        leanYaw: rand() * Math.PI * 2,
      });
    }
  }
}
