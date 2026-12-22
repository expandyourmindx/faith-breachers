import { GameplayConfig, xpToNext } from './gameConfig';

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
  /** Fired when a POI is captured and its crate opens. */
  'poi:captured': { name: string };
  /** Fired once the exit breach has a location. */
  'breach:spawn': { x: number; y: number; z: number };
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
  public timeSec = 0;
  public kills = 0;
  /** XP is spent on each level-up; how much a level costs comes from `xpToNext()` in gameConfig. */
  public level = 1;
  public xp = 0;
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
      this.kills = 0;
      this.level = 1;
      this.xp = 0;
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

  /** Adds XP and pays for as many levels as it covers, stopping at the configured maximum. */
  public addXp(amount: number, cfg: GameplayConfig): void {
    if (this.level >= cfg.maxLevel) return;
    this.xp += amount;
    while (this.level < cfg.maxLevel && this.xp >= xpToNext(cfg, this.level)) {
      this.xp -= xpToNext(cfg, this.level);
      this.level++;
      this.emit('player:levelup', { level: this.level });
    }
    if (this.level >= cfg.maxLevel) this.xp = 0;
  }

  /** The run clock starts when the player leaves the reliquary. */
  public tick(dt: number): void {
    if (this.isLive && this.phase !== 'reliquary') this.timeSec += dt;
  }
}

declare global {
  interface Window {
    __FAITH_RUN__?: RunState;
  }
}
