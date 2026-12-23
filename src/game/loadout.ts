import { GameplayConfig } from './gameConfig';
import { noPowers, OwnedPowers, PowerId } from './powers';
import { emptyStacks, UpgradeId, UpgradeStacks } from './upgrades';
import { starterWeapon, WeaponDrop } from './weapons';

export interface WeaponStats {
  damage: number;
  fireRate: number;
  magazine: number;
  reload: number;
  /** Damage per second while firing without pause, reloads included. */
  sustainedDps: number;
}

/** Final numbers for a weapon with the given upgrades. The pickup card and the simulator use this too. */
export function computeWeaponStats(cfg: GameplayConfig, drop: WeaponDrop, stacks: UpgradeStacks): WeaponStats {
  const { def, rarity } = drop;
  const rarityBonus = rarity.damageKey ? cfg[rarity.damageKey] : 0;
  const damage = cfg[def.damageKey] * (1 + rarityBonus) * (1 + stacks.damage * cfg.upDamage);
  const fireRate = cfg[def.fireRateKey] * (1 + stacks.fireRate * cfg.upFireRate);
  const magazine = Math.max(1, Math.round(cfg[def.magazineKey] * (1 + stacks.magazine * cfg.upMagazine)));
  const reload = cfg[def.reloadKey] / (1 + stacks.reload * cfg.upReload);
  return {
    damage, fireRate, magazine, reload,
    sustainedDps: (magazine * damage) / (magazine / fireRate + reload),
  };
}

/** The player's gun, ammo and upgrades. No rendering, so the balance simulator can drive it too. */
export class Loadout {
  public weapon: WeaponDrop;
  public stacks: UpgradeStacks = emptyStacks();
  /** The same object for the whole session, so the dev panel can edit it. */
  public readonly powers: OwnedPowers = noPowers();
  public stats!: WeaponStats;
  public ammo = 0;
  /** Seconds left on the current reload, 0 when not reloading. */
  public reloadLeft = 0;
  /** Bumped on every weapon or upgrade change, so the UI knows when to redraw. */
  public version = 0;

  private cooldown = 0;
  private readonly cfg: GameplayConfig;

  constructor(cfg: GameplayConfig) {
    this.cfg = cfg;
    this.weapon = starterWeapon(cfg);
    this.reset();
  }

  public reset(): void {
    this.stacks = emptyStacks();
    Object.assign(this.powers, noPowers());
    this.equip(starterWeapon(this.cfg));
  }

  /** Recomputes the derived stats. Call after editing the config live. */
  public recompute(): void {
    this.stats = computeWeaponStats(this.cfg, this.weapon, this.stacks);
    this.ammo = Math.min(this.ammo, this.maxAmmo);
    this.version++;
  }

  public equip(drop: WeaponDrop): void {
    this.weapon = drop;
    this.recompute();
    this.ammo = this.stats.magazine;
    this.reloadLeft = 0;
    this.cooldown = 0;
  }

  public addUpgrade(id: UpgradeId): void {
    this.stacks[id]++;
    this.recompute();
  }

  public addPower(id: PowerId): void {
    this.powers[id] = true;
    this.recompute();
  }

  /** Harvest can load more than the magazine holds. */
  private get maxAmmo(): number {
    return Math.round(this.stats.magazine * (this.powers.harvest ? Math.max(1, this.cfg.harvestOverfill) : 1));
  }

  /** Harvest: one round, or that much less of the reload in progress. */
  public loadRound(): void {
    if (this.reloadLeft > 0) this.reloadLeft = Math.max(1e-3, this.reloadLeft - this.stats.reload / this.stats.magazine);
    else this.ammo = Math.min(this.maxAmmo, this.ammo + 1);
  }

  /** Last Rites: true while the next round is one of the last in the magazine. */
  public get lastRounds(): boolean {
    return this.powers.lastRites && this.ammo <= Math.ceil(this.stats.magazine * this.cfg.lastRitesShare);
  }

  public tick(dt: number): void {
    // A little carry-over keeps the real fire rate exact when frames don't line up with it
    this.cooldown = Math.max(-dt, this.cooldown - dt);
    if (this.reloadLeft > 0) {
      this.reloadLeft = Math.max(0, this.reloadLeft - dt);
      if (this.reloadLeft === 0) this.ammo = this.stats.magazine;
    }
  }

  public get ready(): boolean {
    return this.reloadLeft === 0 && this.ammo > 0 && this.cooldown <= 0;
  }

  /** Out of rounds, with the last shot's kick finished: time to reload. */
  public get isEmpty(): boolean {
    return this.ammo === 0 && this.reloadLeft === 0 && this.cooldown <= 0;
  }

  /** Spends a round if the gun can fire right now. */
  public tryFire(): boolean {
    if (!this.ready) return false;
    this.ammo--;
    this.cooldown += 1 / this.stats.fireRate;
    return true;
  }

  public startReload(): boolean {
    if (this.reloadLeft > 0 || this.ammo >= this.stats.magazine) return false;
    this.reloadLeft = this.stats.reload;
    return true;
  }

  public get bonusMaxHp(): number {
    return this.stacks.maxHp * this.cfg.upMaxHp;
  }
  public get damageTakenMult(): number {
    return Math.max(0, 1 - this.stacks.armor * this.cfg.upArmor);
  }
  public get speedMult(): number {
    return 1 + this.stacks.speed * this.cfg.upSpeed;
  }
  public get healPerKill(): number {
    return (this.cfg.killHealOn ? this.cfg.killHeal : 0) + this.stacks.leech * this.cfg.upLeech;
  }
  public get pickupRadius(): number {
    return this.cfg.shardPickupRadius * (1 + this.stacks.pickup * this.cfg.upPickup);
  }
  public get bonusDashes(): number {
    return this.stacks.dash;
  }
}
