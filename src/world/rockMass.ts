import { Simplex2D } from './noise';
import type { Landform } from './places';
import type { KeepOpenFn, Walls } from './rockWalls';
import type { TerrainShape } from './terrainConfig';

const CELL = 3;
const HALF = 459;
const SIZE = (HALF * 2) / CELL + 1;
/** Farther out than this, the exact distance to a wall does not matter to anyone. */
const FAR = 60;
const INF = 1e12;

/** Squared distance, in cells, from every cell to the nearest one where `at` is `value`. Felzenszwalb's two passes. */
function squaredDistance(at: Uint8Array, value: number): Float32Array {
  const n = SIZE;
  const out = new Float32Array(n * n);
  for (let i = 0; i < out.length; i++) out[i] = at[i] === value ? 0 : INF;
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const edge = new Float64Array(n + 1);
  const pass = (start: number, step: number): void => {
    for (let q = 0; q < n; q++) f[q] = out[start + q * step];
    let k = 0;
    v[0] = 0;
    edge[0] = -INF;
    edge[1] = INF;
    for (let q = 1; q < n; q++) {
      let s: number;
      do {
        const p = v[k];
        s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
      } while (s <= edge[k] && --k >= 0);
      v[++k] = q;
      edge[k] = s;
      edge[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (edge[k + 1] < q) k++;
      out[start + q * step] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let i = 0; i < n; i++) pass(i, n);
  for (let j = 0; j < n; j++) pass(j * n, 1);
  return out;
}

/**
 * Rock that fills the land and leaves only the ways between it: canyons, caves, streets. The landform says where it
 * stands, everything that must stay open is cut out of it, and slivers too thin to look like rock are dropped.
 * `Routes` finds the way through.
 */
export class RockMass implements Walls {
  public readonly count: number;
  private readonly field = new Float32Array(SIZE * SIZE);
  private readonly outline: Simplex2D;
  private readonly normal = { x: 0, z: 0 };

  constructor(seed: number, private readonly land: Landform, keepOpen: KeepOpenFn, private readonly T: TerrainShape, private readonly heightMult: number) {
    this.outline = new Simplex2D(seed + 1901);
    const n = SIZE;
    const solid = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * CELL - HALF;
        const z = j * CELL - HALF;
        if (land.rock!(x, z) > 0 && keepOpen(x, z) > 0) solid[j * n + i] = 1;
      }
    }
    // Only what a disc of this size fits into stays
    const thin = (T.massMinHalf / CELL) ** 2;
    const toOpen = squaredDistance(solid, 0);
    for (let i = 0; i < solid.length; i++) solid[i] = toOpen[i] > thin ? 1 : 0;
    const toCore = squaredDistance(solid, 1);
    for (let i = 0; i < solid.length; i++) solid[i] = toCore[i] <= thin ? 1 : 0;
    this.count = this.countIslands(solid);

    const inside = squaredDistance(solid, 0);
    const outside = squaredDistance(solid, 1);
    const raw = new Float32Array(n * n);
    for (let i = 0; i < raw.length; i++) raw[i] = Math.min(FAR, (Math.sqrt(outside[i]) - Math.sqrt(inside[i])) * CELL);
    // Rounds off the steps of the grid
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let oj = -1; oj <= 1; oj++) {
          for (let oi = -1; oi <= 1; oi++) {
            const at = Math.max(0, Math.min(n - 1, j + oj)) * n + Math.max(0, Math.min(n - 1, i + oi));
            sum += raw[at] * (oi === 0 ? 2 : 1) * (oj === 0 ? 2 : 1);
          }
        }
        this.field[j * n + i] = sum / 16;
      }
    }
  }

  private countIslands(solid: Uint8Array): number {
    const seen = new Uint8Array(solid.length);
    const stack: number[] = [];
    let count = 0;
    for (let start = 0; start < solid.length; start++) {
      if (!solid[start] || seen[start]) continue;
      count++;
      seen[start] = 1;
      stack.push(start);
      while (stack.length > 0) {
        const c = stack.pop()!;
        for (const next of [c - 1, c + 1, c - SIZE, c + SIZE]) {
          if (next < 0 || next >= solid.length || !solid[next] || seen[next]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    return count;
  }

  private warp(x: number, z: number): number {
    const broad = this.outline.noise(x * 0.028, z * 0.028);
    const ribs = 1 - Math.abs(this.outline.noise(x * 0.071 + 17.3, z * 0.071 - 5.1));
    return this.T.wallOutlineWarp * (broad * 0.55 + (ribs * ribs - 0.5) * 0.9);
  }

  public distance(x: number, z: number): number {
    const rim = this.T.rimRadius - Math.hypot(x, z);
    const u = Math.max(0, Math.min(SIZE - 1.001, (x + HALF) / CELL));
    const v = Math.max(0, Math.min(SIZE - 1.001, (z + HALF) / CELL));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const at = j * SIZE + i;
    const f = this.field;
    const d = Math.min(rim, (f[at] * (1 - fu) + f[at + 1] * fu) * (1 - fv) + (f[at + SIZE] * (1 - fu) + f[at + SIZE + 1] * fu) * fv);
    if (d > FAR) return FAR;
    return d < this.T.wallTalusWidth + this.T.wallOutlineWarp * 2 && this.T.wallOutlineWarp > 0 ? d - this.warp(x, z) : d;
  }

  /** 0 if something stands between two points, or -1. All of it counts as one wall. */
  public blocker(ax: number, az: number, bx: number, bz: number, margin: number): number {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1) return -1;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    for (let t = 0; t < len; ) {
      const d = this.distance(ax + ux * t, az + uz * t);
      if (d < (len - t > margin * 3 ? margin : 0)) return 0;
      t += Math.max(1.5, d * 0.8);
    }
    return -1;
  }

  public shorterSide(): 1 | -1 {
    return 1;
  }

  /** Never: `Routes` leads everyone through, following one face would only go in circles. */
  public alongWall(): null {
    return null;
  }

  public toOpenGround(x: number, z: number): { x: number; z: number } {
    return this.slope(x, z, 5);
  }

  public away(x: number, z: number): { x: number; z: number } {
    return this.slope(x, z, 1.5);
  }

  private slope(x: number, z: number, e: number): { x: number; z: number } {
    const gx = this.distance(x + e, z) - this.distance(x - e, z);
    const gz = this.distance(x, z + e) - this.distance(x, z - e);
    const len = Math.hypot(gx, gz) || 1;
    this.normal.x = gx / len;
    this.normal.z = gz / len;
    return this.normal;
  }

  public height(x: number, z: number, distance: number): number {
    const T = this.T;
    if (distance >= T.wallTalusWidth) return 0;
    const slope = 1 - Math.max(0, distance) / T.wallTalusWidth;
    const talus = T.wallTalusHeight * slope * slope;
    return distance >= 0 ? talus : talus + this.land.rockHeight!(x, z, -distance) * this.heightMult;
  }
}
