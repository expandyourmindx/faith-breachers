import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { Prow } from './places';
import { TerrainShape } from './terrainConfig';
import { GAS_START_RADIUS } from './types';

interface Massif {
  x: number;
  z: number;
  /** Half length and half width. */
  a: number;
  b: number;
  cos: number;
  sin: number;
  /** Sideways bow of the ridge at its ends. */
  bend: number;
  peak: number;
  /** No part of the wall or its slope reaches past this. */
  reach: number;
}

/** The solid things of a map, as everyone who has to get around them sees them. Distances are meters, negative inside. */
export interface Walls {
  /** Separate masses on the map. */
  readonly count: number;
  distance(x: number, z: number): number;
  /** Which wall stands between two points, or -1. */
  blocker(ax: number, az: number, bx: number, bz: number, margin: number): number;
  shorterSide(wall: number, x: number, z: number, targetX: number, targetZ: number): 1 | -1;
  alongWall(wall: number, side: number, x: number, z: number, gap: number): { x: number; z: number } | null;
  toOpenGround(x: number, z: number): { x: number; z: number };
  away(x: number, z: number): { x: number; z: number };
  height(x: number, z: number, distance: number): number;
}

/** Signed clearance at (x, z): how many meters it lies outside every road, POI and view that must stay open. */
export type KeepOpenFn = (x: number, z: number) => number;

const CANDIDATES_PER_SIZE = 420;
const SIZE_STEPS = 10;
const OUTLINE_POINTS = 32;
/** Farther out than this, the exact distance to a wall does not matter to anyone. */
const FAR = 60;

/**
 * Solid rock masses the player and enemies go around, plus the cliffs ringing the map. Each one is a
 * separate ellipse with a rough outline, never closer to another than `wallGap`, so there are no dead ends.
 */
export class RockWalls implements Walls {
  private readonly massifs: Massif[] = [];
  private readonly outline: Simplex2D;
  private readonly crest: Simplex2D;
  private readonly normal = { x: 0, z: 0 };

  constructor(
    seed: number,
    coverage: number,
    private readonly heightMult: number,
    keepOpen: KeepOpenFn,
    private readonly T: TerrainShape,
    prows: readonly Prow[] = []
  ) {
    this.outline = new Simplex2D(seed + 1901);
    this.crest = new Simplex2D(seed + 1902);
    for (const p of prows) {
      this.massifs.push({
        x: p.x, z: p.z, a: p.a, b: p.b, cos: p.dirX, sin: p.dirZ, bend: 0,
        peak: p.height * T.prowFooting,
        reach: p.a + T.wallOutlineWarp + T.wallTalusWidth,
      });
    }
    this.place(mulberry32(seed + 1903), coverage, keepOpen);
  }

  public get count(): number {
    return this.massifs.length;
  }

  /** Largest first, so big shapes claim the open country and smaller ones fill in between. */
  private place(rand: () => number, coverage: number, keepOpen: KeepOpenFn): void {
    const T = this.T;
    const goal = coverage * Math.PI * GAS_START_RADIUS * GAS_START_RADIUS;
    let area = 0;
    for (let step = 0; step < SIZE_STEPS; step++) {
      const size = lerp(T.wallMaxLength, T.wallMinLength, step / (SIZE_STEPS - 1));
      for (let i = 0; i < CANDIDATES_PER_SIZE; i++) {
        if (area >= goal) return;
        const ang = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * GAS_START_RADIUS;
        const yaw = rand() * Math.PI;
        const a = size * (0.9 + rand() * 0.2);
        const small = 1 - (size - T.wallMinLength) / (T.wallMaxLength - T.wallMinLength);
        const b = a * lerp(T.wallMinAspect, T.wallMaxAspect, small) * (0.85 + rand() * 0.3);
        const bend = (rand() * 2 - 1) * T.wallMaxBend * a * (1 - small);
        const m: Massif = {
          x: Math.cos(ang) * r,
          z: Math.sin(ang) * r,
          a,
          b,
          cos: Math.cos(yaw),
          sin: Math.sin(yaw),
          bend,
          peak: lerp(T.wallMinPeak, T.wallMaxPeak, (0.65 * (a - T.wallMinLength)) / (T.wallMaxLength - T.wallMinLength) + 0.35 * rand()),
          reach: a + Math.abs(bend) + T.wallOutlineWarp + T.wallTalusWidth,
        };
        if (!this.fits(m, keepOpen)) continue;
        this.massifs.push(m);
        area += Math.PI * a * b;
      }
    }
  }

  private fits(m: Massif, keepOpen: KeepOpenFn): boolean {
    const T = this.T;
    if (keepOpen(m.x, m.z) < m.b) return false;
    for (const o of this.massifs) {
      if (this.ellipseDistance(o, m.x, m.z) < m.b + T.wallGap) return false;
    }
    for (let i = 0; i < OUTLINE_POINTS; i++) {
      const t = (i / OUTLINE_POINTS) * Math.PI * 2;
      const u = Math.cos(t) * (m.a + T.wallOutlineWarp);
      const v = Math.sin(t) * (m.b + T.wallOutlineWarp) + m.bend * Math.cos(t) * Math.cos(t);
      const x = m.x + u * m.cos - v * m.sin;
      const z = m.z + u * m.sin + v * m.cos;
      if (keepOpen(x, z) < 0) return false;
      if (T.rimRadius - Math.hypot(x, z) < T.wallGap) return false;
      for (const o of this.massifs) if (this.ellipseDistance(o, x, z) < T.wallGap) return false;
    }
    return true;
  }

  /** First-order distance to the smooth ellipse, negative inside. */
  private ellipseDistance(m: Massif, x: number, z: number): number {
    const dx = x - m.x;
    const dz = z - m.z;
    const u = (dx * m.cos + dz * m.sin) / m.a;
    const v = (-dx * m.sin + dz * m.cos - m.bend * Math.min(1.5, u * u)) / m.b;
    const k = Math.hypot(u, v);
    if (k < 1e-4) return -m.b;
    const d = ((k - 1) * k) / Math.hypot(u / m.a, v / m.b);
    // The estimate blows up towards the center; the half width is the most it can be
    return Math.max(-m.b, d);
  }

  /** Pushes the outline in and out into buttresses and gullies. */
  private warp(x: number, z: number): number {
    const broad = this.outline.noise(x * 0.028, z * 0.028);
    const ribs = 1 - Math.abs(this.outline.noise(x * 0.071 + 17.3, z * 0.071 - 5.1));
    return this.T.wallOutlineWarp * (broad * 0.55 + (ribs * ribs - 0.5) * 0.9);
  }

  /** Meters to the nearest wall, negative inside one. Capped at `FAR`. */
  public distance(x: number, z: number): number {
    const T = this.T;
    let d = T.rimRadius - Math.hypot(x, z);
    for (const m of this.massifs) {
      const dx = x - m.x;
      const dz = z - m.z;
      const lim = m.reach + Math.min(d, FAR);
      if (dx * dx + dz * dz > lim * lim) continue;
      d = Math.min(d, this.ellipseDistance(m, x, z));
    }
    if (d > FAR) return FAR;
    return d < T.wallTalusWidth + T.wallOutlineWarp * 2 ? d - this.warp(x, z) : d;
  }

  /**
   * Index of the first wall standing between two points, or -1. Steps by the distance to the nearest wall,
   * so open ground is cheap. `margin` is the room a body needs, waived beside the target.
   */
  public blocker(ax: number, az: number, bx: number, bz: number, margin: number): number {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1) return -1;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    for (let t = 0; t < len; ) {
      const x = ax + ux * t;
      const z = az + uz * t;
      const d = this.distance(x, z);
      if (d < (len - t > margin * 3 ? margin : 0)) return this.nearest(x, z);
      t += Math.max(1.5, d * 0.8);
    }
    return -1;
  }

  private nearest(x: number, z: number): number {
    let best = -1;
    // The rim counts as no wall: nothing has to go around it
    let bestD = this.T.rimRadius - Math.hypot(x, z);
    for (let i = 0; i < this.massifs.length; i++) {
      const m = this.massifs[i];
      if (Math.hypot(x - m.x, z - m.z) > m.reach + bestD) continue;
      const d = this.ellipseDistance(m, x, z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Shorter way around one wall from (x, z) to the target: 1 or -1, the turn to take in `alongWall`. */
  public shorterSide(wall: number, x: number, z: number, targetX: number, targetZ: number): 1 | -1 {
    const m = this.massifs[wall];
    const via = (end: number): number => {
      const ex = m.x + end * m.a * m.cos - m.bend * m.sin;
      const ez = m.z + end * m.a * m.sin + m.bend * m.cos;
      return Math.hypot(ex - x, ez - z) + Math.hypot(ex - targetX, ez - targetZ);
    };
    const dx = x - m.x;
    const dz = z - m.z;
    const u = (dx * m.cos + dz * m.sin) / m.a;
    const above = -dx * m.sin + dz * m.cos - m.bend * Math.min(1.5, u * u) >= 0;
    return via(1) <= via(-1) === above ? -1 : 1;
  }

  /**
   * Direction to walk around one wall, holding `gap` meters off its smooth outline so gullies never trap anyone.
   * Null when the wall is still far away. The returned object is reused.
   */
  public alongWall(wall: number, side: number, x: number, z: number, gap: number): { x: number; z: number } | null {
    const m = this.massifs[wall];
    if (!m) return null;
    const d = this.ellipseDistance(m, x, z);
    if (d > gap * 2) return null;
    const e = 1;
    let nx = this.ellipseDistance(m, x + e, z) - this.ellipseDistance(m, x - e, z);
    let nz = this.ellipseDistance(m, x, z + e) - this.ellipseDistance(m, x, z - e);
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    const lean = Math.max(-0.8, Math.min(1.5, (gap - d) / (gap * 0.5)));
    this.normal.x = -nz * side + nx * lean;
    this.normal.z = nx * side + nz * lean;
    return this.normal;
  }

  /** Unit vector to open ground from beside a wall, ignoring its gullies. The returned object is reused. */
  public toOpenGround(x: number, z: number): { x: number; z: number } {
    const m = this.massifs[this.nearest(x, z)];
    const e = 1;
    const nx = m ? this.ellipseDistance(m, x + e, z) - this.ellipseDistance(m, x - e, z) : -x;
    const nz = m ? this.ellipseDistance(m, x, z + e) - this.ellipseDistance(m, x, z - e) : -z;
    const len = Math.hypot(nx, nz) || 1;
    this.normal.x = nx / len;
    this.normal.z = nz / len;
    return this.normal;
  }

  /** Unit vector pointing away from the nearest wall. The returned object is reused. */
  public away(x: number, z: number): { x: number; z: number } {
    const e = 1.5;
    const gx = this.distance(x + e, z) - this.distance(x - e, z);
    const gz = this.distance(x, z + e) - this.distance(x, z - e);
    const len = Math.hypot(gx, gz) || 1;
    this.normal.x = gx / len;
    this.normal.z = gz / len;
    return this.normal;
  }

  /** Height the walls add to the ground at (x, z). `distance` is the value from `distance(x, z)`. */
  public height(x: number, z: number, distance: number): number {
    const T = this.T;
    if (distance >= T.wallTalusWidth) return 0;
    const slope = 1 - Math.max(0, distance) / T.wallTalusWidth;
    const talus = T.wallTalusHeight * slope * slope;
    if (distance >= 0) return talus;

    const depth = -distance;
    const face = 1 - Math.pow(1 - Math.min(1, depth / T.wallFaceDepth), 2);
    const jag = this.crest.ridged(x * 0.019, z * 0.019, 3);
    // Peak height of whichever wall this is
    let peak = T.rimPeak;
    let halfWidth = 40;
    for (const m of this.massifs) {
      const dx = x - m.x;
      const dz = z - m.z;
      if (dx * dx + dz * dz > m.reach * m.reach) continue;
      if (this.ellipseDistance(m, x, z) < T.wallOutlineWarp * 2) {
        peak = m.peak;
        halfWidth = m.b;
        break;
      }
    }
    const crown = smoothstep(T.wallFaceDepth * 0.5, halfWidth * 0.95, depth);
    let h = peak * this.heightMult * (0.42 * face + 0.58 * crown) * (0.4 + 0.85 * jag);
    // Bedding ledges, so faces read as layered rock instead of a cone
    const layer = 6.5;
    const k = h / layer;
    const step = Math.floor(k) + smoothstep(0.25, 0.8, k - Math.floor(k));
    h = lerp(h, step * layer, 0.55 * smoothstep(1, 4, depth));
    return talus + h;
  }
}
