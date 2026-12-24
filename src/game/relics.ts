import { GameplayConfig } from './gameConfig';

export type RelicRarity = 'common' | 'rare' | 'epic' | 'legendary';

export const RELIC_RARITIES: readonly { id: RelicRarity; name: string; color: string; weightKey: 'relicWeightCommon' | 'relicWeightRare' | 'relicWeightEpic' | 'relicWeightLegendary' }[] = [
  { id: 'common', name: 'Common', color: '#d8d2c6', weightKey: 'relicWeightCommon' },
  { id: 'rare', name: 'Rare', color: '#6fb6ff', weightKey: 'relicWeightRare' },
  { id: 'epic', name: 'Epic', color: '#c18cff', weightKey: 'relicWeightEpic' },
  { id: 'legendary', name: 'Legendary', color: '#ffb347', weightKey: 'relicWeightLegendary' },
];

export type RelicId =
  | 'pocketTestament' | 'quartermasterTag' | 'tallowCandle' | 'gasMaskFilter'
  | 'vigilBell' | 'pilgrimCompass' | 'martyrBandolier' | 'trenchRosary'
  | 'ophanim' | 'crownOfThorns' | 'shepherdCrook' | 'obeliskShard'
  | 'seraphFeather' | 'severedHalo' | 'lastTrumpet' | 'bloodiedGrail';

export interface RelicDef {
  id: RelicId;
  name: string;
  rarity: RelicRarity;
  effect: (cfg: GameplayConfig) => string;
  /** False until it does something. Only built relics drop. */
  built: boolean;
  /** Used with [G]. */
  active?: boolean;
}

/**
 * Every relic, built or not, so the shelf can show a slot for each. A relic's rarity never changes.
 * What they do is in `src/player/relics.ts`.
 */
export const RELICS: readonly RelicDef[] = [
  { id: 'pocketTestament', name: 'Pocket Testament', rarity: 'common', built: false, effect: () => 'Stops the first touch of a Host each minute' },
  { id: 'quartermasterTag', name: "Quartermaster's Tag", rarity: 'common', built: false, effect: () => 'Your starting gun is Rare' },
  { id: 'tallowCandle', name: 'Tallow Candle', rarity: 'common', built: false, effect: () => 'Pick up shards from further away' },
  { id: 'gasMaskFilter', name: 'Gas Mask Filter', rarity: 'common', built: false, effect: () => 'The gas hurts less for its first seconds' },
  { id: 'vigilBell', name: 'Vigil Bell', rarity: 'rare', built: false, effect: () => 'A bell rings from any wheel winding up a ram out of sight' },
  { id: 'pilgrimCompass', name: "Pilgrim's Compass", rarity: 'rare', built: false, effect: () => 'Crates show on the HUD, and your first is one rarity better' },
  { id: 'martyrBandolier', name: "Martyr's Bandolier", rarity: 'rare', built: false, effect: () => 'Kills while reloading speed the reload' },
  { id: 'trenchRosary', name: 'Trench Rosary', rarity: 'rare', built: false, effect: () => 'Once per run, a killing blow leaves you at 1 HP' },
  {
    id: 'ophanim', name: 'Wheel of the Ophanim', rarity: 'epic', built: true,
    effect: (c) => `Walk over a dead wheel's rings and they spin around you, cutting down the horde. Each wheel adds ${c.ophanimTime} seconds`,
  },
  { id: 'crownOfThorns', name: 'Crown of Thorns', rarity: 'epic', built: false, effect: () => 'Hosts that touch you take the hurt back' },
  { id: 'shepherdCrook', name: "Shepherd's Crook", rarity: 'epic', built: false, effect: () => 'Your shove pulls the crowd in instead of pushing it away' },
  { id: 'obeliskShard', name: 'Obelisk Shard', rarity: 'epic', built: false, effect: () => 'Every 75 kills, lightning strikes the thickest crowd' },
  {
    id: 'seraphFeather', name: "Seraph's Feather", rarity: 'legendary', built: true,
    effect: (c) => `${c.seraphAirJumps} more jump${c.seraphAirJumps === 1 ? '' : 's'} in the air, and hold Space to glide. Hammerfall hits as if from ${c.seraphSlamMult} times as high`,
  },
  {
    id: 'severedHalo', name: 'The Severed Halo', rarity: 'legendary', built: true, active: true,
    effect: () => 'Press G to throw your halo. It cuts through every Host in its path and comes back to you',
  },
  {
    id: 'lastTrumpet', name: 'Last Trumpet', rarity: 'legendary', built: true, active: true,
    effect: (c) => `Press G to sound it: everything within ${c.trumpetRadius} m falls. Each wheel you kill fills it ${Math.round(c.trumpetPerWheel * 100)}%`,
  },
  {
    id: 'bloodiedGrail', name: 'Bloodied Grail', rarity: 'legendary', built: true,
    effect: () => 'Healing past full HP becomes a shield that fades, and kill heals work in the gas. Levelling up no longer heals you',
  },
];

export type RelicSet = Record<RelicId, boolean>;
export type RelicCounts = Record<RelicId, number>;

export function noRelics(): RelicSet {
  return Object.fromEntries(RELICS.map((r) => [r.id, false])) as RelicSet;
}

export function relicDef(id: RelicId): RelicDef {
  return RELICS.find((r) => r.id === id)!;
}

export function rarityOf(def: RelicDef): (typeof RELIC_RARITIES)[number] {
  return RELIC_RARITIES.find((r) => r.id === def.rarity)!;
}

/** The relic an altar drops: rarity first, by its weight, then any built relic of that rarity. */
export function rollRelic(cfg: GameplayConfig, rng: () => number = Math.random): RelicDef | null {
  const tiers = RELIC_RARITIES.filter((t) => RELICS.some((r) => r.built && r.rarity === t.id));
  const total = tiers.reduce((sum, t) => sum + cfg[t.weightKey], 0);
  if (total <= 0) return null;
  let roll = rng() * total;
  const tier = tiers.find((t) => (roll -= cfg[t.weightKey]) < 0) ?? tiers[tiers.length - 1];
  const pool = RELICS.filter((r) => r.built && r.rarity === tier.id);
  return pool[Math.floor(rng() * pool.length)];
}

const STORAGE_KEY = 'fb-relics-v2';

/**
 * One player's relics: how many of each sit on their shelf, and the one they will carry into the next run.
 * Kept in `localStorage`, so in co-op every player brings their own.
 */
export class RelicStash {
  /** Edited directly by the dev panel, which then calls `save`. */
  public readonly counts: RelicCounts = Object.fromEntries(RELICS.map((r) => [r.id, 0])) as RelicCounts;
  /** Taken off the shelf for this run. Only spent at the crossing; put back, it costs nothing. */
  public chosen: RelicId | null = null;
  /** The last relic an extraction brought home, until it is taken: its niche stands out. */
  public fresh: RelicId | null = null;

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { counts?: Record<string, unknown>; chosen?: unknown; fresh?: unknown };
      for (const [id, n] of Object.entries(raw.counts ?? {})) {
        if (id in this.counts && typeof n === 'number') this.counts[id as RelicId] = Math.max(0, Math.floor(n));
      }
      if (typeof raw.chosen === 'string' && raw.chosen in this.counts) this.chosen = raw.chosen as RelicId;
      if (typeof raw.fresh === 'string' && raw.fresh in this.counts) this.fresh = raw.fresh as RelicId;
    } catch {
      // Ignore invalid localStorage
    }
    if (this.chosen && this.counts[this.chosen] <= 0) this.chosen = null;
  }

  /** Picks the relic to carry, or none. Taking the fresh one makes it ordinary. */
  public choose(id: RelicId | null): void {
    this.chosen = id && this.counts[id] > 0 ? id : null;
    if (this.chosen && this.chosen === this.fresh) this.fresh = null;
    this.save();
  }

  /**
   * The player crossed the breach: the chosen relic leaves the shelf, and is lost unless it comes home.
   * The next run starts with nothing chosen, so every relic carried is one the player took. Returns it.
   */
  public takeChosen(): RelicId | null {
    const id = this.chosen;
    this.chosen = null;
    if (!id || this.counts[id] <= 0) {
      this.save();
      return null;
    }
    this.counts[id]--;
    this.save();
    return id;
  }

  /** `fresh` marks it as just found, so its niche stands out until it is taken. */
  public add(id: RelicId, count = 1, fresh = false): void {
    this.counts[id] += count;
    if (fresh) this.fresh = id;
    this.save();
  }

  public save(): void {
    if (this.chosen && this.counts[this.chosen] <= 0) this.chosen = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ counts: this.counts, chosen: this.chosen, fresh: this.fresh }));
    } catch {
      // Ignore storage errors
    }
  }
}
