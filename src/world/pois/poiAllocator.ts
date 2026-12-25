import { hash2D } from '../noise';
import type { Landform, PoiId } from '../places';
import { ObeliskPathLayout, Vec2 } from '../obeliskPath';
import { GAS_START_RADIUS, WorldParams } from '../types';

export interface PoiSlot {
  center: Vec2;
  roadLink: Vec2;
  groundY: number;
}

/**
 * Central angular-sector POI slot allocator built to scale cleanly to 5+ Hero POIs.
 *
 * Divides the outer frontier ring (r = 220m..355m) into 5 evenly spaced wedges
 * (rotated per seed) and enforces wide separation from the Obelisk, Player Spawn,
 * sightline cone, main meandering road, and every previously claimed POI.
 */
export class PoiAllocator {
  private claimed: Array<{ x: number; z: number; radius: number }> = [];
  private layout: ObeliskPathLayout;
  private baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number };
  private params: WorldParams;
  private seed: number;
  private land: Landform | null;

  constructor(
    layout: ObeliskPathLayout,
    baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number },
    params: WorldParams,
    seed: number,
    land: Landform | null = null
  ) {
    this.layout = layout;
    this.baseSample = baseSample;
    this.params = params;
    this.seed = seed;
    this.land = land;
  }

  public claimSlot(
    poi: PoiId,
    poiRadius: number,
    minDistFromObelisk = 210,
    minDistFromSpawn = 180,
    minDistFromPath = 120,
    minDistBetweenPois = 220
  ): PoiSlot {
    const sectorCount = 7;
    const baseAngle = ((this.seed % 360) * Math.PI) / 180;
    const maxR = GAS_START_RADIUS - poiRadius - 24;
    // Good ground is scarce where the land has a shape of its own, so look in more spots and nearer the road
    const perSector = this.land ? 60 : 4;
    const minR = this.land ? 120 : 225;

    let bestCenter: Vec2 | null = null;
    let bestLink: Vec2 = { x: 0, z: 0 };
    let bestScore = -Infinity;

    // Pass 1: strict angular-sector frontier search
    // Pass 2: relaxed fallback (only if extreme terrain rejects all strict slots)
    for (let pass = 0; pass < 2 && !bestCenter; pass++) {
      const reqObs = pass === 0 ? minDistFromObelisk : minDistFromObelisk * 0.7;
      const reqSpawn = pass === 0 ? minDistFromSpawn : minDistFromSpawn * 0.7;
      const reqPath = pass === 0 ? minDistFromPath * (this.land ? 0.8 : 1) : 75;
      const reqPoi = pass === 0 ? minDistBetweenPois : 155;

      // Sample 5 angular wedges × 4 jittered candidates each = 20 well-distributed outer slots
      for (let sIdx = 0; sIdx < sectorCount; sIdx++) {
        for (let sub = 0; sub < perSector; sub++) {
          const jitterA = (hash2D(sIdx * 13 + sub, this.claimed.length * 7, this.seed + 1001) - 0.5) * 0.65;
          const ang = baseAngle + (sIdx / sectorCount) * Math.PI * 2 + jitterA;
          const r = minR + hash2D(sIdx * 19 - sub, this.claimed.length * 11, this.seed + 1002) * Math.max(40, maxR - minR);
          const x = Math.cos(ang) * r;
          const z = Math.sin(ang) * r;

          if (Math.hypot(x, z) > maxR) continue;
          if (Math.hypot(x - this.layout.obeliskPos.x, z - this.layout.obeliskPos.z) < reqObs) continue;
          if (Math.hypot(x - this.layout.spawnPos.x, z - this.layout.spawnPos.z) < reqSpawn) continue;
          if (this.layout.isInSpawnSightline(x, z)) continue;

          // Respect every previously claimed POI
          let overlapsPoi = false;
          let minOtherDist = 450;
          for (const prev of this.claimed) {
            const d = Math.hypot(x - prev.x, z - prev.z);
            if (d < Math.max(reqPoi, poiRadius + prev.radius + 95)) {
              overlapsPoi = true;
              break;
            }
            if (d < minOtherDist) minOtherDist = d;
          }
          if (overlapsPoi) continue;

          const pInfo = this.layout.getPathInfo(x, z);
          if (pInfo.dist < reqPath || pInfo.dist > 310) continue;

          const sample = this.baseSample(x, z, this.params);
          if (pass === 0 && sample.riverFactor > 0.15) continue;

          const site = this.land ? this.land.siteScore(poi, x, z, poiRadius) : 0;
          if (site === null) continue;

          // Score favors true off-road frontier exploration (~175m off the road) + wide POI separation
          const pathScore = 100 - Math.abs(pInfo.dist - 175) * 0.45;
          const sepScore = minOtherDist * 0.35;
          const score = pathScore + sepScore + (this.land ? site : sample.height * 0.25);

          if (score > bestScore) {
            bestScore = score;
            bestCenter = { x, z };
            const ps = this.layout.samplePathAt(pInfo.t);
            bestLink = { x: ps.x, z: ps.z };
          }
        }
      }
    }

    // Final guaranteed safe fallback if somehow everything failed
    if (!bestCenter) {
      const idx = this.claimed.length;
      const fallbackAng = baseAngle + (idx / sectorCount) * Math.PI * 2;
      bestCenter = {
        x: Math.cos(fallbackAng) * 290,
        z: Math.sin(fallbackAng) * 290,
      };
      const pInfo = this.layout.getPathInfo(bestCenter.x, bestCenter.z);
      const ps = this.layout.samplePathAt(pInfo.t);
      bestLink = { x: ps.x, z: ps.z };
    }

    this.claimed.push({ x: bestCenter.x, z: bestCenter.z, radius: poiRadius });
    const sCenter = this.baseSample(bestCenter.x, bestCenter.z, this.params);
    const groundY = Math.max(sCenter.height, this.params.waterLevel + 1.2);

    return { center: bestCenter, roadLink: bestLink, groundY };
  }
}
