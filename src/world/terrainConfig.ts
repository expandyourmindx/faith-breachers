/**
 * Shape of the world: calm ground, a few huge rock walls. Distances are meters.
 * Overall amounts are sliders in the F1 World panel (`WorldParams`: wallCoverage, wallHeight,
 * groundRelief, warScars); this file holds the finer proportions.
 */
export const TERRAIN = {
  // Rolling ground
  swellFrequency: 0.0075,
  swellHeight: 2.6,
  /** Lifts everything clear of the water, so only the creeks are wet. */
  baseLift: 0.9,
  detailHeight: 0.22,
  /** Height noise runs through a wide ramp here, so banks stay gentle enough to run down. */
  riverBankInner: 0.02,
  riverBankOuter: 0.2,
  riverDepth: 1.3,

  // Battlefields: trenches and craters only where the trench biome really dominates
  battlefieldFrom: 0.5,
  battlefieldTo: 0.8,
  trenchDepth: 1.9,
  trenchSpacing: 0.011,
  trenchInner: 0.012,
  trenchOuter: 0.052,
  craterChance: 0.36,
  craterMinRadius: 3.6,
  craterRadiusRange: 5.2,
  craterMinDepth: 0.9,
  craterDepthRange: 0.9,

  // Rock walls
  /** Half lengths. The big ones are long curved ridges, the small ones lone outcrops. */
  wallMaxLength: 112,
  wallMinLength: 20,
  /** Width as a fraction of length, for the longest and the shortest walls. */
  wallMinAspect: 0.24,
  wallMaxAspect: 0.68,
  /** How far a ridge may bow sideways, as a fraction of its length. */
  wallMaxBend: 0.42,
  wallMinPeak: 24,
  wallMaxPeak: 78,
  /** Distance inward over which the cliff face rises. */
  wallFaceDepth: 9,
  /** Buttresses: how far the outline is pushed in and out. */
  wallOutlineWarp: 6,
  /** Loose slope at the foot of each wall. */
  wallTalusWidth: 7,
  wallTalusHeight: 1.3,
  /** Open space between two walls. Wide enough to dash through a horde. */
  wallGap: 27,
  /** Share of a leaning slab's height that its rock footing reaches. */
  prowFooting: 0.36,
  roadLane: 26,
  spurLane: 17,
  poiMargin: 16,
  obeliskClear: 104,
  spawnClear: 84,
  /** Extra width on each side of the spawn-to-Obelisk view. */
  sightlineMargin: 24,
  rimRadius: 436,
  rimPeak: 84,
};

/** Every place has its own set of these, see `places.ts`. */
export type TerrainShape = typeof TERRAIN;

/** The valley: a river canyon with walkable sides, the breach on a shelf above it. Pairs are [least, most], by seed. */
export const VALLEY = {
  /** Distance of the breach and the Obelisk from the middle of the map, on opposite sides. */
  spawnRadius: 338,
  obeliskRadius: 192,
  /** Height of the uplands above the valley floor. The Obelisk must stay visible above the shelf's edge. */
  depth: [32, 40],
  /** From the river to the foot of the slopes, and the slopes' own width. Depth over width sets how steep they are. */
  floorHalfWidth: [48, 64],
  slopeWidth: [112, 135],
  /** Folds in the slopes: how far they push in and out. */
  slopeFolds: 15,
  /** Floor above the water beside the river, and how much it rises toward the slopes. */
  floorHeight: 1.3,
  floorRise: 2.6,
  riverHalfWidth: 6.5,
  /** From the middle of the river to dry floor. Wide, or running through it feels like hitting a curb. */
  riverBank: 25,
  riverDepth: 1.2,
  /** How far ahead of the breach the river turns toward the Obelisk. Closer brings the drop closer to the breach. */
  riverNear: [136, 154],
  /** How far the river swings to either side of the line from the breach to the Obelisk. */
  riverSwing: [22, 42],
  /** The river passes the Obelisk at this distance, and the valley opens into a bowl around it. */
  riverPassObelisk: 128,
  bowlInner: 105,
  bowlOuter: 215,
  /** Gap between the road and the river where they run side by side. */
  roadBesideRiver: 44,
  /** Most the ground may rise or fall between the middle of a POI and this far out, where its flat pad ends. */
  siteMaxRise: 12,
  siteEdge: 66,
  /** Half angle of the view from the shelf that ordinary rock walls stay out of, and how far it reaches. */
  viewHalfAngleDeg: 38,
  viewLength: 330,

  prowCount: [6, 8],
  prowHeight: [58, 86],
  prowLength: [23, 33],
  prowWidth: [12, 16],
  prowGap: 78,
  /** The first two frame the Obelisk: how far along the way there they stand, and how far to the side. */
  gateAlong: [0.52, 0.7],
  gateSide: [46, 62],
};

/** The burned forest. Pairs are [least, most], by seed or by tree. */
export const FOREST = {
  spawnRadius: 325,
  obeliskRadius: 190,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.35],
  /** Gentle hollows and rises, in meters. */
  groundHeight: 4.2,
  foldFrequency: 0.0045,
  foldHeight: 3.4,
  /** Share of the way the road follows the straight cut, and how far it then swings to either side. */
  roadStraight: 0.2,
  roadSwing: [48, 74],

  /** Open lanes winding through the trees. A lower frequency makes wider loops. */
  laneFrequency: 0.0088,
  laneHalfWidth: 6.5,
  /** Least distance between two trunks. Below about 4 a sprinting player starts to catch on them. */
  trunkGap: 4.7,
  /** Spots tried for a tree. More of them fill the gaps better. */
  tries: 34000,
  /** Trees this close to the straight cut are taller, whole and closer together, so it reads as a cut. */
  cutEdge: 42,
  cutTries: 5000,
  cutTaller: 1.2,
  /** How far the forest goes on past the edge of the playable ground. */
  pastTheEdge: 14,
  trunkHeight: [17, 31],
  /** Below 0.9, or the sound and light checks take trees for buildings. */
  trunkRadius: [0.34, 0.68],
  lean: 0.05,
  leaningShare: 0.06,
  leanFar: [0.16, 0.34],

  /** Patches where the forest is broken down to stumps, and how many of those are missing too. */
  patchFrequency: 0.0075,
  brokenFrom: 0.28,
  brokenTo: 0.46,
  brokenThinning: 0.4,
  snappedShare: 0.2,
  snappedHeight: [2.4, 11],
  fallenShare: 0.05,
  fallenShareBroken: 0.4,
  fallenLength: [7, 15],
  fallenRadius: [0.24, 0.36],
};
