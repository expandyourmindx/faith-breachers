import type { RunPhase, RunState } from './runState';

/** Records are kept in this browser until exported, the oldest making room. */
const STORAGE_KEY = 'fb-runs-v1';
const MAX_RUNS = 200;
/** Seconds of run time between samples, and the frame time above which a frame counts as slow. */
const SAMPLE_SEC = 30;
const SLOW_FRAME_SEC = 0.025;
/** Bump when the meaning of a field changes. */
/** 2: `level` counts pulls at stat machines, and `upgrades` can hold parts of a pick. */
/** 4: the exit is never sealed. `exit_reached` and `held` replace `exit_open` and `relic_fed`. */
const FORMAT = 4;

/** What took health: a crowd's touch, a wheel, the gas, or the player's own fuel. */
export type HurtBy = 'touch' | 'wheel' | 'gas' | 'fire';

export interface RunSample {
  hp: number;
  maxHp: number;
  walkers: number;
  wheels: number;
}

/** Everything about the player and the game that is read once, when a run ends. */
export interface RunFacts {
  build: string;
  /** Kind of map and its seed. The two together give the same map again. */
  place: string;
  seed: string;
  mood: string;
  depth: number;
  boons: string[];
  upgrades: Record<string, number>;
  /** Rank per wild roll. */
  wilds: Record<string, number>;
  powers: string[];
  evolved: string[];
  gun: string;
  rarity: string;
  relicFound: string | null;
  /** Seconds held at the exit. */
  heldSec: number;
  /** Values that differ from the defaults in the code, per config. */
  tuning: Record<string, Record<string, unknown>>;
  graphics: Record<string, unknown>;
}

type LogValue = string | number | boolean | null | string[];

interface RunRecord {
  format: number;
  id: string;
  startedAt: string;
  result: 'victory' | 'dead' | 'quit';
  /** The phase the run ended in. */
  endedIn: RunPhase;
  killedBy: HurtBy | null;
  timeSec: number;
  /** The horde's clock, which runs ahead of the time once the altar is lit. */
  clockSec: number;
  kills: number;
  level: number;
  /** Dev tools used. Anything in here means the numbers cannot be trusted for balance. */
  dev: string[];
  relicsCarried: string[];
  /** Moves the player had already made when the run began, in the HQ or in earlier runs. */
  movesKnown: string[];
  /** Kills credited to the player per gun, power or relic, and enemies dead per type. */
  killsBy: Record<string, number>;
  enemiesKilled: Record<string, number>;
  hpLost: Record<string, number>;
  avgFps: number;
  /** Share of frames slower than 40 FPS. */
  slowFrames: number;
  /** Totals so far, every 30 s of run time. */
  samples: Array<RunSample & { t: number; clock: number; kills: number; level: number; hpLost: number }>;
  /** Phases, levels, drafts with everything offered, crates, guns. `t` is run time in seconds. */
  events: Array<{ t: number; what: string } & Record<string, LogValue>>;
}

const round = (v: number, digits = 1): number => Number(v.toFixed(digits));
const add = (into: Record<string, number>, key: string, n: number): void => {
  into[key] = (into[key] ?? 0) + n;
};
const rounded = (from: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(from).map(([k, v]) => [k, round(v)]));

/** The values of `config` that differ from `defaults`. Leftovers of settings that no longer exist do not count. */
export function changedValues(config: object, defaults: object): Record<string, unknown> {
  const base = defaults as Record<string, unknown>;
  return Object.fromEntries(Object.entries(config).filter(([k, v]) => k in base && JSON.stringify(v) !== JSON.stringify(base[k])));
}

/**
 * Writes down what happens in each run, from the crossing to its end, for balancing. Kept in `localStorage` and
 * only leaves the computer in a file the player exports.
 */
export class RunLog {
  private current: RunRecord | null = null;
  /** Dev tools used before the crossing count for the run that follows. */
  private readonly dev = new Set<string>();
  private sampleAt = 0;
  private frames = 0;
  private frameSec = 0;
  private slow = 0;
  private lost = 0;

  constructor(private readonly run: RunState) {}

  /** A new run waits in the Reliquary. */
  public reset(): void {
    this.current = null;
    this.dev.clear();
  }

  /** The player crossed the breach. */
  public begin(relicsCarried: string[], movesKnown: string[]): void {
    this.sampleAt = this.frames = this.frameSec = this.slow = this.lost = 0;
    this.current = {
      format: FORMAT, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, startedAt: new Date().toISOString(),
      result: 'quit', endedIn: 'explore', killedBy: null, timeSec: 0, clockSec: 0, kills: 0, level: 1, dev: [], relicsCarried, movesKnown,
      killsBy: {}, enemiesKilled: {}, hpLost: {}, avgFps: 0, slowFrames: 0, samples: [], events: [],
    };
  }

  public devUsed(tool: string): void {
    this.dev.add(tool);
  }

  public event(what: string, data: Record<string, LogValue> = {}): void {
    this.current?.events.push({ t: round(this.run.timeSec), what, ...data });
  }

  public killed(source: string, count: number): void {
    if (this.current && count > 0) add(this.current.killsBy, source, count);
  }

  public enemyDied(type: string): void {
    if (this.current) add(this.current.enemiesKilled, type, 1);
  }

  public hurt(by: HurtBy, hp: number, lethal: boolean): void {
    if (!this.current) return;
    this.lost += hp;
    add(this.current.hpLost, by, hp);
    if (lethal) this.current.killedBy = by;
  }

  /** True when `sample` is due. Call every frame of play with the real frame time. */
  public tick(frameSec: number): boolean {
    if (!this.current) return false;
    this.frames++;
    this.frameSec += frameSec;
    if (frameSec > SLOW_FRAME_SEC) this.slow++;
    return this.run.timeSec >= this.sampleAt;
  }

  public sample(s: RunSample): void {
    if (!this.current) return;
    const { run } = this;
    this.sampleAt = (Math.floor(run.timeSec / SAMPLE_SEC) + 1) * SAMPLE_SEC;
    this.current.samples.push({
      t: round(run.timeSec), clock: round(run.hordeSec), kills: run.kills, level: run.level, hpLost: round(this.lost),
      hp: round(s.hp), maxHp: round(s.maxHp), walkers: s.walkers, wheels: s.wheels,
    });
  }

  /** The run is over. Does nothing if there is none, so ending one twice is harmless. */
  public finish(result: RunRecord['result'], endedIn: RunPhase, facts: RunFacts): void {
    const { current: r, run } = this;
    if (!r) return;
    this.current = null;
    Object.assign(r, {
      result, endedIn, timeSec: round(run.timeSec), clockSec: round(run.hordeSec), kills: run.kills, level: run.level,
      dev: [...this.dev], hpLost: rounded(r.hpLost), killedBy: result === 'dead' ? r.killedBy : null,
      avgFps: round(this.frames / Math.max(1e-3, this.frameSec)), slowFrames: round(this.slow / Math.max(1, this.frames), 3),
    });
    this.save([...this.load(), { ...r, ...facts }]);
  }

  public get count(): number {
    return this.load().length;
  }

  /** Downloads every run kept in this browser as one file. */
  public export(): void {
    const now = new Date().toISOString();
    const text = JSON.stringify({ game: 'faith-breachers', exportedAt: now, runs: this.load() }, null, 1);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `faith-breachers-runs-${now.slice(0, 16).replace(/[T:]/g, '-')}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  private load(): unknown[] {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  private save(runs: unknown[]): void {
    let keep = runs.slice(-MAX_RUNS);
    while (keep.length > 0) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(keep));
        return;
      } catch {
        // Storage is full: the older half makes room
        keep = keep.slice(Math.ceil(keep.length / 2));
      }
    }
  }
}
