import * as THREE from 'three';
import { WorldParams } from '../world/types';
import { WorldSampler } from '../world/biomes';

/** Anything a bullet can hit. Every enemy system offers this, so one shot can go through a mix of them. */
export interface ShotTargets {
  /**
   * Distance to the nearest body on the ray not yet struck by this `shot`, or Infinity. Remembers it for `strike`.
   * `width` is added around the bullet, in meters.
   */
  trace(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, shot: number, width: number): number;
  /** The body found by the last `trace`. */
  readonly traced: Readonly<{ x: number; y: number; z: number }> | null;
  /** Damages the body found by the last `trace`. Returns the damage left over if it died, or -1 if it did not. */
  strike(damage: number, shot: number, sampler: WorldSampler, params: WorldParams): number;
}

let shotId = 0;

/** A mark for bodies hit by the same thing, so none is hit twice. */
export function newShot(): number {
  return ++shotId;
}

/**
 * Sends one bullet through everything in its way, nearest first. What a kill does not use carries on into
 * the next body. With `tearsThrough`, everyone in line takes the full damage. Returns the kills.
 * `onStruck` gets the place of each body hit.
 */
export function shootThrough(
  targets: readonly ShotTargets[],
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  damage: number,
  tearsThrough: boolean,
  width: number,
  sampler: WorldSampler,
  params: WorldParams,
  onStruck?: (x: number, y: number, z: number) => void
): number {
  const shot = newShot();
  let kills = 0;
  while (damage > 0) {
    let best: ShotTargets | null = null;
    let bestT = maxDist;
    for (const target of targets) {
      const t = target.trace(origin, dir, bestT, shot, width);
      if (t < bestT) {
        bestT = t;
        best = target;
      }
    }
    if (!best) break;
    if (onStruck && best.traced) onStruck(best.traced.x, best.traced.y, best.traced.z);
    const left = best.strike(damage, shot, sampler, params);
    if (left >= 0) kills++;
    if (!tearsThrough) damage = left;
  }
  return kills;
}
