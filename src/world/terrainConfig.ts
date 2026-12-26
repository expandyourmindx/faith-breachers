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
  /** Lowest the road runs, measured from the water. Above 0 it becomes a causeway wherever the ground is flooded. */
  roadAboveWater: -0.5,
  /** Where rock fills the land (`RockMass`): anything thinner than twice this is left out. */
  massMinHalf: 9,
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

/** The red bog. Pairs are [least, most], by seed. */
export const BOG = {
  spawnRadius: 330,
  obeliskRadius: 188,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.35],

  /** Moss above the water, and the bed of the pools below it. */
  mossHeight: 1.15,
  poolDepth: 1.1,
  /** Lower makes bigger pools, farther apart. */
  poolFrequency: 0.0078,
  /** Noise values between which a pool turns into firm moss. Wide, or its bank feels like a curb. */
  poolFrom: -0.24,
  poolTo: 0.16,

  /** The rise the breach stands on, so the water ahead shows as a sheet and not as a thin line. */
  knollFlat: 16,
  knollRadius: 74,
  knollHeight: 4.2,

  /** The lake between the breach and the Obelisk that mirrors it. */
  lakeHalfWidth: [30, 60],
  lakeFrom: 62,
  /** Meters before the Obelisk where it ends. */
  lakeEnd: 108,
  shoreFrequency: 0.013,
  lakeCut: 0.95,

  /** The road beside the lake: share of the way, and meters to the side. */
  road: [[0.16, [40, 50]], [0.4, [70, 92]], [0.66, [44, 64]]] as Array<[number, number[]]>,

  /** The line of pylons on the other shore: meters off the line of sight at the breach and at the Obelisk. */
  pylonStart: [44, 56],
  pylonEnd: [58, 78],
  /** First one, the gap between them, and how far the line goes on past the Obelisk. */
  pylonFrom: 52,
  pylonGap: 74,
  pylonPast: 180,
  /** None stands farther out than this from the middle of the map, or closer to a road or POI. */
  pylonEdge: 418,
  pylonFoot: 7,
  pylonHeight: [46, 56],
  pylonLeaning: 0.3,
  pylonLeanFar: [0.08, 0.17],
};

/** The canyons. Pairs are [least, most], by seed or by mesa. */
export const CANYONS = {
  spawnRadius: 325,
  obeliskRadius: 185,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.35],
  floorHeight: 3.4,
  /** The road sways down the gorge: share of the way, and meters to the side. */
  road: [[0.2, 7], [0.42, -9], [0.64, 8]],

  /** Middles of the mesas: along the gorge in facing pairs, elsewhere anywhere at least `siteGap` apart. */
  pairFrom: 34,
  pairEnd: 120,
  pairGap: [94, 116],
  pairOffset: [62, 74],
  siteGap: 102,
  tries: 7000,
  sitesTo: 540,
  /** Half the width of a canyon. Much less than 14 and nobody gets past a crowd. */
  halfWidth: [12.5, 18],
  /** How far the canyons swing. */
  winding: 17,
  windingFrequency: 0.0085,
  /** Mesas end here, and an open ring leads around them all, so no canyon is a dead end. */
  ringInner: 400,

  peak: [42, 72],
  /** Height of the ledge, as a share of the cliff, its width, and how deep each of the two cliffs is. */
  shelf: [0.45, 0.68],
  ledge: 5,
  cliff: 4.2,
  topRoughness: 3.2,
  /** Broken crowns on some tops: how far in from the edge, and how tall. */
  crownFrom: 17,
  crownHeight: 15,

  /** The great arch: where along the gorge, and the room left between it and the Obelisk's tip. */
  greatArchAt: [96, 170],
  greatArchReach: 60,
  greatArchRoom: 5,
  greatArchThick: 13,
  greatArchWidth: 17,
  obeliskTop: 216,
  /** How deep in the rock an arch has its feet. */
  archRoot: 9,
  bridges: 7,
  bridgeSpan: 74,
  bridgeGap: 95,
  bridgeUnder: [19, 32],
  bridgeThick: [5, 9],
  bridgeWidth: [7, 12],
};

/** The caves. Pairs are [least, most], by seed or by column. */
export const CAVES = {
  spawnRadius: 325,
  obeliskRadius: 185,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.35],
  road: [[0.2, 12], [0.42, -14], [0.64, 12]],

  /** Cells of the halls, and how many are solid rock. Two solid ones side by side leave a tunnel between them. */
  siteGap: 88,
  tries: 6000,
  sitesTo: 520,
  solidShare: 0.42,
  tunnelHalf: 13,
  winding: 20,
  windingFrequency: 0.011,
  /** Solid cells end here, so an open ring leads around them. */
  ringInner: 402,
  /** Solid cells keep this far from the middle of the nave. */
  naveClear: 105,

  /** Columns along the nave, in pairs, and everywhere else. The gap is from rock to rock. */
  pairFrom: 56,
  pairEnd: 118,
  pairGap: [58, 74],
  pairOffset: [46, 56],
  pairRadius: [8, 13],
  columnTries: 5000,
  columnRadius: [5, 10.5],
  columnGap: 27,
  wallSlope: 4.5,

  /** Height of the halls, and of the nave at the breach. From there it follows the line of sight to the Obelisk's tip. */
  hall: [21, 40],
  naveLow: 44,
  naveRoom: 24,
  naveHalf: 46,
  obeliskTop: 218,
  domeRadius: 150,
  domeHeight: 236,
  /** Share of the height at which the roof leaves the rock, and how far out it reaches its full height. */
  spring: 0.3,
  archReach: 9,
  roofRough: 2.4,
  lowest: 7.5,
  poiDome: 46,
  wreckDome: 74,

  /** Holes to the sky: their radius, how far the rock goes on up around them, and how wide the edge bends upwards. */
  shaftRadius: 36,
  shaftUp: 90,
  shaftLip: 13,
  wreckHole: 21,
  cracks: 4,
  crackRadius: [5, 9],
  shaftLight: 0.34,

  floorHeight: 1.5,
  sill: 1.6,
  poolDepth: 0.8,
  poolFrequency: 0.0125,
  poolFrom: -0.42,
  poolTo: -0.1,

  /** Stone hanging from the roof. */
  stalactites: 1500,
  stalactiteLength: [2.5, 30],
};

/** The dead city. Pairs are [least, most], by seed or by building. */
export const CITY = {
  spawnRadius: 330,
  obeliskRadius: 180,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.3],
  road: [[0.25, 6], [0.5, -6], [0.72, 5]],
  /** The city climbs this far towards the Obelisk. */
  rise: 13,
  floorHeight: 1.4,

  /** Half widths. Streets lead out from the square around the Obelisk like spokes, ring roads cross them. */
  square: 99,
  avenueHalf: 23,
  spokeHalf: 7.5,
  ringHalf: [6.5, 8.5],
  blockDepth: [30, 48],
  /** A block longer than this gets a street through its middle, all the way out. */
  blockLength: 104,
  /** No houses beyond, so a road leads all the way around under the cliffs. */
  edge: 404,

  houseWidth: [14, 25],
  /** Pieces of a house cut by a square or a road are kept down to this size. */
  leastWidth: 8,
  height: [13, 34],
  avenueHeight: [24, 40],
  /** Shares of the houses. The rest are plain blocks. */
  ruinShare: 0.24,
  ribbedShare: 0.17,
  gableShare: 0.16,
  setbackShare: 0.16,
  towers: 7,
  towerHeight: [72, 118],
  towerGap: 105,
  /** Meters from the avenue's middle to the nearest tower. */
  towerClear: 42,

  /** The cliffs around it. */
  cliffs: [62, 118],
  cliffSlope: 13,
  rubble: 900,
};

/** The trench front. Pairs are [least, most], by seed or by trench. */
export const FRONT = {
  spawnRadius: 325,
  obeliskRadius: 185,
  /** Radians the Obelisk sits off the far side of the map. */
  obeliskTurn: [0, 0.35],
  road: [[0.2, 16], [0.42, -18], [0.66, 14]],
  groundHeight: 4.6,
  /** The breach stands on a rise: how high, and from where to where it runs out. */
  rise: 18,
  riseReach: [30, 126],

  /** Share of the way to the Obelisk at which the front lines cross it, and how far they wander. */
  lines: [0.27, 0.46, 0.65],
  /** One more behind the Obelisk, in meters past it. */
  lastLine: 118,
  wander: 26,
  /** Fire bays: length of a step along the line, and how far it jumps sideways. */
  bay: [15, 23],
  bayDepth: 8,
  /** Meters between two trenches that lead from line to line. */
  linkGap: [105, 150],

  /** Half the floor, the depth, and how far out a wall leans. Steep enough to stop Hosts, not a player at `maxSlopeAngleDeg`. */
  floorHalf: 2.7,
  depth: 3,
  lean: 2.9,
  /** Ramps: meters between two, how far one reaches, and its slope's length. */
  rampGap: [62, 88],
  rampReach: 8,
  rampRun: 10,

  /** Low ridges around it, so the sky stays wide. */
  ridges: [26, 52],
  ridgeSlope: 16,
  /** Share of the parapets with bags on them. */
  bagShare: 0.86,
  /** Meters along a trench between two lamps, and how far in front of the lines the wire stands. */
  lampGap: 22,
  wireOut: 7.5,
};

/** The Roadside Graves, the first stop of every run. Meters. */
export const GRAVES = {
  radius: 13,
  /** How far along the road it may lie, nearest first, and how far beside it. */
  along: [66, 138],
  offRoad: [21, 37],
  /** From the middle of any POI, so no two crates' rings touch. */
  fromPois: 70,
  /** It faces the road this much closer to the breach. */
  turnBack: 16,
  aboveWater: 0.9,
  /** Over this distance its flat ground meets the land around it. */
  slope: 9,
  /** What walls, trees and trenches keep off its edge. */
  margin: 4,
} as const;
