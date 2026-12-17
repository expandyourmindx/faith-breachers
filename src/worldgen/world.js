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
      sunColor: '#ffe8c8',
      sunIntensity: 1.15,
    },
    impact_caldera: {
      densityPath: 'world.topologyAtmosphere.impactCalderaFogDensity',
      colorPath: 'world.topologyAtmosphere.impactCalderaFogColor',
      sunColor: '#ffd4b8',
      sunIntensity: 1.25,
    },
    flooded_arc_mire: {
      densityPath: 'world.topologyAtmosphere.floodedArcMireFogDensity',
      colorPath: 'world.topologyAtmosphere.floodedArcMireFogColor',
      sunColor: '#c8f0e4',
      sunIntensity: 1.0,
    },
    shattered_basalt_spires: {
      densityPath: 'world.topologyAtmosphere.shatteredBasaltSpiresFogDensity',
      colorPath: 'world.topologyAtmosphere.shatteredBasaltSpiresFogColor',
      sunColor: '#d6e4ff',
      sunIntensity: 1.1,
    },
  };
  const entry = map[topology] ?? map.trench_badlands;
  return {
    fogDensity: readNum(config, entry.densityPath, readNum(config, 'world.atmosphere.fogDensity', 0.015)),
    fogColor: config.get(entry.colorPath) ?? config.get('world.atmosphere.fogColor') ?? '#182028',
    sunColor: entry.sunColor,
    sunIntensity: entry.sunIntensity,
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
