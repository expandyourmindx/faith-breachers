import type { GameplayConfig } from './gameConfig';

export type WildId = 'corpsePop' | 'ricochet' | 'splitShot' | 'slideReload' | 'retaliation' | 'momentum' | 'adrenaline';

/** A rare prize of the stat machine that changes what a bullet, a slide or a hit does. Winning it again raises its rank. */
export interface WildDef {
  id: WildId;
  name: string;
  /** The lever that can pay it. */
  kind: 'offense' | 'survival';
  /** What it does, in four words at most. */
  cue: string;
  /** What it is worth at `rank`, for one glance. */
  gain: (cfg: GameplayConfig, rank: number) => string;
}

/** What they do is in `src/player/wilds.ts`. */
export const WILDS: readonly WildDef[] = [
  { id: 'corpsePop', name: 'Corpse Pop', kind: 'offense', cue: 'THE DEAD BURST', gain: (c, r) => `hits ${popTargets(c, r)}` },
  { id: 'ricochet', name: 'Ricochet', kind: 'offense', cue: 'BULLETS BOUNCE', gain: (c, r) => `×${ricochetBounces(c, r)}` },
  { id: 'splitShot', name: 'Split Shot', kind: 'offense', cue: 'EXTRA BULLETS', gain: (c, r) => `+${splitRounds(c, r)}` },
  { id: 'slideReload', name: 'Slide-Reload', kind: 'survival', cue: 'SLIDE TO RELOAD', gain: (c, r) => `${Math.round(slideShare(c, r) * 100)}%` },
  { id: 'retaliation', name: 'Retaliation', kind: 'survival', cue: 'TOUCHED? BLAST THEM', gain: (c, r) => `every ${Number(retaliateWait(c, r).toFixed(1))} s` },
  { id: 'momentum', name: 'Momentum', kind: 'survival', cue: 'KILLS REFILL DASHES', gain: (c, r) => `every ${momentumKills(c, r)} kills` },
  { id: 'adrenaline', name: 'Adrenaline', kind: 'survival', cue: 'SURROUNDED? SPEED UP', gain: (c, r) => `+${Math.round(adrenalineSpeed(c, r) * 100)}%` },
];

/** The rank of each, 0 if the player does not have it. */
export type WildRanks = Record<WildId, number>;

export function noWilds(): WildRanks {
  return Object.fromEntries(WILDS.map((w) => [w.id, 0])) as WildRanks;
}

/** Each is only called with a rank of 1 or more. */
export const popTargets = (c: GameplayConfig, rank: number): number => Math.round(c.popTargets + c.popTargetsRank * (rank - 1));
export const ricochetBounces = (c: GameplayConfig, rank: number): number => Math.round(c.ricochetBounces + c.ricochetBouncesRank * (rank - 1));
export const splitRounds = (c: GameplayConfig, rank: number): number => Math.round(c.splitRounds + c.splitRoundsRank * (rank - 1));
export const momentumKills = (c: GameplayConfig, rank: number): number => Math.max(1, Math.round(c.momentumKills - c.momentumKillsRank * (rank - 1)));
export const adrenalineSpeed = (c: GameplayConfig, rank: number): number => c.adrenalineSpeed + c.adrenalineSpeedRank * (rank - 1);
export const adrenalineReload = (c: GameplayConfig, rank: number): number => c.adrenalineReload + c.adrenalineReloadRank * (rank - 1);
export const slideShare = (c: GameplayConfig, rank: number): number => Math.min(1, c.slideReloadShare + c.slideReloadShareRank * (rank - 1));
export const retaliateRadius = (c: GameplayConfig, rank: number): number => c.retaliateRadius + c.retaliateRadiusRank * (rank - 1);
export const retaliateWait = (c: GameplayConfig, rank: number): number => Math.max(0.5, c.retaliateWait - c.retaliateWaitRank * (rank - 1));
