import { GameplayConfig, scaleByTime } from './gameConfig';
import { cloneTimeline, DEFAULT_TIMELINE, sampleTimeline, TimelineRow } from './timeline';

/** Turns the run clock into enemy pressure: the timeline, plus pushes, breathers and the holdout. */
export class WaveDirector {
  /** The timeline right now. `alive` and `rate` are before the holdout and POI rules below. */
  public readonly now: TimelineRow = cloneTimeline(DEFAULT_TIMELINE)[0];
  /** Walkers per second, 0 during a breather. */
  public spawnRate = 0;
  public maxActive = 0;
  public ramSlots = 1;
  public ramInterval = 1;
  public pushing = true;

  private timer = 0;
  private readonly cfg: GameplayConfig;

  constructor(cfg: GameplayConfig) {
    this.cfg = cfg;
    this.reset();
  }

  public reset(): void {
    this.pushing = true;
    this.timer = this.cfg.pushDuration;
    this.update(0, 0, false, false);
  }

  /**
   * `awake`: enemies are after the player. The push/breather rhythm only runs while they are.
   * `capturing`: the player stands in a POI ring, which needs kills, so breathers wait.
   * `opening`: no POI is captured yet (`RunState.opening`), so the horde stays light.
   */
  public update(dt: number, timeSec: number, holdout: boolean, awake: boolean, capturing = false, opening = false): void {
    const c = this.cfg;
    const now = sampleTimeline(c.timeline, timeSec / 60, this.now);
    if (opening) {
      now.alive = c.openingAlive;
      now.rate = c.openingRate;
    }
    this.ramSlots = Math.round(scaleByTime(c, timeSec, c.ramSlotsMin, c.ramSlotsMax));
    this.ramInterval = scaleByTime(c, timeSec, c.ramIntervalMin, c.ramIntervalMax);
    if (awake) this.timer -= dt;
    if (this.timer <= 0) {
      this.pushing = !this.pushing || now.breather < 1;
      this.timer = this.pushing ? c.pushDuration : now.breather;
    }
    const active = awake && (holdout || capturing || this.pushing);
    this.spawnRate = active ? now.rate * (holdout ? c.holdoutSpawnMult : 1) : 0;
    this.maxActive = Math.round(now.alive * (holdout ? c.holdoutCapMult : 1));
  }
}
