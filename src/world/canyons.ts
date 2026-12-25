import { Cells } from './cells';
import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { Arch, LandPoint, Landform, PoiId } from './places';
import type { KeepOpenFn, Walls } from './rockWalls';
import { CANYONS as C } from './terrainConfig';
import type { WorldParams } from './types';

interface Mesa extends Vec2 {
  peak: number;
  /** Share of the height that the lower cliff takes. */
  shelf: number;
}

/**
 * Red tablelands cut up by canyons. Every mesa stands alone, so every canyon leads on and around, and one straight
 * gorge runs from the breach to the Obelisk under a great stone arch. The horde can only come down the canyons.
 */
export class CanyonLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];
  public readonly arches: Arch[] = [];

  private readonly mesas: Cells<Mesa>;
  private readonly width: Simplex2D;
  private readonly crown: Simplex2D;
  private readonly rand: () => number;
  private readonly length: number;
  private readonly dir: Vec2;

  constructor(seed: number, private readonly params: WorldParams) {
    this.mesas = new Cells(seed + 2401, C.winding, C.windingFrequency);
    this.width = new Simplex2D(seed + 2402);
    this.crown = new Simplex2D(seed + 2403);
    const rand = (this.rand = mulberry32(seed + 2404));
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

    // Pairs of mesas face each other across the gorge. The rest lie anywhere, no two too close
    const mesa = (p: Vec2): Mesa => ({ ...p, peak: pick(C.peak), shelf: pick(C.shelf) });
    for (let along = C.pairFrom; along < this.length - C.pairEnd; along += pick(C.pairGap)) {
      const off = pick(C.pairOffset);
      this.mesas.sites.push(mesa(this.beside(along, off)), mesa(this.beside(along + (rand() - 0.5) * 10, -off + (rand() - 0.5) * 6)));
    }
    this.mesas.scatter(rand, C.tries, C.sitesTo, C.siteGap, (p) => {
      const along = (p.x - this.spawn.x) * this.dir.x + (p.z - this.spawn.z) * this.dir.z;
      const off = Math.abs((p.z - this.spawn.z) * this.dir.x - (p.x - this.spawn.x) * this.dir.z);
      return along > -20 && along < this.length && off < C.pairOffset[0] ? null : mesa(p);
    });
  }

  private beside(along: number, side: number): Vec2 {
    return { x: this.spawn.x + this.dir.x * along - this.dir.z * side, z: this.spawn.z + this.dir.z * along + this.dir.x * side };
  }

  /** Meters inside a mesa: how far it is to the line halfway to the next one, less half a canyon. */
  public rock(x: number, z: number): number {
    if (Math.hypot(x, z) > C.ringInner) return -1;
    return this.mesas.toEdge(x, z) - lerp(C.halfWidth[0], C.halfWidth[1], 0.5 + 0.5 * this.width.noise(x * 0.009, z * 0.009));
  }

  /** Two sheer cliffs with a ledge between them, a flat top, and here and there a broken crown on it. */
  public rockHeight(x: number, z: number, depth: number): number {
    const m = this.mesas.nearest(x, z);
    const ledge = C.ledge * (0.5 + 0.5 * this.crown.noise(x * 0.03, z * 0.03) + 0.3);
    const lower = smoothstep(0, C.cliff, depth);
    const upper = smoothstep(C.cliff + ledge, C.cliff * 2 + ledge, depth);
    const flat = m.peak * (m.shelf * lower + (1 - m.shelf) * upper);
    const rough = this.crown.fbm(x * 0.045, z * 0.045, 2) * C.topRoughness * upper;
    const crown = smoothstep(0.12, 0.42, this.crown.noise(x * 0.021 + 9.1, z * 0.021 - 4.7)) * smoothstep(C.crownFrom, C.crownFrom + 7, depth);
    return Math.max(0, flat + rough + crown * C.crownHeight * (0.7 + 0.5 * this.crown.ridged(x * 0.06, z * 0.06, 2)));
  }

  public at(): LandPoint {
    return {
      height: this.params.waterLevel + C.floorHeight,
      swell: 1,
      river: 0,
      biomes: { tundra: 0.08, burned: 0.92, spikes: 0, trenches: 0, dominant: 'burned' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, x: number, z: number): number {
    // Where canyons meet anyway, so less of a mesa has to go
    return Math.max(-30, -this.rock(x, z) * 0.6) * 0.5;
  }

  public placeProws(_layout: ObeliskPathLayout): void {}

  /** The great arch over the gorge, then natural bridges over other canyons. */
  public finish(walls: Walls, free: KeepOpenFn): void {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    // Sideways from the middle until there is enough rock to grow out of
    const foot = (from: Vec2, dx: number, dz: number, most: number): Vec2 | null => {
      for (let t = 4; t < most; t += 1.5) {
        const p = { x: from.x + dx * t, z: from.z + dz * t };
        if (walls.distance(p.x, p.z) < -C.archRoot) return { x: p.x + dx * 5, z: p.z + dz * 5 };
      }
      return null;
    };
    // Clear of the Obelisk's tip as seen from the breach
    for (let along = C.greatArchAt[0]; along <= C.greatArchAt[1] && this.arches.length === 0; along += 6) {
      const c = this.beside(along, 0);
      const a = foot(c, -this.dir.z, this.dir.x, C.greatArchReach);
      const b = foot(c, this.dir.z, -this.dir.x, C.greatArchReach);
      if (!a || !b) continue;
      const under = C.floorHeight + 2 + ((C.obeliskTop - 4) * along) / this.length + C.greatArchRoom;
      // Its cliffs have to be tall enough to carry it
      for (const p of [a, b]) {
        const m = this.mesas.nearest(p.x, p.z);
        m.peak = Math.max(m.peak, under + C.greatArchThick);
        m.shelf = 0.5;
      }
      this.arches.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, under, thick: C.greatArchThick, width: C.greatArchWidth, rise: under * 0.42 });
    }
    for (let k = 0; k < 900 && this.arches.length <= C.bridges; k++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (C.ringInner - 40);
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      const room = walls.distance(p.x, p.z);
      if (room < 8 || room > 24 || free(p.x, p.z) < 12) continue;
      const n = walls.away(p.x, p.z);
      const [nx, nz] = [n.x, n.z];
      const one = foot(p, nx, nz, 50);
      const two = foot(p, -nx, -nz, 50);
      if (!one || !two || Math.hypot(one.x - two.x, one.z - two.z) > C.bridgeSpan) continue;
      if (this.arches.some((o) => Math.hypot((o.ax + o.bx) / 2 - p.x, (o.az + o.bz) / 2 - p.z) < C.bridgeGap)) continue;
      const under = pick(C.bridgeUnder);
      this.arches.push({ ax: one.x, az: one.z, bx: two.x, bz: two.z, under, thick: pick(C.bridgeThick), width: pick(C.bridgeWidth), rise: under * 0.35 });
    }
  }
}
