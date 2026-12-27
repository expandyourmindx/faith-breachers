import type { WeaponDef } from './weapons';
import { GameplayConfig } from './gameConfig';

export type PowerId = 'lastRites' | 'emptyHand' | 'batteringRam' | 'hammerfall' | 'harvest' | 'youDieFirst' | 'haveFaith' | 'followMe';

export interface PowerDef {
  id: PowerId;
  name: string;
  /** How to use it in four words at most, and the key for it if there is one. All a player can take in during a fight. */
  cue: string;
  /** The same for what evolving it adds. */
  evolvedCue: string;
  key?: string;
  /** What the player does to use it. */
  move: string;
  effect: (cfg: GameplayConfig) => string;
  /** What a crate can add to it. */
  evolved: (cfg: GameplayConfig, gun: WeaponDef) => string;
  /** Powers it gets in the way of, and that get in its way. */
  clashes?: readonly PowerId[];
}

/** Each gives the player a new move. What they do is in `src/player/powers.ts`. */
export const POWERS: readonly PowerDef[] = [
  { id: 'lastRites', cue: 'LAST ROUNDS PIERCE', evolvedCue: 'KILLS REFILL THE GUN', name: 'Fall in Line', move: 'Empty the magazine', effect: () => 'The last rounds in your magazine tear through everything in line', evolved: (c, gun) => `If your last rounds kill ${c[gun.refillKillsKey ?? 'lastRitesRefillPerRound']} each on average, the magazine refills instantly`, clashes: ['harvest'] },
  { id: 'emptyHand', cue: 'RELOAD EMPTY TO BLAST', evolvedCue: 'THEY KNOCK OTHERS DOWN', key: 'R', name: 'Back the Fuck Up!', move: 'Reload an empty gun', effect: () => 'Reloading an empty gun throws back the Hosts around you', evolved: () => 'Thrown Hosts knock over everyone they hit', clashes: ['harvest'] },
  { id: 'batteringRam', cue: 'DASH THROUGH THEM', evolvedCue: 'BIG HITS REFUND DASHES', key: 'Shift', name: 'Make Way for Royalty', move: 'Dash into the crowd', effect: () => 'Your dash bowls over everyone in its way', evolved: (c) => `Bowl over ${c.ramDashRefund} in one dash and you get the dash back` },
  { id: 'hammerfall', cue: 'SLAM FROM THE AIR', evolvedCue: 'SLAMS LAUNCH YOU', key: 'C', name: 'Taste My Boot', move: 'Press C in the air', effect: () => 'Slamming down crushes what is beneath you. The higher you fall from, the bigger the crater', evolved: () => 'Every slam launches you back up, ready to slam again' },
  { id: 'harvest', cue: 'SHARDS LOAD YOUR GUN', evolvedCue: 'EXTRA ROUNDS PIERCE', name: "You're Worth More as Ammo", move: 'Run through shards', effect: () => 'Shards load your gun as you collect them, even past a full magazine', evolved: () => 'Rounds past a full magazine tear through everyone in line', clashes: ['lastRites', 'emptyHand'] },
  { id: 'youDieFirst', cue: 'SHOOT NEW WHEELS FAST', evolvedCue: 'BLASTS CALL WHEELS', name: 'You Die First', move: 'Kill wheels the moment they appear', effect: (c) => `Kill a wheel within ${c.dieFirstWindow} seconds of it appearing and it explodes, killing the Hosts around it. Wheels come from the start of the run`, evolved: () => 'The explosion calls in the next wheel at once' },
  { id: 'haveFaith', cue: 'SHOVE TO CONVERT', evolvedCue: 'THEIR KILLERS CONVERT', key: 'F', name: 'Have a Little Faith', move: 'Press F to shove', effect: (c) => `Hosts you shove change sides and draw the horde away from you. Up to ${c.faithMax} at a time, for ${c.faithSec} seconds. Mind your aim: bullets do not take sides`, evolved: () => 'A Host that kills one of yours takes its place' },
  { id: 'followMe', cue: 'SLIDE, SHOOT THE TRAIL', evolvedCue: 'THE FIRE SPREADS', key: 'C', name: 'Follow Me', move: 'Slide, then shoot the trail', effect: (c) => `Your slides leave a trail of fuel. Shoot it within ${c.followDrySec} seconds and all of it burns. You too, if you stand in it`, evolved: () => 'Burning Hosts keep running and set fire to those they touch' },
];

export type OwnedPowers = Record<PowerId, boolean>;

export function noPowers(): OwnedPowers {
  return Object.fromEntries(POWERS.map((p) => [p.id, false])) as OwnedPowers;
}

/** Levels that offer a power in place of a stat upgrade. */
export function isPowerLevel(cfg: GameplayConfig, level: number): boolean {
  return level === cfg.powerLevel1 || level === cfg.powerLevel2 || level === cfg.powerLevel3;
}

/** `count` different powers the player does not have yet, or fewer if that is all there is. */
export function rollPowers(owned: OwnedPowers, count = 3, rng: () => number = Math.random): PowerDef[] {
  const pool = POWERS.filter((p) => !owned[p.id]);
  const picks: PowerDef[] = [];
  while (picks.length < count && pool.length > 0) picks.push(...pool.splice(Math.floor(rng() * pool.length), 1));
  return picks;
}

/** The name of an owned power that `power` works against, or null. */
export function clashWith(power: PowerDef, owned: OwnedPowers): string | null {
  const id = power.clashes?.find((c) => owned[c]);
  return id ? POWERS.find((p) => p.id === id)!.name : null;
}

/** The two powers a POI offers. An empty place is null. */
export type PowerOffer = [PowerId | null, PowerId | null];

/**
 * Brings the offers of all POIs up to date with what the player has: new powers until they own `max`, then the ones they
 * own and have not evolved. An offer that still holds stays, so what a player has seen over a POI does not change for nothing.
 */
export function dealPowers(offers: readonly PowerOffer[], owned: OwnedPowers, evolved: OwnedPowers, max: number, rng: () => number = Math.random): void {
  const mine = POWERS.filter((p) => owned[p.id]);
  const pool = mine.length < max ? POWERS.filter((p) => !owned[p.id] && !clashWith(p, owned)) : mine.filter((p) => !evolved[p.id]);
  for (const offer of offers) for (let i = 0; i < 2; i++) if (!pool.some((p) => p.id === offer[i])) offer[i] = null;
  const shown = (id: PowerId): number => offers.reduce((n, o) => n + (o.includes(id) ? 1 : 0), 0);
  for (const offer of offers) {
    for (let i = 0; i < 2; i++) {
      if (offer[i]) continue;
      // The ones offered least so far, so a run shows as many different ones as it can
      const free = pool.filter((p) => !offer.includes(p.id));
      const least = Math.min(...free.map((p) => shown(p.id)));
      const from = free.filter((p) => shown(p.id) === least);
      offer[i] = from[Math.floor(rng() * from.length)]?.id ?? null;
    }
  }
}
