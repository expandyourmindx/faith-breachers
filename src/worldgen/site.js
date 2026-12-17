import { readNum, readRange } from './configUtil.js';
import {
  DEG_TO_RAD,
  PI,
  TWO_PI,
  approxAtan2,
  approxCos,
  approxSin,
  approxTanDeg,
  clamp01,
  hypot2,
  smoothstep,
  wrapAngle,
} from './math.js';
import { detectChokepoints, findAStarPath, hasLineOfSight } from './pathfinding.js';

function sampleSlopeAt(geo, x, z) {
  const { worldSize, gridResolution: res, slopes } = geo;
  const half = worldSize * 0.5;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
  const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
  return slopes ? slopes[iz * (res + 1) + ix] : 0;
}

function measureRingStats(geo, cx, cz, ringRadius, holdoutRadius, maxWalkTan, cliffTan, isMire) {
  const { worldSize, gridResolution: res, heights, slopes, lakeMask, riverMask } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;

  let ringCells = 0;
  let waterCells = 0;
  let dryCells = 0;
  let dryWalkable = 0;
  let cliffCells = 0;
  let minH = 1e9;
  let maxH = -1e9;

  let holdCells = 0;
  let holdDryWalkable = 0;

  let boundaryCells = 0;
  let boundarySteep = 0;
  let midCells = 0;
  let midBlocked = 0;

  const rOuter = ringRadius * 1.12;
  const rInnerBound = ringRadius * 0.85;
  const rMidMin = ringRadius * 0.25;
  const rMidMax = ringRadius * 0.8;

  // Coarse step=2 for candidate scoring speed; step=1 when measuring final chosen ring.
  for (let iz = 1; iz < res; iz++) {
    const wz = -half + iz * cellSize;
    const dz = wz - cz;
    if (Math.abs(dz) > rOuter) continue;
    for (let ix = 1; ix < res; ix++) {
      const wx = -half + ix * cellSize;
      const dx = wx - cx;
      if (Math.abs(dx) > rOuter) continue;
      const d = hypot2(dx, dz);
      if (d > rOuter) continue;

      const idx = iz * stride + ix;
      const s = slopes[idx];
      const isWater = lakeMask[idx] === 1 || riverMask[idx] === 1;
      const h = heights[idx];

      if (d >= rInnerBound) {
        boundaryCells++;
        if (s >= cliffTan * 0.72) boundarySteep++;
      }

      if (d <= ringRadius) {
        ringCells++;
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
        if (isWater) {
          waterCells++;
        } else {
          dryCells++;
          if (s <= maxWalkTan) dryWalkable++;
        }
        if (s >= cliffTan) cliffCells++;

        if (d <= holdoutRadius) {
          holdCells++;
          if (!isWater && s <= maxWalkTan) holdDryWalkable++;
        }

        if (d >= rMidMin && d <= rMidMax) {
          midCells++;
          if (isWater || s > maxWalkTan) midBlocked++;
        }
      }
    }
  }

  const waterPct = ringCells > 0 ? waterCells / ringCells : 0;
  const walkablePct = dryCells > 0 ? dryWalkable / dryCells : 0;
  const holdoutWalkablePct = holdCells > 0 ? holdDryWalkable / holdCells : 0;
  const cliffPct = ringCells > 0 ? cliffCells / ringCells : 0;
  const boundaryCliffPct = boundaryCells > 0 ? boundarySteep / boundaryCells : 0;
  const midBlockedPct = midCells > 0 ? midBlocked / midCells : 0;

  // For Flooded Arc-Mire, water budget is higher; still keep walkablePct excluding water.
  const targetWaterLo = isMire ? 0.16 : 0.015;
  const targetWaterHi = isMire ? 0.42 : 0.11;

  return {
    ringCells,
    waterPct,
    walkablePct,
    holdoutWalkablePct,
    cliffPct,
    boundaryCliffPct,
    midBlockedPct,
    minH: minH < 1e8 ? minH : 0,
    maxH: maxH > -1e8 ? maxH : 0,
    relief: minH < 1e8 ? maxH - minH : 0,
    targetWaterLo,
    targetWaterHi,
  };
}

function scoreCandidateSite(geo, cx, cz, ringRadius, holdoutRadius, maxWalkTan, cliffTan, isMire) {
  const stats = measureRingStats(geo, cx, cz, ringRadius, holdoutRadius, maxWalkTan, cliffTan, isMire);
  const obH = geo.heightAt(cx, cz);

  // Local prominence: compare Obelisk height to 8 points at radius 26u.
  let ringSum = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i * TWO_PI) / 8;
    ringSum += geo.heightAt(cx + approxCos(a) * 26, cz + approxSin(a) * 26);
  }
  const localProm = clamp01((obH - ringSum / 8 + 2) / 10);
  const globalRank = clamp01((obH - stats.minH) / Math.max(6, stats.relief));
  const obeliskProminence = globalRank * 0.65 + localProm * 0.35;

  // Holdout ring walkability (must be defensible).
  const holdoutWalkable = clamp01((stats.holdoutWalkablePct - 0.45) / 0.45);

  // Playable ring walkability: target 0.75..0.85 (peak at 0.80).
  const ringWalkable = clamp01(1 - Math.abs(stats.walkablePct - 0.8) / 0.28);

  // Elevation variety inside ring.
  const elevationVariety = clamp01(stats.relief / 32);

  // Water present but within budget.
  let waterBalance = 1;
  if (stats.waterPct < stats.targetWaterLo) {
    waterBalance = clamp01(stats.waterPct / Math.max(0.005, stats.targetWaterLo)) * 0.7 + 0.3;
  } else if (stats.waterPct > stats.targetWaterHi) {
    waterBalance = clamp01(1 - (stats.waterPct - stats.targetWaterHi) / 0.2);
  }

  // Dramatic cliffs/escarpments around or just outside the boundary.
  const boundaryDrama = clamp01(stats.boundaryCliffPct / 0.22);

  // Chokepoint potential: some mid-ring terrain constriction (10%..35% blocked).
  const chokepointScore = clamp01(1 - Math.abs(stats.midBlockedPct - 0.2) / 0.22);

  const total =
    obeliskProminence * 0.22 +
    holdoutWalkable * 0.18 +
    ringWalkable * 0.22 +
    elevationVariety * 0.12 +
    waterBalance * 0.1 +
    boundaryDrama * 0.1 +
    chokepointScore * 0.06;

  return {
    x: cx,
    z: cz,
    y: obH,
    score: total,
    stats,
    breakdown: {
      total,
      obeliskProminence,
      holdoutWalkable,
      ringWalkable,
      elevationVariety,
      waterBalance,
      boundaryDrama,
      chokepointScore,
    },
  };
}

function flattenPortalArea(geo, px, pz, radius) {
  const { heights, slopes, worldSize, gridResolution: res } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;
  const targetY = geo.heightAt(px, pz);
  const outer = radius + cellSize * 1.5;

  for (let iz = 1; iz < res; iz++) {
    const wz = -half + iz * cellSize;
    if (Math.abs(wz - pz) > outer) continue;
    for (let ix = 1; ix < res; ix++) {
      const wx = -half + ix * cellSize;
      if (Math.abs(wx - px) > outer) continue;
      const d = hypot2(wx - px, wz - pz);
      if (d <= outer) {
        const blend = 1 - smoothstep(radius * 0.45, outer, d);
        const idx = iz * stride + ix;
        heights[idx] = heights[idx] * (1 - blend) + targetY * blend;
      }
    }
  }

  // Recompute local slopes in the flattened patch.
  const pad = outer + cellSize * 2;
  for (let iz = 1; iz < res; iz++) {
    const wz = -half + iz * cellSize;
    if (Math.abs(wz - pz) > pad) continue;
    for (let ix = 1; ix < res; ix++) {
      const wx = -half + ix * cellSize;
      if (Math.abs(wx - px) > pad) continue;
      const idx = iz * stride + ix;
      const dx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
      const dz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
      slopes[idx] = Math.sqrt(dx * dx + dz * dz);
    }
  }

  return targetY;
}

function scoreSpawnFirstView(geo, sx, sz, yaw, obX, obZ, eyeHeight) {
  const sy = geo.heightAt(sx, sz);
  const obY = geo.heightAt(obX, obZ);
  // Check LOS to Obelisk mid-upper monolith (+14u and +28u).
  const losMid = hasLineOfSight({
    geo,
    ax: sx,
    ay: sy + eyeHeight,
    az: sz,
    bx: obX,
    by: obY + 14,
    bz: obZ,
  });
  const losTop = hasLineOfSight({
    geo,
    ax: sx,
    ay: sy + eyeHeight,
    az: sz,
    bx: obX,
    by: obY + 28,
    bz: obZ,
  });
  const obeliskVisible = losMid || losTop;

  // Forward direction in Three.js camera convention: (-sin(yaw), -cos(yaw)).
  const fwdX = -approxSin(yaw);
  const fwdZ = -approxCos(yaw);
  const rightX = approxCos(yaw);
  const rightZ = -approxSin(yaw);

  // Foreground (10 to 20 units ahead in view cone): look for terrain relief / feature contrast.
  let fgContrast = 0;
  for (const d of [11, 15, 19]) {
    for (const lat of [-0.35, 0, 0.35]) {
      const px = sx + (fwdX + rightX * lat) * d;
      const pz = sz + (fwdZ + rightZ * lat) * d;
      const dh = Math.abs(geo.heightAt(px, pz) - sy);
      const s = sampleSlopeAt(geo, px, pz);
      fgContrast = Math.max(fgContrast, clamp01((dh * 0.2 + s) * 0.65));
    }
  }

  // Midground (45 to 110 units ahead in view cone): elevation variety.
  let midMin = 1e9;
  let midMax = -1e9;
  for (const d of [45, 70, 95, 115]) {
    for (const lat of [-0.3, 0, 0.3]) {
      const px = sx + (fwdX + rightX * lat) * d;
      const pz = sz + (fwdZ + rightZ * lat) * d;
      const h = geo.heightAt(px, pz);
      if (h < midMin) midMin = h;
      if (h > midMax) midMax = h;
    }
  }
  const midContrast = clamp01((midMax - midMin) / 18);

  const viewScore =
    (losMid ? 0.45 : losTop ? 0.32 : 0.0) +
    fgContrast * 0.28 +
    midContrast * 0.27;

  return { viewScore, obeliskVisible, losMid, losTop };
}

export function selectSiteAndRoutes({ config, rng, geo }) {
  const siteStream = rng.stream('worldgen.site');
  const spawnStream = rng.stream('worldgen.spawn');
  const portalStream = rng.stream('worldgen.portals');

  const ringRadius = readNum(config, 'world.site.firstGasRingRadius', 300);
  const candidateCount = Math.max(6, Math.round(readNum(config, 'world.site.candidateCount', 24)));
  const qualityThreshold = readNum(config, 'world.site.qualityThreshold', 0.55);
  const holdoutRadius = readNum(config, 'world.site.holdoutRingRadius', 28);
  const spawnCandCount = Math.max(4, Math.round(readNum(config, 'world.site.spawnCandidates', 16)));
  const maxRouteSlopeDeg = readNum(config, 'world.site.maxRouteSlopeDeg', 35);
  const maxRerolls = Math.max(1, Math.round(readNum(config, 'world.site.maxRerolls', 8)));

  const [obMin, obMax] = readRange(config, 'world.obeliskDistanceMin', 'world.obeliskDistanceMax', 150, 300);
  const [offMin, offMax] = readRange(config, 'world.spawnFacingOffsetMin', 'world.spawnFacingOffsetMax', 15, 40);
  const [flatMin, flatMax] = readRange(config, 'world.portalFlattenRadiusMin', 'world.portalFlattenRadiusMax', 6, 8);
  const [exitMin, exitMax] = readRange(config, 'world.site.exitPortalDistanceMin', 'world.site.exitPortalDistanceMax', 14, 26);

  const maxWalkDeg = readNum(config, 'world.geology.walkability.maxWalkableSlopeDeg', 35);
  const cliffDeg = readNum(config, 'world.geology.walkability.cliffSlopeDeg', 48);
  const maxWalkTan = approxTanDeg(maxWalkDeg);
  const cliffTan = approxTanDeg(cliffDeg);
  const maxRouteTan = approxTanDeg(maxRouteSlopeDeg);

  const moveSpeed = readNum(config, 'player.moveSpeed', 6);
  const waterSpeedMult = readNum(config, 'player.waterSpeedMultiplier', 0.5);
  const eyeHeight = readNum(config, 'player.eyeHeight', 1.6);

  const waveCount = Math.max(1, Math.round(readNum(config, 'gas.waveCount', 3)));
  const holdDuration = readNum(config, 'gas.holdDuration', 90);
  const advanceDuration = readNum(config, 'gas.advanceDuration', 45);
  const firstWaveSeconds = holdDuration + advanceDuration;

  const isMire = geo.topology === 'flooded_arc_mire';
  const maxCenterR = Math.max(
    45,
    Math.min((geo.backdropStartRadius ?? 450) * 0.58, geo.worldSize * 0.5 - ringRadius - 24)
  );

  // 1. Sample and score candidate Obelisk sites across the interior.
  const siteCandidates = [];
  const attempts = candidateCount * 3;
  for (let i = 0; i < attempts && siteCandidates.length < candidateCount; i++) {
    const ang = siteStream.range(0, TWO_PI);
    const r = Math.sqrt(siteStream.next()) * maxCenterR;
    const cx = approxCos(ang) * r;
    const cz = approxSin(ang) * r;
    if (geo.isWater(cx, cz)) continue;
    if (sampleSlopeAt(geo, cx, cz) > maxWalkTan * 0.85) continue;
    siteCandidates.push(
      scoreCandidateSite(geo, cx, cz, ringRadius, holdoutRadius, maxWalkTan, cliffTan, isMire)
    );
  }

  // Fallback to center if all random samples landed in water/cliffs.
  if (siteCandidates.length === 0) {
    siteCandidates.push(
      scoreCandidateSite(geo, 0, 0, ringRadius, holdoutRadius, maxWalkTan, cliffTan, isMire)
    );
  }

  siteCandidates.sort((a, b) => b.score - a.score);
  const qualified = siteCandidates.filter((c) => c.score >= qualityThreshold);
  const pool = qualified.length > 0 ? qualified : siteCandidates.slice(0, Math.min(3, siteCandidates.length));

  // 2. Pick a site from the qualified pool with the rng stream, then place Spawn + A* route.
  let chosenSite = null;
  let chosenSpawn = null;
  let spawnCandidates = [];
  let mainRoute = null;
  let rerollCount = 0;
  const rerollReasons = [];

  const effObMax = Math.min(obMax, ringRadius - 15);
  const effObMin = Math.min(obMin, effObMax - 10);

  for (let attempt = 0; attempt < maxRerolls; attempt++) {
    const pickIdx = siteStream.int(0, pool.length - 1);
    const site = pool[pickIdx];

    const cands = [];
    for (let s = 0; s < spawnCandCount * 3 && cands.length < spawnCandCount; s++) {
      const ang = spawnStream.range(0, TWO_PI);
      const dist = spawnStream.range(effObMin, effObMax);
      const sx = site.x + approxCos(ang) * dist;
      const sz = site.z + approxSin(ang) * dist;
      if (geo.isWater(sx, sz)) continue;
      if (sampleSlopeAt(geo, sx, sz) > maxWalkTan * 0.65) continue;

      const facingOffsetDeg = spawnStream.range(offMin, offMax);
      const sign = spawnStream.next() < 0.5 ? -1 : 1;
      const toObYaw = approxAtan2(site.x - sx, site.z - sz);
      // Camera looks along (-sin(yaw), -cos(yaw)) in Three.js, so add PI to face target.
      const faceObYaw = wrapAngle(toObYaw + PI);
      const yaw = wrapAngle(faceObYaw + sign * facingOffsetDeg * DEG_TO_RAD);

      const view = scoreSpawnFirstView(geo, sx, sz, yaw, site.x, site.z, eyeHeight);
      cands.push({
        x: sx,
        y: geo.heightAt(sx, sz),
        z: sz,
        yaw,
        facingOffsetDeg,
        dist,
        angle: ang,
        viewScore: view.viewScore,
        obeliskVisible: view.obeliskVisible,
      });
    }

    cands.sort((a, b) => b.viewScore - a.viewScore);

    let routeFound = null;
    let pickedCand = null;
    for (const cand of cands) {
      const res = findAStarPath({
        geo,
        startX: cand.x,
        startZ: cand.z,
        goalX: site.x,
        goalZ: site.z,
        maxSlopeTan: maxRouteTan,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
      });
      if (res.reachable) {
        routeFound = res;
        pickedCand = cand;
        break;
      }
    }

    if (routeFound && pickedCand) {
      chosenSite = site;
      chosenSpawn = pickedCand;
      spawnCandidates = cands;
      mainRoute = routeFound;
      break;
    }

    rerollCount++;
    rerollReasons.push(cands.length === 0 ? 'no_walkable_spawn' : 'spawn_to_obelisk_unreachable');
  }

  // Ultimate safety fallback if all rerolls failed.
  if (!chosenSite || !chosenSpawn || !mainRoute) {
    chosenSite = pool[0];
    const sx = chosenSite.x + effObMin;
    const sz = chosenSite.z;
    const toObYaw = approxAtan2(chosenSite.x - sx, chosenSite.z - sz);
    const yaw = wrapAngle(toObYaw + PI + offMin * DEG_TO_RAD);
    chosenSpawn = {
      x: sx,
      y: geo.heightAt(sx, sz),
      z: sz,
      yaw,
      facingOffsetDeg: offMin,
      dist: effObMin,
      angle: 0,
      viewScore: 0,
      obeliskVisible: false,
    };
    mainRoute = {
      reachable: false,
      points: [{ x: sx, z: sz }, { x: chosenSite.x, z: chosenSite.z }],
      length: effObMin,
      travelTimeSec: effObMin / Math.max(0.1, moveSpeed),
      expansions: 0,
    };
  }

  // 3. Flatten only 6-8 units around Entry Portal.
  const portalFlattenRadius = spawnStream.range(flatMin, flatMax);
  const flatY = flattenPortalArea(geo, chosenSpawn.x, chosenSpawn.z, portalFlattenRadius);
  chosenSpawn.y = flatY;

  // 4. Place Exit Portal near Obelisk on walkable ground, verified with A*.
  let exitPos = null;
  let exitRoute = null;
  for (let attempt = 0; attempt < 18; attempt++) {
    const ang = portalStream.range(0, TWO_PI);
    const dist = portalStream.range(exitMin, exitMax);
    const ex = chosenSite.x + approxCos(ang) * dist;
    const ez = chosenSite.z + approxSin(ang) * dist;
    if (geo.isWater(ex, ez)) continue;
    if (sampleSlopeAt(geo, ex, ez) > maxWalkTan * 0.7) continue;
    const res = findAStarPath({
      geo,
      startX: chosenSite.x,
      startZ: chosenSite.z,
      goalX: ex,
      goalZ: ez,
      maxSlopeTan: maxRouteTan,
      moveSpeed,
      waterSpeedMultiplier: waterSpeedMult,
      maxExpansions: 8000,
    });
    if (res.reachable) {
      exitPos = { x: ex, y: geo.heightAt(ex, ez), z: ez };
      exitRoute = res;
      break;
    }
    if (attempt === 0) {
      rerollCount++;
      rerollReasons.push('exit_portal_retry');
    }
  }

  if (!exitPos) {
    const ex = chosenSite.x + exitMin;
    const ez = chosenSite.z;
    exitPos = { x: ex, y: geo.heightAt(ex, ez), z: ez };
    exitRoute = {
      reachable: true,
      points: [{ x: chosenSite.x, z: chosenSite.z }, { x: ex, z: ez }],
      length: exitMin,
      travelTimeSec: exitMin / Math.max(0.1, moveSpeed),
      expansions: 0,
    };
  }

  // 5. Gas bands & timing check.
  const bands = [];
  for (let w = 0; w < waveCount; w++) {
    const rOuter = ringRadius * (1 - w / waveCount);
    const rInner = w === waveCount - 1 ? holdoutRadius : ringRadius * (1 - (w + 1) / waveCount);
    bands.push({ wave: w + 1, rInner, rOuter });
  }

  const chokepoints = detectChokepoints({
    geo,
    points: mainRoute.points,
    maxSlopeTan: maxRouteTan,
  });

  // Final ring walkability metrics (excluding water).
  const finalStats = measureRingStats(
    geo,
    chosenSite.x,
    chosenSite.z,
    ringRadius,
    holdoutRadius,
    maxWalkTan,
    cliffTan,
    isMire
  );

  const timingOk = mainRoute.travelTimeSec <= firstWaveSeconds;

  return {
    playableCenter: { x: chosenSite.x, z: chosenSite.z },
    playableRadius: ringRadius,
    obelisk: {
      pos: { x: chosenSite.x, y: chosenSite.y, z: chosenSite.z },
      distance: chosenSpawn.dist,
      angle: chosenSpawn.angle,
      siteScore: chosenSite.score,
      siteBreakdown: chosenSite.breakdown,
    },
    spawn: {
      pos: { x: chosenSpawn.x, y: chosenSpawn.y, z: chosenSpawn.z },
      yaw: chosenSpawn.yaw,
      facingOffsetDeg: chosenSpawn.facingOffsetDeg,
      obeliskVisible: chosenSpawn.obeliskVisible,
      viewScore: chosenSpawn.viewScore,
    },
    portals: {
      entry: {
        pos: { x: chosenSpawn.x, y: chosenSpawn.y, z: chosenSpawn.z },
        flattenRadius: portalFlattenRadius,
      },
      exit: {
        pos: exitPos,
        distanceFromObelisk: hypot2(exitPos.x - chosenSite.x, exitPos.z - chosenSite.z),
      },
    },
    gasBands: {
      waveCount,
      ringRadius,
      holdoutRingRadius: holdoutRadius,
      bands,
      firstWaveSeconds,
      spawnToObeliskTimeSec: mainRoute.travelTimeSec,
      timingOk,
    },
    routes: {
      spawnToObelisk: {
        reachable: mainRoute.reachable,
        points: mainRoute.points,
        length: mainRoute.length,
        travelTimeSec: mainRoute.travelTimeSec,
        chokepoints,
      },
      obeliskToExit: {
        reachable: exitRoute.reachable,
        points: exitRoute.points,
        length: exitRoute.length,
        travelTimeSec: exitRoute.travelTimeSec,
      },
    },
    paths: [mainRoute.points, exitRoute.points],
    siteCandidates: siteCandidates.map((c) => ({
      x: c.x,
      z: c.z,
      score: c.score,
      chosen: c.x === chosenSite.x && c.z === chosenSite.z,
    })),
    spawnCandidates: spawnCandidates.map((c) => ({
      x: c.x,
      z: c.z,
      viewScore: c.viewScore,
      obeliskVisible: c.obeliskVisible,
      chosen: c.x === chosenSpawn.x && c.z === chosenSpawn.z,
    })),
    ringStats: finalStats,
    rerollCount,
    rerollReasons,
  };
}
