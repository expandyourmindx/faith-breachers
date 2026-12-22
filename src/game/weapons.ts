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
  damageKey: NumericKey;
  fireRateKey: NumericKey;
  magazineKey: NumericKey;
  reloadKey: NumericKey;
  recoilKey: NumericKey;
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
    damageKey: 'smgDamage',
    fireRateKey: 'smgFireRate',
    magazineKey: 'smgMagazine',
    reloadKey: 'smgReload',
    recoilKey: 'smgRecoil',
    crateWeightKey: 'crateSmgWeight',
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

export function starterWeapon(cfg: GameplayConfig): WeaponDrop {
  return { def: getWeaponDef(cfg.starterWeaponId), rarity: RARITIES[0] };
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

/** Rarity first, so the rarity odds stay exact whatever the weapon pool looks like. */
export function rollWeapon(cfg: GameplayConfig, rng: () => number = Math.random): WeaponDrop {
  const rarity = pickWeighted(RARITIES, (r) => cfg[r.weightKey], rng);
  const tier = RARITIES.indexOf(rarity);
  const pool = WEAPONS.filter((w) => RARITIES.findIndex((r) => r.id === w.minRarity) <= tier);
  return { def: pickWeighted(pool, (w) => cfg[w.crateWeightKey], rng), rarity };
}
