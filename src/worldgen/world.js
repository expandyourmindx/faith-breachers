import { createRng } from '../core/rng.js';
import { runGeologyPipeline } from './geology/pipeline.js';
import { measureRingStats, selectSiteAndRoutes } from './site.js';
import { generateBattleAndScars } from './battle.js';
import { generatePoisAndPaths } from './pois.js';
import { generatePropsAndVignettes } from './props.js';
import { generateBattleLog } from './battleLog.js';
import { readNum } from './configUtil.js';
import { approxTanDeg, hashFloat32Array, hashIntArray, hypot2 } from './math.js';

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
export function generateWorld({ config, seed, propsManifest = [], vignettesManifest = [] }) {
  const rng = createRng(seed);
  const geo = runGeologyPipeline({ config, rng });

  const tSite0 = performance.now();
  const site = selectSiteAndRoutes({ config, rng, geo });
  const siteMs = performance.now() - tSite0;

  const tBattle0 = performance.now();
  const battle = generateBattleAndScars({ config, rng, geo, site });
  const poiRes = generatePoisAndPaths({ config, rng, geo, site, battle });
  const paths = [
    site.routes.spawnToObelisk.points,
    site.routes.obeliskToExit.points,
    ...poiRes.trails,
  ];
  const propRes = generatePropsAndVignettes({
    config,
    rng,
    geo,
    site,
    battle,
    pois: poiRes.pois,
    paths,
    manifest: propsManifest,
    vignettesManifest,
  });
  const battleLog = generateBattleLog({
    battle,
    pois: poiRes.pois,
    ancientCount: propRes.ancientCount,
  });

  // Measure empty ground % inside the playable ring (> 10u from any prop).
  let dryRingSample = 0;
  let emptyRingSample = 0;
  const rStep = 14;
  const cx = site.playableCenter.x;
  const cz = site.playableCenter.z;
  const rRad = site.playableRadius;
  for (let dz = -rRad; dz <= rRad; dz += rStep) {
    for (let dx = -rRad; dx <= rRad; dx += rStep) {
      if (dx * dx + dz * dz > rRad * rRad) continue;
      const wx = cx + dx;
      const wz = cz + dz;
      if (geo.isWater(wx, wz)) continue;
      dryRingSample++;
      let nearProp = false;
      for (let i = 0; i < propRes.placements.length; i++) {
        const p = propRes.placements[i];
        if (hypot2(wx - p.x, wz - p.z) < 10) {
          nearProp = true;
          break;
        }
      }
      if (!nearProp) emptyRingSample++;
    }
  }
  const emptyGroundPct = dryRingSample > 0 ? emptyRingSample / dryRingSample : 1;
  const phase2bMs = performance.now() - tBattle0;

  const maxWalkTan = approxTanDeg(readNum(config, 'world.geology.walkability.maxWalkableSlopeDeg', 35));
  const cliffTan = approxTanDeg(readNum(config, 'world.geology.walkability.cliffSlopeDeg', 48));
  const arcMireLandShare = readNum(
    config,
    `biomes.${geo.topology}.geology.ringLandShare`,
    readNum(config, 'world.site.arcMireRingLandShare', 0.62)
  );
  const finalRingStats = measureRingStats(
    geo,
    site.obelisk.pos.x,
    site.obelisk.pos.z,
    site.playableRadius,
    site.gasBands.holdoutRingRadius,
    maxWalkTan,
    cliffTan,
    geo.topology === 'flooded_arc_mire',
    arcMireLandShare
  );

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
    phase2bMs,
    totalMs: geo.metrics.timings.totalMs + siteMs + phase2bMs,
  };

  const metrics = {
    ...geo.metrics,
    waterPct: battle.waterPctAfterScarring,
    walkablePct: finalRingStats.walkableTotalPct,
    walkableLandPct: finalRingStats.walkableLandPct,
    walkableTotalPct: finalRingStats.walkableTotalPct,
    dryWalkablePct: finalRingStats.walkableLandPct,
    cliffPct: finalRingStats.cliffPct,
    ringWaterPct: finalRingStats.waterPct,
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
    battleCrossesRoute: battle.crossesRoute,
    battleAnchorType: battle.anchorType,
    craterCount: battle.craters.length,
    trenchCount: battle.trenches.length,
    poiCount: poiRes.pois.length,
    placementCount: propRes.placements.length,
    vignetteCount: propRes.vignettes.length,
    emptyGroundPct,
    battleLog,
    colliderCount: propRes.colliders.length,
    emitterCount: propRes.emitters.length,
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
    battle,
    battleLog,
    vignettes: propRes.vignettes,
    pois: poiRes.pois,
    paths,
    placements: propRes.placements,
    colliders: propRes.colliders,
    emitters: propRes.emitters,
    atmosphere,
    checksum: checksum >>> 0,
    checksumHex,
    metrics,
    heightAt: geo.heightAt,
    isWater: geo.isWater,
    materialAt: geo.materialAt,
  };
}
