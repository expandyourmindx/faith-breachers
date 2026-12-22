import * as THREE from 'three';
import { WorldParams } from '../world/types';
import { WorldSampler } from '../world/biomes';

/** Anything a bullet can hit. Every enemy system offers this, so one shot can pierce through a mix of them. */
export interface ShotTargets {
  /** Distance to the nearest body on the ray not yet struck by this `shot`, or Infinity. Remembers it for `strike`. */
  trace(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, shot: number): number;
  /** Damages the body found by the last `trace`. True if it died. */
  strike(damage: number, shot: number, sampler: WorldSampler, params: WorldParams): boolean;
}

let shotId = 0;

/** Sends one bullet through everything in its way, nearest first, up to `pierce` extra bodies. Returns the kills. */
export function shootThrough(
  targets: readonly ShotTargets[],
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  damage: number,
  pierce: number,
  falloff: number,
  sampler: WorldSampler,
  params: WorldParams
): number {
  const shot = ++shotId;
  let kills = 0;
  for (let i = 0; i <= pierce; i++) {
    let best: ShotTargets | null = null;
    let bestT = maxDist;
    for (const target of targets) {
      const t = target.trace(origin, dir, bestT, shot);
      if (t < bestT) {
        bestT = t;
        best = target;
      }
    }
    if (!best) break;
    if (best.strike(damage, shot, sampler, params)) kills++;
    damage *= falloff;
  }
  return kills;
}
