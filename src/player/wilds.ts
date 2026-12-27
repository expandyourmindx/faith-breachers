import type * as THREE from 'three';
import { audioBus } from '../audio/events';
import type { HostSystem } from '../enemies/hostSystem';
import { newShot } from '../enemies/shotTargets';
import type { GameplayConfig } from '../game/gameConfig';
import type { Loadout } from '../game/loadout';
import { adrenalineReload, adrenalineSpeed, momentumKills, popTargets, retaliateRadius, retaliateWait, ricochetBounces, slideShare, splitRounds, WildId } from '../game/wilds';
import type { PlayerMovementState } from '../ui/controls';
import type { Puffs } from '../world/puffs';

/** Bodies waiting to burst at once. More than that in a few frames simply do not. */
const MAX_POPS = 128;
/** From the feet to where a bullet hits, in meters. */
const CHEST = 1.3;
/** Seconds between two counts of the Hosts close by. */
const COUNT_SEC = 0.2;

interface Pop {
  x: number;
  y: number;
  z: number;
  damage: number;
  /** Seconds until it bursts, or below 0 if this place is free. */
  wait: number;
}

/**
 * What the wild rolls of one player do. Only bullets start them: a burst never makes another body burst and a bounce
 * ends after a few bodies, or one round could clear a field of hundreds.
 */
export class PlayerWilds {
  /** Kills made by a wild roll and not by the bullet itself. */
  public onKills?: (count: number, wild: WildId) => void;
  /** A bullet flew on from one body to the next. */
  public onBounce?: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => void;
  /** Slide-Reload put rounds in the gun. */
  public onRefill?: () => void;
  /** Momentum: one dash back. False if none was missing. */
  public onDashBack?: () => boolean;
  /** Camera shake, 0-1. */
  public onImpact?: (strength: number) => void;

  /** Seconds until Retaliation and Slide-Reload work again. */
  public retaliateLeft = 0;
  public slideLeft = 0;
  /** Adrenaline: seconds it still runs, and how much faster the player moves. */
  public rushLeft = 0;
  public speedBoost = 0;

  private countWait = 0;
  private dashKills = 0;
  private dashWait = 0;
  private shooting = false;
  private readonly last = { x: 0, y: 0, z: 0, any: false };
  private readonly pops: Pop[] = Array.from({ length: MAX_POPS }, () => ({ x: 0, y: 0, z: 0, damage: 0, wait: -1 }));
  private nextPop = 0;
  private lastSlide = -1;

  constructor(
    private readonly cfg: GameplayConfig,
    private readonly loadout: Loadout,
    private readonly hosts: HostSystem,
    private readonly puffs: Puffs
  ) {}

  public reset(): void {
    this.retaliateLeft = 0;
    this.slideLeft = 0;
    this.rushLeft = 0;
    this.speedBoost = 0;
    this.countWait = 0;
    this.dashKills = 0;
    this.dashWait = 0;
    this.shooting = false;
    this.lastSlide = -1;
    for (const p of this.pops) p.wait = -1;
  }

  /** Split Shot: bullets a shot has on top of its own, given how many that is. */
  public extraRounds(pellets: number): number {
    const rank = this.loadout.wilds.splitShot;
    return rank > 0 ? splitRounds(this.cfg, rank) * Math.max(1, Math.round(pellets > 1 ? pellets * this.cfg.splitPellets : 1)) : 0;
  }

  /** The player killed someone, whatever with. */
  public killed(): void {
    const rank = this.loadout.wilds.momentum;
    if (rank <= 0) return;
    const need = momentumKills(this.cfg, rank);
    // It waits with the dash until one is missing, but does not save up more than that
    this.dashKills = Math.min(need, this.dashKills + 1);
  }

  /** Between this and `endShot`, whoever dies was killed by this player's bullets. */
  public beginShot(): void {
    this.shooting = true;
    this.last.any = false;
  }

  /** A bullet of the shot hit a body standing at (x, y, z). */
  public struck(x: number, y: number, z: number): void {
    this.last.x = x;
    this.last.y = y;
    this.last.z = z;
    this.last.any = true;
  }

  /** The whole shot is done, all its pellets included. It bounces on from the last body it hit. */
  public endShot(damage: number): void {
    const { cfg, last } = this;
    const rank = this.loadout.wilds.ricochet;
    if (rank > 0 && last.any) {
      const mark = newShot();
      let kills = 0;
      for (let i = ricochetBounces(cfg, rank); i > 0; i--) {
        const hit = this.hosts.hitNearest(last.x, last.y, last.z, cfg.ricochetRange, damage * cfg.ricochetDamage, mark, true);
        if (hit < 0) break;
        kills += hit;
        const to = this.hosts.struckAt;
        this.onBounce?.(last.x, last.y + CHEST, last.z, to.x, to.y + CHEST, to.z);
        audioBus.emit('wild:bounce', { position: to });
        this.struck(to.x, to.y, to.z);
      }
      if (kills > 0) this.onKills?.(kills, 'ricochet');
    }
    this.shooting = false;
  }

  /** Any Host died, `health` being what it had when it appeared. */
  public hostDied(x: number, y: number, z: number, health: number): void {
    if (!this.shooting || this.loadout.wilds.corpsePop <= 0) return;
    const p = this.pops[this.nextPop];
    if (p.wait >= 0) return;
    this.nextPop = (this.nextPop + 1) % MAX_POPS;
    p.x = x;
    p.y = y;
    p.z = z;
    p.damage = health * this.cfg.popDamage;
    p.wait = this.cfg.popDelay;
  }

  private burst(p: Pop): void {
    const { cfg } = this;
    this.puffs.burst(p.x, p.y + CHEST, p.z);
    audioBus.emit('wild:pop', { position: p });
    const mark = newShot();
    let kills = 0;
    for (let i = popTargets(cfg, Math.max(1, this.loadout.wilds.corpsePop)); i > 0; i--) {
      const hit = this.hosts.hitNearest(p.x, p.y, p.z, cfg.popRadius, p.damage, mark, false);
      if (hit < 0) break;
      kills += hit;
    }
    if (kills > 0) this.onKills?.(kills, 'corpsePop');
  }

  /** A Host's touch hurt the player, who is still alive. */
  public touched(pos: THREE.Vector3, groundY: number): void {
    const { cfg } = this;
    const rank = this.loadout.wilds.retaliation;
    if (rank <= 0 || this.retaliateLeft > 0) return;
    this.retaliateLeft = retaliateWait(cfg, rank);
    const r = retaliateRadius(cfg, rank);
    this.puffs.ring(pos.x, groundY, pos.z, r);
    audioBus.emit('wild:retaliate', { position: pos });
    const kills = this.hosts.hitArea(pos.x, pos.z, r, cfg.retaliateDamage * this.hosts.healthOf(0));
    this.hosts.knockDown(pos.x, pos.z, r * cfg.retaliateShock, cfg.retaliatePush, cfg.retaliateDown);
    this.onImpact?.(0.35);
    if (kills > 0) this.onKills?.(kills, 'retaliation');
  }

  public update(dt: number, move: PlayerMovementState, pos: THREE.Vector3): void {
    const { cfg } = this;
    this.updateRush(dt, pos);
    this.dashWait -= dt;
    const quick = this.loadout.wilds.momentum;
    if (quick > 0 && this.dashWait <= 0 && this.dashKills >= momentumKills(cfg, quick) && this.onDashBack?.()) {
      this.dashKills = 0;
      this.dashWait = cfg.momentumWait;
    }
    this.retaliateLeft = Math.max(0, this.retaliateLeft - dt);
    this.slideLeft = Math.max(0, this.slideLeft - dt);
    for (const p of this.pops) {
      if (p.wait < 0) continue;
      p.wait -= dt;
      if (p.wait < 0) this.burst(p);
    }
    const rank = this.loadout.wilds.slideReload;
    if (!move.isSliding || move.slides === this.lastSlide) return;
    // A slide that comes too soon, or with a full magazine, costs nothing
    if (rank <= 0 || this.slideLeft > 0 || !this.loadout.loadShare(slideShare(cfg, rank))) return;
    this.lastSlide = move.slides;
    this.slideLeft = cfg.slideReloadWait;
    this.onRefill?.();
  }

  private updateRush(dt: number, pos: THREE.Vector3): void {
    const { cfg } = this;
    const rank = this.loadout.wilds.adrenaline;
    this.rushLeft = Math.max(0, this.rushLeft - dt);
    this.countWait -= dt;
    if (rank > 0 && this.countWait <= 0) {
      this.countWait = COUNT_SEC;
      if (this.hosts.crowdAt(pos.x, pos.z, cfg.adrenalineRadius, cfg.adrenalineNear)) this.rushLeft = cfg.adrenalineStay;
    }
    const on = rank > 0 && this.rushLeft > 0;
    this.speedBoost = on ? adrenalineSpeed(cfg, rank) : 0;
    this.loadout.reloadBoost = on ? adrenalineReload(cfg, rank) : 0;
  }
}
