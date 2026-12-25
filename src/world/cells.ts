import { Simplex2D } from './noise';
import type { Vec2 } from './obeliskPath';

/**
 * Splits the land into cells, one around each site, with lines between them that wind a little. Ways along the lines
 * always lead on and around, so whatever fills the cells never makes a dead end.
 */
export class Cells<T extends Vec2> {
  public readonly sites: T[] = [];
  private readonly noise: Simplex2D;
  private readonly at = { x: 0, z: 0 };

  constructor(seed: number, private readonly winding: number, private readonly frequency: number) {
    this.noise = new Simplex2D(seed);
  }

  /** Adds sites anywhere within `reach` of the middle of the map, none closer than `gap` to another. */
  public scatter(rand: () => number, tries: number, reach: number, gap: number, make: (p: Vec2) => T | null): void {
    for (let k = 0; k < tries; k++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * reach;
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      if (this.sites.some((s) => (s.x - p.x) ** 2 + (s.z - p.z) ** 2 < gap * gap)) continue;
      const site = make(p);
      if (site) this.sites.push(site);
    }
  }

  private wind(x: number, z: number): void {
    const f = this.frequency;
    this.at.x = x + this.noise.noise(x * f, z * f) * this.winding;
    this.at.z = z + this.noise.noise(x * f + 31.7, z * f - 12.9) * this.winding;
  }

  public nearest(x: number, z: number): T {
    this.wind(x, z);
    let best = this.sites[0];
    let bestD = Infinity;
    for (const s of this.sites) {
      const d = (s.x - this.at.x) ** 2 + (s.z - this.at.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  /** Meters from (x, z) to the edge of its cell. */
  public toEdge(x: number, z: number): number {
    const s = this.nearest(x, z);
    const { at } = this;
    const own = (s.x - at.x) ** 2 + (s.z - at.z) ** 2;
    let d = Infinity;
    for (const o of this.sites) {
      if (o === s) continue;
      d = Math.min(d, ((o.x - at.x) ** 2 + (o.z - at.z) ** 2 - own) / (2 * Math.hypot(o.x - s.x, o.z - s.z)));
    }
    return d;
  }
}
