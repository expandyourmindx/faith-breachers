import { GameplayConfig } from '../game/gameConfig';

/** More than can be open at once, so one may still be closing while the next tears open. */
export const GATE_POOL = 7;
const CLOSE_SEC = 0.45;
/** Meters it grows per Host that is to come through, and per second. */
const WIDTH_PER_HOST = 0.35;
const WIDTH_SPEED = 6;
/** A pack this large tears a gate that is already open wider, loud enough to be heard. */
const LOUD_PACK = 10;
const TALL = 2.4;
const HEIGHT_MIN = 9;
const HEIGHT_MAX = 20;
/** Taller the farther from the player it opens, as a share of that distance, so it can be made out from there. */
const TALL_FAR = 0.17;

export interface Gate<T> {
  /** Standing in the world, even if only just opening or still closing. */
  live: boolean;
  closing: boolean;
  /** Its direction is no longer one the horde comes from: it lets out who is in line, then closes. */
  retired: boolean;
  /** 0 closed, 1 fully open. */
  open: number;
  x: number;
  y: number;
  z: number;
  /** The way out of it, flat and unit length. */
  nx: number;
  nz: number;
  width: number;
  height: number;
  wantWidth: number;
  /** The most it has room for. */
  maxWidth: number;
  maxHeight: number;
  /** The least it needs to be seen from where the player was. */
  minHeight: number;
  /** Seconds it stays open with nobody in line, and until the next row may step out. */
  hold: number;
  rowWait: number;
  /** Whoever is to step out of it, first in line first. */
  readonly queue: T[];
  /** Tore open, or much wider, since it was last asked. */
  news: boolean;
}

interface Spot {
  readonly x: number;
  readonly z: number;
}

const angleApart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** The tears the horde steps out of: where they stand, how far open, who is in line. No rendering, no sound. */
export class Gates<T> {
  public readonly list: ReadonlyArray<Gate<T>>;
  /** In line at a gate that had to close: they need another one. */
  public readonly stranded: T[] = [];
  private readonly cfg: GameplayConfig;

  constructor(cfg: GameplayConfig) {
    this.cfg = cfg;
    this.list = Array.from({ length: GATE_POOL }, () => ({
      live: false, closing: false, retired: false, open: 0, x: 0, y: 0, z: 0, nx: 0, nz: 1, width: 0, height: 0,
      wantWidth: 0, maxWidth: 0, maxHeight: 0, minHeight: 0, hold: 0, rowWait: 0, queue: [], news: false,
    }));
  }

  /** Everyone in line, at a gate or without one. */
  public get waiting(): number {
    let n = this.stranded.length;
    for (const g of this.list) n += g.queue.length;
    return n;
  }

  public clear(): void {
    this.stranded.length = 0;
    for (const g of this.list) {
      g.live = false;
      g.open = 0;
      g.queue.length = 0;
      g.news = false;
    }
  }

  /** The open gate closest to direction `angle` from `p`, at most `arc` off, or null. */
  public find(p: Spot, angle: number, arc: number): Gate<T> | null {
    let best: Gate<T> | null = null;
    let bestOff = arc;
    for (const g of this.list) {
      if (!g.live || g.closing || g.retired || !this.inRange(g, p)) continue;
      const off = angleApart(Math.atan2(g.z - p.z, g.x - p.x), angle);
      if (off > bestOff) continue;
      bestOff = off;
      best = g;
    }
    return best;
  }

  public get full(): boolean {
    let n = 0;
    for (const g of this.list) if (g.live && !g.closing) n++;
    return n >= Math.min(GATE_POOL - 1, Math.max(1, Math.round(this.cfg.gateMax)));
  }

  /** Tears a new one open, facing `p`. Null if there are as many as there may be. */
  public tear(x: number, y: number, z: number, p: Spot, room: number, top: number): Gate<T> | null {
    if (this.full) return null;
    for (const g of this.list) {
      if (g.live) continue;
      const d = Math.hypot(p.x - x, p.z - z) || 1;
      g.live = true;
      g.closing = false;
      g.retired = false;
      g.open = 0;
      g.x = x;
      g.y = y;
      g.z = z;
      g.nx = (p.x - x) / d;
      g.nz = (p.z - z) / d;
      g.maxWidth = Math.max(1, Math.min(room, this.cfg.gateWidthMax));
      g.maxHeight = top;
      g.minHeight = Math.max(HEIGHT_MIN, d * TALL_FAR);
      g.width = g.wantWidth = Math.min(this.cfg.gateWidthMin, g.maxWidth);
      g.height = this.heightOf(g);
      g.hold = this.cfg.gateHoldSec;
      g.rowWait = 0;
      g.news = true;
      return g;
    }
    return null;
  }

  /** Call after adding `count` to its line. */
  public joined(g: Gate<T>, count: number): void {
    g.hold = this.cfg.gateHoldSec;
    const want = Math.min(g.maxWidth, this.cfg.gateWidthMin + g.queue.length * WIDTH_PER_HOST);
    if (want <= g.wantWidth) return;
    if (count >= LOUD_PACK && g.open >= 1) g.news = true;
    g.wantWidth = want;
  }

  /** Those off all of the directions `angles` from `p` let out who is in line and close. `now`: without letting anyone out. */
  public keepOnly(p: Spot, angles: readonly number[], arc: number, now: boolean): void {
    for (const g of this.list) {
      if (!g.live || g.closing) continue;
      const at = Math.atan2(g.z - p.z, g.x - p.x);
      let on = false;
      for (const a of angles) on = on || angleApart(at, a) <= arc;
      if (on) continue;
      if (now) this.close(g);
      else g.retired = true;
    }
  }

  public update(dt: number, players: readonly Spot[]): void {
    for (const g of this.list) {
      if (!g.live) continue;
      if (g.closing) {
        g.open -= dt / CLOSE_SEC;
        if (g.open <= 0) {
          g.open = 0;
          g.live = false;
        }
        continue;
      }
      g.open = Math.min(1, g.open + dt / Math.max(0.05, this.cfg.gateOpenSec));
      g.width = Math.min(g.wantWidth, g.width + WIDTH_SPEED * dt);
      g.height = this.heightOf(g);
      if (g.queue.length === 0) g.hold = g.retired ? 0 : g.hold - dt;
      let reached = false;
      let near = false;
      for (const p of players) {
        reached = reached || this.inRange(g, p);
        near = near || Math.hypot(p.x - g.x, p.z - g.z) < this.cfg.gateNear;
      }
      if (near || !reached || (g.open >= 1 && g.queue.length === 0 && g.hold <= 0)) this.close(g);
    }
  }

  private close(g: Gate<T>): void {
    g.closing = true;
    for (const t of g.queue) this.stranded.push(t);
    g.queue.length = 0;
  }

  private heightOf(g: Gate<T>): number {
    return Math.min(g.maxHeight, Math.max(g.minHeight, Math.min(HEIGHT_MAX, g.width * TALL)));
  }

  /** Not so close that they step out into the player's face, nor so far that they are sent back at once. */
  private inRange(g: Gate<T>, p: Spot): boolean {
    const d = Math.hypot(p.x - g.x, p.z - g.z);
    return d >= this.cfg.gateNear && d < this.cfg.hostRecycleDistance - 2;
  }
}
