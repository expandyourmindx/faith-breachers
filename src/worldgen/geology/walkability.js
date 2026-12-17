import { readNum } from '../configUtil.js';
import { approxTanDeg, hypot2 } from '../math.js';

// Stage 8: Ensures 75-85% of the playable area is walkable and selects a
// low-slope, dry spawn near the center of the playable area.
export function enforceWalkabilityAndSpawn({ config, uplift, water }) {
  const { heights, worldSize, res, cellSize, playableRadius } = uplift;
  const { lakeMask, riverMask } = water;
  const stride = res + 1;
  const half = worldSize * 0.5;

  const maxWalkDeg = readNum(config, 'world.geology.walkability.maxWalkableSlopeDeg', 35);
  const targetMin = readNum(config, 'world.geology.walkability.targetWalkableMin', 0.75);
  const cliffDeg = readNum(config, 'world.geology.walkability.cliffSlopeDeg', 48);
  const polishIters = Math.round(readNum(config, 'world.geology.walkability.polishIterations', 10));

  const maxWalkTan = approxTanDeg(maxWalkDeg);
  const cliffTan = approxTanDeg(cliffDeg);

  function computeSlope(ix, iz) {
    const xL = Math.max(0, ix - 1);
    const xR = Math.min(res, ix + 1);
    const zD = Math.max(0, iz - 1);
    const zU = Math.min(res, iz + 1);
    const dx = (heights[iz * stride + xR] - heights[iz * stride + xL]) / ((xR - xL) * cellSize);
    const dz = (heights[zU * stride + ix] - heights[zD * stride + ix]) / ((zU - zD) * cellSize);
    return Math.sqrt(dx * dx + dz * dz);
  }

  const isMire = uplift.topology === 'flooded_arc_mire';

  function measurePlayable() {
    let playable = 0;
    let walkable = 0;
    let dryWalkable = 0;
    let cliffs = 0;
    for (let iz = 1; iz < res; iz++) {
      const wz = -half + iz * cellSize;
      for (let ix = 1; ix < res; ix++) {
        const wx = -half + ix * cellSize;
        if (hypot2(wx, wz) > playableRadius) continue;
        const idx = iz * stride + ix;
        playable++;
        const s = computeSlope(ix, iz);
        if (s >= cliffTan) cliffs++;
        const isDry = !lakeMask[idx] && !riverMask[idx];
        const waterOk = isMire ? true : isDry;
        if (s <= maxWalkTan && waterOk) walkable++;
        if (s <= maxWalkTan && isDry) dryWalkable++;
      }
    }
    return {
      walkablePct: playable > 0 ? walkable / playable : 1,
      dryWalkablePct: playable > 0 ? dryWalkable / playable : 1,
      cliffPct: playable > 0 ? cliffs / playable : 0,
    };
  }

  let stats = measurePlayable();
  const nextH = new Float32Array(heights);

  for (let iter = 0; iter < polishIters && stats.walkablePct < targetMin; iter++) {
    nextH.set(heights);
    for (let iz = 1; iz < res; iz++) {
      const wz = -half + iz * cellSize;
      for (let ix = 1; ix < res; ix++) {
        const wx = -half + ix * cellSize;
        if (hypot2(wx, wz) > playableRadius) continue;
        const idx = iz * stride + ix;
        if (lakeMask[idx] || riverMask[idx]) continue;
        const s = computeSlope(ix, iz);
        if (s > maxWalkTan && s < cliffTan * 2.8) {
          const avg =
            (heights[idx - 1] + heights[idx + 1] + heights[idx - stride] + heights[idx + stride]) * 0.25;
          nextH[idx] = heights[idx] * 0.4 + avg * 0.6;
        }
      }
    }
    heights.set(nextH);
    stats = measurePlayable();
  }

  // Pick a walkable, low-slope, dry spawn near the center of the playable area.
  let bestIdx = Math.floor(res * 0.5) * stride + Math.floor(res * 0.5);
  let bestScore = 1e9;
  const searchMaxR = playableRadius * 0.45;
  for (let iz = 2; iz < res - 2; iz++) {
    const wz = -half + iz * cellSize;
    for (let ix = 2; ix < res - 2; ix++) {
      const wx = -half + ix * cellSize;
      const dist = hypot2(wx, wz);
      if (dist > searchMaxR) continue;
      const idx = iz * stride + ix;
      if (lakeMask[idx] || riverMask[idx]) continue;
      const s = computeSlope(ix, iz);
      if (s > maxWalkTan * 0.5) continue;
      const score = dist + s * 60;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
  }

  const spawnIx = bestIdx % stride;
  const spawnIz = (bestIdx - spawnIx) / stride;
  const spawnX = -half + spawnIx * cellSize;
  const spawnZ = -half + spawnIz * cellSize;

  return {
    walkablePct: stats.walkablePct,
    dryWalkablePct: stats.dryWalkablePct,
    cliffPct: stats.cliffPct,
    spawn: {
      pos: { x: spawnX, y: heights[bestIdx], z: spawnZ },
      yaw: 0,
      facingOffsetDeg: 0,
    },
  };
}
