export const PLAYABLE_RADIUS = 138;
export const GAS_START_RADIUS = 120;

export type BiomeId = 'tundra' | 'burned' | 'spikes' | 'trenches';

export type AtmospherePresetId = 'overcast' | 'crimson' | 'beacon';

export interface WorldParams {
  seed: string;
  atmosphere: AtmospherePresetId;
  fogDensity: number;
  waterLevel: number;
  spikeIntensity: number;
  warScars: number;
  foliageDensity: number;
  flyMode: boolean;
}

export interface BiomeWeights {
  tundra: number;
  burned: number;
  spikes: number;
  trenches: number;
  dominant: BiomeId;
}

export interface TerrainSample {
  height: number;
  riverFactor: number; // 0..1, 1 = deep creek bed
  craterFactor: number; // 0..1
  trenchFactor: number; // 0..1
  pathFactor: number; // 0..1, walkable path to obelisk
  biomes: BiomeWeights;
}
