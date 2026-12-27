import { RAMP, WALL } from './front';
import type { Landform } from './places';
import type { Walls } from './rockWalls';
import { PLAYABLE_RADIUS } from './types';

const CELL = 3;
const SIZE = Math.ceil((PLAYABLE_RADIUS * 2) / CELL);
/** Cells to each side of a player that are worked out. Whoever is left farther behind comes back near them anyway. */
const REACH = 58;
const SPAN = REACH * 2 + 1;
/** Room a body needs, and the room it would rather have. */
const TIGHT = 2;
const COMFORT = 6;
const BLOCKED = 255;
const UNKNOWN = 65535;
/** Costs are whole numbers under this, so a ring of lists sorts them without a heap. */
const RING = 64;
const LOOK_AHEAD = 3;
const CLIMB_STEP = 1;
const STEPS = [-1, 0, 1, 0, 0, -1, 0, 1, -1, -1, 1, -1, -1, 1, 1, 1];
/** For each direction in `STEPS`, the one back. */
const OPPOSITE = [1, 0, 3, 2, 7, 6, 5, 4];

interface Field {
  /** Cell of the player this was worked out for. */
  i: number;
  j: number;
  cost: Uint16Array;
}

/** The whole map as seen from one place: how far everywhere is on foot, and the way there. */
export class WalkMap {
  public static readonly CELL = CELL;
  private readonly cost: Uint16Array;
  private readonly at = { x: 0, z: 0 };

  constructor(cost: Uint16Array) {
    this.cost = cost;
  }

  private cell(x: number, z: number): number {
    const i = Math.max(0, Math.min(SIZE - 1, Math.floor((x + PLAYABLE_RADIUS) / CELL)));
    const j = Math.max(0, Math.min(SIZE - 1, Math.floor((z + PLAYABLE_RADIUS) / CELL)));
    return j * SIZE + i;
  }

  /** Meters, or Infinity in rock. */
  public meters(x: number, z: number): number {
    const c = this.cost[this.cell(x, z)];
    return c === UNKNOWN ? Infinity : (c * CELL) / 10;
  }

  /** A point `cells` steps along the way from (x, z), or null in rock. The returned object is reused. */
  public ahead(x: number, z: number, cells: number): { x: number; z: number } | null {
    const { cost } = this;
    let at = this.cell(x, z);
    if (cost[at] === UNKNOWN) return null;
    for (let k = 0; k < cells; k++) {
      let best = at;
      const i = at % SIZE;
      for (let s = 0; s < STEPS.length; s += 2) {
        const ni = i + STEPS[s];
        const next = at + STEPS[s + 1] * SIZE + STEPS[s];
        if (ni < 0 || ni >= SIZE || next < 0 || next >= cost.length || cost[next] >= cost[best]) continue;
        best = next;
      }
      if (best === at) break;
      at = best;
    }
    this.at.x = ((at % SIZE) + 0.5) * CELL - PLAYABLE_RADIUS;
    this.at.z = (Math.floor(at / SIZE) + 0.5) * CELL - PLAYABLE_RADIUS;
    return this.at;
  }
}

/**
 * The way to each player through a maze. One flood from the player tells everyone around where to go, so the size of
 * the horde does not matter. Worked out again only when the player enters another cell.
 */
export class Routes {
  /** What each cell costs on top of its length. `BLOCKED` in rock. */
  private readonly extra = new Uint8Array(SIZE * SIZE);
  private readonly footing: ((x: number, z: number) => number) | null = null;
  private readonly depth: ((x: number, z: number) => number) | null = null;
  /** Per cell, from which of its eight neighbours (`STEPS`) a walker gets there. */
  private readonly steps: Uint8Array | null = null;
  private readonly fields: Field[] = [];
  private readonly ring: Int32Array[] = Array.from({ length: RING }, () => new Int32Array(SPAN * 8));
  private readonly ringCount = new Int32Array(RING);
  private readonly dir = { x: 0, z: 0 };
  private readonly stop = { x: 0, z: 0 };

  constructor(walls: Walls, land: Landform | null = null) {
    if (land?.footing && land.trench) {
      this.footing = (x, z) => land.footing!(x, z);
      this.depth = (x, z) => land.trench!(x, z);
      this.steps = new Uint8Array(SIZE * SIZE);
    }
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const d = walls.distance((i + 0.5) * CELL - PLAYABLE_RADIUS, (j + 0.5) * CELL - PLAYABLE_RADIUS);
        if (this.steps) {
          const x = (i + 0.5) * CELL - PLAYABLE_RADIUS;
          const z = (j + 0.5) * CELL - PLAYABLE_RADIUS;
          let mask = 0;
          for (let s = 0; s < 8; s++) if (!this.climbs(x + STEPS[s * 2] * CELL, z + STEPS[s * 2 + 1] * CELL, x, z)) mask |= 1 << s;
          this.steps[j * SIZE + i] = mask;
        }
        this.extra[j * SIZE + i] = d < TIGHT ? BLOCKED : d < COMFORT ? Math.round((COMFORT - d) * 4) : 0;
      }
    }
  }

  /** Meters to walk from (x, z) to the player, or Infinity where nobody finds a way. */
  public length(player: number, px: number, pz: number, x: number, z: number): number {
    const f = this.field(player, px, pz);
    const at = this.index(f, x, z);
    return at < 0 || f.cost[at] === UNKNOWN ? Infinity : (f.cost[at] * CELL) / 10;
  }

  /**
   * How far every cell of the map is from (x, z) on foot, for whoever can leap a trench. Slow: only while a map is built.
   */
  public survey(x: number, z: number): WalkMap {
    const cost = new Uint16Array(SIZE * SIZE).fill(UNKNOWN);
    const ring: number[][] = Array.from({ length: RING }, () => []);
    const cell = (v: number): number => Math.max(0, Math.min(SIZE - 1, Math.floor((v + PLAYABLE_RADIUS) / CELL)));
    const start = cell(z) * SIZE + cell(x);
    cost[start] = 0;
    ring[0].push(start);
    let left = 1;
    for (let c = 0; left > 0; c++) {
      const list = ring[c % RING];
      for (const at of list) {
        left--;
        if (cost[at] !== c) continue;
        const i = at % SIZE;
        const j = (at - i) / SIZE;
        for (let s = 0; s < STEPS.length; s += 2) {
          const ni = i + STEPS[s];
          const nj = j + STEPS[s + 1];
          if (ni < 0 || nj < 0 || ni >= SIZE || nj >= SIZE) continue;
          const next = nj * SIZE + ni;
          if (this.extra[next] === BLOCKED) continue;
          const to = c + (s < 8 ? 10 : 14) + this.extra[next];
          if (to >= cost[next]) continue;
          cost[next] = to;
          ring[to % RING].push(next);
          left++;
        }
      }
      list.length = 0;
    }
    return new WalkMap(cost);
  }

  /** Unit direction from (x, z) to the player, or null where nobody finds a way. The returned object is reused. */
  public toward(player: number, px: number, pz: number, x: number, z: number): { x: number; z: number } | null {
    const f = this.field(player, px, pz);
    let at = this.index(f, x, z);
    if (at < 0) return null;
    const { cost } = f;
    // Beside a trench wall, the middle of its own cell can lie on the other side
    if (this.steps && this.cut(f, x, z, at)) {
      let best = -1;
      for (let s = 0; s < STEPS.length; s += 2) {
        const next = at + STEPS[s + 1] * SPAN + STEPS[s];
        if (next < 0 || next >= cost.length || (best >= 0 && cost[next] >= cost[best]) || this.cut(f, x, z, next)) continue;
        best = next;
      }
      if (best >= 0) at = best;
    }
    // A few cells ahead, so the way does not turn in eighths
    let goal = at;
    for (let k = 0; k < LOOK_AHEAD; k++) {
      let best = at;
      for (let s = 0; s < STEPS.length; s += 2) {
        const next = at + STEPS[s + 1] * SPAN + STEPS[s];
        if (next < 0 || next >= cost.length || cost[next] >= cost[best] || !this.opens(f, at, s)) continue;
        best = next;
      }
      if (best === at) break;
      at = best;
      if (!this.steps || (k === 0 && Math.hypot(this.midX(f, goal) - x, this.midZ(f, goal) - z) < 0.8) || !this.cut(f, x, z, at)) goal = at;
    }
    if (cost[goal] === UNKNOWN) return null;
    const dx = this.midX(f, goal) - x;
    const dz = this.midZ(f, goal) - z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return null;
    this.dir.x = dx / len;
    this.dir.z = dz / len;
    return this.dir;
  }

  /** Whether a walker may take this step. Only trench walls stop it. */
  public canStep(ax: number, az: number, bx: number, bz: number): boolean {
    if (!this.footing) return true;
    const from = this.footing(ax, az);
    const to = this.footing(bx, bz);
    return to <= from || to === RAMP;
  }

  /** Whether a walker going straight from a to b comes to a trench wall it cannot climb. */
  public climbs(ax: number, az: number, bx: number, bz: number): boolean {
    if (!this.footing) return false;
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / CLIMB_STEP);
    let from = this.footing(ax, az);
    for (let k = 1; k <= steps; k++) {
      const to = this.footing(ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps);
      if (to > from && to !== RAMP) return true;
      from = to;
    }
    return false;
  }

  private midX(f: Field, at: number): number {
    return ((at % SPAN) + f.i - REACH + 0.5) * CELL - PLAYABLE_RADIUS;
  }

  private midZ(f: Field, at: number): number {
    return (Math.floor(at / SPAN) + f.j - REACH + 0.5) * CELL - PLAYABLE_RADIUS;
  }

  /** Whether a trench wall stands between (x, z) and the middle of a cell. */
  private cut(f: Field, x: number, z: number, at: number): boolean {
    return this.climbs(x, z, this.midX(f, at), this.midZ(f, at));
  }

  /** Whether a walker gets from a cell to its neighbour in direction `s` of `STEPS`. */
  private opens(f: Field, at: number, s: number): boolean {
    if (!this.steps) return true;
    const i = at % SPAN;
    const x = i + STEPS[s] + f.i - REACH;
    const z = (at - i) / SPAN + STEPS[s + 1] + f.j - REACH;
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return false;
    return (this.steps[z * SIZE + x] & (1 << OPPOSITE[s >> 1])) !== 0;
  }

  /** Where a step ends that a trench wall stops: along the wall, and down it if the walker is on it. The returned object is reused. */
  public slide(ax: number, az: number, bx: number, bz: number): { x: number; z: number } {
    const out = this.stop;
    out.x = ax;
    out.z = az;
    const depth = this.depth!;
    let dx = bx - ax;
    let dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    // The wall is just ahead of whoever stands on the floor
    const onWall = this.footing!(ax, az) === WALL;
    const ox = onWall ? ax : ax + (dx / len) * CLIMB_STEP;
    const oz = onWall ? az : az + (dz / len) * CLIMB_STEP;
    let gx = depth(ox + 0.8, oz) - depth(ox - 0.8, oz);
    let gz = depth(ox, oz + 0.8) - depth(ox, oz - 0.8);
    const g = Math.hypot(gx, gz);
    if (g < 1e-4) return out;
    gx /= g;
    gz /= g;
    const up = Math.min(0, dx * gx + dz * gz);
    dx += gx * ((onWall ? len : 0) - up);
    dz += gz * ((onWall ? len : 0) - up);
    if (this.canStep(ax, az, ax + dx, az + dz)) {
      out.x += dx;
      out.z += dz;
      return out;
    }
    // In a corner: along the wall at full speed, or away from it
    const along = (bx - ax) * -gz + (bz - az) * gx >= 0 ? len : -len;
    if (this.canStep(ax, az, ax - gz * along, az + gx * along)) {
      out.x -= gz * along;
      out.z += gx * along;
    } else if (this.canStep(ax, az, ax + gx * len, az + gz * len)) {
      out.x += gx * len;
      out.z += gz * len;
    }
    return out;
  }

  private index(f: Field, x: number, z: number): number {
    const i = Math.floor((x + PLAYABLE_RADIUS) / CELL) - f.i + REACH;
    const j = Math.floor((z + PLAYABLE_RADIUS) / CELL) - f.j + REACH;
    return i < 1 || j < 1 || i >= SPAN - 1 || j >= SPAN - 1 ? -1 : j * SPAN + i;
  }

  private field(player: number, px: number, pz: number): Field {
    const f = (this.fields[player] ??= { i: -1, j: -1, cost: new Uint16Array(SPAN * SPAN) });
    const i = Math.max(0, Math.min(SIZE - 1, Math.floor((px + PLAYABLE_RADIUS) / CELL)));
    const j = Math.max(0, Math.min(SIZE - 1, Math.floor((pz + PLAYABLE_RADIUS) / CELL)));
    if (i !== f.i || j !== f.j) {
      f.i = i;
      f.j = j;
      this.flood(f);
    }
    return f;
  }

  private flood(f: Field): void {
    const { ring, ringCount, extra, steps } = this;
    const { cost } = f;
    cost.fill(UNKNOWN);
    ringCount.fill(0);
    const start = REACH * SPAN + REACH;
    cost[start] = 0;
    ring[0][ringCount[0]++] = start;
    let left = 1;
    for (let c = 0; left > 0; c++) {
      const slot = c % RING;
      const list = ring[slot];
      for (let k = 0; k < ringCount[slot]; k++) {
        const at = list[k];
        left--;
        if (cost[at] !== c) continue;
        const i = at % SPAN;
        const j = (at - i) / SPAN;
        if (i === 0 || j === 0 || i === SPAN - 1 || j === SPAN - 1) continue;
        const oi = i + f.i - REACH;
        const oj = j + f.j - REACH;
        const from = steps && oi >= 0 && oj >= 0 && oi < SIZE && oj < SIZE ? steps[oj * SIZE + oi] : 255;
        for (let s = 0; s < STEPS.length; s += 2) {
          const wi = i + STEPS[s] + f.i - REACH;
          const wj = j + STEPS[s + 1] + f.j - REACH;
          if (wi < 0 || wj < 0 || wi >= SIZE || wj >= SIZE) continue;
          const more = extra[wj * SIZE + wi];
          if (more === BLOCKED) continue;
          // The flood runs from the player outwards, so the walker comes from there to here
          if ((from & (1 << (s >> 1))) === 0) continue;
          const to = c + (s < 8 ? 10 : 14) + more;
          const next = at + STEPS[s + 1] * SPAN + STEPS[s];
          if (to >= cost[next]) continue;
          const into = to % RING;
          if (ringCount[into] >= ring[into].length) continue;
          cost[next] = to;
          ring[into][ringCount[into]++] = next;
          left++;
        }
      }
      ringCount[slot] = 0;
    }
  }
}
