import { readNum } from './configUtil.js';
import {
  HALF_PI,
  PI,
  approxAtan2,
  approxCos,
  approxExp,
  approxSin,
  approxTanDeg,
  clamp01,
  hypot2,
  wrapAngle,
} from './math.js';
import { detectChokepoints, findAStarPath } from './pathfinding.js';

export function distToSegment2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return hypot2(wx, wz);
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  return hypot2(px - (ax + t * vx), pz - (az + t * vz));
}

export function isOnTrail(x, z, paths, trailWidth) {
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (distToSegment2D(x, z, a.x, a.z, b.x, b.z) < trailWidth) {
        return true;
      }
    }
  }
  return false;
}

export function segmentsIntersect2D(ax, az, bx, az2, cx, cz, dx, dz) {
  const cross = (ux, uz, vx, vz) => ux * vz - uz * vx;
  const rX = bx - ax;
  const rZ = az2 - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = cross(rX, rZ, sX, sZ);
  if (Math.abs(denom) < 1e-6) return false;
  const t = cross(cx - ax, cz - az, sX, sZ) / denom;
  const u = cross(cx - ax, cz - az, rX, rZ) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function findNaturalAnchor(geo, points, stream) {
  const { worldSize, gridResolution: res, heights, slopes, riverMask } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;

  let bestScore = -1e9;
  let bestPt = points[Math.floor(points.length * 0.5)];
  let bestType = 'ridge';
  let bestTangent = 0;

  const iStart = Math.max(1, Math.floor(points.length * 0.25));
  const iEnd = Math.min(points.length - 2, Math.floor(points.length * 0.75));

  for (let i = iStart; i <= iEnd; i += 2) {
    const p = points[i];
    const gx = clamp01((p.x + half) / worldSize) * res;
    const gz = clamp01((p.z + half) / worldSize) * res;
    const ix = Math.min(res - 1, Math.max(1, Math.floor(gx + 0.5)));
    const iz = Math.min(res - 1, Math.max(1, Math.floor(gz + 0.5)));
    const idx = iz * stride + ix;

    const isRiver = riverMask[idx] === 1;
    const s = slopes ? slopes[idx] : 0;
    const h = heights[idx];

    // Gradient across terrain to estimate ridge/escarpment tangent.
    const dhx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
    const dhz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
    const gradAngle = approxAtan2(dhz, dhx);
    const tangent = wrapAngle(gradAngle + HALF_PI);

    // Local elevation prominence.
    const avgN =
      (heights[idx - 2] + heights[idx + 2] + heights[idx - 2 * stride] + heights[idx + 2 * stride]) * 0.25;
    const prom = h - avgN;

    let score = s * 1.4 + Math.max(0, prom) * 0.25 + stream.range(0, 0.15);
    let kind = s > 0.45 ? 'escarpment' : 'ridge';
    if (isRiver) {
      score += 1.6;
      kind = 'river';
    }
    if (score > bestScore) {
      bestScore = score;
      bestPt = p;
      bestType = kind;
      bestTangent = tangent;
    }
  }

  return { pt: bestPt, anchorType: bestType, tangent: bestTangent };
}

function recomputeLocalSlopes(geo, minIx, maxIx, minIz, maxIz) {
  const { heights, slopes, worldSize, gridResolution: res } = geo;
  const stride = res + 1;
  const cellSize = worldSize / res;
  const x0 = Math.max(1, minIx);
  const x1 = Math.min(res - 1, maxIx);
  const z0 = Math.max(1, minIz);
  const z1 = Math.min(res - 1, maxIz);
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      const idx = iz * stride + ix;
      const dx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
      const dz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
      slopes[idx] = Math.sqrt(dx * dx + dz * dz);
    }
  }
}

export function generateBattleAndScars({ config, rng, geo, site }) {
  const stream = rng.stream('worldgen.battle');
  const crossChance = readNum(config, 'world.battle.crossRouteChance', 0.85);
  const craterCount = Math.round(readNum(config, 'world.battle.craterCount', 42));
  const trenchCount = Math.round(readNum(config, 'world.battle.trenchCount', 6));
  const trenchDepth = readNum(config, 'world.terrain.trenchDepth', 3.0);

  const maxRouteSlopeDeg = readNum(config, 'world.site.maxRouteSlopeDeg', 35);
  const maxRouteTan = approxTanDeg(maxRouteSlopeDeg);
  const moveSpeed = readNum(config, 'player.moveSpeed', 6);
  const waterSpeedMult = readNum(config, 'player.waterSpeedMultiplier', 0.5);

  const spX = site.spawn.pos.x;
  const spZ = site.spawn.pos.z;
  const obX = site.obelisk.pos.x;
  const obZ = site.obelisk.pos.z;
  const exX = site.portals.exit.pos.x;
  const exZ = site.portals.exit.pos.z;

  const routePts = site.routes.spawnToObelisk.points;
  const routeAngle = approxAtan2(obZ - spZ, obX - spX);
  const crosses = stream.next() < crossChance;

  const anchor = findNaturalAnchor(geo, routePts, stream);
  let cx = anchor.pt.x;
  let cz = anchor.pt.z;
  let lineAngle = anchor.tangent;
  const anchorType = anchor.anchorType;

  if (crosses) {
    // Ensure line crosses the spawn->Obelisk segment cleanly (at least 30 deg off routeAngle).
    const diff = Math.abs(wrapAngle(lineAngle - routeAngle));
    if (diff < 0.52 || diff > PI - 0.52) {
      const sign = stream.next() < 0.5 ? -1 : 1;
      lineAngle = wrapAngle(routeAngle + sign * stream.range(0.75, 1.45));
    }
  } else {
    const perp = routeAngle + (stream.next() < 0.5 ? HALF_PI : -HALF_PI);
    const offset = stream.range(85, 150);
    cx = (spX + obX) * 0.5 + approxCos(perp) * offset;
    cz = (spZ + obZ) * 0.5 + approxSin(perp) * offset;
    lineAngle = wrapAngle(routeAngle + stream.range(-0.25, 0.25));
  }

  const halfLen = stream.range(120, 185);
  const dx = approxCos(lineAngle) * halfLen;
  const dz = approxSin(lineAngle) * halfLen;
  const frontLine = { x1: cx - dx, z1: cz - dz, x2: cx + dx, z2: cz + dz };
  const crossesRoute = segmentsIntersect2D(
    spX,
    spZ,
    obX,
    obZ,
    frontLine.x1,
    frontLine.z1,
    frontLine.x2,
    frontLine.z2
  );

  // Defended side faces Obelisk; No Man's Land faces Spawn.
  const normX = -approxSin(lineAngle);
  const normZ = approxCos(lineAngle);
  const dotOb = (obX - cx) * normX + (obZ - cz) * normZ;
  const defSign = dotOb >= 0 ? 1 : -1;
  const defX = normX * defSign;
  const defZ = normZ * defSign;
  const nmlX = -defX;
  const nmlZ = -defZ;

  const res = geo.gridResolution;
  const worldSize = geo.worldSize;
  const half = worldSize * 0.5;
  const step = worldSize / res;
  const stride = res + 1;

  const entrySafe = (site.portals.entry.flattenRadius ?? 7) + 8;
  const exitSafe = (site.portals.exit.flattenRadius ?? 6) + 8;
  const obSafe = 18;

  function inSafeZone(x, z) {
    if (hypot2(x - spX, z - spZ) < entrySafe) return true;
    if (hypot2(x - exX, z - exZ) < exitSafe) return true;
    if (hypot2(x - obX, z - obZ) < obSafe) return true;
    return false;
  }

  // Track water budget so wet craters never overshoot per-topology cap.
  const isMire = geo.topology === 'flooded_arc_mire';
  const waterBudgetMax = isMire ? 0.38 : 0.08;
  const totalCells = stride * stride;
  let waterCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (geo.lakeMask[i] === 1 || geo.riverMask[i] === 1) waterCells++;
  }

  let sMinIx = res;
  let sMaxIx = 0;
  let sMinIz = res;
  let sMaxIz = 0;

  // Stamp craters (70% biased into No Man's Land, 30% along front).
  const craters = [];
  for (let i = 0; i < craterCount; i++) {
    const along = stream.range(-0.92, 0.92);
    const inNml = i < craterCount * 0.7;
    const spread = inNml ? stream.range(6, 62) : stream.range(-25, 25);
    const dirX = inNml ? nmlX : defX;
    const dirZ = inNml ? nmlZ : defZ;
    const x = cx + dx * along + dirX * spread;
    const z = cz + dz * along + dirZ * spread;
    if (inSafeZone(x, z)) continue;

    const radius = stream.range(3.5, 9.0);
    const depth = stream.range(1.1, 2.8);
    craters.push({ x, z, radius, depth, inNoMansLand: inNml });

    const minIx = Math.max(1, Math.floor((x - radius * 1.4 + half) / step));
    const maxIx = Math.min(res - 1, Math.ceil((x + radius * 1.4 + half) / step));
    const minIz = Math.max(1, Math.floor((z - radius * 1.4 + half) / step));
    const maxIz = Math.min(res - 1, Math.ceil((z + radius * 1.4 + half) / step));
    if (minIx < sMinIx) sMinIx = minIx;
    if (maxIx > sMaxIx) sMaxIx = maxIx;
    if (minIz < sMinIz) sMinIz = minIz;
    if (maxIz > sMaxIz) sMaxIz = maxIz;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = hypot2(gx - x, gz - z);
        if (d > radius * 1.4) continue;
        const idx = iz * stride + ix;
        const nd = d / radius;
        const bowl = nd < 1 ? -depth * (1 - nd * nd) : 0;
        const rimT = (nd - 1.05) / 0.25;
        const rim = approxExp(-(rimT * rimT)) * depth * 0.26;
        geo.heights[idx] += bowl + rim;

        // Wet ground craters fill with water if within topology water budget.
        if (nd < 0.62 && geo.flowAcc && geo.flowAcc[idx] > 28 && geo.lakeMask[idx] === 0 && geo.riverMask[idx] === 0) {
          if ((waterCells + 1) / totalCells <= waterBudgetMax) {
            geo.lakeMask[idx] = 1;
            waterCells++;
          }
        }
      }
    }
  }

  // Stamp dug-in trenches on the defended side of the front line.
  const trenches = [];
  const depthScale = geo.topology === 'trench_badlands' ? trenchDepth * 1.15 : trenchDepth * 0.72;
  for (let i = 0; i < trenchCount; i++) {
    const along = stream.range(-0.78, 0.78);
    const spread = stream.range(4, 28);
    const tx = cx + dx * along + defX * spread;
    const tz = cz + dz * along + defZ * spread;
    const tAng = lineAngle + stream.range(-0.2, 0.2);
    const tHalf = stream.range(14, 26);
    const ax = tx - approxCos(tAng) * tHalf;
    const az = tz - approxSin(tAng) * tHalf;
    const bx = tx + approxCos(tAng) * tHalf;
    const bz = tz + approxSin(tAng) * tHalf;
    if (
      distToSegment2D(spX, spZ, ax, az, bx, bz) < entrySafe + 6 ||
      distToSegment2D(exX, exZ, ax, az, bx, bz) < exitSafe + 6 ||
      distToSegment2D(obX, obZ, ax, az, bx, bz) < obSafe + 4
    ) {
      continue;
    }

    trenches.push({ ax, az, bx, bz, angle: tAng });
    const trenchRadius = 3.5;
    const minIx = Math.max(1, Math.floor((Math.min(ax, bx) - trenchRadius * 2 + half) / step));
    const maxIx = Math.min(res - 1, Math.ceil((Math.max(ax, bx) + trenchRadius * 2 + half) / step));
    const minIz = Math.max(1, Math.floor((Math.min(az, bz) - trenchRadius * 2 + half) / step));
    const maxIz = Math.min(res - 1, Math.ceil((Math.max(az, bz) + trenchRadius * 2 + half) / step));
    if (minIx < sMinIx) sMinIx = minIx;
    if (maxIx > sMaxIx) sMaxIx = maxIx;
    if (minIz < sMinIz) sMinIz = minIz;
    if (maxIz > sMaxIz) sMaxIz = maxIz;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = distToSegment2D(gx, gz, ax, az, bx, bz);
        if (d > trenchRadius * 1.6) continue;
        const idx = iz * stride + ix;
        const nd = d / trenchRadius;
        if (nd < 1) {
          geo.heights[idx] -= depthScale * (1 - nd * nd);
        }
      }
    }
  }

  if (sMinIx <= sMaxIx && sMinIz <= sMaxIz) {
    recomputeLocalSlopes(geo, sMinIx - 2, sMaxIx + 2, sMinIz - 2, sMaxIz + 2);
  }

  // Rerun required A* routes after scarring (spawn->Obelisk and holdout edge->Exit).
  let mainRoute = findAStarPath({
    geo,
    startX: spX,
    startZ: spZ,
    goalX: obX,
    goalZ: obZ,
    maxSlopeTan: maxRouteTan,
    moveSpeed,
    waterSpeedMultiplier: waterSpeedMult,
  });

  const exAng = approxAtan2(exZ - obZ, exX - obX);
  const holdR = site.gasBands.holdoutRingRadius;
  const edgeX = obX + approxCos(exAng) * holdR;
  const edgeZ = obZ + approxSin(exAng) * holdR;
  let exitRoute = findAStarPath({
    geo,
    startX: edgeX,
    startZ: edgeZ,
    goalX: exX,
    goalZ: exZ,
    maxSlopeTan: maxRouteTan,
    moveSpeed,
    waterSpeedMultiplier: waterSpeedMult,
    maxExpansions: 28000,
  });

  if (!mainRoute.reachable || !exitRoute.reachable) {
    const fallbackSlope = maxRouteTan * 1.35;
    if (!mainRoute.reachable) {
      mainRoute = findAStarPath({
        geo,
        startX: spX,
        startZ: spZ,
        goalX: obX,
        goalZ: obZ,
        maxSlopeTan: fallbackSlope,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
      });
    }
    if (!exitRoute.reachable) {
      exitRoute = findAStarPath({
        geo,
        startX: edgeX,
        startZ: edgeZ,
        goalX: exX,
        goalZ: exZ,
        maxSlopeTan: fallbackSlope,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
        maxExpansions: 28000,
      });
    }
  }

  site.routes.spawnToObelisk = {
    reachable: mainRoute.reachable,
    points: mainRoute.points,
    length: mainRoute.length,
    travelTimeSec: mainRoute.travelTimeSec,
    chokepoints: detectChokepoints({ geo, points: mainRoute.points, maxSlopeTan: maxRouteTan }),
  };
  site.routes.obeliskToExit = {
    reachable: exitRoute.reachable,
    points: exitRoute.points,
    length: exitRoute.length,
    travelTimeSec: exitRoute.travelTimeSec,
    dashTimeSec: exitRoute.travelTimeSec,
  };
  site.portals.exit.dashTimeSec = exitRoute.travelTimeSec;
  site.portals.exit.routeLength = exitRoute.length;
  site.gasBands.spawnToObeliskTimeSec = mainRoute.travelTimeSec;
  site.gasBands.timingOk = mainRoute.travelTimeSec <= site.gasBands.firstWaveSeconds;

  site.obelisk.pos.y = geo.heightAt(obX, obZ);
  site.spawn.pos.y = geo.heightAt(spX, spZ);
  site.portals.entry.pos.y = site.spawn.pos.y;
  site.portals.exit.pos.y = geo.heightAt(exX, exZ);

  return {
    frontLine,
    crossesRoute,
    anchorType,
    center: { x: cx, z: cz },
    defendedDir: { x: defX, z: defZ },
    noMansLandCenter: { x: cx + nmlX * 26, z: cz + nmlZ * 26 },
    craters,
    trenches,
    waterPctAfterScarring: waterCells / totalCells,
  };
}
