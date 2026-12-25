export const PLAYABLE_RADIUS = 460;
export const GAS_START_RADIUS = 425;

export type BiomeId = 'tundra' | 'burned' | 'spikes' | 'trenches';

/** The kinds of map, defined in `places.ts`. */
export type PlaceId = 'battlefield' | 'valley' | 'forest' | 'bog' | 'canyons' | 'caves' | 'city';

/** The moods. See `MOOD_NAMES`. */
export type AtmospherePresetId = 'crimson' | 'lastLight' | 'paleAsh';

export interface WorldParams {
  seed: string;
  place: PlaceId;
  /** Dev Mode: play this seed and place every run instead of a new random map. */
  holdMap: boolean;
  atmosphere: AtmospherePresetId;
  fogDensity: number;
  waterLevel: number;
  spikeIntensity: number;
  warScars: number;
  foliageDensity: number;
  /** Most of the map rock walls may cover, 0-0.2. Open lanes come first, so about 0.15 is what fits. */
  wallCoverage: number;
  wallHeight: number;
  /** Multiplies the rolling hills between the walls. */
  groundRelief: number;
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
  wallDistance: number; // meters to the nearest rock wall, negative inside, capped at 60
  biomes: BiomeWeights;
}
