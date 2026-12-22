import * as THREE from 'three';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { WorldParams } from '../world/types';

export interface EchoSurfaceHit {
  dirX: number;
  dirZ: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  distance: number;
  strength: number; // 0..1 (higher = closer / steeper surface)
  label: string;
}

export interface AcousticSpaceSnapshot {
  enclosure: number; // smoothed 0 (wide open) .. 1 (tight enclosed)
  rawEnclosure: number;
  skyOpenness: number; // smoothed 0 (roofed) .. 1 (open sky)
  treeDensity: number; // smoothed 0 (clear) .. 1 (dense forest) — only darkens reverb/echoes
  rawTreeDensity: number;
  echoHits: EchoSurfaceHit[]; // sorted strongest-first, up to 8
  probeCpuMs: number;
}

const MIN_BIG_REFLECTOR_SIZE = 1.35; // Ignores tree trunks (~0.35-0.75m), poles (0.28m), stakes, small props

const DIR_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const RAY_DIRS: Array<{ x: number; z: number; label: string }> = DIR_LABELS.map((label, i) => {
  const a = (i / 8) * Math.PI * 2;
  return { x: Math.sin(a), z: -Math.cos(a), label };
});

/**
 * Lightweight acoustic space probe running ~5 Hz (every 0.2s):
 * - Casts 8 horizontal rays out to `maxDist` using CollisionWorld + terrain height march
 * - Checks open sky directly above via CollisionWorld
 * - Smoothly interpolates `enclosure` and `skyOpenness` so reverb never jumps
 */
export class AcousticSpaceProbe {
  public readonly state: AcousticSpaceSnapshot = {
    enclosure: 0.08,
    rawEnclosure: 0.08,
    skyOpenness: 1.0,
    treeDensity: 0.0,
    rawTreeDensity: 0.0,
    echoHits: [],
    probeCpuMs: 0,
  };

  private accum = 0.2; // Trigger on first update
  private readonly dirTmp = new THREE.Vector3();
  private readonly upTmp = new THREE.Vector3(0, 1, 0);

  public update(
    dt: number,
    origin: THREE.Vector3,
    collisions: CollisionWorld,
    sampler: WorldSampler,
    params: WorldParams,
    maxDist: number,
    enclosureSensitivity: number
  ): void {
    this.accum += dt;
    if (this.accum >= 0.2) {
      this.accum = 0;
      const t0 = performance.now();
      this.measure(origin, collisions, sampler, params, maxDist, enclosureSensitivity);
      const ms = performance.now() - t0;
      this.state.probeCpuMs = this.state.probeCpuMs === 0 ? ms : this.state.probeCpuMs * 0.75 + ms * 0.25;
    }

    // Smoothly damp enclosure & tree density every frame so audio never jumps
    const alpha = 1 - Math.exp(-5.0 * dt);
    this.state.enclosure += (this.state.rawEnclosure - this.state.enclosure) * alpha;
    this.state.treeDensity += (this.state.rawTreeDensity - this.state.treeDensity) * alpha;
  }

  private measure(
    origin: THREE.Vector3,
    collisions: CollisionWorld,
    sampler: WorldSampler,
    params: WorldParams,
    maxDist: number,
    sensitivity: number
  ): void {
    const safeMax = Math.max(20, maxDist);
    const hits: EchoSurfaceHit[] = [];
    let closenessSum = 0;
    let closeHits = 0;

    // 1. Open sky check above player (big surfaces only — ignore tree canopies/trunks)
    const skyHit = collisions.raycast(origin, this.upTmp, 35, MIN_BIG_REFLECTOR_SIZE);
    const rawSky = skyHit ? Math.max(0, Math.min(1, skyHit.distance / 30)) : 1.0;
    this.state.skyOpenness += (rawSky - this.state.skyOpenness) * 0.45;

    // 1b. Measure nearby tree density separately (ONLY darkens sound & shortens echoes)
    const nearbyTrees = collisions.countSmallCirclesInRadius(origin.x, origin.z, 28, 1.15);
    this.state.rawTreeDensity = Math.max(0, Math.min(1, nearbyTrees / 14));

    // 2. 8 horizontal directions using ONLY BIG surfaces (terrain, cliffs, spires, ruins, walls)
    const stepSizes = [18, 42, 78, 125, 185, 255, 330, safeMax];
    for (let i = 0; i < RAY_DIRS.length; i++) {
      const d = RAY_DIRS[i];
      this.dirTmp.set(d.x, 0, d.z);

      let bestDist = safeMax + 1;
      let hitY = origin.y;
      let found = false;

      const cHit = collisions.raycast(origin, this.dirTmp, safeMax, MIN_BIG_REFLECTOR_SIZE);
      if (cHit && cHit.distance >= 3) {
        bestDist = cHit.distance;
        hitY = cHit.point.y;
        found = true;
      }

      // Coarse terrain ridge march to catch canyon walls / cliffs / distant slopes
      const maxMarch = Math.min(safeMax, bestDist);
      for (let s = 0; s < stepSizes.length; s++) {
        const dist = stepSizes[s];
        if (dist > maxMarch) break;
        const tx = origin.x + d.x * dist;
        const tz = origin.z + d.z * dist;
        const th = sampler.sample(tx, tz, params).height;
        if (th > origin.y + 3.2) {
          if (dist < bestDist) {
            bestDist = dist;
            hitY = th;
            found = true;
          }
          break;
        }
      }

      if (found) {
        const normClose = Math.max(0, 1 - bestDist / safeMax);
        const nearBoost = bestDist < 38 ? 1.0 : 0.72;
        const strength = Math.min(1, normClose * nearBoost);
        closenessSum += Math.max(0, 1 - bestDist / 85);
        if (bestDist < 48) closeHits++;

        hits.push({
          dirX: d.x,
          dirZ: d.z,
          hitX: origin.x + d.x * bestDist,
          hitY,
          hitZ: origin.z + d.z * bestDist,
          distance: bestDist,
          strength,
          label: d.label,
        });
      }
    }

    // Sort strongest / best slapback reflectors first
    hits.sort((a, b) => b.strength - a.strength);
    this.state.echoHits = hits;

    const wallFactor = closenessSum / 8;
    const skyFactor = 1 - this.state.skyOpenness;
    const raw = (wallFactor * 0.68 + (closeHits / 8) * 0.22 + skyFactor * 0.35) * sensitivity;
    this.state.rawEnclosure = Math.max(0, Math.min(1, raw));
  }
}
