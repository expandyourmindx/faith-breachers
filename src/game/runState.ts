import { GameplayConfig, xpToNext } from './gameConfig';
import { slotCost } from './slots';
import { cloneTimeline, sampleTimeline } from './timeline';

/**
 * Core run state machine. Systems subscribe instead of being wired through `main.ts`:
 *
 *   run.on('phase:change', ({ from, to }) => { if (to === 'extract') gasWall.start(); });
 *
 * Also reachable from the browser console as `window.__FAITH_RUN__`.
 */
export type RunPhase =
  | 'menu'
  | 'reliquary'
  | 'explore'
  | 'holdout'
  | 'relic_dropped'
  | 'extract'
  | 'victory'
  | 'dead';

export interface RunSummary {
  result: 'victory' | 'dead';
  timeSec: number;
  kills: number;
  level: number;
}

export interface RunEventMap {
  /** Fired after `run.phase` has updated. */
  'phase:change': { from: RunPhase; to: RunPhase };
  /** Fired on every player kill (hook for XP drops). */
  'player:kill': { kills: number };
  /** Fired once per level gained. The upgrade draft opens from this. */
  'player:levelup': { level: number };
  /** Fired each `holdChimeSec` the player has held at the exit, and at the end of it (`full`): the relic's odds cannot get better. */
  'relic:held': { sec: number; full: boolean };
  /** Fired when a crate opens. `road`: the one on the road, which is no POI. */
  'poi:captured': { name: string; road: boolean };
  /** The first POI is captured: the horde's clock runs from here, starting at `clock` seconds. */
  'clock:start': { clock: number };
  /** Fired when enough POIs are captured to wake the Obelisk. The position is the last one's crate. */
  'obelisk:wake': { x: number; y: number; z: number };
  /** Fired once the relic is taken: the exit stands open. */
  'breach:spawn': { x: number; y: number; z: number };
  /** Fired once, when the player first gets within `holdRadius` of the exit. */
  'breach:reach': { x: number; y: number; z: number };
  /** Fired after the transition into `victory` or `dead`. */
  'run:end': RunSummary;
}

type RunListener<K extends keyof RunEventMap> = (payload: RunEventMap[K]) => void;

const NEXT_PHASES: Record<RunPhase, readonly RunPhase[]> = {
  menu: ['reliquary'],
  reliquary: ['explore', 'dead', 'menu'],
  explore: ['holdout', 'dead', 'menu'],
  holdout: ['relic_dropped', 'dead', 'menu'],
  relic_dropped: ['extract', 'dead', 'menu'],
  extract: ['victory', 'dead', 'menu'],
  victory: ['menu'],
  dead: ['menu'],
};

export class RunState {
  public phase: RunPhase = 'menu';
  /** Real seconds since the crossing. */
  public timeSec = 0;
  /** The horde's clock: everything that gets harder with time reads this. Runs ahead once the altar is lit. */
  public hordeSec = 0;
  /** Kills it takes to charge the relic, set when the altar is lit. */
  public chargeKills = 1;
  public kills = 0;
  /** With stat machines: 1 and one more per pull, and the XP not spent yet. Else levels cost `xpToNext()` and come by themselves. */
  public level = 1;
  public xp = 0;
  /** The player has been to the exit, and how many seconds they have held there, at most `holdSec`. */
  public exitReached = false;
  public heldSec = 0;
  /** Layers of Heaven already broken (`Ascension`). Set before the run starts. */
  public depth = 0;
  /** POIs captured in this run, and how many this map has. */
  public poisTaken = 0;
  public poisOnMap = Infinity;
  /** 0..1, owned by ObjectiveSystem. */
  public captureProgress = 0;
  public extractProgress = 0;

  private listeners = new Map<keyof RunEventMap, Set<(payload: never) => void>>();

  public on<K extends keyof RunEventMap>(event: K, listener: RunListener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => set.delete(listener);
  }

  public emit<K extends keyof RunEventMap>(event: K, payload: RunEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) (fn as RunListener<K>)(payload);
  }

  /** Moves to `to` if that edge exists; returns whether it happened. */
  public transition(to: RunPhase): boolean {
    const from = this.phase;
    if (!NEXT_PHASES[from].includes(to)) {
      console.warn(`[Run] Ignored invalid transition ${from} -> ${to}`);
      return false;
    }
    this.phase = to;
    if (to === 'reliquary') {
      this.timeSec = 0;
      this.hordeSec = 0;
      this.kills = 0;
      this.level = 1;
      this.xp = 0;
      this.exitReached = false;
      this.heldSec = 0;
      this.poisTaken = 0;
      this.captureProgress = 0;
      this.extractProgress = 0;
    }
    this.emit('phase:change', { from, to });
    if (to === 'victory' || to === 'dead') {
      this.emit('run:end', { result: to, timeSec: this.timeSec, kills: this.kills, level: this.level });
    }
    return true;
  }

  /** True while the player is in control of a live run. */
  public get isLive(): boolean {
    return this.phase !== 'menu' && this.phase !== 'victory' && this.phase !== 'dead';
  }

  public addKill(): void {
    this.kills++;
    this.emit('player:kill', { kills: this.kills });
  }

  /** XP the next pull or level costs. 0 when there is nothing to buy. */
  public nextCost(cfg: GameplayConfig): number {
    if (cfg.statMachines) return slotCost(cfg, this.level - 1);
    return this.level < cfg.maxLevel ? xpToNext(cfg, this.level) : 0;
  }

  /** How far the dare at the exit has come, 0-1. Sets the odds of the relic. */
  public held(cfg: GameplayConfig): number {
    return Math.min(1, this.heldSec / Math.max(0.1, cfg.holdSec));
  }

  /** The player is `dist` meters from the exit. Only time spent close to it counts, and none of it is lost by stepping out. */
  public holdExit(dt: number, dist: number, at: { x: number; y: number; z: number }, cfg: GameplayConfig): void {
    if (this.phase !== 'extract' || dist > cfg.holdRadius) return;
    if (!this.exitReached) {
      this.exitReached = true;
      this.emit('breach:reach', { x: at.x, y: at.y, z: at.z });
    }
    const before = this.heldSec;
    if (before >= cfg.holdSec) return;
    this.heldSec = Math.min(cfg.holdSec, before + dt);
    const full = this.heldSec >= cfg.holdSec;
    const every = Math.max(1, cfg.holdChimeSec);
    if (full || Math.floor(this.heldSec / every) > Math.floor(before / every)) this.emit('relic:held', { sec: Math.round(this.heldSec), full });
  }

  /** Pays for one pull at a stat machine, if there is enough. */
  public payPull(cfg: GameplayConfig): boolean {
    const cost = slotCost(cfg, this.level - 1);
    if (this.xp < cost) return false;
    this.xp -= cost;
    this.level++;
    return true;
  }

  /** Adds XP. With stat machines it is saved up for them. Else it pays for as many levels as it covers, and is lost past the max level. */
  public addXp(amount: number, cfg: GameplayConfig): void {
    this.xp += amount;
    if (cfg.statMachines) return;
    for (let cost = this.nextCost(cfg); cost > 0 && this.xp >= cost; cost = this.nextCost(cfg)) {
      this.xp -= cost;
      this.level++;
      this.emit('player:levelup', { level: this.level });
    }
    if (this.level >= cfg.maxLevel) this.xp = 0;
  }

  /** From lighting the altar to the end of the run: the horde's clock races. */
  public get heavenAwake(): boolean {
    return this.phase === 'holdout' || this.phase === 'relic_dropped' || this.phase === 'extract';
  }

  /** The Obelisk can be lit. It sleeps until enough POIs are captured. */
  public obeliskAwake(cfg: GameplayConfig): boolean {
    return this.poisTaken >= Math.min(cfg.poisToWake, this.poisOnMap);
  }

  /** Until the first POI is captured the horde's clock stands still, so a new player can look around for as long as they like. */
  public opening(cfg: GameplayConfig): boolean {
    return cfg.openingHold && this.phase === 'explore' && this.poisTaken === 0 && this.poisOnMap > 0 && this.hordeSec === 0;
  }

  /** A crate opened at `at`. Every one but the road's counts towards waking the Obelisk. */
  public crateOpened(name: string, road: boolean, at: { x: number; y: number; z: number }, cfg: GameplayConfig): void {
    const slept = !this.obeliskAwake(cfg);
    const starts = !road && this.opening(cfg);
    if (!road) this.poisTaken++;
    if (starts && this.timeSec <= cfg.openingFastSec) this.hordeSec = cfg.openingFastClock;
    this.emit('poi:captured', { name, road });
    if (starts) this.emit('clock:start', { clock: this.hordeSec });
    if (slept && this.obeliskAwake(cfg)) this.emit('obelisk:wake', { x: at.x, y: at.y, z: at.z });
  }

  /** Lighting the altar wakes Heaven: the horde's clock jumps ahead, and races from here on. */
  public lightAltar(cfg: GameplayConfig): boolean {
    if (!this.obeliskAwake(cfg)) return false;
    if (this.phase === 'explore') {
      // The stronger the horde, the stronger the player who made it this far: the relic asks for more
      const [now] = cloneTimeline(cfg.timeline.slice(0, 1));
      const field = now ? sampleTimeline(cfg.timeline, this.hordeSec / 60, now).alive : 0;
      this.chargeKills = Math.max(1, cfg.captureKills, Math.round(field * cfg.captureField));
      this.hordeSec = Math.max(this.hordeSec, cfg.altarClockMinute * 60);
    }
    return this.transition('holdout');
  }

  /** Taking the relic opens the exit. */
  public takeRelic(): boolean {
    return this.transition('extract');
  }

  /** The run clock starts when the player leaves the reliquary. */
  public tick(dt: number, cfg: GameplayConfig): void {
    if (!this.isLive || this.phase === 'reliquary') return;
    this.timeSec += dt;
    if (this.opening(cfg)) return;
    this.hordeSec += dt * (this.heavenAwake ? cfg.altarClockRate : 1) * (1 + cfg.depthClockRate * this.depth);
  }
}

declare global {
  interface Window {
    __FAITH_RUN__?: RunState;
  }
}
