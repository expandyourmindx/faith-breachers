/**
 * Centralized gameplay tuning for the run loop. Never hardcode these numbers in systems:
 * add a key here, give it a slider in GAMEPLAY_SLIDERS, and it shows up in the Dev Mode panel.
 *
 * Load order (later wins): DEFAULT_GAMEPLAY_CONFIG -> savedGameplay.json -> localStorage.
 * After changing weapon, upgrade, XP or enemy numbers, run `npm run sim` to check the balance.
 */
export const DEFAULT_GAMEPLAY_CONFIG = {
  // Hosts: robed walkers, hurt on contact only. Speeds are m/s; the player walks at 13.5
  hostHealth: 10, // one hit from either gun
  hostSpeed: 7,
  hostDamage: 6,
  toughHealth: 70,
  toughSpeed: 5,
  toughDamage: 10,
  quickHealth: 5,
  quickSpeed: 11,
  quickDamage: 4,
  contactInterval: 0.5, // seconds between contact hits
  contactCrowdBonus: 0.25, // extra damage for each further body touching the player
  contactCrowdMax: 2, // limit, as a multiple of one body's damage
  hostSpacing: 1.5, // how far apart they walk, relative to body size
  hostClusterMin: 4,
  hostClusterMax: 8,
  hostSpawnMin: 58, // meters from the player
  hostSpawnMax: 78,
  hostRecycleDistance: 105, // left further behind than this, they come back ahead of the player
  // Stand-in mix until spawning runs on the clock
  hordeStartDelay: 6, // seconds after leaving the reliquary
  hostSpawnMult: 2.5,
  hostCapMult: 4,
  hostWaveMult: 2.5,
  quickShare: 0.2, // of groups at max level, rising from none at level 1
  toughShare: 0.35,
  wheelShare: 0.02, // of all spawns
  wheelCap: 2,
  // A wheel shot dead knocks over the Hosts around it
  wheelBlastRadius: 14, // wheels circle at `standoff` (12 m), so this also reaches whoever is crowding the player
  wheelBlastPush: 14, // m/s at the center
  wheelBlastDown: 2, // seconds on the ground, before they start getting up

  // Obelisk altar & holdout
  altarInteractRadius: 5,
  // Kills made inside the ring fill the bar, scaled from level 1 to maxLevel. It never drains.
  captureKillsMin: 60,
  captureKillsMax: 130,
  captureIdleSec: 180, // seconds to fill it by standing there without a kill
  captureRing: 35,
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
  exploreEnemyPatrols: false, // seed POI patrols at run start
  starterWeaponId: 'mannlicher_m1896',

  // XP comes only from shards, dropped where enemies die. maxLevel limits how strong a build can get.
  maxLevel: 25,
  xpBase: 5, // XP for level 2
  xpStep: 6, // extra XP for each level after that
  levelUpHeal: 5,
  hostXp: 1,
  quickXp: 1,
  toughXp: 6,
  wheelXp: 20,
  shardPickupRadius: 4.5, // meters, before upgrades
  shardPullSpeed: 42, // m/s; faster than any player can run, so a pulled shard always arrives
  shardMergeAt: 350, // more shards than this on the ground start to merge
  killHealOn: true,
  killHeal: 0.1, // HP per kill for everyone; Blood Tithe adds to it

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
  upDamage: 0.3, // what a kill does not use carries on into the next enemy in line
  upDamageMax: 6,
  upFireRate: 0.15,
  upFireRateMax: 4,
  upReload: 0.3,
  upReloadMax: 3,
  upMagazine: 0.4,
  upMagazineMax: 4,
  upMaxHp: 25,
  upMaxHpMax: 5,
  upArmor: 0.12,
  upArmorMax: 4,
  upSpeed: 0.07,
  upSpeedMax: 4,
  upLeech: 0.3, // HP per kill
  upLeechMax: 4,
  upDashMax: 3,
  upPickup: 1,
  upPickupMax: 4,
  // Powers: the levels that offer one, then each in turn
  powerLevel1: 5,
  powerLevel2: 12,
  powerLevel3: 20,
  lastRitesShare: 0.3, // of the magazine
  lastRitesWidth: 0.5, // meters added around the bullet
  emptyHandRadius: 7,
  emptyHandPush: 18,
  emptyHandDown: 0.6,
  ramDashRadius: 3.2,
  ramDashPush: 13,
  ramDashDown: 2,
  hammerBase: 0.5, // crater radius in meters, plus this much per meter fallen
  hammerPerMeter: 0.5,
  hammerMax: 10,
  hammerDamage: 100,
  hammerShock: 1.6, // times the crater: everyone in here is thrown down
  harvestOverfill: 2, // times the magazine
  returnReach: 5.5, // meters
  returnWindow: 0.32, // seconds after pressing melee in which a ram is caught
  returnSpeed: 46,
  returnDistance: 55,
  returnRadius: 3,
  returnDamage: 100,
  // Melee, power or not
  meleeRange: 4.5,
  meleePush: 20,
  meleeCooldown: 0.55,

  // Enemy scaling from level 1 to maxLevel (base health & damage live in the F1 enemy panel)
  enemyHpMultMax: 1.77,
  enemyDamageMultMax: 1.35,
  // How many wheels may ram at once, and the seconds between rams
  ramSlotsMin: 2,
  ramSlotsMax: 3,
  ramIntervalMin: 2,
  ramIntervalMax: 1.4,
  spawnRateMin: 0.75, // per second
  spawnRateMax: 3,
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
  poiRing: 25,
  poiKillsMin: 18,
  poiKillsMax: 50,
  poiIdleSec: 75,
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

/** XP needed to go from `level` to the next one. */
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
  ...folder('Hosts', [
    ['hostHealth', 'Host health', 1, 200, 1],
    ['hostSpeed', 'Host speed', 1, 25, 0.25],
    ['hostDamage', 'Host damage', 0, 60, 1],
    ['toughHealth', 'Tough health', 1, 500, 5],
    ['toughSpeed', 'Tough speed', 1, 25, 0.25],
    ['toughDamage', 'Tough damage', 0, 60, 1],
    ['quickHealth', 'Quick health', 1, 200, 1],
    ['quickSpeed', 'Quick speed', 1, 25, 0.25],
    ['quickDamage', 'Quick damage', 0, 60, 1],
    ['contactInterval', 'Contact gap (s)', 0.1, 3, 0.05],
    ['contactCrowdBonus', 'Crowd bonus', 0, 1, 0.05],
    ['contactCrowdMax', 'Crowd limit ×', 1, 10, 0.25],
    ['hostSpacing', 'Spacing', 0.8, 4, 0.1],
  ]),
  ...folder('Host Spawning', [
    ['hordeStartDelay', 'Quiet start (s)', 0, 60, 1],
    ['hostSpawnMult', 'Spawn rate ×', 0, 10, 0.1],
    ['hostCapMult', 'Max alive ×', 0, 10, 0.1],
    ['hostWaveMult', 'Wave size ×', 0, 10, 0.1],
    ['hostClusterMin', 'Group, smallest', 1, 30, 1],
    ['hostClusterMax', 'Group, largest', 1, 30, 1],
    ['hostSpawnMin', 'Nearest spawn', 20, 150, 1],
    ['hostSpawnMax', 'Farthest spawn', 20, 150, 1],
    ['hostRecycleDistance', 'Recycle distance', 80, 300, 5],
    ['quickShare', 'Quick groups, max level', 0, 1, 0.01],
    ['toughShare', 'Tough groups, max level', 0, 1, 0.01],
    ['wheelShare', 'Wheel share', 0, 1, 0.01],
    ['wheelCap', 'Max wheels', 0, 60, 1],
  ]),
  ...folder('Wheel Death', [
    ['wheelBlastRadius', 'Knockdown range', 0, 40, 0.5],
    ['wheelBlastPush', 'Push (m/s)', 0, 50, 1],
    ['wheelBlastDown', 'Time down (s)', 0, 10, 0.1],
  ]),
  ...folder('Run', [['playerMaxHp', 'Player max HP', 1, 500, 5]]),
  ...folder('XP & Levels', [
    ['maxLevel', 'Max level', 2, 30, 1],
    ['xpBase', 'XP for level 2', 1, 100, 1],
    ['xpStep', 'Extra XP / level', 0, 30, 0.5],
    ['levelUpHeal', 'Level-up heal', 0, 100, 1],
    ['killHeal', 'HP per kill', 0, 5, 0.05],
  ]),
  ...folder('XP Shards', [
    ['hostXp', 'Host value', 0, 50, 1],
    ['quickXp', 'Quick value', 0, 50, 1],
    ['toughXp', 'Tough value', 0, 100, 1],
    ['wheelXp', 'Wheel value', 0, 200, 1],
    ['shardPickupRadius', 'Pickup range', 1, 60, 0.5],
    ['shardPullSpeed', 'Pull speed', 25, 120, 1],
    ['shardMergeAt', 'Merge above', 20, 600, 10],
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
    ['upDamage', 'Damage +', 0, 1, 0.01],
    ['upDamageMax', 'Damage picks', 0, 10, 1],
    ['upFireRate', 'Fire rate +', 0, 0.5, 0.01],
    ['upFireRateMax', 'Fire rate picks', 0, 10, 1],
    ['upReload', 'Reload speed +', 0, 1, 0.01],
    ['upReloadMax', 'Reload picks', 0, 10, 1],
    ['upMagazine', 'Magazine +', 0, 1, 0.01],
    ['upMagazineMax', 'Magazine picks', 0, 10, 1],
    ['upMaxHp', 'Max HP +', 0, 100, 1],
    ['upMaxHpMax', 'Max HP picks', 0, 10, 1],
    ['upArmor', 'Armor +', 0, 0.2, 0.01],
    ['upArmorMax', 'Armor picks', 0, 5, 1],
    ['upSpeed', 'Move speed +', 0, 0.2, 0.01],
    ['upSpeedMax', 'Move speed picks', 0, 6, 1],
    ['upLeech', 'HP per kill +', 0, 5, 0.05],
    ['upLeechMax', 'HP per kill picks', 0, 10, 1],
    ['upDashMax', 'Extra dash picks', 0, 4, 1],
    ['upPickup', 'Pickup range +', 0, 3, 0.05],
    ['upPickupMax', 'Pickup range picks', 0, 10, 1],
  ]),
  ...folder('Powers', [
    ['powerLevel1', 'First at level', 2, 30, 1],
    ['powerLevel2', 'Second at level', 2, 30, 1],
    ['powerLevel3', 'Third at level', 2, 30, 1],
    ['lastRitesShare', 'Last Rites: magazine share', 0, 1, 0.05],
    ['lastRitesWidth', 'Last Rites: width (m)', 0, 3, 0.1],
    ['emptyHandRadius', 'Empty Hand: range', 0, 20, 0.5],
    ['emptyHandPush', 'Empty Hand: push', 0, 50, 1],
    ['emptyHandDown', 'Empty Hand: time down', 0.1, 5, 0.1],
    ['ramDashRadius', 'Battering Ram: range', 0, 10, 0.1],
    ['ramDashPush', 'Battering Ram: push', 0, 50, 1],
    ['ramDashDown', 'Battering Ram: time down', 0.1, 5, 0.1],
    ['hammerBase', 'Hammerfall: crater', 0, 10, 0.1],
    ['hammerPerMeter', 'Hammerfall: + per meter', 0, 2, 0.05],
    ['hammerMax', 'Hammerfall: largest', 1, 30, 0.5],
    ['hammerDamage', 'Hammerfall: damage', 0, 500, 5],
    ['hammerShock', 'Hammerfall: shock ×', 1, 4, 0.1],
    ['harvestOverfill', 'Harvest: most ×', 1, 5, 0.25],
    ['returnReach', 'Return: reach', 1, 12, 0.25],
    ['returnWindow', 'Return: window (s)', 0.05, 1, 0.01],
    ['returnSpeed', 'Return: speed', 10, 100, 1],
    ['returnDistance', 'Return: distance', 5, 150, 5],
    ['returnRadius', 'Return: width', 0.5, 10, 0.25],
    ['returnDamage', 'Return: damage', 0, 500, 5],
  ]),
  ...folder('Melee', [
    ['meleeRange', 'Range', 1, 12, 0.25],
    ['meleePush', 'Push (m/s)', 0, 40, 1],
    ['meleeCooldown', 'Gap (s)', 0.1, 2, 0.05],
  ]),
  ...folder('Enemy Scaling', [
    ['enemyHpMultMax', 'Health × at max', 1, 6, 0.01],
    ['enemyDamageMultMax', 'Damage × at max', 1, 6, 0.01],
    ['ramSlotsMin', 'Rams at once, level 1', 1, 20, 1],
    ['ramSlotsMax', 'Rams at once, max', 1, 20, 1],
    ['ramIntervalMin', 'Ram gap (s), level 1', 0, 5, 0.05],
    ['ramIntervalMax', 'Ram gap (s), max', 0, 5, 0.05],
    ['spawnRateMin', 'Spawns/s at level 1', 0, 10, 0.1],
    ['spawnRateMax', 'Spawns/s at max', 0, 10, 0.1],
    ['aliveCapMin', 'Max alive at level 1', 1, 300, 1],
    ['aliveCapMax', 'Max alive at max', 1, 300, 1],
    ['pushDuration', 'Push (s)', 1, 120, 1],
    ['breatherDuration', 'Breather (s)', 0, 60, 1],
    ['enemyLeashDistance', 'Leash distance', 85, 400, 5],
  ]),
  ...folder('Obelisk Holdout', [
    ['captureKillsMin', 'Kills, level 1', 1, 200, 1],
    ['captureKillsMax', 'Kills, max', 1, 300, 1],
    ['captureIdleSec', 'No kills (s)', 5, 600, 5],
    ['captureRing', 'Ring radius', 4, 50, 0.5],
    ['altarInteractRadius', 'Altar [E] radius', 2.5, 12, 0.25],
    ['holdoutWaveMin', 'Opening wave, level 1', 0, 80, 1],
    ['holdoutWaveMax', 'Opening wave, max', 0, 80, 1],
    ['holdoutSpawnMult', 'Spawn rate ×', 0, 5, 0.05],
    ['holdoutCapMult', 'Max alive ×', 0.5, 4, 0.05],
  ]),
  ...folder('POI Crates', [
    ['poiRing', 'Ring radius', 4, 40, 0.5],
    ['poiKillsMin', 'Kills, level 1', 1, 60, 1],
    ['poiKillsMax', 'Kills, max', 1, 100, 1],
    ['poiIdleSec', 'No kills (s)', 5, 300, 5],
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
