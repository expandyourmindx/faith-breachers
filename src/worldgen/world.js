import { createRng } from '../core/rng.js';
import { generateTerrain } from './terrain.js';
import { generateBattleAndScars } from './battle.js';
import { generatePoisAndPaths } from './pois.js';
import { generatePropsAndVignettes } from './props.js';
import { readNum } from './configUtil.js';

function resolveTopologyAtmosphere(config, topology) {
  const map = {
    trench_badlands: {
      densityPath: 'world.topologyAtmosphere.trenchBadlandsFogDensity',
      colorPath: 'world.topologyAtmosphere.trenchBadlandsFogColor',
      skyTopPath: 'world.topologyAtmosphere.trenchBadlandsSkyTop',
      sunElevPath: 'world.topologyAtmosphere.trenchBadlandsSunElevation',
      sunColor: '#ffe0b5',
      sunIntensity: 1.55,
      hemiSky: '#7d8fa3',
      hemiGround: '#3d3024',
      hemiIntensity: 0.55,
    },
    impact_caldera: {
      densityPath: 'world.topologyAtmosphere.impactCalderaFogDensity',
      colorPath: 'world.topologyAtmosphere.impactCalderaFogColor',
      skyTopPath: 'world.topologyAtmosphere.impactCalderaSkyTop',
      sunElevPath: 'world.topologyAtmosphere.impactCalderaSunElevation',
      sunColor: '#ffc8a8',
      sunIntensity: 1.65,
      hemiSky: '#8c7a8e',
      hemiGround: '#332422',
      hemiIntensity: 0.5,
    },
    flooded_arc_mire: {
      densityPath: 'world.topologyAtmosphere.floodedArcMireFogDensity',
      colorPath: 'world.topologyAtmosphere.floodedArcMireFogColor',
      skyTopPath: 'world.topologyAtmosphere.floodedArcMireSkyTop',
      sunElevPath: 'world.topologyAtmosphere.floodedArcMireSunElevation',
      sunColor: '#c8f0e4',
      sunIntensity: 1.4,
      hemiSky: '#6b9491',
      hemiGround: '#20302c',
      hemiIntensity: 0.6,
    },
    shattered_basalt_spires: {
      densityPath: 'world.topologyAtmosphere.shatteredBasaltSpiresFogDensity',
      colorPath: 'world.topologyAtmosphere.shatteredBasaltSpiresFogColor',
      skyTopPath: 'world.topologyAtmosphere.shatteredBasaltSpiresSkyTop',
      sunElevPath: 'world.topologyAtmosphere.shatteredBasaltSpiresSunElevation',
      sunColor: '#d9e6ff',
      sunIntensity: 1.6,
      hemiSky: '#6e83a3',
      hemiGround: '#262b33',
      hemiIntensity: 0.55,
    },
  };
  const entry = map[topology] ?? map.trench_badlands;
  return {
    fogDensity: readNum(config, entry.densityPath, readNum(config, 'world.atmosphere.fogDensity', 0.0085)),
    fogColor: config.get(entry.colorPath) ?? config.get('world.atmosphere.fogColor') ?? '#182028',
    skyTopColor: config.get(entry.skyTopPath) ?? '#141a24',
    sunElevationDeg: readNum(config, entry.sunElevPath, 18),
    sunColor: entry.sunColor,
    sunIntensity: entry.sunIntensity,
    hemiSkyColor: entry.hemiSky,
    hemiGroundColor: entry.hemiGround,
    hemiIntensity: entry.hemiIntensity,
  };
}

// Pure-data world generator. Runs in Node or browser (no Three.js, no DOM).
// Same seed + config always produces identical world data.
export function generateWorld({ config, seed, manifest = [] }) {
  const rng = createRng(seed);
  const terrain = generateTerrain({ config, rng });
  const battle = generateBattleAndScars({ config, rng, terrain });
  const { pois, paths } = generatePoisAndPaths({ config, rng, terrain });
  const { placements, colliders, emitters } = generatePropsAndVignettes({
    config,
    rng,
    terrain,
    battle,
    pois,
    paths,
    manifest,
  });
  const atmosphere = resolveTopologyAtmosphere(config, terrain.topology);

  return {
    seed: rng.seed,
    topology: terrain.topology,
    worldSize: terrain.worldSize,
    gridResolution: terrain.gridResolution,
    waterLevel: terrain.waterLevel,
    heights: terrain.heights,
    layers: terrain.layers,
    portalFlattenRadius: terrain.portalFlattenRadius,
    spawn: terrain.spawn,
    obelisk: terrain.obelisk,
    portals: {
      entry: { pos: { ...terrain.spawn.pos }, yaw: terrain.spawn.yaw },
      exit: null,
    },
    battle,
    pois,
    paths,
    placements,
    colliders,
    emitters,
    atmosphere,
    heightAt: terrain.heightAt,
    isWater: terrain.isWater,
  };
}
