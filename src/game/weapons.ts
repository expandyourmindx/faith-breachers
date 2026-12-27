import { GameplayConfig, NumericKey } from './gameConfig';

export type RarityId = 'common' | 'rare' | 'relic';

interface Rarity {
  id: RarityId;
  name: string;
  /** Shared by the pickup card, the HUD and the crate glow. */
  color: string;
  weightKey: NumericKey;
  damageKey: NumericKey | null;
}

/** Worst to best. */
export const RARITIES: readonly Rarity[] = [
  { id: 'common', name: 'Common', color: '#c3bdb5', weightKey: 'rarityWeightCommon', damageKey: null },
  { id: 'rare', name: 'Rare', color: '#5b9dff', weightKey: 'rarityWeightRare', damageKey: 'rareDamageBonus' },
  { id: 'relic', name: 'Relic', color: '#ffc247', weightKey: 'rarityWeightRelic', damageKey: 'relicDamageBonus' },
];

export interface WeaponDef {
  /** Matches the profile id in savedRig.json, and `/models/<id>.glb` unless the profile names a model. */
  id: string;
  name: string;
  automatic: boolean;
  /** How it works, for the pickup card, and what sets it apart. */
  action: string;
  trait?: string;
  damageKey: NumericKey;
  fireRateKey: NumericKey;
  magazineKey: NumericKey;
  reloadKey: NumericKey;
  recoilKey: NumericKey;
  /** Pellets per shot, their spread to the side and up (degrees), and how far they reach (m). Without: one bullet. */
  scatter?: { pelletsKey: NumericKey; sideKey: NumericKey; upKey: NumericKey; rangeKey: NumericKey };
  /** Every round goes through everyone in line, this wide (m). */
  piercingWidthKey?: NumericKey;
  /** Shards that You're Worth More as Ammo needs for one round. Without: 1. */
  shardsPerRoundKey?: NumericKey;
  /** Kills per round that the evolved Fall in Line asks for. Without: `lastRitesRefillPerRound`. */
  refillKillsKey?: NumericKey;
  crateWeightKey: NumericKey;
  /** Lowest rarity this weapon can drop at. */
  minRarity: RarityId;
}

/** To add a weapon: drop in the GLB, add an entry and its config keys, then pose it in Rig Studio (F3). */
export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 'mannlicher_m1896',
    name: 'Mannlicher M1896',
    automatic: false,
    action: 'Semi-automatic',
    damageKey: 'pistolDamage',
    fireRateKey: 'pistolFireRate',
    magazineKey: 'pistolMagazine',
    reloadKey: 'pistolReload',
    recoilKey: 'pistolRecoil',
    crateWeightKey: 'cratePistolWeight',
    minRarity: 'rare', // so a crate never holds a plain copy of the starting gun
  },
  {
    id: 'mp-18_submachine_gun',
    name: 'MP-18',
    automatic: true,
    action: 'Automatic',
    damageKey: 'smgDamage',
    fireRateKey: 'smgFireRate',
    magazineKey: 'smgMagazine',
    reloadKey: 'smgReload',
    recoilKey: 'smgRecoil',
    crateWeightKey: 'crateSmgWeight',
    minRarity: 'common',
  },
  {
    id: 'double_barrel_shotgun',
    name: 'Double Barrel',
    automatic: false,
    action: 'Break action',
    trait: 'Wide spread, short range',
    damageKey: 'shotgunDamage',
    fireRateKey: 'shotgunFireRate',
    magazineKey: 'shotgunMagazine',
    reloadKey: 'shotgunReload',
    recoilKey: 'shotgunRecoil',
    scatter: { pelletsKey: 'shotgunPellets', sideKey: 'shotgunSpreadSide', upKey: 'shotgunSpreadUp', rangeKey: 'shotgunRange' },
    shardsPerRoundKey: 'shotgunShardsPerRound',
    refillKillsKey: 'shotgunRefillKills',
    crateWeightKey: 'crateShotgunWeight',
    minRarity: 'common',
  },
  {
    id: 'swiss_vetterli_m78_infantry_rifle',
    name: 'Vetterli M78',
    automatic: false,
    action: 'Bolt action',
    trait: 'Goes through everyone in line',
    damageKey: 'rifleDamage',
    fireRateKey: 'rifleFireRate',
    magazineKey: 'rifleMagazine',
    reloadKey: 'rifleReload',
    recoilKey: 'rifleRecoil',
    piercingWidthKey: 'rifleWidth',
    shardsPerRoundKey: 'rifleShardsPerRound',
    refillKillsKey: 'rifleRefillKills',
    crateWeightKey: 'crateRifleWeight',
    minRarity: 'common',
  },
  {
    id: 'lewis_gun',
    name: 'Lewis Gun',
    automatic: true,
    action: 'Automatic',
    trait: 'Huge magazine, slow reload',
    damageKey: 'lmgDamage',
    fireRateKey: 'lmgFireRate',
    magazineKey: 'lmgMagazine',
    reloadKey: 'lmgReload',
    recoilKey: 'lmgRecoil',
    shardsPerRoundKey: 'lmgShardsPerRound',
    refillKillsKey: 'lmgRefillKills',
    crateWeightKey: 'crateLmgWeight',
    minRarity: 'common',
  },
];

export interface WeaponDrop {
  def: WeaponDef;
  rarity: Rarity;
}

export function getWeaponDef(id: string): WeaponDef {
  return WEAPONS.find((w) => w.id === id) ?? WEAPONS[0];
}

export function starterWeapon(cfg: GameplayConfig, tier = 0): WeaponDrop {
  return { def: getWeaponDef(cfg.starterWeaponId), rarity: RARITIES[tier] };
}

function pickWeighted<T>(items: readonly T[], weight: (item: T) => number, rng: () => number): T {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  let r = rng() * total;
  for (const it of items) {
    r -= Math.max(0, weight(it));
    if (r < 0) return it;
  }
  return items[0];
}

/** Rarity first, so the rarity odds stay exact whatever the weapon pool looks like. `better` raises it that many steps, `never` is a gun to leave out. */
export function rollWeapon(cfg: GameplayConfig, rng: () => number = Math.random, better = 0, never = ''): WeaponDrop {
  const rolled = RARITIES.indexOf(pickWeighted(RARITIES, (r) => cfg[r.weightKey], rng));
  const tier = Math.min(RARITIES.length - 1, rolled + better);
  const rarity = RARITIES[tier];
  const pool = WEAPONS.filter((w) => w.id !== never && RARITIES.findIndex((r) => r.id === w.minRarity) <= tier);
  return { def: pickWeighted(pool, (w) => cfg[w.crateWeightKey], rng), rarity };
}
