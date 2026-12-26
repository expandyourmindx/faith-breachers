import { GameplayConfig, NumericKey } from './gameConfig';

export type UpgradeId =
  | 'damage' | 'fireRate' | 'reload' | 'magazine'
  | 'maxHp' | 'armor' | 'speed' | 'leech' | 'dash' | 'pickup';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  kind: 'offense' | 'survival';
  maxKey: NumericKey;
  /** Short enough to read in the middle of a fight. `n`: how many picks' worth, 1 on a card. */
  headline: (cfg: GameplayConfig, n?: number) => string;
  /** The same for one glance: a word or two, and the number that goes with it. */
  tag: string;
  gain: (cfg: GameplayConfig, n: number) => string;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'damage', tag: 'DAMAGE', gain: (c, n) => `+${pct(c.upDamage * n)}`, name: 'Higher Caliber', kind: 'offense', maxKey: 'upDamageMax', headline: (c, n = 1) => `+${pct(c.upDamage * n)} damage` },
  { id: 'fireRate', tag: 'FIRE RATE', gain: (c, n) => `+${pct(c.upFireRate * n)}`, name: 'Match Trigger', kind: 'offense', maxKey: 'upFireRateMax', headline: (c, n = 1) => `+${pct(c.upFireRate * n)} fire rate` },
  { id: 'reload', tag: 'RELOAD', gain: (c, n) => `+${pct(c.upReload * n)}`, name: 'Reload Drills', kind: 'offense', maxKey: 'upReloadMax', headline: (c, n = 1) => `+${pct(c.upReload * n)} reload speed` },
  { id: 'magazine', tag: 'AMMO', gain: (c, n) => `+${pct(c.upMagazine * n)}`, name: 'Extendo-Mag', kind: 'offense', maxKey: 'upMagazineMax', headline: (c, n = 1) => `+${pct(c.upMagazine * n)} magazine` },
  { id: 'maxHp', tag: 'MAX HP', gain: (c, n) => `+${Math.round(c.upMaxHp * n)}`, name: 'Beefcake', kind: 'survival', maxKey: 'upMaxHpMax', headline: (c, n = 1) => `+${Math.round(c.upMaxHp * n)} max HP` },
  { id: 'armor', tag: 'ARMOR', gain: (c, n) => `+${pct(c.upArmor * n)}`, name: 'Thicker Skin', kind: 'survival', maxKey: 'upArmorMax', headline: (c, n = 1) => `${pct(c.upArmor * n)} less damage taken` },
  { id: 'speed', tag: 'SPEED', gain: (c, n) => `+${pct(c.upSpeed * n)}`, name: 'Fitness Training', kind: 'survival', maxKey: 'upSpeedMax', headline: (c, n = 1) => `+${pct(c.upSpeed * n)} move speed` },
  { id: 'leech', tag: 'HP PER KILL', gain: (c, n) => `+${Number((c.upLeech * n).toFixed(2))}`, name: 'Vampire Survivor', kind: 'survival', maxKey: 'upLeechMax', headline: (c, n = 1) => `+${Number((c.upLeech * 5 * n).toFixed(1))} HP every 5 kills` },
  { id: 'dash', tag: 'DASH', gain: (_, n) => `+${n}`, name: 'Extra Dash', kind: 'survival', maxKey: 'upDashMax', headline: (_, n = 1) => `+${n} dash${n > 1 ? 'es' : ''}` },
  { id: 'pickup', tag: 'MAGNET', gain: (c, n) => `+${pct(c.upPickup * n)}`, name: 'Chick Magnet', kind: 'survival', maxKey: 'upPickupMax', headline: (c, n = 1) => `+${pct(c.upPickup * n)} pickup range` },
];

export type UpgradeStacks = Record<UpgradeId, number>;

export function emptyStacks(): UpgradeStacks {
  return Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as UpgradeStacks;
}

/**
 * `count` different upgrades that still have picks left. Always one offence and one survival
 * option while both exist, so bad luck can't force a lopsided build.
 */
export function rollDraft(cfg: GameplayConfig, stacks: UpgradeStacks, rng: () => number = Math.random, count = 3): UpgradeDef[] {
  const pool = UPGRADES.filter((u) => stacks[u.id] < cfg[u.maxKey]);
  const take = (from: UpgradeDef[]): UpgradeDef | undefined => {
    const u = from[Math.floor(rng() * from.length)];
    if (u) pool.splice(pool.indexOf(u), 1);
    return u;
  };
  const picks = [
    take(pool.filter((u) => u.kind === 'offense')),
    take(pool.filter((u) => u.kind === 'survival')),
  ];
  while (picks.filter(Boolean).length < count && pool.length > 0) picks.push(take(pool));
  return picks.filter((u): u is UpgradeDef => u !== undefined);
}
