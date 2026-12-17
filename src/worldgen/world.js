import { createRng } from '../core/rng.js';
import { generateTerrain } from './terrain.js';

// Pure-data world generator. Runs in Node or browser (no Three.js, no DOM).
// Same seed + config always produces identical world data.
export function generateWorld({ config, seed }) {
  const rng = createRng(seed);
  const terrain = generateTerrain({ config, rng });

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
    pois: [],
    colliders: [],
    placements: [],
    heightAt: terrain.heightAt,
    isWater: terrain.isWater,
  };
}
