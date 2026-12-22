import { GameplayConfig, scaleByLevel } from './gameConfig';

/** Turns the player's level into enemy pressure: pushes, breathers, and tougher spawns. */
export class WaveDirector {
  public hpMult = 1;
  public damageMult = 1;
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
    this.update(0, 1, false, false);
  }

  /**
   * `hunting`: enemies are after the player. The push/breather clock only runs while they are.
   * `capturing`: the player stands in a POI ring, which needs kills, so breathers wait.
   */
  public update(dt: number, level: number, holdout: boolean, hunting: boolean, capturing = false): void {
    const c = this.cfg;
    this.hpMult = scaleByLevel(c, level, 1, c.enemyHpMultMax);
    this.damageMult = scaleByLevel(c, level, 1, c.enemyDamageMultMax);
    this.ramSlots = Math.round(scaleByLevel(c, level, c.ramSlotsMin, c.ramSlotsMax));
    this.ramInterval = scaleByLevel(c, level, c.ramIntervalMin, c.ramIntervalMax);
    if (hunting) this.timer -= dt;
    if (this.timer <= 0) {
      this.pushing = !this.pushing || c.breatherDuration <= 0;
      this.timer = this.pushing ? c.pushDuration : c.breatherDuration;
    }
    const active = holdout || capturing || this.pushing;
    this.spawnRate = active
      ? scaleByLevel(c, level, c.spawnRateMin, c.spawnRateMax) * (holdout ? c.holdoutSpawnMult : 1)
      : 0;
    this.maxActive = Math.round(
      scaleByLevel(c, level, c.aliveCapMin, c.aliveCapMax) * (holdout ? c.holdoutCapMult : 1)
    );
  }
}
