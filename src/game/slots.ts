import { GameplayConfig } from './gameConfig';
import { UpgradeDef, UpgradeId, UPGRADES, UpgradeStacks } from './upgrades';
import { WildDef, WildId, WildRanks, WILDS } from './wilds';

/** The stat machine: what a pull costs and pays. Its looks are in `src/world/statMachine.ts`. */
export type SlotLever = UpgradeDef['kind'];
/** The jackpot is a wild roll. */
export const SLOT_SIZES = ['small', 'medium', 'large', 'jackpot'] as const;
export type SlotSize = (typeof SLOT_SIZES)[number];

export type MachineId = 'any' | 'heavy' | 'fast' | 'blood';

/** What one kind of machine can pay. */
export interface MachineDef {
  id: MachineId;
  upgrades: readonly UpgradeId[];
  wilds: readonly WildId[];
}

/** The first stands in the Roadside Graves and pays anything. The others stand at POIs, so going there is a choice. */
export const MACHINES: readonly MachineDef[] = [
  { id: 'any', upgrades: UPGRADES.map((u) => u.id), wilds: WILDS.map((w) => w.id) },
  { id: 'heavy', upgrades: ['damage', 'reload', 'armor', 'maxHp'], wilds: ['corpsePop', 'retaliation'] },
  { id: 'fast', upgrades: ['fireRate', 'magazine', 'speed', 'dash'], wilds: ['ricochet', 'momentum', 'slideReload'] },
  { id: 'blood', upgrades: ['damage', 'fireRate', 'leech', 'pickup'], wilds: ['splitShot', 'adrenaline'] },
];
export const POI_MACHINES: readonly MachineDef[] = MACHINES.slice(1);

/** Exactly one of `upgrade` and `wild` is set. */
export interface SlotPrize {
  size: SlotSize;
  upgrade: UpgradeDef | null;
  /** How many of a level-up card's worth it adds. */
  amount: number;
  wild: WildDef | null;
}

/** XP the next pull costs, after `pulls` of them. */
export function slotCost(cfg: GameplayConfig, pulls: number): number {
  return Math.max(1, Math.round(cfg.slotCostBase + cfg.slotCostStep * pulls));
}

/** Stats this lever can still pay. */
function statsLeft(cfg: GameplayConfig, machine: MachineDef, lever: SlotLever, stacks: UpgradeStacks): UpgradeDef[] {
  return UPGRADES.filter((u) => u.kind === lever && machine.upgrades.includes(u.id) && stacks[u.id] < cfg[u.maxKey]);
}

/** Wild rolls this lever can still pay: higher ranks, and new ones until the player has `slotMaxWilds` different ones. */
function wildsLeft(cfg: GameplayConfig, machine: MachineDef, lever: SlotLever, wilds: WildRanks): WildDef[] {
  const full = WILDS.reduce((n, w) => n + (wilds[w.id] > 0 ? 1 : 0), 0) >= cfg.slotMaxWilds;
  return WILDS.filter((w) => w.kind === lever && machine.wilds.includes(w.id) && wilds[w.id] < cfg.wildMaxRank && (!full || wilds[w.id] > 0));
}

/** One player's luck. It follows them, so it does not matter which machine they feed. */
export class SlotLuck {
  /** Pulls since the last jackpot. Every one makes better prizes likelier. */
  public heat = 0;
  /** Open Eyes: as if this many more had been made. */
  public headStart = 0;

  public reset(): void {
    this.heat = 0;
  }

  /** Weights of `SLOT_SIZES`, while there is a jackpot to win. */
  private odds(cfg: GameplayConfig): [number, number, number, number] {
    const h = this.heat + this.headStart;
    if (this.heat >= cfg.slotSureAfter) return [0, 0, 0, 1];
    return [Math.max(cfg.slotSmallMin, cfg.slotSmall - cfg.slotSmallHeat * h), cfg.slotMedium, cfg.slotLarge + cfg.slotLargeHeat * h, Math.max(0, h - cfg.slotJackpotAfter) * cfg.slotJackpotHeat];
  }

  public jackpotChance(cfg: GameplayConfig): number {
    const w = this.odds(cfg);
    return w[3] / Math.max(1e-6, w[0] + w[1] + w[2] + w[3]);
  }

  /**
   * Something is left to win on this lever. A machine at a POI is done once its stats are full, or it would hand out
   * its wild rolls one after the other. Only the one that pays anything goes on with those.
   */
  public open(cfg: GameplayConfig, machine: MachineDef, lever: SlotLever, stacks: UpgradeStacks, wilds: WildRanks): boolean {
    return statsLeft(cfg, machine, lever, stacks).length > 0 || (machine.id === 'any' && wildsLeft(cfg, machine, lever, wilds).length > 0);
  }

  /** One pull. Null if the lever has nothing left. Never comes up empty otherwise. */
  public pull(cfg: GameplayConfig, machine: MachineDef, lever: SlotLever, stacks: UpgradeStacks, wilds: WildRanks, rng: () => number = Math.random): SlotPrize | null {
    if (!this.open(cfg, machine, lever, stacks, wilds)) return null;
    const left = statsLeft(cfg, machine, lever, stacks);
    const wild = wildsLeft(cfg, machine, lever, wilds);
    const odds = this.odds(cfg);
    let roll = rng() * (odds[0] + odds[1] + odds[2] + odds[3]);
    let i = 0;
    while (i < 3 && roll >= odds[i]) roll -= odds[i++];
    if (wild.length > 0 && (i === 3 || left.length === 0)) {
      this.heat = 0;
      return { size: 'jackpot', upgrade: null, amount: 0, wild: wild[Math.floor(rng() * wild.length)] };
    }
    // No wild roll to win here: it pays a large prize, and the heat stays for another machine
    this.heat++;
    i = Math.min(i, 2);
    const share = i === 0 ? cfg.slotPaySmall : i === 1 ? cfg.slotPayMedium : cfg.slotPayLarge;
    // There is no half a dash
    const pool = share < 1 ? left.filter((u) => u.id !== 'dash') : left;
    const from = pool.length > 0 ? pool : left;
    const upgrade = from[Math.floor(rng() * from.length)];
    const wanted = upgrade.id === 'dash' ? Math.max(1, Math.floor(share)) : share;
    return { size: SLOT_SIZES[i], upgrade, amount: Math.min(wanted, cfg[upgrade.maxKey] - stacks[upgrade.id]), wild: null };
  }
}
