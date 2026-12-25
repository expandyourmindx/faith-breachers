import { BogLand } from './bog';
import type { ObeliskPathLayout, Vec2 } from './obeliskPath';
import { CanyonLand } from './canyons';
import type { WorldSampler } from './biomes';
import { CaveLand } from './caves';
import { CityLand } from './city';
import { ForestLand } from './forest';
import { FrontLand } from './front';
import type { KeepOpenFn, Walls } from './rockWalls';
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

/** One steel pylon of a power line. Neighbours in the list are linked by cables. */
export interface Pylon {
  x: number;
  z: number;
  height: number;
  /** Its arms lie across this direction. */
  yaw: number;
  /** Radians off upright, and the horizontal axis it tips over. */
  lean: number;
  leanYaw: number;
}

/** A bridge of standing rock between two cliffs. Its feet are inside them. */
export interface Arch {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Highest point of its underside above the ground, how much lower that is at the feet, and the rock on top of it. */
  under: number;
  rise: number;
  thick: number;
  width: number;
}

/** A straight piece of a trench, along its middle. */
export interface TrenchPiece {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Part of a line, with wire in front of it. Its left side faces the breach. */
  line: boolean;
}

export type HouseStyle = 'block' | 'setback' | 'gable' | 'ribbed' | 'ruin' | 'tower';

/** A house of a dead city. `angle` is the direction from the Obelisk to it, which its depth lies along. */
export interface House {
  x: number;
  z: number;
  angle: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
  style: HouseStyle;
  /** 0 to 1, picks its color and other small things. */
  tone: number;
}

/** A hole in the roof of a cave. The rock goes on `up` meters around it, like a chimney. */
export interface Hole {
  x: number;
  z: number;
  radius: number;
  up: number;
}

/** What a landform says about one point. */
export interface LandPoint {
  height: number;
  /** Multiplies the rolling hills here. */
  swell: number;
  /** 0-1, 1 in the river bed. */
  river: number;
  biomes: BiomeWeights;
  /** 0-1, how far down a trench of its own reaches here. */
  trench?: number;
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
  readonly pylons?: Pylon[];
  at(x: number, z: number): LandPoint;
  /** Clearance the rock walls must leave for this landform, like `KeepOpenFn`. */
  keepOpen(x: number, z: number): number;
  /** How well a POI sits here, or null where it cannot. */
  siteScore(poi: PoiId, x: number, z: number, radius: number): number | null;
  /** Runs once POIs and road are placed. `free` is the clearance to all of them. */
  placeProws(layout: ObeliskPathLayout, free: (x: number, z: number) => number): void;
  /**
   * Rock that fills the land and leaves only ways between it, see `RockMass`: meters inside it, negative in the open.
   * `rockHeight` is how far it rises `depth` meters in from its edge.
   */
  rock?(x: number, z: number): number;
  rockHeight?(x: number, z: number, depth: number): number;
  readonly arches?: Arch[];
  /** Runs once the rock stands. */
  finish?(walls: Walls, free: KeepOpenFn, sampler: WorldSampler): void;
  /** Height of the roof above the water, for a place under the ground. `distance` is that to the nearest rock. */
  roof?(x: number, z: number, distance: number): number;
  readonly holes?: Hole[];
  readonly houses?: House[];
  readonly trenches?: TrenchPiece[];
  /** Beams across a trench with a lamp on each. */
  readonly beams?: Array<{ x: number; z: number; yaw: number }>;
  /** Share of their full depth at (x, z). */
  trench?(x: number, z: number): number;
  /** For trenches: what a Host stands on, `FLOOR` to `RAMP` in `front.ts`. It cannot climb from a lower one to a higher. */
  footing?(x: number, z: number): number;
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
  /** Flooded ground: grass and telegraph poles stand in shallow water too. */
  flooded?: boolean;
  /** Cushions of moss per chunk of the map, on dry ground. The grass then keeps to the water's edge. */
  moss?: number;
  /** Color of red ground. Left out, it is the usual dark red. */
  tundra?: string;
  /** Colors of the layers in the cliffs, from the pale to the dark one. */
  strata?: readonly [string, string];
  /** 0-1: how much darker the ground gets at the foot of rock. */
  shade?: number;
  /** What lights the road and the trails, instead of telegraph poles: lanterns on posts, or candles on the ground. */
  lights?: 'lanterns' | 'candles';
  /** Stone slabs instead of open ground. */
  paved?: boolean;
  /** Multiplies the mood's fill light, which comes from the sky. */
  fill?: number;
  /** Multiplies the black shards at the foot of rock. */
  shards?: number;
  /** Multiplies the grass. */
  grass: number;
  /** 0-1: how still the water lies. At 1 it mirrors the sky, the Obelisk and the pylons. */
  mirror: number;
  /** Meters above the water where ash starts to cover the ground, and how much farther up it is complete. */
  ashFrom: number;
  ashRange: number;
}


/**
 * Every kind of map a run can take place on. Each starts from one big shape no other place has, and must pass
 * three tests: you can name it from the first look through the breach, you fight differently there, and it has
 * one big thing found nowhere else.
 */
export const PLACES: Record<PlaceId, Place> = {
  /** Wide open country scarred by war, with long rock walls. */
  battlefield: {
    id: 'battlefield',
    name: 'Trench Front',
    terrain: {
      ...TERRAIN,
      swellHeight: 1.1,
      craterChance: 0.5,
      roadLane: 6,
      spurLane: 6,
      poiMargin: 5,
      obeliskClear: 92,
      spawnClear: 60,
      sightlineMargin: -8,
    },
    pois: ['megaStatues', 'battleLine', 'trainDepot', 'crashedAirship'],
    createLand: (seed, params) => new FrontLand(seed, params),
    walls: 0,
    trees: 0.45,
    fog: 0.5,
    mist: 0.5,
    mistHeight: 0.6,
    embers: 8,
    embersInCraters: true,
    grass: 0.5,
    mirror: 0,
    ash: '#b3a28c',
    roadColor: '#84776a',
    fill: 1.9,
    // Ash on the plain, wet mud down in the trenches
    ashFrom: 1.4,
    ashRange: 7,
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
    grass: 1,
    mirror: 0,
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
    grass: 1,
    mirror: 0,
    ashFrom: -6,
    ashRange: 8,
  },
  /** Flat red moss and still black water that mirrors the Obelisk. No cover, but water slows the horde. */
  bog: {
    id: 'bog',
    name: 'Red Bog',
    terrain: {
      ...TERRAIN,
      swellHeight: 0.5,
      detailHeight: 0.16,
      // Low, so the plain seems to go on forever
      rimPeak: 15,
      roadAboveWater: 0.85,
      // Here these margins are for the pylons
      roadLane: 6,
      spurLane: 4,
      poiMargin: 8,
      obeliskClear: 60,
      spawnClear: 34,
      sightlineMargin: 3,
    },
    pois: ['radarArray', 'battleLine', 'crashedAirship', 'trainDepot'],
    createLand: (seed, params) => new BogLand(seed, params),
    walls: 0,
    trees: 0.3,
    fog: 0.5,
    mist: 0.5,
    mistHeight: 0.35,
    embers: 0,
    embersInCraters: true,
    flooded: true,
    moss: 1200,
    tundra: '#a8352a',
    grass: 8,
    mirror: 1,
    ashFrom: 24,
    ashRange: 18,
  },
  /** Red mesas and the canyons between them. The horde can only come down those. */
  canyons: {
    id: 'canyons',
    name: 'Canyons',
    terrain: {
      ...TERRAIN,
      swellHeight: 1.7,
      wallOutlineWarp: 4,
      wallTalusWidth: 7,
      wallTalusHeight: 1.5,
      roadLane: 13,
      spurLane: 12,
      poiMargin: 9,
      massMinHalf: 13,
      obeliskClear: 97,
      spawnClear: 40,
      sightlineMargin: 7,
    },
    pois: ['radarArray', 'bombedTemple', 'crashedAirship'],
    createLand: (seed, params) => new CanyonLand(seed, params),
    walls: 0,
    trees: 0.2,
    fog: 0.6,
    mist: 0.5,
    mistHeight: 0.5,
    ash: '#d06a45',
    roadColor: '#d8603a',
    embers: 0,
    embersInCraters: true,
    strata: ['#f0a070', '#8c4430'],
    shade: 0.45,
    lights: 'lanterns',
    shards: 0.25,
    grass: 0,
    mirror: 0,
    ashFrom: 400,
    ashRange: 18,
  },
  /** Halls held up by columns, and a roof the Obelisk has broken through. */
  caves: {
    id: 'caves',
    name: 'Caves',
    terrain: {
      ...TERRAIN,
      swellHeight: 0.7,
      wallOutlineWarp: 2.2,
      wallTalusWidth: 5,
      wallTalusHeight: 1.3,
      massMinHalf: 3.6,
      roadLane: 12,
      spurLane: 12,
      poiMargin: 8,
      obeliskClear: 96,
      spawnClear: 38,
      sightlineMargin: 16,
      roadAboveWater: 0.7,
    },
    pois: ['crashedAirship', 'bombedTemple', 'hangingTree'],
    createLand: (seed, params) => new CaveLand(seed, params),
    walls: 0,
    trees: 0,
    fog: 0.75,
    mist: 0.4,
    mistHeight: 1,
    ash: '#9c8272',
    roadColor: '#c0a68c',
    embers: 0,
    embersInCraters: true,
    shade: 0.4,
    lights: 'candles',
    fill: 2.1,
    shards: 0.35,
    grass: 0,
    mirror: 0.9,
    ashFrom: 400,
    ashRange: 18,
  },
  /** Streets that all lead to the Obelisk like the spokes of a wheel, between houses in a gorge. */
  city: {
    id: 'city',
    name: 'Dead City',
    terrain: {
      ...TERRAIN,
      swellHeight: 0.25,
      detailHeight: 0.1,
      wallOutlineWarp: 0,
      wallTalusWidth: 1,
      wallTalusHeight: 0,
      massMinHalf: 3.5,
      roadLane: 8,
      spurLane: 9,
      poiMargin: 4,
      obeliskClear: 97,
      spawnClear: 36,
      sightlineMargin: 1.5,
    },
    pois: ['bombedTemple', 'hangingTree', 'radarArray'],
    createLand: (seed, params) => new CityLand(seed, params),
    walls: 0,
    trees: 0,
    fog: 0.7,
    mist: 0.3,
    mistHeight: 1.2,
    ash: '#a08478',
    roadColor: '#a89488',
    embers: 14,
    embersInCraters: false,
    paved: true,
    fill: 1.7,
    shards: 0,
    grass: 0,
    mirror: 0,
    ashFrom: 400,
    ashRange: 18,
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
