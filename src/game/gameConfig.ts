/**
 * Centralized gameplay tuning for the run loop. Never hardcode these numbers in systems:
 * add a key here, give it a slider in GAMEPLAY_SLIDERS, and it shows up in the Dev Mode panel.
 *
 * Load order (later wins): DEFAULT_GAMEPLAY_CONFIG -> savedGameplay.json -> localStorage.
 */
export interface GameplayConfig {
  // Obelisk altar & holdout
  altarInteractRadius: number;
  captureDuration: number; // seconds inside the ring for 0 -> 100%
  captureDecayMultiplier: number; // decay speed outside the ring, relative to charge speed
  captureRingRadius: number;
  // Holdout surge (layered on top of the enemy config's own hunt spawnRate / maxAlive)
  surgeInitialCount: number;
  surgeSpawnRate: number; // extra spawns per second
  surgeMaxAlive: number;
  // Relic
  relicPickupDelay: number; // seconds the relic stays untouchable after the lightning strike
  relicPickupRadius: number; // walk-over pickup
  relicInteractRadius: number; // [E] pickup
  // Exit breach
  exitBreachMinDist: number;
  exitBreachMaxDist: number;
  exitBreachRadius: number; // channel zone
  exitBreachClearance: number; // required prop-free radius around the breach
  extractionChannelDuration: number;
  extractionDecayMultiplier: number;
  // Run
  exploreEnemyPatrols: boolean; // seed POI patrols at run start
  starterWeaponId: string;
  baseXpToNextLevel: number; // XP bar denominator until the upgrade draft lands
}

export const DEFAULT_GAMEPLAY_CONFIG: GameplayConfig = {
  altarInteractRadius: 5,
  captureDuration: 50,
  captureDecayMultiplier: 0.5,
  captureRingRadius: 13,
  surgeInitialCount: 12,
  surgeSpawnRate: 1.5,
  surgeMaxAlive: 80,
  relicPickupDelay: 1.25,
  relicPickupRadius: 3.2,
  relicInteractRadius: 6,
  exitBreachMinDist: 120,
  exitBreachMaxDist: 200,
  exitBreachRadius: 4.5,
  exitBreachClearance: 6,
  extractionChannelDuration: 3.0,
  extractionDecayMultiplier: 2.0,
  exploreEnemyPatrols: true,
  starterWeaponId: 'mannlicher_m1896',
  baseXpToNextLevel: 100,
};

type NumericKey = {
  [K in keyof GameplayConfig]: GameplayConfig[K] extends number ? K : never;
}[keyof GameplayConfig];

export interface GameplaySlider {
  folder: string;
  key: NumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

/** Drives the Dev Mode lil-gui panel. */
export const GAMEPLAY_SLIDERS: GameplaySlider[] = [
  { folder: 'Obelisk Holdout', key: 'captureDuration', label: 'Capture (s)', min: 1, max: 180, step: 1 },
  { folder: 'Obelisk Holdout', key: 'captureDecayMultiplier', label: 'Decay ×', min: 0, max: 4, step: 0.05 },
  { folder: 'Obelisk Holdout', key: 'captureRingRadius', label: 'Ring radius', min: 4, max: 30, step: 0.5 },
  { folder: 'Obelisk Holdout', key: 'altarInteractRadius', label: 'Altar [E] radius', min: 2.5, max: 12, step: 0.25 },
  { folder: 'Holdout Surge', key: 'surgeInitialCount', label: 'Opening wave', min: 0, max: 80, step: 1 },
  { folder: 'Holdout Surge', key: 'surgeSpawnRate', label: 'Extra spawns/s', min: 0, max: 12, step: 0.1 },
  { folder: 'Holdout Surge', key: 'surgeMaxAlive', label: 'Max alive', min: 1, max: 300, step: 1 },
  { folder: 'Relic', key: 'relicPickupDelay', label: 'Pickup delay (s)', min: 0, max: 5, step: 0.05 },
  { folder: 'Relic', key: 'relicPickupRadius', label: 'Walk-over radius', min: 2.5, max: 10, step: 0.1 },
  { folder: 'Relic', key: 'relicInteractRadius', label: '[E] radius', min: 2.5, max: 14, step: 0.1 },
  { folder: 'Exit Breach', key: 'exitBreachMinDist', label: 'Min distance', min: 40, max: 400, step: 5 },
  { folder: 'Exit Breach', key: 'exitBreachMaxDist', label: 'Max distance', min: 40, max: 400, step: 5 },
  { folder: 'Exit Breach', key: 'exitBreachRadius', label: 'Channel radius', min: 2, max: 12, step: 0.25 },
  { folder: 'Exit Breach', key: 'exitBreachClearance', label: 'Prop clearance', min: 2, max: 15, step: 0.5 },
  { folder: 'Exit Breach', key: 'extractionChannelDuration', label: 'Channel (s)', min: 0.5, max: 20, step: 0.1 },
  { folder: 'Exit Breach', key: 'extractionDecayMultiplier', label: 'Decay ×', min: 0, max: 10, step: 0.1 },
  { folder: 'Run', key: 'baseXpToNextLevel', label: 'XP to level 2', min: 1, max: 1000, step: 1 },
];
