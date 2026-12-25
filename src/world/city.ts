import type { CollisionWorld } from './collision';
import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { House, HouseStyle, LandPoint, Landform, PoiId } from './places';
import type { KeepOpenFn } from './rockWalls';
import { CITY as C, TERRAIN } from './terrainConfig';
import type { WorldParams } from './types';

const CELL = 24;
const cellOf = (x: number, z: number): number => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

/** Makes a house solid. Returns the height of the lowest ground under it, which it is built up from. */
export function placeHouse(h: House, heightAt: (x: number, z: number) => number, collisions: CollisionWorld): number {
  const [ux, uz] = [Math.cos(h.angle), Math.sin(h.angle)];
  let base = Infinity;
  for (const i of [-1, 1]) for (const j of [-1, 1]) base = Math.min(base, heightAt(h.x + ux * h.halfDepth * i - uz * h.halfWidth * j, h.z + uz * h.halfDepth * i + ux * h.halfWidth * j));
  // Its depth lies along z
  collisions.addBox(h.x, h.z, h.halfWidth * 2, h.halfDepth * 2, Math.PI / 2 - h.angle, base + h.height * (h.style === 'ruin' ? 0.45 : 1));
  return base;
}

/**
 * A dead city in a gorge. All its streets lead to the Obelisk like the spokes of a wheel, and ring roads cross them,
 * so every corner shows where to go and no street is a dead end. Packs come down the streets, seen from far off.
 */
export class CityLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];
  public readonly houses: House[] = [];

  private readonly byCell = new Map<number, House[]>();
  private readonly crown: Simplex2D;
  private readonly rand: () => number;
  /** Direction from the Obelisk to the breach. */
  private readonly avenue: number;

  constructor(seed: number, private readonly params: WorldParams) {
    this.crown = new Simplex2D(seed + 2601);
    const rand = (this.rand = mulberry32(seed + 2602));
    const heading = rand() * Math.PI * 2;
    const turn = heading + lerp(C.obeliskTurn[0], C.obeliskTurn[1], rand()) * (rand() < 0.5 ? 1 : -1);
    this.spawn = { x: -Math.cos(heading) * C.spawnRadius, z: -Math.sin(heading) * C.spawnRadius };
    this.obelisk = { x: Math.cos(turn) * C.obeliskRadius, z: Math.sin(turn) * C.obeliskRadius };
    const dx = this.obelisk.x - this.spawn.x;
    const dz = this.obelisk.z - this.spawn.z;
    this.avenue = Math.atan2(-dz, -dx);
    for (const [along, off] of C.road) {
      const len = Math.hypot(dx, dz);
      this.road.push({ x: this.spawn.x + dx * along - (dz / len) * off, z: this.spawn.z + dz * along + (dx / len) * off });
    }
  }

  /** Lays out the houses around everything that must stay open. */
  public placeProws(_layout: ObeliskPathLayout, free: KeepOpenFn): void {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    const far = C.obeliskRadius + C.edge;
    let r = C.square;
    while (r < far) {
      const depth = pick(C.blockDepth);
      let streets = 8;
      while (((r + depth / 2) * Math.PI * 2) / streets > C.blockLength) streets *= 2;
      const rows = depth > 36 ? 2 : 1;
      for (let row = 0; row < rows; row++) {
        const inner = r + (row * depth) / rows;
        const outer = inner + depth / rows;
        for (let s = 0; s < streets; s++) {
          const turn = (Math.PI * 2) / streets;
          // The street along the avenue is much wider than the others
          const from = this.avenue + s * turn + Math.asin((s === 0 ? C.avenueHalf : C.spokeHalf) / inner);
          const to = this.avenue + (s + 1) * turn - Math.asin((s === streets - 1 ? C.avenueHalf : C.spokeHalf) / inner);
          const count = Math.max(1, Math.round(((to - from) * inner) / pick(C.houseWidth)));
          const step = (to - from) / count;
          for (let k = 0; k < count; k++) {
            const a = from + (k + 0.5) * step;
            const onAvenue = (s === 0 && k === 0) || (s === streets - 1 && k === count - 1);
            // As wide as at the back, so houses in a row leave no gaps
            this.build(a, (inner + outer) / 2, Math.tan(step / 2) * outer, (outer - inner) / 2, onAvenue, free, true);
          }
        }
      }
      r += depth + pick(C.ringHalf) * 2;
    }
    this.raiseTowers();
    for (const h of this.houses) {
      const reach = Math.hypot(h.halfWidth, h.halfDepth);
      const seen = new Set<number>();
      for (let x = h.x - reach; x <= h.x + reach + CELL; x += CELL) {
        for (let z = h.z - reach; z <= h.z + reach + CELL; z += CELL) seen.add(cellOf(x, z));
      }
      for (const c of seen) {
        const list = this.byCell.get(c);
        if (list) list.push(h);
        else this.byCell.set(c, [h]);
      }
    }
  }

  private build(angle: number, radius: number, halfWidth: number, halfDepth: number, onAvenue: boolean, free: KeepOpenFn, whole: boolean): void {
    const { rand } = this;
    const [ux, uz] = [Math.cos(angle), Math.sin(angle)];
    const x = this.obelisk.x + ux * radius;
    const z = this.obelisk.z + uz * radius;
    let room = Infinity;
    for (const i of [-1, 0, 1]) {
      for (const j of [-1, 0, 1]) {
        const px = x + ux * halfDepth * i - uz * halfWidth * j;
        const pz = z + uz * halfDepth * i + ux * halfWidth * j;
        room = Math.min(room, free(px, pz), C.edge - Math.hypot(px, pz));
      }
    }
    if (room > 0) {
      const [least, most] = onAvenue ? C.avenueHeight : C.height;
      const bulk = 0.5 + 0.5 * this.crown.noise(x * 0.012, z * 0.012);
      this.houses.push({ x, z, angle, halfWidth, halfDepth, height: lerp(least, most, bulk * 0.55 + rand() * 0.45), style: whole ? this.styleOf(rand()) : 'ruin', tone: rand() });
      return;
    }
    // What a square or a road cuts into leaves smaller ruins behind
    if (!whole) return;
    const [cols, deep] = [halfWidth > C.leastWidth ? 2 : 1, halfDepth > C.leastWidth ? 2 : 1];
    if (cols * deep === 1) return;
    for (let i = 0; i < deep; i++) {
      for (let j = 0; j < cols; j++) {
        const out = radius + halfDepth * (deep === 1 ? 0 : i - 0.5);
        const side = halfWidth * (cols === 1 ? 0 : j - 0.5);
        this.build(angle + Math.atan2(side, out), Math.hypot(out, side), halfWidth / cols, halfDepth / deep, false, free, false);
      }
    }
  }

  private styleOf(roll: number): HouseStyle {
    let r = roll;
    for (const [style, share] of [['ruin', C.ruinShare], ['ribbed', C.ribbedShare], ['gable', C.gableShare], ['setback', C.setbackShare]] as const) {
      r -= share;
      if (r < 0) return style;
    }
    return 'block';
  }

  /** A few houses become towers that stand over the rest, so parts of the city can be told apart. */
  private raiseTowers(): void {
    const towers: House[] = [];
    const [ax, az] = [Math.cos(this.avenue), Math.sin(this.avenue)];
    for (let k = 0; k < 600 && towers.length < C.towers; k++) {
      const h = this.houses[Math.floor(this.rand() * this.houses.length)];
      if (!h || Math.min(h.halfWidth, h.halfDepth) < 7.5) continue;
      const [dx, dz] = [h.x - this.obelisk.x, h.z - this.obelisk.z];
      if (dx * ax + dz * az > 0 && Math.abs(dx * az - dz * ax) < C.towerClear) continue;
      if (towers.some((t) => Math.hypot(t.x - h.x, t.z - h.z) < C.towerGap)) continue;
      h.style = 'tower';
      h.height = lerp(C.towerHeight[0], C.towerHeight[1], this.rand());
      towers.push(h);
    }
  }

  /** Meters inside a house. */
  public rock(x: number, z: number): number {
    let d = -Infinity;
    for (const h of this.byCell.get(cellOf(x, z)) ?? []) {
      const [ux, uz] = [Math.cos(h.angle), Math.sin(h.angle)];
      const [dx, dz] = [x - h.x, z - h.z];
      d = Math.max(d, Math.min(h.halfDepth - Math.abs(dx * ux + dz * uz), h.halfWidth - Math.abs(dz * ux - dx * uz)));
    }
    return d;
  }

  /** Only the cliffs around the city are made of ground. The houses stand on it. */
  public rockHeight(x: number, z: number, depth: number): number {
    if (Math.hypot(x, z) < TERRAIN.rimRadius) return 0;
    const top = lerp(C.cliffs[0], C.cliffs[1], 0.5 + 0.5 * this.crown.noise(x * 0.008 + 3, z * 0.008));
    const lower = smoothstep(0, C.cliffSlope * 0.4, depth);
    const upper = smoothstep(C.cliffSlope * 0.6, C.cliffSlope, depth);
    return top * (0.55 * lower + 0.45 * upper) + this.crown.ridged(x * 0.017, z * 0.017, 2) * 20 * upper;
  }

  public at(x: number, z: number): LandPoint {
    const far = Math.hypot(x - this.obelisk.x, z - this.obelisk.z) / (C.obeliskRadius + C.edge);
    return {
      height: this.params.waterLevel + C.floorHeight + C.rise * Math.max(0, 1 - far),
      swell: 1,
      river: 0,
      biomes: { tundra: 0, burned: 0.62, spikes: 0.38, trenches: 0, dominant: 'burned' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, _x: number, _z: number): number {
    return 0;
  }
}
