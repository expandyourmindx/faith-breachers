import { noWilds, WildId, WildRanks } from './wilds';
import { GameplayConfig } from './gameConfig';
import { noPowers, OwnedPowers, PowerId } from './powers';
import { emptyStacks, UpgradeId, UpgradeStacks } from './upgrades';
import { starterWeapon, WeaponDrop } from './weapons';

export interface WeaponStats {
  /** Per pellet, for a gun that fires several. */
  damage: number;
  pellets: number;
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
  const pellets = def.scatter ? Math.max(1, Math.round(cfg[def.scatter.pelletsKey])) : 1;
  const fireRate = cfg[def.fireRateKey] * (1 + stacks.fireRate * cfg.upFireRate);
  const magazine = Math.max(1, Math.round(cfg[def.magazineKey] * (1 + stacks.magazine * cfg.upMagazine)));
  const reload = cfg[def.reloadKey] / (1 + stacks.reload * cfg.upReload);
  return {
    damage, pellets, fireRate, magazine, reload,
    sustainedDps: (magazine * damage * pellets) / (magazine / fireRate + reload),
  };
}

/** The player's gun, ammo and upgrades. No rendering, so the balance simulator can drive it too. */
export class Loadout {
  public weapon: WeaponDrop;
  public stacks: UpgradeStacks = emptyStacks();
  /** The same object for the whole session, so the dev panel can edit it. */
  public readonly powers: OwnedPowers = noPowers();
  /** Which powers a crate has evolved. Only counts together with the power itself: use `hasEvolved`. */
  public readonly evolved: OwnedPowers = noPowers();
  /** Wild rolls and their ranks. The same object for the whole session too. */
  public readonly wilds: WildRanks = noWilds();
  /** Adrenaline: how much faster a reload runs right now. */
  public reloadBoost = 0;
  /** Rounds that go through everyone whatever the gun: Fall in Line, as it is picked up. */
  private tearRounds = 0;
  public stats!: WeaponStats;
  /** Damage per second, as a multiple of what the run started with: the gun and every upgrade together. */
  public firepower = 1;
  public ammo = 0;
  /** Seconds left on the current reload, 0 when not reloading. */
  public reloadLeft = 0;
  /** Bumped on every weapon or upgrade change, so the UI knows when to redraw. */
  public version = 0;

  private cooldown = 0;
  /** The rarity of the gun the run started with, or -1 once another has been equipped. */
  private starterTier = -1;
  /** You're Worth More as Ammo: part of a round loaded so far. */
  private partRound = 0;
  /** Kills made with the Fall in Line rounds of this magazine. */
  private ritesKills = 0;
  private readonly cfg: GameplayConfig;

  constructor(cfg: GameplayConfig) {
    this.cfg = cfg;
    this.weapon = starterWeapon(cfg);
    this.reset();
  }

  public reset(): void {
    this.stacks = emptyStacks();
    Object.assign(this.powers, noPowers());
    Object.assign(this.evolved, noPowers());
    Object.assign(this.wilds, noWilds());
    this.reloadBoost = 0;
    this.tearRounds = 0;
    this.equip(starterWeapon(this.cfg));
    this.starterTier = 0;
  }

  /** Quartermaster's Tag: the rarity of the starting gun. Does nothing once another gun is held. */
  public setStarterTier(tier: number): void {
    if (this.starterTier < 0 || this.starterTier === tier) return;
    this.equip(starterWeapon(this.cfg, tier));
    this.starterTier = tier;
  }

  /** Recomputes the derived stats. Call after editing the config live. */
  public recompute(): void {
    this.stats = computeWeaponStats(this.cfg, this.weapon, this.stacks);
    this.firepower = this.stats.sustainedDps / computeWeaponStats(this.cfg, starterWeapon(this.cfg), emptyStacks()).sustainedDps;
    this.ammo = Math.min(this.ammo, this.maxAmmo);
    this.version++;
  }

  public equip(drop: WeaponDrop): void {
    this.weapon = drop;
    this.starterTier = -1;
    this.recompute();
    this.ammo = this.stats.magazine;
    this.reloadLeft = 0;
    this.cooldown = 0;
    this.ritesKills = 0;
    this.partRound = 0;
  }

  /** `amount` picks' worth: the stat machine also pays parts of one. */
  public addUpgrade(id: UpgradeId, amount = 1): void {
    this.stacks[id] += amount;
    this.recompute();
  }

  public addPower(id: PowerId): void {
    this.powers[id] = true;
    this.recompute();
  }

  /** Wins a wild roll, or raises its rank. */
  public addWild(id: WildId): void {
    this.wilds[id]++;
    this.recompute();
  }

  public evolve(id: PowerId): void {
    this.evolved[id] = true;
    this.recompute();
  }

  public hasEvolved(id: PowerId): boolean {
    return this.powers[id] && this.evolved[id];
  }

  /** You're Worth More as Ammo can load more than the magazine holds. */
  private get maxAmmo(): number {
    return Math.round(this.stats.magazine * (this.powers.harvest ? Math.max(1, this.cfg.harvestOverfill) : 1));
  }

  /** You're Worth More as Ammo: a shard loads a round, or takes that much off the reload in progress. Big guns need several. */
  public loadShard(): void {
    const key = this.weapon.def.shardsPerRoundKey;
    const part = 1 / Math.max(1, key ? this.cfg[key] : 1);
    if (this.reloadLeft > 0) {
      this.reloadLeft = Math.max(1e-3, this.reloadLeft - (this.stats.reload / this.stats.magazine) * part);
      return;
    }
    this.partRound += part;
    if (this.partRound < 0.999) return;
    this.partRound = 0;
    this.ammo = Math.min(this.maxAmmo, this.ammo + 1);
  }

  /** Rounds in the gun, parts of one included. While it reloads: how many would be in by now. */
  public get loaded(): number {
    return this.reloadLeft > 0 ? Math.max(0, 1 - this.reloadLeft / this.stats.reload) * this.stats.magazine : this.ammo + (this.ammo < this.maxAmmo ? this.partRound : 0);
  }

  /** A full magazine at once, past full with You're Worth More as Ammo. `tears`: its rounds go through everyone. */
  public fill(tears: boolean): void {
    this.reloadLeft = 0;
    this.ammo = this.maxAmmo;
    this.tearRounds = tears ? this.ammo : 0;
  }

  /** Slide-Reload: loads `share` of the magazine, or takes that much off the reload in progress. False if it is full. */
  public loadShare(share: number): boolean {
    if (this.reloadLeft > 0) {
      this.reloadLeft = Math.max(1e-3, this.reloadLeft - this.stats.reload * share);
      return true;
    }
    if (this.ammo >= this.stats.magazine) return false;
    this.ammo = Math.min(this.stats.magazine, this.ammo + Math.max(1, Math.round(this.stats.magazine * share)));
    return true;
  }

  private get ritesRounds(): number {
    return Math.ceil(this.stats.magazine * this.cfg.lastRitesShare);
  }

  private get inLastRounds(): boolean {
    return this.powers.lastRites && this.ammo <= this.ritesRounds;
  }

  /** True while the next round goes through everyone: Fall in Line, or a round You're Worth More as Ammo loaded past the magazine. */
  public get tearing(): boolean {
    if (this.tearRounds > 0) return true;
    if (this.hasEvolved('harvest') && this.ammo > this.stats.magazine) return true;
    return this.inLastRounds;
  }

  /** The same, but not only for the rounds past the magazine. */
  public get tearsAll(): boolean {
    return this.tearRounds > 0 || this.inLastRounds;
  }

  /** Call after every shot with its kills. Fall in Line, evolved: true if that filled the magazine. */
  public shotKilled(kills: number): boolean {
    // The round is spent already, so the first of them leaves one less in the magazine
    if (!this.hasEvolved('lastRites') || this.ammo >= this.ritesRounds) return false;
    this.ritesKills += kills;
    if (this.ritesKills < this.ritesRounds * this.cfg[this.weapon.def.refillKillsKey ?? 'lastRitesRefillPerRound']) return false;
    this.ritesKills = 0;
    this.ammo = this.stats.magazine;
    return true;
  }

  public tick(dt: number): void {
    // A little carry-over keeps the real fire rate exact when frames don't line up with it
    this.cooldown = Math.max(-dt, this.cooldown - dt);
    if (this.reloadLeft > 0) {
      this.reloadLeft = Math.max(0, this.reloadLeft - dt * (1 + this.reloadBoost));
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
    if (this.tearRounds > 0) this.tearRounds--;
    this.cooldown += 1 / this.stats.fireRate;
    return true;
  }

  public startReload(): boolean {
    if (this.reloadLeft > 0 || this.ammo >= this.stats.magazine) return false;
    this.reloadLeft = this.stats.reload;
    this.ritesKills = 0;
    return true;
  }

  public get bonusMaxHp(): number {
    return Math.round(this.stacks.maxHp * this.cfg.upMaxHp);
  }
  public get damageTakenMult(): number {
    return Math.max(0, 1 - this.stacks.armor * this.cfg.upArmor);
  }
  /** How much damage it takes to kill the player, as a multiple of what it took at the start. */
  public get toughness(): number {
    return (1 + this.bonusMaxHp / this.cfg.playerMaxHp) / Math.max(0.05, this.damageTakenMult);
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
    return Math.floor(this.stacks.dash);
  }
}
