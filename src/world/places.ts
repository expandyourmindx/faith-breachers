import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import { ForestLand } from './forest';
import { TERRAIN, type TerrainShape } from './terrainConfig';
import type { BiomeWeights, PlaceId, WorldParams } from './types';
import { ValleyLand } from './valley';

export type PoiId = 'megaStatues' | 'radarArray' | 'battleLine' | 'crashedAirship' | 'bombedTemple' | 'hangingTree' | 'trainDepot';

/** A huge slab of rock leaning out over the land. It grows out of a rock mass that blocks the way like any wall. */
export interface Prow {
  x: number;
  z: number;
  /** Half length along the lean and half width of its footing. */
  a: number;
  b: number;
  /** Unit direction it leans in. */
  dirX: number;
  dirZ: number;
  /** Tip above the ground. */
  height: number;
}

export type TrunkKind = 'spar' | 'forked' | 'snapped' | 'fallen';

/** One burned tree. A fallen one lies from (x, z) along `yaw`, `height` meters long. */
export interface Trunk {
  x: number;
  z: number;
  kind: TrunkKind;
  height: number;
  radius: number;
  yaw: number;
  /** Radians off upright. */
  lean: number;
}

/** What a landform says about one point. */
export interface LandPoint {
  height: number;
  /** Multiplies the rolling hills here. */
  swell: number;
  /** 0-1, 1 in the river bed. */
  river: number;
  biomes: BiomeWeights;
}

/**
 * The one big shape a place is built around. It decides the ground, the river, and where the breach, the Obelisk
 * and the road go; the seed only varies it. A place without one scatters everything over open country.
 */
export interface Landform {
  readonly spawn: Vec2;
  readonly obelisk: Vec2;
  /** Points the road passes on its way from the breach to the foot of the Obelisk's hill. */
  readonly road: Vec2[];
  readonly prows: Prow[];
  at(x: number, z: number): LandPoint;
  /** Clearance the rock walls must leave for this landform, like `KeepOpenFn`. */
  keepOpen(x: number, z: number): number;
  /** How well a POI sits here, or null where it cannot. */
  siteScore(poi: PoiId, x: number, z: number, radius: number): number | null;
  /** Runs once POIs and road are placed. `free` is the clearance to all of them. */
  placeProws(layout: ObeliskPathLayout, free: (x: number, z: number) => number): void;
  /** Its forest, if it is one. Only asked for once a map is really built. */
  placeTrunks?(free: (x: number, z: number) => number): Trunk[];
}

export interface Place {
  id: PlaceId;
  /** Only shown in Dev Mode. */
  name: string;
  terrain: TerrainShape;
  pois: readonly PoiId[];
  createLand: ((seed: number, params: WorldParams, terrain: TerrainShape) => Landform) | null;
  /** Multipliers on the F1 World panel's rock wall coverage and trees, and on the atmosphere's fog. */
  walls: number;
  trees: number;
  fog: number;
  /** Multipliers on the mist banks' opacity and height. */
  mist: number;
  mistHeight: number;
  /** Color of burned ground. Left out, it is the usual dark brown. */
  ash?: string;
  /** Tint of the road. */
  roadColor?: string;
  /** Most ember beds on the map, and whether they only smolder in shell craters. */
  embers: number;
  embersInCraters: boolean;
  /** Meters above the water where ash starts to cover the ground, and how much farther up it is complete. */
  ashFrom: number;
  ashRange: number;
}

const ALL_POIS: readonly PoiId[] = ['megaStatues', 'radarArray', 'battleLine', 'crashedAirship', 'bombedTemple', 'hangingTree', 'trainDepot'];

/**
 * Every kind of map a run can take place on. Each starts from one big shape no other place has, and must pass
 * three tests: you can name it from the first look through the breach, you fight differently there, and it has
 * one big thing found nowhere else.
 */
export const PLACES: Record<PlaceId, Place> = {
  /** Wide open country scarred by war, with long rock walls. */
  battlefield: {
    id: 'battlefield',
    name: 'Battlefield',
    terrain: TERRAIN,
    pois: ALL_POIS,
    createLand: null,
    walls: 1,
    trees: 1,
    fog: 1,
    mist: 1,
    mistHeight: 1,
    embers: 8,
    embersInCraters: true,
    ashFrom: 3.2,
    ashRange: 8.5,
  },
  /** The breach opens high above a river valley, and slabs of rock lean over it. */
  valley: {
    id: 'valley',
    name: 'Valley',
    terrain: {
      ...TERRAIN,
      swellHeight: 3.2,
      wallMaxLength: 58,
      wallMinPeak: 16,
      wallMaxPeak: 36,
      // Low enough for the leaning slabs to stand against the sky
      rimPeak: 40,
      poiMargin: 10,
      spawnClear: 60,
      sightlineMargin: 7,
    },
    pois: ['radarArray', 'crashedAirship', 'bombedTemple', 'hangingTree'],
    createLand: (seed, params, terrain) => new ValleyLand(seed, params, terrain),
    walls: 0.28,
    trees: 0.4,
    fog: 0.42,
    mist: 0.55,
    mistHeight: 0.6,
    embers: 8,
    embersInCraters: true,
    ashFrom: 24,
    ashRange: 18,
  },
  /** Black trunks on pale ash, and one straight cut through them to the Obelisk. */
  forest: {
    id: 'forest',
    name: 'Burned Forest',
    terrain: {
      ...TERRAIN,
      swellHeight: 1.6,
      rimPeak: 58,
      // Here these margins are for the trees
      roadLane: 7,
      spurLane: 7,
      poiMargin: 6,
      obeliskClear: 84,
      spawnClear: 12,
      sightlineMargin: 0,
    },
    pois: ['battleLine', 'trainDepot', 'bombedTemple', 'hangingTree'],
    createLand: (seed, params) => new ForestLand(seed, params),
    // The trees do what walls do elsewhere
    walls: 0,
    trees: 0,
    fog: 1,
    mist: 0.6,
    mistHeight: 0.5,
    ash: '#d8d6d2',
    roadColor: '#8fa3ac',
    embers: 26,
    embersInCraters: false,
    ashFrom: -6,
    ashRange: 8,
  },
};

export const PLACE_IDS = Object.keys(PLACES) as PlaceId[];

/** A random place, never `last` again. */
export function rollPlace(last: PlaceId | null): PlaceId {
  const options = PLACE_IDS.filter((id) => id !== last);
  return options[Math.floor(Math.random() * options.length)];
}

export function rollSeed(): string {
  return `fb-${Math.random().toString(36).slice(2, 8)}`;
}
