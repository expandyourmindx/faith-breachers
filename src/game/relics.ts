import { GameplayConfig } from './gameConfig';

export type RelicRarity = 'common' | 'rare' | 'epic' | 'legendary';

export const RELIC_RARITIES: readonly { id: RelicRarity; name: string; color: string; suffix: 'Common' | 'Rare' | 'Epic' | 'Legendary' }[] = [
  { id: 'common', name: 'Common', color: '#d8d2c6', suffix: 'Common' },
  { id: 'rare', name: 'Rare', color: '#6fb6ff', suffix: 'Rare' },
  { id: 'epic', name: 'Epic', color: '#c18cff', suffix: 'Epic' },
  { id: 'legendary', name: 'Legendary', color: '#ffb347', suffix: 'Legendary' },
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
  { id: 'pocketTestament', name: 'Pocket Testament', rarity: 'common', built: true, effect: (c) => `Every ${c.testamentCooldown} seconds, the first Host to touch you does nothing, and those around you are thrown back` },
  { id: 'quartermasterTag', name: "Quartermaster's Tag", rarity: 'common', built: true, effect: () => 'Your starting gun is Rare' },
  { id: 'tallowCandle', name: 'Tallow Candle', rarity: 'common', built: true, effect: (c) => `Pick up shards from ${Math.round((c.candlePickup - 1) * 100)}% further away` },
  { id: 'gasMaskFilter', name: 'Gas Mask Filter', rarity: 'common', built: true, effect: (c) => `For your first ${c.filterSec} seconds in the gas, it does ${Math.round((1 - c.filterMult) * 100)}% less damage` },
  { id: 'vigilBell', name: 'Vigil Bell', rarity: 'rare', built: false, effect: () => 'A bell rings from any wheel winding up a ram out of sight' },
  { id: 'pilgrimCompass', name: "Pilgrim's Compass", rarity: 'rare', built: true, effect: () => 'Points to the nearest closed crate, and your first crate is one rarity better' },
  { id: 'martyrBandolier', name: "Martyr's Bandolier", rarity: 'rare', built: false, effect: () => 'Kills while reloading speed the reload' },
  { id: 'trenchRosary', name: 'Trench Rosary', rarity: 'rare', built: true, effect: (c) => `Once per run, a killing blow leaves you at 1 HP, and nothing can hurt you for ${c.rosaryGrace} seconds` },
  {
    id: 'ophanim', name: 'Wheel of the Ophanim', rarity: 'epic', built: true,
    effect: (c) => `Walk over a dead wheel's rings and they spin around you, cutting down the horde. Each wheel adds ${c.ophanimTime} seconds`,
  },
  { id: 'crownOfThorns', name: 'Crown of Thorns', rarity: 'epic', built: false, effect: () => 'Hosts that touch you take the hurt back' },
  { id: 'shepherdCrook', name: "Shepherd's Crook", rarity: 'epic', built: false, effect: () => 'Your shove pulls the crowd in instead of pushing it away' },
  { id: 'obeliskShard', name: 'Obelisk Shard', rarity: 'epic', built: false, effect: () => 'Every 75 kills, lightning strikes the thickest crowd' },
  {
    id: 'seraphFeather', name: "Seraph's Feather", rarity: 'legendary', built: true,
    effect: (c) => `${c.seraphAirJumps} more jump${c.seraphAirJumps === 1 ? '' : 's'} in the air, and hold Space to glide. Taste My Boot hits as if from ${c.seraphSlamMult} times as high`,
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

/** Rarities with nothing built yet never drop. */
const DROPS = RELIC_RARITIES.map((t) => RELICS.some((r) => r.built && r.rarity === t.id));

function relicWeight(cfg: GameplayConfig, i: number, held: number, depth: number): number {
  if (!DROPS[i]) return 0;
  const t = RELIC_RARITIES[i];
  const k = Math.max(0, Math.min(1, held)) * 2;
  const half = cfg[`relicHalf${t.suffix}`];
  const w = k < 1 ? cfg[`relicRush${t.suffix}`] * (1 - k) + half * k : half * (2 - k) + cfg[`relicFull${t.suffix}`] * (k - 1);
  return t.id === 'common' ? w / (1 + cfg.depthRarity * depth) : w;
}

/**
 * The chance of rarity `i` in `RELIC_RARITIES`, 0-1. `held` is the share of the dare at the exit, 0-1. Each layer of
 * `depth` makes Commons rarer.
 */
export function relicChance(cfg: GameplayConfig, i: number, held: number, depth: number): number {
  let total = 0;
  for (let k = 0; k < RELIC_RARITIES.length; k++) total += relicWeight(cfg, k, held, depth);
  return total > 0 ? relicWeight(cfg, i, held, depth) / total : 0;
}

/** The altar's relic: rarity first, by its chance, then any built relic of that rarity. */
export function rollRelic(cfg: GameplayConfig, held = 0, depth = 0, rng: () => number = Math.random): RelicDef | null {
  let roll = rng();
  let tier = -1;
  for (let i = 0; i < RELIC_RARITIES.length && roll >= 0; i++) {
    const chance = relicChance(cfg, i, held, depth);
    if (chance <= 0) continue;
    tier = i;
    roll -= chance;
  }
  if (tier < 0) return null;
  const pool = RELICS.filter((r) => r.built && r.rarity === RELIC_RARITIES[tier].id);
  return pool[Math.floor(rng() * pool.length)];
}

const STORAGE_KEY = 'fb-relics-v2';

/**
 * One player's relics: how many of each sit on their shelf, and what they will carry into the next run.
 * Kept in `localStorage`, so in co-op every player brings their own.
 */
export class RelicStash {
  /** Edited directly by the dev panel, which then calls `save`. */
  public readonly counts: RelicCounts = Object.fromEntries(RELICS.map((r) => [r.id, 0])) as RelicCounts;
  /** Taken off the shelf for this run, oldest first. Only spent at the crossing; put back, they cost nothing. */
  public chosen: RelicId[] = [];
  /** The last relic an extraction brought home, until it is taken: its niche stands out. */
  public fresh: RelicId | null = null;

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { counts?: Record<string, unknown>; chosen?: unknown; fresh?: unknown };
      for (const [id, n] of Object.entries(raw.counts ?? {})) {
        if (id in this.counts && typeof n === 'number') this.counts[id as RelicId] = Math.max(0, Math.floor(n));
      }
      // Saves from before the second slot hold a single id
      const chosen: unknown[] = Array.isArray(raw.chosen) ? raw.chosen : [raw.chosen];
      this.chosen = chosen.filter((id): id is RelicId => typeof id === 'string' && id in this.counts);
      if (typeof raw.fresh === 'string' && raw.fresh in this.counts) this.fresh = raw.fresh as RelicId;
    } catch {
      // Ignore invalid localStorage
    }
    this.dropMissing();
  }

  private dropMissing(): void {
    this.chosen = this.chosen.filter((id) => this.counts[id] > 0);
  }

  /**
   * Takes a relic to carry, or puts it back if it is already in hand. With `slots` full, the one taken first goes back.
   * Taking the fresh one makes it ordinary. True if it was taken.
   */
  public toggle(id: RelicId, slots: number): boolean {
    const taking = !this.chosen.includes(id) && this.counts[id] > 0;
    this.chosen = this.chosen.filter((c) => c !== id);
    if (taking) {
      while (this.chosen.length >= slots) this.chosen.shift();
      this.chosen.push(id);
      if (this.fresh === id) this.fresh = null;
    }
    this.save();
    return taking;
  }

  /** Everything on the shelf is gone. */
  public burn(): void {
    for (const r of RELICS) this.counts[r.id] = 0;
    this.fresh = null;
    this.save();
  }

  /**
   * The player crossed the breach: the chosen relics leave the shelf, and are lost unless they come home.
   * The next run starts with nothing chosen, so every relic carried is one the player took. Returns them.
   */
  public takeChosen(): RelicId[] {
    this.dropMissing();
    const taken = this.chosen;
    this.chosen = [];
    for (const id of taken) this.counts[id]--;
    this.save();
    return taken;
  }

  /** `fresh` marks it as just found, so its niche stands out until it is taken. */
  public add(id: RelicId, count = 1, fresh = false): void {
    this.counts[id] += count;
    if (fresh) this.fresh = id;
    this.save();
  }

  public save(): void {
    this.dropMissing();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ counts: this.counts, chosen: this.chosen, fresh: this.fresh }));
    } catch {
      // Ignore storage errors
    }
  }
}
