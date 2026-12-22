/**
 * Centralized gameplay tuning for the run loop. Never hardcode these numbers in systems:
 * add a key here, give it a slider in GAMEPLAY_SLIDERS, and it shows up in the Dev Mode panel.
 *
 * Load order (later wins): DEFAULT_GAMEPLAY_CONFIG -> savedGameplay.json -> localStorage.
 * After changing weapon, upgrade, XP or enemy numbers, run `npm run sim` to check the balance.
 */
export const DEFAULT_GAMEPLAY_CONFIG = {
  // Obelisk altar & holdout
  altarInteractRadius: 5,
  captureDuration: 50, // seconds inside the ring for 0 -> 100%
  captureDecayMultiplier: 0.5, // decay speed outside the ring, relative to charge speed
  captureRingRadius: 13,
  // Relic
  relicPickupDelay: 1.25, // seconds the relic stays untouchable after the lightning strike
  relicPickupRadius: 3.2, // walk-over pickup
  relicInteractRadius: 6, // [E] pickup
  // Exit breach
  exitBreachMinDist: 120,
  exitBreachMaxDist: 200,
  exitBreachRadius: 4.5, // channel zone
  exitBreachClearance: 6, // required prop-free radius around the breach
  extractionChannelDuration: 3.0,
  extractionDecayMultiplier: 2.0,
  // Run
  playerMaxHp: 100,
  exploreEnemyPatrols: true, // seed POI patrols at run start
  starterWeaponId: 'mannlicher_m1896',

  // XP & levels. Every kill is worth 1 XP; maxLevel is the hard limit on how strong a build can get.
  maxLevel: 12,
  xpBase: 10, // kills for level 2
  xpStep: 4, // extra kills for each level after that
  levelUpHeal: 10,

  // Weapons
  pistolDamage: 15,
  pistolFireRate: 5,
  pistolMagazine: 10,
  pistolReload: 1.15,
  pistolRecoil: 1,
  smgDamage: 11,
  smgFireRate: 8,
  smgMagazine: 32,
  smgReload: 2.0,
  smgRecoil: 0.45,

  // Upgrades: bonus per pick and the most times each can be taken. Picks add up, they never multiply.
  upDamage: 0.12,
  upDamageMax: 5,
  upFireRate: 0.08,
  upFireRateMax: 4,
  upCrit: 0.08,
  upCritMax: 3,
  critMultiplier: 2,
  upReload: 0.12,
  upReloadMax: 3,
  upMagazine: 0.2,
  upMagazineMax: 3,
  upPierceMax: 2,
  pierceFalloff: 0.6, // damage kept for each further enemy a shot passes through
  upMaxHp: 15,
  upMaxHpMax: 4,
  upArmor: 0.08,
  upArmorMax: 3,
  upSpeed: 0.04,
  upSpeedMax: 3,
  upLeech: 0.4, // HP per kill
  upLeechMax: 3,
  upDashMax: 1,

  // Enemy scaling from level 1 to maxLevel (base health & damage live in the F1 enemy panel)
  enemyHpMultMax: 1.77,
  enemyDamageMultMax: 1.65,
  spawnRateMin: 0.6, // per second
  spawnRateMax: 2.4,
  aliveCapMin: 14,
  aliveCapMax: 60,
  pushDuration: 25,
  breatherDuration: 10,
  enemyLeashDistance: 130, // hunters left further behind than this rejoin near the player
  // Holdout: constant push, multiplied on top of the level scaling
  holdoutWaveMin: 6,
  holdoutWaveMax: 20,
  holdoutSpawnMult: 1.4,
  holdoutCapMult: 1.25,

  // POI crates
  poiRingRadius: 9,
  poiCaptureDuration: 20,
  poiDecayMultiplier: 0.5,
  poiWaveMin: 5,
  poiWaveMax: 14,
  poiHeal: 25,
  crateInteractRadius: 5,
  rarityWeightCommon: 60,
  rarityWeightRare: 30,
  rarityWeightRelic: 10,
  rareDamageBonus: 0.1,
  relicDamageBonus: 0.2,
  cratePistolWeight: 1, // the pistol only drops at Rare or better
  crateSmgWeight: 1,

  // Closing gas
  gasGrace: 180, // seconds before it starts to move
  gasCloseDuration: 300, // seconds to close in on the Obelisk
  gasHoldRadius: 240,
  gasExitDuration: 45, // seconds to close in on the exit once the relic is taken
  gasExitRadius: 25,
  gasDamageMin: 4, // HP per second on entering
  gasDamageMax: 10,
  gasDamageRamp: 6, // seconds inside to reach the maximum
  gasWarnDistance: 25,
};

export type GameplayConfig = typeof DEFAULT_GAMEPLAY_CONFIG;

export type NumericKey = {
  [K in keyof GameplayConfig]: GameplayConfig[K] extends number ? K : never;
}[keyof GameplayConfig];

/** 0 at level 1, 1 at maxLevel. */
export function levelProgress(cfg: GameplayConfig, level: number): number {
  return Math.max(0, Math.min(1, (level - 1) / Math.max(1, cfg.maxLevel - 1)));
}

export function scaleByLevel(cfg: GameplayConfig, level: number, atLevel1: number, atMax: number): number {
  return atLevel1 + (atMax - atLevel1) * levelProgress(cfg, level);
}

/** Kills needed to go from `level` to the next one. */
export function xpToNext(cfg: GameplayConfig, level: number): number {
  return Math.max(1, Math.round(cfg.xpBase + cfg.xpStep * (level - 1)));
}

export interface GameplaySlider {
  folder: string;
  key: NumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

const folder = (
  name: string,
  rows: Array<[key: NumericKey, label: string, min: number, max: number, step: number]>
): GameplaySlider[] => rows.map(([key, label, min, max, step]) => ({ folder: name, key, label, min, max, step }));

/** Drives the Dev Mode lil-gui panel. */
export const GAMEPLAY_SLIDERS: GameplaySlider[] = [
  ...folder('Run', [['playerMaxHp', 'Player max HP', 1, 500, 5]]),
  ...folder('XP & Levels', [
    ['maxLevel', 'Max level', 2, 30, 1],
    ['xpBase', 'Kills for level 2', 1, 100, 1],
    ['xpStep', 'Extra kills / level', 0, 30, 1],
    ['levelUpHeal', 'Level-up heal', 0, 100, 1],
  ]),
  ...folder('Weapons', [
    ['pistolDamage', 'Pistol damage', 1, 60, 0.5],
    ['pistolFireRate', 'Pistol shots/s', 1, 15, 0.1],
    ['pistolMagazine', 'Pistol magazine', 1, 60, 1],
    ['pistolReload', 'Pistol reload (s)', 0.2, 5, 0.05],
    ['pistolRecoil', 'Pistol recoil', 0, 3, 0.05],
    ['smgDamage', 'MP-18 damage', 1, 60, 0.5],
    ['smgFireRate', 'MP-18 shots/s', 1, 15, 0.1],
    ['smgMagazine', 'MP-18 magazine', 1, 100, 1],
    ['smgReload', 'MP-18 reload (s)', 0.2, 5, 0.05],
    ['smgRecoil', 'MP-18 recoil', 0, 3, 0.05],
  ]),
  ...folder('Upgrades', [
    ['upDamage', 'Damage +', 0, 0.5, 0.01],
    ['upDamageMax', 'Damage picks', 0, 10, 1],
    ['upFireRate', 'Fire rate +', 0, 0.5, 0.01],
    ['upFireRateMax', 'Fire rate picks', 0, 10, 1],
    ['upCrit', 'Crit chance +', 0, 0.5, 0.01],
    ['upCritMax', 'Crit picks', 0, 10, 1],
    ['critMultiplier', 'Crit damage ×', 1, 5, 0.1],
    ['upReload', 'Reload speed +', 0, 0.5, 0.01],
    ['upReloadMax', 'Reload picks', 0, 10, 1],
    ['upMagazine', 'Magazine +', 0, 1, 0.01],
    ['upMagazineMax', 'Magazine picks', 0, 10, 1],
    ['upPierceMax', 'Pierce picks', 0, 6, 1],
    ['pierceFalloff', 'Pierce damage kept', 0, 1, 0.05],
    ['upMaxHp', 'Max HP +', 0, 100, 1],
    ['upMaxHpMax', 'Max HP picks', 0, 10, 1],
    ['upArmor', 'Armor +', 0, 0.3, 0.01],
    ['upArmorMax', 'Armor picks', 0, 5, 1],
    ['upSpeed', 'Move speed +', 0, 0.2, 0.01],
    ['upSpeedMax', 'Move speed picks', 0, 10, 1],
    ['upLeech', 'HP per kill +', 0, 5, 0.1],
    ['upLeechMax', 'HP per kill picks', 0, 10, 1],
    ['upDashMax', 'Extra dash picks', 0, 4, 1],
  ]),
  ...folder('Enemy Scaling', [
    ['enemyHpMultMax', 'Health × at max', 1, 6, 0.01],
    ['enemyDamageMultMax', 'Damage × at max', 1, 6, 0.01],
    ['spawnRateMin', 'Spawns/s at level 1', 0, 10, 0.1],
    ['spawnRateMax', 'Spawns/s at max', 0, 10, 0.1],
    ['aliveCapMin', 'Max alive at level 1', 1, 300, 1],
    ['aliveCapMax', 'Max alive at max', 1, 300, 1],
    ['pushDuration', 'Push (s)', 1, 120, 1],
    ['breatherDuration', 'Breather (s)', 0, 60, 1],
    ['enemyLeashDistance', 'Leash distance', 85, 400, 5],
  ]),
  ...folder('Obelisk Holdout', [
    ['captureDuration', 'Capture (s)', 1, 180, 1],
    ['captureDecayMultiplier', 'Decay ×', 0, 4, 0.05],
    ['captureRingRadius', 'Ring radius', 4, 30, 0.5],
    ['altarInteractRadius', 'Altar [E] radius', 2.5, 12, 0.25],
    ['holdoutWaveMin', 'Opening wave, level 1', 0, 80, 1],
    ['holdoutWaveMax', 'Opening wave, max', 0, 80, 1],
    ['holdoutSpawnMult', 'Spawn rate ×', 0, 5, 0.05],
    ['holdoutCapMult', 'Max alive ×', 0.5, 4, 0.05],
  ]),
  ...folder('POI Crates', [
    ['poiRingRadius', 'Ring radius', 4, 20, 0.5],
    ['poiCaptureDuration', 'Capture (s)', 1, 90, 1],
    ['poiDecayMultiplier', 'Decay ×', 0, 4, 0.05],
    ['poiWaveMin', 'Wave, level 1', 0, 60, 1],
    ['poiWaveMax', 'Wave, max', 0, 60, 1],
    ['poiHeal', 'Heal', 0, 100, 1],
    ['crateInteractRadius', '[E] radius', 2.5, 12, 0.25],
    ['rarityWeightCommon', 'Common weight', 0, 100, 1],
    ['rarityWeightRare', 'Rare weight', 0, 100, 1],
    ['rarityWeightRelic', 'Relic weight', 0, 100, 1],
    ['rareDamageBonus', 'Rare damage +', 0, 1, 0.01],
    ['relicDamageBonus', 'Relic damage +', 0, 1, 0.01],
    ['cratePistolWeight', 'Mannlicher weight', 0, 10, 0.1],
    ['crateSmgWeight', 'MP-18 weight', 0, 10, 0.1],
  ]),
  ...folder('Relic', [
    ['relicPickupDelay', 'Pickup delay (s)', 0, 5, 0.05],
    ['relicPickupRadius', 'Walk-over radius', 2.5, 10, 0.1],
    ['relicInteractRadius', '[E] radius', 2.5, 14, 0.1],
  ]),
  ...folder('Exit Breach', [
    ['exitBreachMinDist', 'Min distance', 40, 400, 5],
    ['exitBreachMaxDist', 'Max distance', 40, 400, 5],
    ['exitBreachRadius', 'Channel radius', 2, 12, 0.25],
    ['exitBreachClearance', 'Prop clearance', 2, 15, 0.5],
    ['extractionChannelDuration', 'Channel (s)', 0.5, 20, 0.1],
    ['extractionDecayMultiplier', 'Decay ×', 0, 10, 0.1],
  ]),
  ...folder('Closing Gas', [
    ['gasGrace', 'Grace (s)', 0, 900, 5],
    ['gasCloseDuration', 'Closing (s)', 10, 900, 5],
    ['gasHoldRadius', 'Obelisk radius', 210, 420, 5],
    ['gasExitDuration', 'Exit closing (s)', 5, 240, 1],
    ['gasExitRadius', 'Exit radius', 6, 100, 1],
    ['gasDamageMin', 'Damage/s, start', 0, 50, 0.5],
    ['gasDamageMax', 'Damage/s, max', 0, 50, 0.5],
    ['gasDamageRamp', 'Damage ramp (s)', 0.1, 30, 0.1],
    ['gasWarnDistance', 'Warning distance', 0, 100, 1],
  ]),
];
