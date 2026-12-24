import * as THREE from 'three';
import { audioBus } from '../audio/events';
import { HostSystem } from '../enemies/hostSystem';
import { ThroneAngelSystem } from '../enemies/throneAngel';
import { GameplayConfig } from '../game/gameConfig';
import { Loadout } from '../game/loadout';
import { WorldSampler } from '../world/biomes';
import { Puffs } from '../world/puffs';
import { WorldParams } from '../world/types';

/** How far to either side melee reaches: the cosine of the angle from where the player looks. */
const MELEE_CONE = 0.35;

/** Melee and the powers of one player. Fall in Line and You're Worth More as Ammo only change the gun, so `Loadout` has those. */
export class PlayerPowers {
  /** Kills made by a power rather than a bullet. */
  public onKills?: (count: number) => void;
  /** Camera shake, 0-1. */
  public onImpact?: (strength: number) => void;
  /** Make Way for Royalty, evolved: one dash back. */
  public onDashRefund?: () => void;
  /** Taste My Boot, evolved: up into the air, in meters. */
  public onLaunch?: (height: number) => void;

  private meleeWait = 0;
  /** Hosts bowled over in this dash, and whether it has been paid back yet. */
  private dashCount = 0;
  private dashPaid = false;
  /** You Die First: the wheel that comes early has been sent. */
  private sentFirstWheel = false;

  constructor(
    private readonly cfg: GameplayConfig,
    private readonly loadout: Loadout,
    private readonly hosts: HostSystem,
    private readonly wheels: ThroneAngelSystem,
    private readonly puffs: Puffs,
    /** Which player this is. */
    private readonly owner = 0
  ) {}

  public reset(): void {
    this.meleeWait = 0;
    this.sentFirstWheel = false;
    this.dashCount = 0;
    this.dashPaid = false;
  }

  /** `facing` is flat and unit length. False while the last swing is not over yet. */
  public melee(pos: THREE.Vector3, facing: { x: number; z: number }): boolean {
    if (this.meleeWait > 0) return false;
    const { cfg } = this;
    this.meleeWait = cfg.meleeCooldown;
    if (this.loadout.powers.haveFaith) this.hosts.recruit(this.owner, pos.x, pos.z, facing.x, facing.z, MELEE_CONE, cfg.meleeRange);
    if (this.hosts.shove(pos.x, pos.z, facing.x, facing.z, MELEE_CONE, cfg.meleeRange, cfg.meleePush) > 0) {
      audioBus.emit('player:shove', { position: pos });
    }
    return true;
  }

  /** The player started reloading a gun with nothing left in it. */
  public reloadedEmpty(pos: THREE.Vector3): void {
    const { cfg } = this;
    if (!this.loadout.powers.emptyHand) return;
    this.throwDown(pos, cfg.emptyHandRadius, cfg.emptyHandPush, cfg.emptyHandDown, this.loadout.hasEvolved('emptyHand') ? cfg.emptyHandBowlDown : 0);
    this.onImpact?.(0.3);
  }

  /** The player slammed into the ground, `drop` meters below the highest point of the fall. */
  public slammed(pos: THREE.Vector3, drop: number, sampler: WorldSampler, params: WorldParams): void {
    const { cfg } = this;
    if (!this.loadout.powers.hammerfall) return;
    const r = Math.min(cfg.hammerMax, cfg.hammerBase + Math.max(0, drop) * cfg.hammerPerMeter);
    audioBus.emit('power:hammerfall', { position: pos, radius: r });
    const kills = this.hosts.hitArea(pos.x, pos.z, r, cfg.hammerDamage) + this.wheels.hitArea(pos.x, pos.z, r, cfg.hammerDamage, sampler, params);
    this.throwDown(pos, r * cfg.hammerShock, cfg.wheelBlastPush, cfg.wheelBlastDown);
    this.onImpact?.(0.5 + (0.5 * r) / cfg.hammerMax);
    if (kills > 0) this.onKills?.(kills);
    if (this.loadout.hasEvolved('hammerfall')) this.onLaunch?.(cfg.hammerLaunch);
  }

  /** You Die First: the most wheels at once, given what the timeline allows. The first one to come early comes right away. */
  public wheelLimit(byClock: number): number {
    if (!this.loadout.powers.youDieFirst) return byClock;
    if (!this.sentFirstWheel) {
      this.sentFirstWheel = true;
      if (byClock === 0) this.wheels.callNext();
    }
    return Math.max(byClock, this.cfg.dieFirstWheels);
  }

  /** Seconds after it spawns in which killing a wheel makes it explode. 0 without the power. */
  public get wheelFuse(): number {
    return this.loadout.powers.youDieFirst ? this.cfg.dieFirstWindow : 0;
  }

  /** A wheel died `age` seconds after it spawned. `pos` is the player. */
  public wheelKilled(x: number, y: number, z: number, age: number, groundY: number, pos: THREE.Vector3): void {
    if (age >= this.wheelFuse) return;
    const { cfg } = this;
    this.puffs.blast(x, y, z, groundY, cfg.dieFirstRadius);
    audioBus.emit('power:die_first', { position: { x, y, z } });
    this.onImpact?.(Math.min(0.7, 12 / Math.max(1, Math.hypot(x - pos.x, z - pos.z))));
    const kills = this.hosts.hitArea(x, z, cfg.dieFirstRadius, cfg.dieFirstDamage);
    if (kills > 0) this.onKills?.(kills);
    if (this.loadout.hasEvolved('youDieFirst')) this.wheels.callNext();
  }

  public update(dt: number, pos: THREE.Vector3, dashing: boolean): void {
    const { cfg } = this;
    this.meleeWait -= dt;
    this.hosts.faithSpreads[this.owner] = this.loadout.hasEvolved('haveFaith');
    if (!dashing) {
      this.dashCount = 0;
      this.dashPaid = false;
    } else if (this.loadout.powers.batteringRam) {
      const n = this.hosts.knockDown(pos.x, pos.z, cfg.ramDashRadius, cfg.ramDashPush, cfg.ramDashDown, true);
      if (n > 0 && this.dashCount === 0) {
        audioBus.emit('enemy:knockdown', { position: pos });
        this.onImpact?.(0.35);
      }
      this.dashCount += n;
      if (!this.dashPaid && this.dashCount >= cfg.ramDashRefund && this.loadout.hasEvolved('batteringRam')) {
        this.dashPaid = true;
        this.onDashRefund?.();
      }
    }
  }

  private throwDown(pos: THREE.Vector3, radius: number, push: number, seconds: number, bowl = 0): void {
    if (this.hosts.knockDown(pos.x, pos.z, radius, push, seconds, false, bowl) > 0) audioBus.emit('enemy:knockdown', { position: pos });
  }
}
