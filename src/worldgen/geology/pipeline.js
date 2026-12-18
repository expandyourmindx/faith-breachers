import { clamp01, hashFloat32Array, hashIntArray } from '../math.js';
import { generateUplift } from './uplift.js';
import { createStrata } from './strata.js';
import { runErosion } from './erosion.js';
import { solveDrainageAndWater } from './water.js';
import { enforceWalkabilityAndSpawn } from './walkability.js';
import { computeMaterials, sampleMaterialAt } from './materials.js';

export function runGeologyPipeline({ config, rng }) {
  const t0 = performance.now();
  const uplift = generateUplift({ config, rng });
  const t1 = performance.now();

  const strata = createStrata({ config, rng, topology: uplift.topology });
  const t2 = performance.now();

  const erosion = runErosion({ config, rng, uplift, strata });
  const t3 = performance.now();

  const water = solveDrainageAndWater({ config, uplift });
  const t4 = performance.now();

  const walk = enforceWalkabilityAndSpawn({ config, uplift, water });
  const t5 = performance.now();

  const materials = computeMaterials({ config, uplift, erosion, water });
  const t6 = performance.now();

  const atmStream = rng.stream('worldgen.atmosphere');
  const atmospherePreset = config.get(`biomes.${uplift.topology}.atmosphere.preset`) ?? uplift.topology;
  const atmosphereVariant = atmStream.int(0, 1);

  const { heights, worldSize, res, playableRadius, topology, variant } = uplift;
  const { hardness, eroded, deposited, talus, stratumIdx } = erosion;
  const half = worldSize * 0.5;
  const stride = res + 1;

  let minH = heights[0];
  let maxH = heights[0];
  for (let i = 1; i < heights.length; i++) {
    if (heights[i] < minH) minH = heights[i];
    if (heights[i] > maxH) maxH = heights[i];
  }

  let checksum = hashFloat32Array(heights);
  checksum = hashIntArray(water.lakeMask, checksum);
  checksum = hashIntArray(water.riverMask, checksum);
  checksum = hashFloat32Array(eroded, checksum);
  checksum = hashFloat32Array(deposited, checksum);
  checksum = hashFloat32Array(talus, checksum);
  checksum = hashFloat32Array(water.flowAcc, checksum);
  checksum = hashIntArray(stratumIdx, checksum);
  const checksumHex = (checksum >>> 0).toString(16).padStart(8, '0');

  let largestLakeCells = 0;
  for (const lk of water.lakes) {
    if (lk.cellCount > largestLakeCells) largestLakeCells = lk.cellCount;
  }
  let totalRiverLength = 0;
  for (const rv of water.rivers) totalRiverLength += rv.length;

  function heightAt(x, z) {
    const gx = clamp01((x + half) / worldSize) * res;
    const gz = clamp01((z + half) / worldSize) * res;
    const x0 = Math.min(res - 1, Math.floor(gx));
    const z0 = Math.min(res - 1, Math.floor(gz));
    const tx = gx - x0;
    const tz = gz - z0;
    const i00 = z0 * stride + x0;
    const h0 = heights[i00] + (heights[i00 + 1] - heights[i00]) * tx;
    const h1 = heights[i00 + stride] + (heights[i00 + stride + 1] - heights[i00 + stride]) * tx;
    return h0 + (h1 - h0) * tz;
  }

  function isWater(x, z) {
    const gx = clamp01((x + half) / worldSize) * res;
    const gz = clamp01((z + half) / worldSize) * res;
    const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
    const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
    const idx = iz * stride + ix;
    return water.lakeMask[idx] === 1 || water.riverMask[idx] === 1;
  }

  const timings = {
    upliftMs: t1 - t0,
    strataMs: t2 - t1,
    erosionMs: t3 - t2,
    waterMs: t4 - t3,
    walkabilityMs: t5 - t4,
    materialsMs: t6 - t5,
    totalMs: t6 - t0,
  };

  const metrics = {
    topology,
    variant,
    atmospherePreset,
    atmosphereVariant,
    lakePct: water.lakePct,
    riverPct: water.riverPct,
    waterPct: water.waterPct,
    walkablePct: walk.walkablePct,
    dryWalkablePct: walk.dryWalkablePct,
    cliffPct: walk.cliffPct,
    minHeight: minH,
    maxHeight: maxH,
    relief: maxH - minH,
    lakeCount: water.lakes.length,
    largestLakeCells,
    riverCount: water.rivers.length,
    totalRiverLength,
    waterfallCount: water.waterfalls.length,
    timings,
    checksum: checksum >>> 0,
    checksumHex,
  };

  return {
    topology,
    variant,
    atmospherePreset,
    atmosphereVariant,
    worldSize,
    gridResolution: res,
    playableRadius,
    heights,
    hardness,
    eroded,
    deposited,
    talus,
    stratumIdx,
    flowAcc: water.flowAcc,
    materialWeights: materials.weights,
    slopes: materials.slopes,
    lakeMask: water.lakeMask,
    riverMask: water.riverMask,
    lakes: water.lakes,
    rivers: water.rivers,
    waterfalls: water.waterfalls,
    spawn: walk.spawn,
    checksum: checksum >>> 0,
    checksumHex,
    metrics,
    heightAt,
    isWater,
    materialAt(x, z) {
      return sampleMaterialAt(this, x, z);
    },
  };
}
