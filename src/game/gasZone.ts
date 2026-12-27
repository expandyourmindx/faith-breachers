import { GameplayConfig } from './gameConfig';

export type GasStage = 'idle' | 'grace' | 'closing' | 'hold' | 'holdout' | 'exit';

interface Circle {
  x: number;
  z: number;
  r: number;
}

/**
 * The closing gas as pure numbers: a safe circle. It closes on the altar once the holdout starts, then on the
 * exit breach behind the player, and swallows that too once nothing is left to gain there. With `gasMainRun` it also closes slowly from the start of the run. The fixed gas wall around the
 * map stays dangerous throughout.
 */
export class GasZone {
  public stage: GasStage = 'idle';
  public readonly circle: Circle = { x: 0, z: 0, r: 0 };
  /** Seconds until the gas starts moving (grace only). */
  public countdown = 0;
  /** Meters from the player to the gas. Negative inside it. */
  public edgeDistance = 0;
  public inside = false;

  private readonly cfg: GameplayConfig;
  private readonly mapRadius: number;
  private obelisk = { x: 0, z: 0 };
  private altar = { x: 0, z: 0 };
  private exit = { x: 0, z: 0 };
  private time = 0;
  /** Where the circle was when the holdout or the exit began. */
  private readonly from: Circle = { x: 0, z: 0, r: 0 };
  private phase: 'main' | 'holdout' | 'exit' = 'main';
  private phaseTime = 0;
  private exposure = 0;
  /** The exit: how wide the circle around it starts, how fast it closes, and seconds since it began to swallow the rest, or -1. */
  private chaseFrom = 0;
  private chaseSpeed = 1;
  private squeeze = -1;

  constructor(cfg: GameplayConfig, mapRadius: number) {
    this.cfg = cfg;
    this.mapRadius = mapRadius;
    this.reset(0, 0);
  }

  public reset(obeliskX: number, obeliskZ: number): void {
    this.obelisk = { x: obeliskX, z: obeliskZ };
    this.time = 0;
    this.phase = 'main';
    this.phaseTime = 0;
    this.exposure = 0;
    this.squeeze = -1;
    this.inside = false;
    this.moveCircle();
  }

  /** The altar at (x, z) is lit: close on it, so the capture ring around it stays clear. */
  public closeOnAltar(x: number, z: number): void {
    this.begin('holdout');
    this.altar = { x, z };
  }

  /**
   * The relic is taken at (fromX, fromZ): the gas comes up behind the player and follows them to the exit. A circle
   * around the exit that shrinks leaves room to both sides of the way. `walk` is how far it is on foot.
   */
  public closeOnExit(x: number, z: number, fromX: number, fromZ: number, walk: number): void {
    this.begin('exit');
    this.squeeze = -1;
    this.exit = { x, z };
    const line = Math.hypot(x - fromX, z - fromZ);
    this.chaseFrom = line + this.cfg.gasChaseStart;
    this.chaseSpeed = this.cfg.gasChaseSpeed * Math.min(1, line / Math.max(1, walk));
  }

  /** Nothing is left to gain at the exit: the last circle goes too. */
  public swallow(): void {
    if (this.phase === 'exit' && this.squeeze < 0) this.squeeze = 0;
  }

  private get exitRadius(): number {
    return this.cfg.holdRadius + this.cfg.gasExitMargin;
  }

  /** Seconds spent in the gas. Clears again outside it. */
  public get exposureSec(): number {
    return this.exposure;
  }

  private begin(phase: 'holdout' | 'exit'): void {
    Object.assign(this.from, this.circle);
    this.phase = phase;
    this.phaseTime = 0;
  }

  /** Dev Mode: jumps to the start of the next stage. */
  public skipStage(): void {
    if (this.stage === 'grace') this.time = this.cfg.gasGrace;
    else if (this.stage === 'closing') this.time = this.cfg.gasGrace + this.cfg.gasCloseDuration;
    else if (this.stage === 'holdout') this.phaseTime = this.cfg.gasHoldoutDuration;
    else if (this.stage === 'exit') this.phaseTime = this.cfg.gasChaseSurge + this.chaseFrom / Math.max(0.1, this.chaseSpeed);
    this.moveCircle();
  }

  private moveCircle(): void {
    const { cfg, circle } = this;
    if (this.phase !== 'main') {
      this.stage = this.phase;
      if (this.phase === 'exit') {
        const r = Math.max(this.exitRadius, this.chaseFrom - this.chaseSpeed * Math.max(0, this.phaseTime - cfg.gasChaseSurge));
        this.blend(this.exit, r, this.phaseTime / Math.max(0.1, cfg.gasChaseSurge));
        // Nobody can stay for good
        if (this.squeeze > 0) circle.r *= Math.max(0, 1 - this.squeeze / Math.max(0.1, cfg.gasSqueezeSec));
      }
      else this.blend(this.altar, cfg.gasHoldoutRadius, this.phaseTime / Math.max(0.1, cfg.gasHoldoutDuration));
      return;
    }
    circle.x = this.from.x = 0;
    circle.z = this.from.z = 0;
    circle.r = this.from.r = this.mapRadius;
    this.countdown = Math.max(0, cfg.gasGrace - this.time);
    if (!cfg.gasMainRun) {
      this.stage = 'idle';
      return;
    }
    const t = (this.time - cfg.gasGrace) / Math.max(0.1, cfg.gasCloseDuration);
    this.stage = t < 0 ? 'grace' : t < 1 ? 'closing' : 'hold';
    if (t > 0) this.blend(this.obelisk, cfg.gasHoldRadius, t);
  }

  private blend(to: { x: number; z: number }, r: number, t: number): void {
    const { from, circle } = this;
    const k = Math.max(0, Math.min(1, t));
    circle.x = from.x + (to.x - from.x) * k;
    circle.z = from.z + (to.z - from.z) * k;
    circle.r = from.r + (r - from.r) * k;
  }

  /** Advances the gas and returns the damage dealt to a player at (x, z) this frame. */
  public update(dt: number, x: number, z: number): number {
    if (this.squeeze >= 0) this.squeeze += dt;
    if (this.phase !== 'main') this.phaseTime += dt;
    else this.time += dt;
    this.moveCircle();

    const c = this.circle;
    this.edgeDistance = Math.min(c.r - Math.hypot(x - c.x, z - c.z), this.mapRadius - Math.hypot(x, z));
    this.inside = this.edgeDistance < 0;
    if (!this.inside) {
      // Clears twice as fast as it builds, but hopping in and out still adds up
      this.exposure = Math.max(0, this.exposure - dt * 2);
      return 0;
    }
    this.exposure += dt;
    const { gasDamageMin, gasDamageMax, gasDamageRamp } = this.cfg;
    const ramp = Math.min(1, this.exposure / Math.max(0.1, gasDamageRamp));
    return (gasDamageMin + (gasDamageMax - gasDamageMin) * ramp) * dt;
  }
}
