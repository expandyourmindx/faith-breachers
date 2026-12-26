import { GameplayConfig } from './gameConfig';
import { RELICS, RelicCounts, RelicRarity } from './relics';

/**
 * Burning the whole shelf to break one layer deeper into Heaven. Nothing on it is kept: what stays is one boon per
 * ascension. Deeper layers run on a faster clock and give better relics.
 */
export type BoonId = 'oldSoldier' | 'openEyes' | 'secondHand';

export interface BoonDef {
  id: BoonId;
  name: string;
  effect: string;
  note: string;
}

/** Most of these must be worth taking for someone who never carries a relic. */
export const BOONS: readonly BoonDef[] = [
  { id: 'oldSoldier', name: 'Old Soldier', effect: 'Begin every run by choosing a power', note: 'On top of those at levels' },
  { id: 'openEyes', name: 'Open Eyes', effect: 'Luckier pulls at every stat machine', note: 'And one more card, where there are cards' },
  { id: 'secondHand', name: 'Second Hand', effect: 'Carry two relics into a run', note: 'Dying still loses both' },
];

export type OwnedBoons = Record<BoonId, boolean>;

const VALUE_KEYS = {
  common: 'relicValueCommon', rare: 'relicValueRare', epic: 'relicValueEpic', legendary: 'relicValueLegendary',
} as const satisfies Record<RelicRarity, keyof GameplayConfig>;

/** What every relic on a shelf is worth together. */
export function shelfValue(cfg: GameplayConfig, counts: RelicCounts): number {
  return RELICS.reduce((sum, r) => sum + counts[r.id] * cfg[VALUE_KEYS[r.rarity]], 0);
}

const STORAGE_KEY = 'fb-ascension-v1';

/** How deep one player has gone, and what they brought along. Kept in `localStorage`, like their relics. */
export class Ascension {
  public depth = 0;
  public readonly boons: OwnedBoons = { oldSoldier: false, openEyes: false, secondHand: false };

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { depth?: unknown; boons?: Record<string, unknown> };
      if (typeof raw.depth === 'number') this.depth = Math.max(0, Math.floor(raw.depth));
      for (const b of BOONS) this.boons[b.id] = raw.boons?.[b.id] === true;
    } catch {
      // Ignore invalid localStorage
    }
  }

  /** Shelf value the next layer takes. */
  public cost(cfg: GameplayConfig): number {
    return cfg.ascendCost + cfg.ascendCostStep * this.depth;
  }

  public get relicSlots(): number {
    return this.boons.secondHand ? 2 : 1;
  }

  /** One layer deeper. `boon` is null once every boon is owned. */
  public go(boon: BoonId | null): void {
    this.depth++;
    if (boon) this.boons[boon] = true;
    this.save();
  }

  /** Dev Mode: back to the first layer. */
  public reset(): void {
    this.depth = 0;
    for (const b of BOONS) this.boons[b.id] = false;
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ depth: this.depth, boons: this.boons }));
    } catch {
      // Ignore storage errors
    }
  }
}
