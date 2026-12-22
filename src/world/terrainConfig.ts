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
