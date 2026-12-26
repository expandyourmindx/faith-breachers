import { GameplayConfig } from './gameConfig';
import { clashWith, OwnedPowers, PowerDef, POWERS, rollPowers } from './powers';
import { UpgradeDef, UPGRADES, UpgradeStacks } from './upgrades';

/** The stat machine: what a pull costs and pays. Its looks are in `src/world/statMachine.ts`. */
export type SlotLever = UpgradeDef['kind'];
export const SLOT_SIZES = ['small', 'medium', 'large', 'jackpot'] as const;
export type SlotSize = (typeof SLOT_SIZES)[number];

/** Exactly one of `upgrade` and `power` is set. */
export interface SlotPrize {
  size: SlotSize;
  upgrade: UpgradeDef | null;
  /** How many of a level-up card's worth it adds. */
  amount: number;
  power: PowerDef | null;
}

/** XP the next pull costs, after `pulls` of them. */
export function slotCost(cfg: GameplayConfig, pulls: number): number {
  return Math.max(1, Math.round(cfg.slotCostBase + cfg.slotCostStep * pulls));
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

  /** Weights of small, medium, large and jackpot. */
  public odds(cfg: GameplayConfig, owned: OwnedPowers): [number, number, number, number] {
    const h = this.heat + this.headStart;
    const powers = POWERS.reduce((n, p) => n + (owned[p.id] ? 1 : 0), 0);
    const jackpot = powers < Math.min(cfg.slotMaxPowers, POWERS.length) ? Math.max(0, h - cfg.slotJackpotAfter) * cfg.slotJackpotHeat : 0;
    if (jackpot > 0 && this.heat >= cfg.slotSureAfter) return [0, 0, 0, 1];
    return [Math.max(cfg.slotSmallMin, cfg.slotSmall - cfg.slotSmallHeat * h), cfg.slotMedium, cfg.slotLarge + cfg.slotLargeHeat * h, jackpot];
  }

  public jackpotChance(cfg: GameplayConfig, owned: OwnedPowers): number {
    const w = this.odds(cfg, owned);
    return w[3] / Math.max(1e-6, w[0] + w[1] + w[2] + w[3]);
  }

  /** Something is left to win on this lever. */
  public open(cfg: GameplayConfig, lever: SlotLever, stacks: UpgradeStacks): boolean {
    return UPGRADES.some((u) => u.kind === lever && stacks[u.id] < cfg[u.maxKey]);
  }

  /** One pull. Null if the lever has nothing left. Never comes up empty otherwise. */
  public pull(cfg: GameplayConfig, lever: SlotLever, stacks: UpgradeStacks, owned: OwnedPowers, rng: () => number = Math.random): SlotPrize | null {
    if (!this.open(cfg, lever, stacks)) return null;
    const odds = this.odds(cfg, owned);
    let roll = rng() * (odds[0] + odds[1] + odds[2] + odds[3]);
    let i = 0;
    while (i < 3 && roll >= odds[i]) roll -= odds[i++];
    this.heat++;
    if (i === 3) {
      this.heat = 0;
      // A power that works against one already owned would be a poor jackpot, and there is no choice here
      const all = rollPowers(owned, POWERS.length, rng);
      const power = all.find((p) => !clashWith(p, owned)) ?? all[0];
      return { size: 'jackpot', upgrade: null, amount: 0, power };
    }
    const share = i === 0 ? cfg.slotPaySmall : i === 1 ? 1 : cfg.slotPayLarge;
    const left = UPGRADES.filter((u) => u.kind === lever && stacks[u.id] < cfg[u.maxKey]);
    // There is no half a dash
    const pool = share < 1 ? left.filter((u) => u.id !== 'dash') : left;
    const from = pool.length > 0 ? pool : left;
    const upgrade = from[Math.floor(rng() * from.length)];
    const wanted = upgrade.id === 'dash' ? Math.max(1, Math.floor(share)) : share;
    return { size: SLOT_SIZES[i], upgrade, amount: Math.min(wanted, cfg[upgrade.maxKey] - stacks[upgrade.id]), power: null };
  }
}
