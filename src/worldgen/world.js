import { createRng } from '../core/rng.js';
import { runGeologyPipeline } from './geology/pipeline.js';
import { selectSiteAndRoutes } from './site.js';
import { readNum } from './configUtil.js';
import { hashFloat32Array, hashIntArray } from './math.js';

function resolvePhase1Atmosphere(config) {
  return {
    fogDensity: readNum(config, 'world.atmosphere.fogDensity', 0.0045),
    fogColor: config.get('world.atmosphere.fogColor') ?? '#242b33',
    skyTopColor: '#131820',
    sunElevationDeg: 22,
    sunColor: '#fff2de',
    sunIntensity: 1.5,
    hemiSkyColor: '#7a8b9e',
    hemiGroundColor: '#2f2d2a',
    hemiIntensity: 0.6,
  };
}

// Pure-data world generator. Runs in Node, Web Worker, or main thread.
// Same seed + config always produces identical world data and checksum.
export function generateWorld({ config, seed }) {
  const rng = createRng(seed);
  const geo = runGeologyPipeline({ config, rng });
  const tSite0 = performance.now();
  const site = selectSiteAndRoutes({ config, rng, geo });
  const siteMs = performance.now() - tSite0;
  const atmosphere = resolvePhase1Atmosphere(config);

  let checksum = hashFloat32Array(geo.heights);
  checksum = hashIntArray(geo.lakeMask, checksum);
  checksum = hashIntArray(geo.riverMask, checksum);
  checksum = hashFloat32Array(geo.eroded, checksum);
  checksum = hashFloat32Array(geo.deposited, checksum);
  checksum = hashFloat32Array(geo.talus, checksum);
  checksum = hashFloat32Array(geo.flowAcc, checksum);
  checksum = hashIntArray(geo.stratumIdx, checksum);
  const checksumHex = (checksum >>> 0).toString(16).padStart(8, '0');

  const timings = {
    ...geo.metrics.timings,
    siteMs,
    totalMs: geo.metrics.timings.totalMs + siteMs,
  };

  const metrics = {
    ...geo.metrics,
    walkablePct: site.ringStats.walkablePct,
    dryWalkablePct: site.ringStats.walkablePct,
    cliffPct: site.ringStats.cliffPct,
    ringWaterPct: site.ringStats.waterPct,
    siteScore: site.obelisk.siteScore,
    siteBreakdown: site.obelisk.siteBreakdown,
    routeLength: site.routes.spawnToObelisk.length,
    routeTimeSec: site.routes.spawnToObelisk.travelTimeSec,
    firstWaveSeconds: site.gasBands.firstWaveSeconds,
    timingOk: site.gasBands.timingOk,
    obeliskVisible: site.spawn.obeliskVisible,
    chokepointCount: site.routes.spawnToObelisk.chokepoints.length,
    rerollCount: site.rerollCount,
    rerollReasons: site.rerollReasons,
    timings,
    checksum: checksum >>> 0,
    checksumHex,
  };

  return {
    seed: rng.seed,
    topology: geo.topology,
    variant: geo.variant,
    atmospherePreset: geo.atmospherePreset,
    atmosphereVariant: geo.atmosphereVariant,
    worldSize: geo.worldSize,
    gridResolution: geo.gridResolution,
    playableCenter: site.playableCenter,
    playableRadius: site.playableRadius,
    heights: geo.heights,
    hardness: geo.hardness,
    eroded: geo.eroded,
    deposited: geo.deposited,
    talus: geo.talus,
    stratumIdx: geo.stratumIdx,
    flowAcc: geo.flowAcc,
    materialWeights: geo.materialWeights,
    slopes: geo.slopes,
    lakeMask: geo.lakeMask,
    riverMask: geo.riverMask,
    lakes: geo.lakes,
    rivers: geo.rivers,
    waterfalls: geo.waterfalls,
    spawn: site.spawn,
    obelisk: site.obelisk,
    portals: site.portals,
    gasBands: site.gasBands,
    routes: site.routes,
    siteCandidates: site.siteCandidates,
    spawnCandidates: site.spawnCandidates,
    battle: null,
    pois: [],
    paths: site.paths,
    placements: [],
    colliders: [],
    emitters: [],
    atmosphere,
    checksum: checksum >>> 0,
    checksumHex,
    metrics,
    heightAt: geo.heightAt,
    isWater: geo.isWater,
    materialAt: geo.materialAt,
  };
}
