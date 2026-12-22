import { GameplayConfig, NumericKey } from './gameConfig';

export type UpgradeId =
  | 'damage' | 'fireRate' | 'crit' | 'reload' | 'magazine' | 'pierce'
  | 'maxHp' | 'armor' | 'speed' | 'leech' | 'dash' | 'pickup';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  kind: 'offense' | 'survival';
  maxKey: NumericKey;
  describe: (cfg: GameplayConfig) => string;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'damage', name: 'Heavier Rounds', kind: 'offense', maxKey: 'upDamageMax', describe: (c) => `+${pct(c.upDamage)} damage` },
  { id: 'fireRate', name: 'Quick Action', kind: 'offense', maxKey: 'upFireRateMax', describe: (c) => `+${pct(c.upFireRate)} fire rate` },
  { id: 'crit', name: 'Marked for Judgement', kind: 'offense', maxKey: 'upCritMax', describe: (c) => `+${pct(c.upCrit)} chance to deal ${c.critMultiplier}× damage` },
  { id: 'reload', name: 'Practised Hands', kind: 'offense', maxKey: 'upReloadMax', describe: (c) => `+${pct(c.upReload)} reload speed` },
  { id: 'magazine', name: 'Deep Magazine', kind: 'offense', maxKey: 'upMagazineMax', describe: (c) => `+${pct(c.upMagazine)} magazine size` },
  { id: 'pierce', name: 'Through and Through', kind: 'offense', maxKey: 'upPierceMax', describe: (c) => `Shots pierce 1 more enemy, keeping ${pct(c.pierceFalloff)} damage` },
  { id: 'maxHp', name: 'Tempered Flesh', kind: 'survival', maxKey: 'upMaxHpMax', describe: (c) => `+${c.upMaxHp} max HP, healed at once` },
  { id: 'armor', name: 'Reliquary Plate', kind: 'survival', maxKey: 'upArmorMax', describe: (c) => `Take ${pct(c.upArmor)} less damage from enemies` },
  { id: 'speed', name: 'Pilgrim’s Stride', kind: 'survival', maxKey: 'upSpeedMax', describe: (c) => `+${pct(c.upSpeed)} move speed` },
  { id: 'leech', name: 'Blood Tithe', kind: 'survival', maxKey: 'upLeechMax', describe: (c) => `+${Number((c.upLeech * 5).toFixed(1))} HP healed every 5 kills` },
  { id: 'dash', name: 'Second Wind', kind: 'survival', maxKey: 'upDashMax', describe: () => '+1 dash charge' },
  { id: 'pickup', name: 'Gathering Hand', kind: 'survival', maxKey: 'upPickupMax', describe: (c) => `+${pct(c.upPickup)} shard pickup range` },
];

export type UpgradeStacks = Record<UpgradeId, number>;

export function emptyStacks(): UpgradeStacks {
  return Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as UpgradeStacks;
}

/**
 * Three different upgrades that still have picks left. Always one offence and one survival
 * option while both exist, so bad luck can't force a lopsided build.
 */
export function rollDraft(cfg: GameplayConfig, stacks: UpgradeStacks, rng: () => number = Math.random): UpgradeDef[] {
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
  while (picks.filter(Boolean).length < 3 && pool.length > 0) picks.push(take(pool));
  return picks.filter((u): u is UpgradeDef => u !== undefined);
}
