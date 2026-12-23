import { GameplayConfig } from './gameConfig';

export type PowerId = 'lastRites' | 'emptyHand' | 'batteringRam' | 'hammerfall' | 'harvest' | 'returnToSender';

export interface PowerDef {
  id: PowerId;
  name: string;
  /** What the player does to use it. */
  move: string;
  effect: string;
}

/** Each gives the player a new move. What they do is in `src/player/powers.ts`. */
export const POWERS: readonly PowerDef[] = [
  { id: 'lastRites', name: 'Last Rites', move: 'Empty the magazine', effect: 'The last rounds in your magazine tear through everything in line' },
  { id: 'emptyHand', name: 'Empty Hand', move: 'Reload an empty gun', effect: 'Reloading an empty gun throws back the Hosts around you' },
  { id: 'batteringRam', name: 'Battering Ram', move: 'Dash into the crowd', effect: 'Your dash bowls over everyone in its way' },
  { id: 'hammerfall', name: 'Hammerfall', move: 'Press C in the air', effect: 'Slamming down crushes what is beneath you. The higher you fall from, the bigger the crater' },
  { id: 'harvest', name: 'Harvest', move: 'Run through shards', effect: 'Every shard loads a round, even past a full magazine' },
  { id: 'returnToSender', name: 'Return to Sender', move: 'Press F as a wheel rams you', effect: 'Knock a ramming wheel back where you look. It kills everything in its path' },
];

export type OwnedPowers = Record<PowerId, boolean>;

export function noPowers(): OwnedPowers {
  return Object.fromEntries(POWERS.map((p) => [p.id, false])) as OwnedPowers;
}

/** Levels that offer a power in place of a stat upgrade. */
export function isPowerLevel(cfg: GameplayConfig, level: number): boolean {
  return level === cfg.powerLevel1 || level === cfg.powerLevel2 || level === cfg.powerLevel3;
}

/** Three different powers the player does not have yet, or fewer if that is all there is. */
export function rollPowers(owned: OwnedPowers, rng: () => number = Math.random): PowerDef[] {
  const pool = POWERS.filter((p) => !owned[p.id]);
  const picks: PowerDef[] = [];
  while (picks.length < 3 && pool.length > 0) picks.push(...pool.splice(Math.floor(rng() * pool.length), 1));
  return picks;
}
