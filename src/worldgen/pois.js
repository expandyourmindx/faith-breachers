import { readNum, readRange } from './configUtil.js';
import { distToSegment2D } from './battle.js';
import {
  PI,
  TWO_PI,
  approxCos,
  approxSin,
  approxTanDeg,
  clamp01,
  hypot2,
  smoothstep,
} from './math.js';
import { findAStarPath, hasLineOfSight } from './pathfinding.js';

export const POI_TYPES = Object.freeze([
  {
    type: 'relic_relay_emplacement',
    label: 'Relic Relay Emplacement',
    lightColor: '#7ef9ff',
    lightKind: 'arcing_tip',
    tallHeight: 25,
  },
  {
    type: 'shattered_trench_redoubt',
    label: 'Shattered Trench Redoubt',
    lightColor: '#ffd480',
    lightKind: 'searchlight',
    tallHeight: 22,
  },
  {
    type: 'blasted_timber_grove',
    label: 'Blasted Timber Grove',
    lightColor: '#ff944d',
    lightKind: 'flickering_lamp',
    tallHeight: 20,
  },
  {
    type: 'fallen_siege_construct',
    label: 'Fallen Siege Construct',
    lightColor: '#66d9ff',
    lightKind: 'sparking_joint',
    tallHeight: 24,
  },
]);

const UNLOCK_WEAPONS = [
  'galvanic_trench_sweeper',
  'tesla_coil_carbine',
  'voltaic_arc_lance',
  'galvanic_trench_sweeper',
];

function shuffle(arr, stream) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = stream.int(0, i);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function sampleSlope(geo, x, z) {
  const { worldSize, gridResolution: res, slopes } = geo;
  const half = worldSize * 0.5;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
  const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
  return slopes ? slopes[iz * (res + 1) + ix] : 0;
}

function nearestWaterDist(geo, x, z, maxR = 70) {
  const step = geo.worldSize / geo.gridResolution;
  let best = maxR;
  for (let r = step; r <= maxR; r += step * 2) {
    for (let i = 0; i < 8; i++) {
      const a = (i * TWO_PI) / 8;
      if (geo.isWater(x + approxCos(a) * r, z + approxSin(a) * r)) {
        return r;
      }
    }
  }
  return best;
}

function checkPoiVisibility(geo, x, y, z, tallHeight, visDist) {
  const targetY = y + tallHeight * 0.72;
  let visibleDirs = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i * TWO_PI) / 8;
    const vx = x + approxCos(a) * visDist;
    const vz = z + approxSin(a) * visDist;
    const vy = geo.heightAt(vx, vz) + 1.6;
    if (hasLineOfSight({ geo, ax: vx, ay: vy, az: vz, bx: x, by: targetY, bz: z })) {
      visibleDirs++;
    }
  }
  return visibleDirs;
}

function flattenClearing(geo, cx, cz, radius) {
  const { heights, slopes, worldSize, gridResolution: res } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;
  const targetY = geo.heightAt(cx, cz);
  const outer = radius + cellSize * 1.5;

  for (let iz = 1; iz < res; iz++) {
    const wz = -half + iz * cellSize;
    if (Math.abs(wz - cz) > outer) continue;
    for (let ix = 1; ix < res; ix++) {
      const wx = -half + ix * cellSize;
      if (Math.abs(wx - cx) > outer) continue;
      const d = hypot2(wx - cx, wz - cz);
      if (d <= outer) {
        const blend = (1 - smoothstep(radius * 0.5, outer, d)) * 0.85;
        const idx = iz * stride + ix;
        heights[idx] = heights[idx] * (1 - blend) + targetY * blend;
      }
    }
  }

  const pad = outer + cellSize * 2;
  for (let iz = 1; iz < res; iz++) {
    const wz = -half + iz * cellSize;
    if (Math.abs(wz - cz) > pad) continue;
    for (let ix = 1; ix < res; ix++) {
      const wx = -half + ix * cellSize;
      if (Math.abs(wx - cx) > pad) continue;
      const idx = iz * stride + ix;
      const dx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
      const dz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
      slopes[idx] = Math.sqrt(dx * dx + dz * dz);
    }
  }
  return targetY;
}

export function generatePoisAndPaths({ config, rng, geo, site, battle }) {
  const poiStream = rng.stream('worldgen.pois');
  const clearingRadius = readNum(config, 'world.pois.clearingRadius', 13);
  const [visMin, visMax] = readRange(
    config,
    'world.poiIdentifiableDistanceMin',
    'world.poiIdentifiableDistanceMax',
    100,
    150
  );
  const visDist = (visMin + visMax) * 0.5;
  const maxRouteSlopeDeg = readNum(config, 'world.site.maxRouteSlopeDeg', 35);
  const maxWalkDeg = readNum(config, 'world.geology.walkability.maxWalkableSlopeDeg', 35);
  const maxRouteTan = approxTanDeg(maxRouteSlopeDeg);
  const maxWalkTan = approxTanDeg(maxWalkDeg);
  const moveSpeed = readNum(config, 'player.moveSpeed', 6);
  const waterSpeedMult = readNum(config, 'player.waterSpeedMultiplier', 0.5);

  const obX = site.obelisk.pos.x;
  const obZ = site.obelisk.pos.z;
  const spX = site.spawn.pos.x;
  const spZ = site.spawn.pos.z;
  const exX = site.portals.exit.pos.x;
  const exZ = site.portals.exit.pos.z;

  const bands = site.gasBands.bands;
  const bandPlan =
    bands.length >= 3 ? [0, 0, 1, 2] : bands.length === 2 ? [0, 0, 1, 1] : [0, 0, 0, 0];
  const weapons = shuffle(UNLOCK_WEAPONS, poiStream);

  const fl = battle.frontLine;
  const pois = [];
  const trails = [];

  for (let i = 0; i < POI_TYPES.length; i++) {
    const def = POI_TYPES[i];
    const bandIdx = bandPlan[i];
    const band = bands[bandIdx];
    const rLo = Math.max(clearingRadius + 28, band.rInner + 8);
    const rHi = Math.max(rLo + 12, band.rOuter - 12);

    const candidates = [];
    for (let attempt = 0; attempt < 42 && candidates.length < 18; attempt++) {
      const ang = poiStream.range(0, TWO_PI);
      const dist = poiStream.range(rLo, rHi);
      const x = obX + approxCos(ang) * dist;
      const z = obZ + approxSin(ang) * dist;

      if (geo.isWater(x, z)) continue;
      if (sampleSlope(geo, x, z) > maxWalkTan * 0.72) continue;
      if (hypot2(x - spX, z - spZ) < clearingRadius + 24) continue;
      if (hypot2(x - exX, z - exZ) < clearingRadius + 20) continue;
      if (pois.some((p) => hypot2(x - p.pos.x, z - p.pos.z) < clearingRadius * 2 + 26)) continue;

      const y = geo.heightAt(x, z);
      let avgNeigh = 0;
      for (let k = 0; k < 6; k++) {
        const ka = (k * TWO_PI) / 6;
        avgNeigh += geo.heightAt(x + approxCos(ka) * 24, z + approxSin(ka) * 24);
      }
      avgNeigh /= 6;
      const localRelief = y - avgNeigh;
      const frontDist = distToSegment2D(x, z, fl.x1, fl.z1, fl.x2, fl.z2);

      const heldSec = battle.sectors?.find((s) => s.outcome === 'held') ?? battle.center;
      const brokeSec = battle.sectors?.find((s) => s.outcome === 'broke') ?? battle.arctech?.deathSites?.[0] ?? battle.center;
      const isBehindLine =
        battle.defendedDir && battle.center
          ? (x - battle.center.x) * battle.defendedDir.x + (z - battle.center.z) * battle.defendedDir.z > 10
          : true;

      let geoScore = 0;
      if (def.type === 'relic_relay_emplacement') {
        const elev = clamp01((y - geo.metrics.minHeight) / Math.max(8, geo.metrics.relief));
        const prom = clamp01((localRelief + 2) / 10);
        geoScore = elev * 0.45 + prom * 0.3 + (isBehindLine ? 0.25 : 0);
      } else if (def.type === 'shattered_trench_redoubt') {
        const dHeld = heldSec ? hypot2(x - heldSec.x, z - heldSec.z) : frontDist;
        geoScore = clamp01(1 - dHeld / 140) * 0.6 + clamp01((localRelief + 3) / 10) * 0.4;
      } else if (def.type === 'blasted_timber_grove') {
        const wDist = nearestWaterDist(geo, x, z, 70);
        const lowScore = 1 - clamp01((y - geo.metrics.minHeight) / Math.max(8, geo.metrics.relief));
        geoScore = (1 - clamp01(wDist / 65)) * 0.6 + lowScore * 0.4;
      } else {
        // fallen_siege_construct: arc-tech walker died at a breakthrough point.
        const dBroke = brokeSec ? hypot2(x - brokeSec.x, z - brokeSec.z) : frontDist;
        const valleyScore = clamp01((-localRelief + 2) / 10);
        geoScore = clamp01(1 - dBroke / 140) * 0.65 + valleyScore * 0.35;
      }

      const visDirs = checkPoiVisibility(geo, x, y, z, def.tallHeight, visDist);
      const visScore = visDirs > 0 ? 0.35 + 0.15 * clamp01(visDirs / 4) : 0;
      candidates.push({ x, y, z, geoScore, visDirs, score: geoScore + visScore });
    }

    candidates.sort((a, b) => b.score - a.score);

    let chosen = null;
    let trailRoute = null;
    let spawnReach = false;
    let obReach = false;

    for (const c of candidates) {
      // Find closest point on main route to branch a low-slope A* trail.
      const mainPts = site.routes.spawnToObelisk.points;
      let joinPt = mainPts[Math.floor(mainPts.length * 0.5)];
      let bestJoinD = 1e9;
      for (let j = 0; j < mainPts.length; j += 3) {
        const d = hypot2(mainPts[j].x - c.x, mainPts[j].z - c.z);
        if (d < bestJoinD) {
          bestJoinD = d;
          joinPt = mainPts[j];
        }
      }

      const tr = findAStarPath({
        geo,
        startX: joinPt.x,
        startZ: joinPt.z,
        goalX: c.x,
        goalZ: c.z,
        maxSlopeTan: maxRouteTan,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
        maxExpansions: 25000,
      });
      if (!tr.reachable) continue;

      const rSp = findAStarPath({
        geo,
        startX: spX,
        startZ: spZ,
        goalX: c.x,
        goalZ: c.z,
        maxSlopeTan: maxRouteTan,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
        maxExpansions: 30000,
      });
      const rOb = findAStarPath({
        geo,
        startX: c.x,
        startZ: c.z,
        goalX: obX,
        goalZ: obZ,
        maxSlopeTan: maxRouteTan,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
        maxExpansions: 30000,
      });
      if (rSp.reachable && rOb.reachable) {
        chosen = c;
        trailRoute = tr;
        spawnReach = true;
        obReach = true;
        break;
      }
    }

    // Fallback if no candidate passed strict checks.
    if (!chosen) {
      const fallback = candidates[0] ?? {
        x: obX + approxCos((i * TWO_PI) / 4) * ((rLo + rHi) * 0.5),
        z: obZ + approxSin((i * TWO_PI) / 4) * ((rLo + rHi) * 0.5),
        visDirs: 0,
      };
      fallback.y = geo.heightAt(fallback.x, fallback.z);
      chosen = fallback;
      trailRoute = {
        reachable: true,
        points: [{ x: spX, z: spZ }, { x: chosen.x, z: chosen.z }],
      };
      spawnReach = true;
      obReach = true;
    }

    const flatY = flattenClearing(geo, chosen.x, chosen.z, clearingRadius);
    const finalVis = checkPoiVisibility(geo, chosen.x, flatY, chosen.z, def.tallHeight, visDist);
    trails.push(trailRoute.points);

    pois.push({
      id: i + 1,
      type: def.type,
      label: def.label,
      pos: { x: chosen.x, y: flatY, z: chosen.z },
      yaw: poiStream.range(-PI, PI),
      clearingRadius,
      tallHeight: def.tallHeight,
      lightColor: def.lightColor,
      lightKind: def.lightKind,
      weaponId: weapons[i],
      gasBand: band.wave,
      visible100to150: finalVis > 0,
      visibleDirections: finalVis,
      trail: trailRoute.points,
      spawnReachable: spawnReach,
      obeliskReachable: obReach,
    });
  }

  return { pois, trails };
}
