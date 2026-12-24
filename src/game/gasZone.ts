import { GameplayConfig } from './gameConfig';

export type GasStage = 'idle' | 'grace' | 'closing' | 'hold' | 'holdout' | 'exit';

interface Circle {
  x: number;
  z: number;
  r: number;
}

/**
 * The closing gas as pure numbers: a safe circle. It closes on the altar once the holdout starts, then on the
 * exit breach, and swallows that too once it has opened. With `gasMainRun` it also closes slowly from the start of the run. The fixed gas wall around the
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
    this.inside = false;
    this.moveCircle();
  }

  /** The altar at (x, z) is lit: close on it, so the capture ring around it stays clear. */
  public closeOnAltar(x: number, z: number): void {
    this.begin('holdout');
    this.altar = { x, z };
  }

  /** The relic is taken: close on the exit from wherever the gas is now. */
  public closeOnExit(x: number, z: number): void {
    // Re-rolling the exit in Dev Mode restarts the close, so widen back out to include the player's route
    const again = this.phase === 'exit';
    this.begin('exit');
    if (again) Object.assign(this.from, this.obelisk, { r: this.cfg.gasHoldRadius });
    this.exit = { x, z };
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
    else if (this.stage === 'exit') this.phaseTime = this.cfg.gasExitDuration;
    this.moveCircle();
  }

  private moveCircle(): void {
    const { cfg, circle } = this;
    if (this.phase !== 'main') {
      this.stage = this.phase;
      if (this.phase === 'exit') {
        this.blend(this.exit, cfg.gasExitRadius, this.phaseTime / Math.max(0.1, cfg.gasExitDuration));
        // Nobody can stay for good: what is left of the circle goes too
        const squeeze = (this.phaseTime - Math.max(cfg.gasExitDuration, cfg.exitOpenSec)) / Math.max(0.1, cfg.gasSqueezeSec);
        if (squeeze > 0) circle.r = cfg.gasExitRadius * Math.max(0, 1 - squeeze);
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
