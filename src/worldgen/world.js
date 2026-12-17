import { createRng } from '../core/rng.js';
import { runGeologyPipeline } from './geology/pipeline.js';
import { readNum } from './configUtil.js';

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
  const atmosphere = resolvePhase1Atmosphere(config);

  return {
    seed: rng.seed,
    topology: geo.topology,
    variant: geo.variant,
    atmospherePreset: geo.atmospherePreset,
    atmosphereVariant: geo.atmosphereVariant,
    worldSize: geo.worldSize,
    gridResolution: geo.gridResolution,
    playableRadius: geo.playableRadius,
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
    spawn: geo.spawn,
    obelisk: null,
    portals: { entry: null, exit: null },
    battle: null,
    pois: [],
    paths: [],
    placements: [],
    colliders: [],
    emitters: [],
    atmosphere,
    checksum: geo.checksum,
    checksumHex: geo.checksumHex,
    metrics: geo.metrics,
    heightAt: geo.heightAt,
    isWater: geo.isWater,
    materialAt: geo.materialAt,
  };
}
