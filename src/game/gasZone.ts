import { GameplayConfig } from './gameConfig';

export type GasStage = 'grace' | 'closing' | 'hold' | 'exit';

interface Circle {
  x: number;
  z: number;
  r: number;
}

/**
 * The closing gas as pure numbers: a safe circle that waits, closes on the Obelisk, holds there,
 * then closes on the exit breach. The fixed gas wall around the map stays dangerous throughout.
 */
export class GasZone {
  public stage: GasStage = 'grace';
  public readonly circle: Circle = { x: 0, z: 0, r: 0 };
  /** Seconds until the gas starts moving (grace only). */
  public countdown = 0;
  /** Meters from the player to the gas. Negative inside it. */
  public edgeDistance = 0;
  public inside = false;

  private readonly cfg: GameplayConfig;
  private readonly mapRadius: number;
  private obelisk = { x: 0, z: 0 };
  private time = 0;
  private exitFrom: Circle | null = null;
  private exitTo = { x: 0, z: 0 };
  private exitTime = 0;
  private exposure = 0;

  constructor(cfg: GameplayConfig, mapRadius: number) {
    this.cfg = cfg;
    this.mapRadius = mapRadius;
    this.reset(0, 0);
  }

  public reset(obeliskX: number, obeliskZ: number): void {
    this.obelisk = { x: obeliskX, z: obeliskZ };
    this.time = 0;
    this.exitFrom = null;
    this.exitTime = 0;
    this.exposure = 0;
    this.inside = false;
    this.moveCircle();
  }

  /** The relic is taken: close on the exit from wherever the gas is now. */
  public closeOnExit(x: number, z: number): void {
    // Re-rolling the exit in Dev Mode restarts the close, so widen back out to include the player's route
    this.exitFrom = this.exitFrom
      ? { x: this.obelisk.x, z: this.obelisk.z, r: this.cfg.gasHoldRadius }
      : { ...this.circle };
    this.exitTo = { x, z };
    this.exitTime = 0;
  }

  /** Dev Mode: jumps to the start of the next stage. */
  public skipStage(): void {
    if (this.stage === 'grace') this.time = this.cfg.gasGrace;
    else if (this.stage === 'closing') this.time = this.cfg.gasGrace + this.cfg.gasCloseDuration;
    else if (this.stage === 'exit') this.exitTime = this.cfg.gasExitDuration;
    this.moveCircle();
  }

  private moveCircle(): void {
    const { cfg, circle } = this;
    if (this.exitFrom) {
      this.stage = 'exit';
      this.blend(this.exitFrom, this.exitTo, cfg.gasExitRadius, this.exitTime / Math.max(0.1, cfg.gasExitDuration));
      return;
    }
    this.countdown = Math.max(0, cfg.gasGrace - this.time);
    const t = (this.time - cfg.gasGrace) / Math.max(0.1, cfg.gasCloseDuration);
    this.stage = t < 0 ? 'grace' : t < 1 ? 'closing' : 'hold';
    circle.x = 0;
    circle.z = 0;
    circle.r = this.mapRadius;
    if (t > 0) this.blend({ ...circle }, this.obelisk, cfg.gasHoldRadius, t);
  }

  private blend(from: Circle, to: { x: number; z: number }, r: number, t: number): void {
    const k = Math.max(0, Math.min(1, t));
    this.circle.x = from.x + (to.x - from.x) * k;
    this.circle.z = from.z + (to.z - from.z) * k;
    this.circle.r = from.r + (r - from.r) * k;
  }

  /** Advances the gas and returns the damage dealt to a player at (x, z) this frame. */
  public update(dt: number, x: number, z: number): number {
    if (this.exitFrom) this.exitTime += dt;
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
