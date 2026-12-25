import { Simplex2D, lerp, mulberry32, smoothstep } from './noise';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import type { LandPoint, Landform, PoiId, TrenchPiece } from './places';
import type { KeepOpenFn } from './rockWalls';
import { FRONT as C, TERRAIN } from './terrainConfig';
import type { WorldParams } from './types';

const CELL = 1.5;
const HALF = 438;
const SIZE = Math.ceil((HALF * 2) / CELL) + 1;
/** Farther from the middle of a trench than this, nothing of it is left. */
const FAR = C.floorHalf + C.rampRun + 2;

/** Where a Host stands. It may go to an equal or lower one, and through a ramp to anywhere. */
export const FLOOR = 0;
export const WALL = 1;
export const GROUND = 2;
export const RAMP = 3;

/**
 * Mud, craters, and lines of deep trenches across the way to the Obelisk, linked by more of them. A player runs up
 * their walls or leaps across. The horde falls in and has to find a ramp, so a trench is what you put between it and you.
 */
export class FrontLand implements Landform {
  public readonly spawn: Vec2;
  public readonly obelisk: Vec2;
  public readonly road: Vec2[] = [];
  public readonly prows = [];
  public readonly trenches: TrenchPiece[] = [];
  public readonly beams: Array<{ x: number; z: number; yaw: number }> = [];

  private readonly wave: Simplex2D;
  private readonly rand: () => number;
  private readonly length: number;
  private readonly dir: Vec2;
  /** Share of the full depth, and `FLOOR` to `RAMP`, on a grid. Empty until the layout is known. */
  private depth: Float32Array | null = null;
  private readonly kind = new Uint8Array(SIZE * SIZE).fill(GROUND);

  constructor(seed: number, private readonly params: WorldParams) {
    this.wave = new Simplex2D(seed + 2701);
    const rand = (this.rand = mulberry32(seed + 2702));
    const heading = rand() * Math.PI * 2;
    const turn = heading + lerp(C.obeliskTurn[0], C.obeliskTurn[1], rand()) * (rand() < 0.5 ? 1 : -1);
    this.spawn = { x: -Math.cos(heading) * C.spawnRadius, z: -Math.sin(heading) * C.spawnRadius };
    this.obelisk = { x: Math.cos(turn) * C.obeliskRadius, z: Math.sin(turn) * C.obeliskRadius };
    const dx = this.obelisk.x - this.spawn.x;
    const dz = this.obelisk.z - this.spawn.z;
    this.length = Math.hypot(dx, dz);
    this.dir = { x: dx / this.length, z: dz / this.length };
    const side = rand() < 0.5 ? 1 : -1;
    for (const [along, off] of C.road) this.road.push(this.beside(along * this.length, side * off));
  }

  private beside(along: number, side: number): Vec2 {
    return { x: this.spawn.x + this.dir.x * along - this.dir.z * side, z: this.spawn.z + this.dir.z * along + this.dir.x * side };
  }

  /** Digs the trenches around everything that must stay open. */
  public placeProws(_layout: ObeliskPathLayout, free: KeepOpenFn): void {
    const { rand } = this;
    const pick = ([least, most]: number[]): number => lerp(least, most, rand());
    const ramps: Vec2[] = [];
    let untilRamp = pick(C.rampGap) * 0.5;
    let rampSide = 1;
    const dig = (points: Vec2[], line: boolean): void => {
      for (let i = 0; i + 1 < points.length; i++) {
        const [a, b] = [points[i], points[i + 1]];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.5 || Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)) > HALF - 24) continue;
        this.trenches.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, line });
        untilRamp -= len;
        if (untilRamp > 0) continue;
        untilRamp = pick(C.rampGap);
        rampSide = -rampSide;
        const out = (C.floorHalf + 3) * rampSide;
        ramps.push({ x: (a.x + b.x) / 2 - ((b.z - a.z) / len) * out, z: (a.z + b.z) / 2 + ((b.x - a.x) / len) * out });
      }
    };

    // The lines, in steps, so nobody can shoot down their whole length
    const lines: Vec2[][] = [];
    for (const along of [...C.lines.map((s) => s * this.length), this.length + C.lastLine]) {
      const line: Vec2[] = [];
      let step = 1;
      const phase = rand() * 90;
      for (let side = -HALF; side < HALF; ) {
        const at = (s: number): Vec2 => this.beside(along + this.wave.noise(s * 0.0055 + phase, along) * C.wander + (step * C.bayDepth) / 2, s);
        line.push(at(side));
        side += pick(C.bay);
        line.push(at(side));
        step = -step;
      }
      lines.push(line);
      dig(line, true);
    }
    // From line to line, and from the first and the last one on towards the breach and the Obelisk
    for (let i = 0; i + 1 < lines.length; i++) {
      const [from, to] = [lines[i], lines[i + 1]];
      for (let side = -HALF * 0.75 + pick(C.linkGap) * 0.5; side < HALF * 0.75; side += pick(C.linkGap)) {
        const near = (line: Vec2[], s: number): Vec2 =>
          line.reduce((best, p) => (Math.abs(this.sideOf(p) - s) < Math.abs(this.sideOf(best) - s) ? p : best));
        const a = near(from, side);
        const b = near(to, side + (rand() - 0.5) * 60);
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const len = Math.hypot(dx, dz);
        const steps = Math.max(2, Math.round(len / 21));
        const link = [a];
        for (let k = 1; k < steps; k++) {
          const off = (k % 2 ? 1 : -1) * 6.5;
          link.push({ x: a.x + (dx * k) / steps - (dz / len) * off, z: a.z + (dz * k) / steps + (dx / len) * off });
        }
        link.push(b);
        dig(link, false);
      }
    }
    this.carve(ramps, free);

    let untilLamp = C.lampGap * 0.5;
    for (const t of this.trenches) {
      const len = Math.hypot(t.bx - t.ax, t.bz - t.az);
      untilLamp -= len;
      if (untilLamp > 0 || len < 9) continue;
      const [x, z] = [(t.ax + t.bx) / 2, (t.az + t.bz) / 2];
      const [ox, oz] = [(-(t.bz - t.az) / len) * 4.2, ((t.bx - t.ax) / len) * 4.2];
      // Where both walls stand
      if (this.footing(x, z) !== FLOOR || this.footing(x + ox, z + oz) !== WALL || this.footing(x - ox, z - oz) !== WALL) continue;
      untilLamp = C.lampGap;
      this.beams.push({ x, z, yaw: Math.atan2(-(t.bz - t.az), t.bx - t.ax) });
    }
  }

  private sideOf(p: Vec2): number {
    return (p.z - this.spawn.z) * this.dir.x - (p.x - this.spawn.x) * this.dir.z;
  }

  private carve(ramps: readonly Vec2[], free: KeepOpenFn): void {
    const middle = new Float32Array(SIZE * SIZE).fill(FAR);
    const cell = (v: number): number => Math.max(0, Math.min(SIZE - 1, Math.floor((v + HALF) / CELL)));
    for (const t of this.trenches) {
      const [vx, vz] = [t.bx - t.ax, t.bz - t.az];
      const lenSq = vx * vx + vz * vz;
      for (let j = cell(Math.min(t.az, t.bz) - FAR); j <= cell(Math.max(t.az, t.bz) + FAR); j++) {
        for (let i = cell(Math.min(t.ax, t.bx) - FAR); i <= cell(Math.max(t.ax, t.bx) + FAR); i++) {
          const x = i * CELL - HALF;
          const z = j * CELL - HALF;
          const k = Math.max(0, Math.min(1, ((x - t.ax) * vx + (z - t.az) * vz) / lenSq));
          const d = Math.hypot(x - t.ax - vx * k, z - t.az - vz * k);
          if (d < middle[j * SIZE + i]) middle[j * SIZE + i] = d;
        }
      }
    }
    const byCell = new Map<number, Vec2[]>();
    const key = (x: number, z: number): number => Math.floor(x / 20) * 4096 + Math.floor(z / 20);
    for (const r of ramps) {
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          const k = key(r.x + ox * 20, r.z + oz * 20);
          byCell.set(k, [...(byCell.get(k) ?? []), r]);
        }
      }
    }
    const depth = new Float32Array(SIZE * SIZE);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const at = j * SIZE + i;
        if (middle[at] >= FAR) continue;
        const x = i * CELL - HALF;
        const z = j * CELL - HALF;
        const room = Math.min(free(x, z), TERRAIN.rimRadius - 14 - Math.hypot(x, z));
        // Roads, squares and the edge of the map end a trench gently
        const open = smoothstep(0, 9, room);
        let ramp = 0;
        for (const r of byCell.get(key(x, z)) ?? []) ramp = Math.max(ramp, 1 - smoothstep(C.rampReach * 0.55, C.rampReach, Math.hypot(x - r.x, z - r.z)));
        const out = middle[at] - C.floorHalf;
        const share = Math.max(0, Math.min(1, 1 - out / lerp(C.lean, C.rampRun, ramp)));
        depth[at] = share * open;
        if (share <= 0) continue;
        this.kind[at] = open < 0.97 || ramp > 0.35 ? RAMP : share >= 0.94 ? FLOOR : WALL;
      }
    }
    this.depth = depth;
  }

  /** Share of a trench's full depth at (x, z). */
  public trench(x: number, z: number): number {
    const d = this.depth;
    if (!d) return 0;
    const u = Math.max(0, Math.min(SIZE - 1.001, (x + HALF) / CELL));
    const v = Math.max(0, Math.min(SIZE - 1.001, (z + HALF) / CELL));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const [fu, fv] = [u - i, v - j];
    const at = j * SIZE + i;
    return (d[at] * (1 - fu) + d[at + 1] * fu) * (1 - fv) + (d[at + SIZE] * (1 - fu) + d[at + SIZE + 1] * fu) * fv;
  }

  public footing(x: number, z: number): number {
    const i = Math.round((x + HALF) / CELL);
    const j = Math.round((z + HALF) / CELL);
    return i < 0 || j < 0 || i >= SIZE || j >= SIZE ? GROUND : this.kind[j * SIZE + i];
  }

  public rock(): number {
    return -1;
  }

  /** Only the ridges around the front. */
  public rockHeight(x: number, z: number, depth: number): number {
    const top = lerp(C.ridges[0], C.ridges[1], 0.5 + 0.5 * this.wave.noise(x * 0.007 + 3, z * 0.007));
    return smoothstep(0, C.ridgeSlope, depth) * (top + this.wave.ridged(x * 0.02, z * 0.02, 2) * 12);
  }

  public at(x: number, z: number): LandPoint {
    const trench = this.trench(x, z);
    const rise = 1 - smoothstep(C.riseReach[0], C.riseReach[1], Math.hypot(x - this.spawn.x, z - this.spawn.z));
    return {
      height: this.params.waterLevel + C.groundHeight + rise * C.rise - trench * C.depth,
      swell: 1,
      river: 0,
      trench,
      biomes: { tundra: 0, burned: 0.72, spikes: 0, trenches: 0.28, dominant: 'trenches' },
    };
  }

  public keepOpen(): number {
    return Infinity;
  }

  public siteScore(_poi: PoiId, _x: number, _z: number): number {
    return 0;
  }
}
