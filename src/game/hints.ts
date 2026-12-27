import type { GameplayConfig } from './gameConfig';

export type HintId = 'shift' | 'dash' | 'shoot' | 'shove' | 'jump' | 'slide' | 'sprint' | 'move';

export interface HintDef {
  id: HintId;
  key: string;
  text: string;
  /** Does not wait for a quiet moment, and takes the place of a hint that would. */
  urgent?: boolean;
}

/** Most urgent first: when several would help, the first one is shown. */
const HINTS: readonly HintDef[] = [
  { id: 'dash', key: 'Shift', text: 'Dash away', urgent: true },
  { id: 'shoot', key: 'Left click', text: 'Shoot' },
  { id: 'shove', key: 'F', text: 'Shove them back' },
  { id: 'jump', key: 'Space ×2', text: 'Jump over them' },
  { id: 'slide', key: 'C', text: 'Slide to keep your speed' },
  { id: 'sprint', key: 'Hold Shift', text: 'Sprint' },
  { id: 'shift', key: 'Shift', text: 'Dash. Hold it to sprint' },
  { id: 'move', key: 'W A S D', text: 'Walk' },
];

/** What the player is doing this frame. The caller keeps one and refills it. */
export interface HintFrame {
  inHq: boolean;
  /** Something else on screen wants to be read. */
  busy: boolean;
  speed: number;
  dashing: boolean;
  dashCharges: number;
  sprinting: boolean;
  sliding: boolean;
  airJumpsLeft: number;
  /** 0 to 1. */
  stamina: number;
  reloading: boolean;
  /** Meters to the closest Host, or Infinity. */
  nearestHost: number;
  /** The same, counting only those in front of the player. */
  nearestAhead: number;
}

const STORAGE_KEY = 'fb-hints-v1';
/** Below this the player counts as standing still, in m/s. */
const STILL_SPEED = 1;

/**
 * Names a key at the moment its move would help, and never again once the player has made that move. Whoever knows
 * the controls already never sees one. Nothing pauses, nothing has to be dismissed, and a hint that is ignored
 * gives up after a few tries.
 */
export class Hints {
  public enabled = true;
  public current: HintDef | null = null;
  /** For the run log: a hint appeared, or the player made its move for the first time. */
  public onEvent?: (what: 'hint' | 'learned', id: HintId) => void;

  private readonly learned = new Set<HintId>();
  private readonly shows = new Map<HintId, number>();
  /** Seconds until the same hint may come back. */
  private readonly wait = new Map<HintId, number>();
  /** Crates opened, over all runs. */
  private captures = 0;
  private showLeft = 0;
  private gap = 0;
  private sinceHit = Infinity;
  private still = 0;
  private walked = 0;
  private hqWalked = 0;
  private hqDashes = 0;
  private sprinted = 0;
  private dashes = 0;
  private wasDashing = false;
  private lastAirJumps = 0;

  constructor(private readonly cfg: GameplayConfig) {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { learned?: unknown; shows?: unknown; captures?: unknown } | null;
      if (typeof raw?.captures === 'number') this.captures = raw.captures;
      for (const { id } of HINTS) {
        if (Array.isArray(raw?.learned) && raw.learned.includes(id)) this.learned.add(id);
        const n = (raw?.shows as Record<string, unknown> | undefined)?.[id];
        if (typeof n === 'number') this.shows.set(id, n);
      }
    } catch {
      // Ignore invalid localStorage
    }
  }

  /** A new run. What was learned stays learned. */
  public reset(): void {
    this.current = null;
    this.wait.clear();
    this.showLeft = this.gap = this.still = this.walked = this.hqWalked = this.hqDashes = this.sprinted = this.dashes = 0;
    this.sinceHit = Infinity;
  }

  /** Starts over, for someone new at the keyboard. */
  public forget(): void {
    this.learned.clear();
    this.shows.clear();
    this.captures = 0;
    this.reset();
    this.save();
  }

  /** Every move the player has made, now or in earlier runs. */
  public get known(): HintId[] {
    return [...this.learned];
  }

  /** The player opened a crate. */
  public captured(): void {
    this.captures++;
    this.save();
  }

  /** The player knows what a capture ring wants. */
  public get knowsRings(): boolean {
    return !this.enabled || this.captures >= this.cfg.ringTextCaptures;
  }

  /** A Host touched the player. */
  public hit(): void {
    this.sinceHit = 0;
    this.walked = 0;
  }

  public fired(): void {
    this.walked = 0; // Shooting stops a sprint, so this is no time to suggest one
    this.learn('shoot');
  }

  public shoved(): void {
    this.learn('shove');
  }

  /** Call every frame of play. */
  public update(dt: number, f: HintFrame): void {
    if (!this.enabled) {
      this.current = null;
      return;
    }
    this.watch(dt, f);
    for (const { id } of HINTS) {
      const left = this.wait.get(id);
      if (left) this.wait.set(id, Math.max(0, left - dt));
    }
    if (this.current) {
      // The walk to the breach takes seconds, and nothing there needs the player's eyes: it stays until it has worked
      if (!(f.inHq && this.current.id === 'shift')) this.showLeft -= dt;
      if (this.showLeft <= 0 || f.busy) this.hide();
    } else this.gap -= dt;
    if (f.busy) return;
    const quiet = !this.current && (this.gap <= 0 || f.inHq);
    for (const hint of HINTS) {
      if (!quiet && !hint.urgent) continue;
      if (this.isOver(hint.id) || this.wait.get(hint.id) || !this.helps(hint.id, f)) continue;
      this.current = hint;
      this.showLeft = this.cfg.hintShowSec;
      this.shows.set(hint.id, (this.shows.get(hint.id) ?? 0) + 1);
      this.wait.set(hint.id, this.cfg.hintAgainSec);
      this.save();
      this.onEvent?.('hint', hint.id);
      return;
    }
  }

  /** Learned, or shown so often without effect that showing it again would only annoy. */
  private isOver(id: HintId): boolean {
    return this.learned.has(id) || (this.shows.get(id) ?? 0) >= this.cfg.hintMaxShows;
  }

  /** True while `id` would get the player out of the spot they are in. */
  private helps(id: HintId, f: HintFrame): boolean {
    const c = this.cfg;
    if (id === 'move') return f.inHq && this.still >= c.hintIdleSec;
    // Before the fight: once Hosts are on the player, nobody reads
    if (id === 'shift') return f.inHq && this.hqWalked >= c.hintHqWalkSec && !this.learned.has('sprint');
    if (f.inHq) return false;
    const inTrouble = this.sinceHit < c.hintHitSec;
    switch (id) {
      case 'shoot': return f.nearestAhead < c.hintShootRange;
      case 'dash': return inTrouble && f.dashCharges > 0;
      case 'shove': return f.reloading && f.nearestHost < c.meleeRange;
      // One way out at a time: this has its turn once dashing is known
      case 'jump': return inTrouble && this.isOver('dash');
      case 'slide': return f.sprinting && f.stamina < c.hintSlideStamina;
      case 'sprint': return this.walked >= c.hintWalkSec;
    }
  }

  /** Notices the moves the player makes on their own. */
  private watch(dt: number, f: HintFrame): void {
    this.sinceHit += dt;
    this.still = f.speed < STILL_SPEED ? this.still + dt : 0;
    if (f.speed >= STILL_SPEED) this.learn('move');

    this.walked = f.inHq || f.sprinting || f.speed < STILL_SPEED ? 0 : this.walked + dt;
    this.sprinted = f.sprinting ? this.sprinted + dt : 0;
    // Every sprint starts with a dash and every dash may end in a short sprint, so neither counts for the other
    if (this.sprinted >= this.cfg.hintSprintSec) {
      this.learn('sprint');
      this.learn('shift');
    }
    if (f.inHq && f.speed >= STILL_SPEED) this.hqWalked += dt;
    if (f.dashing && !this.wasDashing && f.inHq) {
      // Trying it out here is not yet knowing to get away with it
      if (++this.hqDashes >= this.cfg.hintDashes) this.learn('shift');
    } else if (f.dashing && !this.wasDashing) {
      this.dashes++;
      if (this.sinceHit < this.cfg.hintHitSec || this.dashes >= this.cfg.hintDashes) this.learn('dash');
    }
    this.wasDashing = f.dashing;

    if (f.sliding) this.learn('slide');
    if (f.airJumpsLeft < this.lastAirJumps) this.learn('jump');
    this.lastAirJumps = f.airJumpsLeft;
  }

  private learn(id: HintId): void {
    if (!this.enabled || this.learned.has(id)) return;
    this.learned.add(id);
    if (this.current?.id === id) this.hide();
    this.save();
    this.onEvent?.('learned', id);
  }

  private hide(): void {
    this.current = null;
    this.gap = this.cfg.hintGapSec;
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ learned: [...this.learned], shows: Object.fromEntries(this.shows), captures: this.captures }));
    } catch {
      // Ignore storage errors
    }
  }
}
