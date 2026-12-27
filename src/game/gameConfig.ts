import { DEFAULT_TIMELINE } from './timeline';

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
  // Water slows them and not the player, so a pool between the two is worth running around
  hostWadeDepth: 1.1, // meters they sink in at most
  hostWadeSlow: 0.5, // share of their speed lost at that depth
  // Pack sizes. They only split up what `rate` in the timeline sends, so they do not change how many come.
  // Mostly small ones: with every pack at 4 to 8, a new player saw nothing but walls of Hosts
  packSmallMin: 1,
  packSmallMax: 3,
  packMediumMin: 4,
  packMediumMax: 7,
  packBigMin: 12,
  packBigMax: 16,
  packMediumShare: 0.3, // of all but the big ones
  // A big one is an event: rare, and from where the player looks, so it can be seen coming
  packBigFrom: 90, // seconds on the horde's clock before the first
  packBigEvery: 45, // seconds between them, give or take a quarter
  hostSpawnMin: 58, // meters from the player
  hostSpawnMax: 78,
  hostRecycleDistance: 105, // left further behind than this, they come back ahead of the player
  hordeStartDelay: 6, // seconds after leaving the reliquary
  // The opening: until the first POI is captured the horde's clock stands still and these hold, however long it takes
  openingHold: true,
  openingAlive: 18, // most walkers alive
  openingRate: 0.9, // walkers per second
  openingSideDeg: 25, // they come from this far to either side of where the player looks
  openingFrontSec: 12, // seconds before that is looked at again
  openingUnseenRange: 24, // meters: closer than this, those the player cannot see creep instead of walk
  openingUnseenPace: 0.35, // share of their speed
  // Whoever captures a POI this soon knows the game: their clock starts further on
  openingFastSec: 90,
  openingFastClock: 90, // seconds on the horde's clock
  // Groups come from a few directions at a time, and one side stays open
  hostFronts: 3,
  hostFrontGapDeg: 110, // the open side
  hostFrontSec: 28, // seconds before the directions change
  hostSpawnSeen: 90, // meters: spawns in plain sight are at least this far away
  // On: only from where the player looks, which drags them behind whatever is looked at. Off: from the directions above
  hostSpawnInView: false,
  // They step out of gates torn into the world. Off: they rise from the ground, as they used to
  hostGates: true,
  gateMax: 3, // open at once. One more may still be closing
  gateOpenSec: 0.8,
  gateHoldSec: 4, // seconds it stays open with nobody coming through
  gateWidthMin: 3.5, // meters. It grows with whoever is in line
  gateWidthMax: 8,
  gateNear: 30, // meters: a player this close makes it close
  gateMachineRadius: 30, // meters around the stat machine without gates
  gateMachineNear: 14, // meters: a player this close to it has them come from the left and right only
  gateMachineSideDeg: 75, // how far to the side of the machine, seen from its front
  gateObeliskRadius: 45, // meters around the Obelisk without gates
  gateTearGap: 2.5, // seconds between two gates heard at full volume. Others are heard more quietly
  hostViewDeg: 38, // to either side of the middle of the screen
  hostViewWait: 3, // seconds without open ground in view before they come from beside it
  hostViewDepth: 11, // meters behind `hostSpawnSeen` they spread over. Together they must stay below `hostRecycleDistance`
  wheelShare: 0.02, // of all spawns. The timeline sets how many may be out at once
  // A wheel shot dead knocks over the Hosts around it
  wheelBlastRadius: 14, // wheels circle at `standoff` (12 m), so this also reaches whoever is crowding the player
  wheelBlastPush: 14, // m/s at the center
  wheelBlastDown: 2, // seconds on the ground, before they start getting up

  // Obelisk altar & holdout
  altarInteractRadius: 5,
  // It sleeps until this many POIs are captured, so the way to it leads past a better gun. 0: always awake.
  // Never more than the map has
  poisToWake: 1,
  obeliskSleepGlow: 0.12, // brightness of its beam while it sleeps
  wakeRaySec: 1.2, // light from the captured crate takes this long to reach it
  wakeShake: 0.85, // camera shake when it wakes, fading over `wakeShakeSec`
  wakeShakeSec: 3.5,
  // Kills made inside the ring fill the bar. The same at any time, so lighting it early is not cheaper. It never drains.
  captureKills: 150, // at least
  captureField: 1, // or this many times the horde's limit at the minute the altar is lit, if that is more
  // Lighting it wakes Heaven: the horde's clock jumps to this minute if it is not there yet, then runs faster until the
  // run ends. It has to start here: kills only count inside the ring, so the player cannot outrun what comes
  altarClockMinute: 8,
  altarClockRate: 3,
  altarWaveFill: 0.6, // of the most walkers that minute allows, sent at once
  captureIdleSec: 180, // seconds to fill it by standing there without a kill
  captureRing: 35,
  // Relic
  relicPickupDelay: 1.25, // seconds the relic stays untouchable after the lightning strike
  relicPickupRadius: 3.2, // walk-over pickup
  relicInteractRadius: 6, // [E] pickup
  relicWaveFill: 1, // of the most walkers that minute allows: the field fills at once, however empty a rusher left it
  // Exit breach
  exitRunMin: 350, // meters from the altar to the exit: on foot in a maze, else in a straight line
  exitRunMax: 450,
  exitBreachRadius: 4.5, // channel zone
  exitBlastRadius: 32, // it throws down everyone this close as the player arrives. Past `holdRadius`, or those right behind them stay up
  exitBlastPush: 14, // m/s at the center
  exitBlastDown: 3, // seconds on the ground, before they start getting up. Enough to run in and through the channel
  exitBlastShake: 0.9,
  exitBreachClearance: 6, // required prop-free radius around the breach
  extractionChannelDuration: 2.0,
  extractionDecayMultiplier: 2.0,
  // The dare: every second spent this close to the exit makes the relic better. Never needed to leave
  holdRadius: 25,
  holdSec: 60, // seconds to the best odds. After that the gas swallows the circle
  holdChimeSec: 15, // a sound each time this much has been held
  // The chase: from the relic to the exit the horde comes from ahead, and from this far to both sides of the way
  chaseSideDeg: 60,
  chaseFrontSec: 4, // seconds until the directions are worked out again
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
  // The stat machine: XP is money, spent at its levers. Off: a hand of cards at every level, as before
  statMachines: true,
  slotCostBase: 14, // XP for the first pull
  slotCostStep: 6.5, // and more for each one after it
  slotSpinSec: 0.6, // and until a held lever pulls again
  slotRadius: 5, // meters. The crate at the graves is 10 m off and has 5 of its own
  // Odds are weights. Heat is the number of pulls since the last jackpot
  slotSmall: 60,
  slotSmallHeat: 9, // less per heat
  slotSmallMin: 5,
  slotMedium: 30,
  slotLarge: 10,
  slotLargeHeat: 3, // more per heat
  slotJackpotHeat: 6, // a wild roll: weight per heat, once past slotJackpotAfter
  slotJackpotAfter: 1,
  slotSureAfter: 8, // a jackpot for certain after this many pulls without one
  slotPaySmall: 1, // times what a level-up card gives
  slotPayMedium: 1.5,
  slotPayLarge: 3,
  slotMaxWilds: 4, // different wild rolls in a run. After that, jackpots only raise their ranks
  // Wild rolls. `Rank` is what each rank after the first adds
  wildMaxRank: 3,
  wildHeal: 0.25, // share of the HP per kill for what they kill. In full, a crowd would heal faster than it hurts
  popTargets: 2, // Hosts hit by each body that bursts. Bursts never cause more bursts
  popTargetsRank: 1,
  popRadius: 4, // meters
  popDamage: 1, // times the health the dead one had
  popDelay: 0.09, // seconds
  ricochetBounces: 1, // per shot, not per pellet
  ricochetBouncesRank: 1,
  ricochetRange: 14, // meters
  ricochetDamage: 1, // times the gun's damage
  slideReloadShare: 0.5, // of the magazine
  slideReloadShareRank: 0.25,
  slideReloadWait: 3, // seconds. Slides have no real cooldown of their own
  retaliateRadius: 4.5, // meters
  retaliateRadiusRank: 1,
  retaliateDamage: 1.5, // times the health of a Host at that minute. Toughs live
  retaliateShock: 1.5, // times the radius: everyone in here is thrown down
  retaliatePush: 14,
  retaliateDown: 1.2,
  retaliateWait: 8, // seconds
  retaliateWaitRank: 1.5, // less
  splitRounds: 1, // extra bullets per shot
  splitRoundsRank: 1,
  splitAngle: 2.5, // degrees between them, to the left and right in turn
  splitPellets: 0.25, // a shotgun gets this share of its pellets for each
  momentumKills: 12, // for one dash back
  momentumKillsRank: 3, // fewer
  momentumWait: 0.8, // seconds between two of them at least
  adrenalineNear: 5, // Hosts this close by
  adrenalineRadius: 9, // meters
  adrenalineSpeed: 0.2, // faster
  adrenalineSpeedRank: 0.08,
  adrenalineReload: 0.5, // faster
  adrenalineReloadRank: 0.25,
  adrenalineStay: 1.5, // seconds it lasts once they are gone
  killHeal: 0.1, // HP per kill for everyone; Vampire Survivor adds to it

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
  shotgunDamage: 12, // per pellet
  shotgunPellets: 12,
  shotgunSpreadSide: 13, // degrees to either side: a crowd is wide, not tall
  shotgunSpreadUp: 4,
  shotgunRange: 32,
  shotgunFireRate: 3.5,
  shotgunMagazine: 2,
  shotgunReload: 1.5,
  shotgunRecoil: 1.3,
  shotgunShardsPerRound: 5, // for You're Worth More as Ammo: a shell kills several at once
  shotgunRefillKills: 20, // for Fall in Line+: a crowd in line loses 25 to one shell
  rifleDamage: 75,
  rifleWidth: 0.25,
  rifleFireRate: 1.3,
  rifleMagazine: 6,
  rifleReload: 2.4,
  rifleRecoil: 1.2,
  rifleShardsPerRound: 5,
  rifleRefillKills: 10,
  lmgDamage: 22, // enough for two Hosts in line
  lmgFireRate: 7,
  lmgMagazine: 47,
  lmgReload: 4.2, // the price of it: when to reload is the decision this gun asks for
  lmgRecoil: 0.6,
  lmgShardsPerRound: 2,
  lmgRefillKills: 7,

  // Upgrades: bonus per pick and the most times each can be taken. Picks add up, they never multiply.
  upDamage: 0.3, // what a kill does not use carries on into the next enemy in line
  upDamageMax: 6,
  upFireRate: 0.15,
  upFireRateMax: 6,
  upReload: 0.3,
  upReloadMax: 4,
  upMagazine: 0.4,
  upMagazineMax: 4,
  upMaxHp: 25,
  upMaxHpMax: 6,
  upArmor: 0.12,
  upArmorMax: 4,
  upSpeed: 0.07,
  upSpeedMax: 4,
  upLeech: 0.3, // HP per kill
  upLeechMax: 4,
  upDashMax: 3,
  upPickup: 1,
  upPickupMax: 2,
  // Powers: the levels that offer one, then each in turn
  powerLevel1: 5,
  powerLevel2: 12,
  powerLevel3: 20,
  lastRitesShare: 0.3, // of the magazine
  lastRitesWidth: 0.5, // meters added around the bullet
  // Evolutions, from POI crates
  lastRitesRefillPerRound: 5, // average kills. About 3 come from firing at whatever is closest, 9 from lining them up
  emptyHandBowlDown: 1.5, // seconds that those hit by a thrown Host stay down
  ramDashRefund: 10, // Hosts bowled over in one dash to get it back
  hammerLaunch: 7, // meters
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
  // You Die First
  dieFirstWindow: 5, // seconds after a wheel spawns in which killing it makes it explode
  dieFirstRadius: 14, // meters
  dieFirstDamage: 100,
  dieFirstWheels: 1, // wheels at once while the timeline has none yet
  // Have a Little Faith. They are bait first: what they kill should stay well below what the player kills
  faithMax: 8, // converts at a time
  faithSec: 10, // seconds before they drop dead
  faithLure: 14, // meters: Hosts this close to one go after it instead of the player
  faithSeek: 30, // meters: how far they look for someone to fight
  faithSpeed: 1.4, // times their own speed
  faithDamage: 10, // per blow
  faithHitSec: 4, // seconds between their blows
  faithHurt: 0.08, // share of the horde's contact damage they take. Bullets hurt them in full
  // Follow Me
  followWidth: 1.6, // meters
  followDrySec: 4, // seconds after the slide until unlit fuel is gone
  followBurnSec: 2,
  followDamage: 20, // to each enemy, once
  followAgain: 2, // seconds until fire can hurt the same enemy again. Keep it at or above the burn time, or chained slides stack
  followSelfDamage: 8, // to a player standing in it
  followSelfTick: 0.5, // seconds between those
  followSpreadSec: 1.5, // evolved: seconds a Host runs burning before the damage
  followJumps: 2, // evolved: how many bodies away from the trail it can get
  followSpreadMax: 24, // evolved: it stops spreading while this many burn
  // Relics. Extracting rolls a rarity by these weights, then a relic of that rarity. They blend from leaving at once
  // over half of `holdSec` to all of it
  relicRushCommon: 85,
  relicRushRare: 13,
  relicRushEpic: 2,
  relicRushLegendary: 0,
  relicHalfCommon: 40,
  relicHalfRare: 30,
  relicHalfEpic: 18,
  relicHalfLegendary: 12,
  relicFullCommon: 10,
  relicFullRare: 12,
  relicFullEpic: 18,
  relicFullLegendary: 60,
  // Burning the shelf: what each relic on it is worth, and what the next layer takes
  relicValueCommon: 1,
  relicValueRare: 3,
  relicValueEpic: 6,
  relicValueLegendary: 15,
  ascendCost: 40,
  ascendCostStep: 20, // more for each layer already broken
  // Per layer broken
  depthClockRate: 0.15, // the horde's clock runs this much faster, all run long
  depthRarity: 0.5, // Common relics are this much less likely
  // Pocket Testament
  testamentCooldown: 60, // seconds
  testamentRadius: 5, // meters: Hosts in here are thrown back
  testamentPush: 14,
  testamentDown: 1.2, // seconds on the ground
  // Tallow Candle
  candlePickup: 1.6, // times the pickup range
  // Gas Mask Filter
  filterSec: 10, // of each stay in the gas
  filterMult: 0.25, // times the damage
  // Trench Rosary
  rosaryGrace: 3, // seconds in which nothing hurts, after it saves you
  // Seraph's Feather
  seraphAirJumps: 1, // on top of the usual double jump
  seraphGlideFall: 3, // m/s: the fastest you fall while holding Space
  seraphSlamMult: 2, // Taste My Boot counts the fall as this many times as high
  // The Severed Halo
  haloSpeed: 42, // m/s
  haloRange: 32, // meters out before it turns back
  haloRadius: 1.6, // how wide it cuts
  haloDamage: 40, // per hit
  haloTick: 0.08, // seconds between hits on the same Host
  haloCooldown: 0.6, // seconds after catching it
  haloSize: 0.75, // meters, drawn
  // Last Trumpet
  trumpetRadius: 18,
  trumpetDamage: 1000, // wheels too
  trumpetShock: 1.6, // times the radius: everyone in here is thrown down
  trumpetPush: 18,
  trumpetDown: 2.5,
  trumpetPerWheel: 0.25, // of a full charge
  // Bloodied Grail
  grailShieldMax: 0.5, // times max HP
  grailDecay: 3, // shield lost per second
  // Wheel of the Ophanim: a dead wheel's rings spin around the player
  ophanimPickup: 5, // meters from a ring to pick it up
  ophanimTime: 20, // seconds of spinning per wheel picked up
  ophanimMaxTime: 60,
  ophanimMaxRings: 8, // four per wheel; rings past this only add time
  ophanimOrbit: 4.5, // meters from the player
  ophanimHeight: 0.8, // meters above the feet
  ophanimSize: 0.6, // times a ring's size on a wheel
  ophanimSpin: 2.5, // rad/s around the player
  ophanimHitRadius: 1.4,
  ophanimDamage: 40, // per ring, per hit
  ophanimTick: 0.15, // seconds between hits
  // Melee, power or not
  meleeRange: 4.5,
  meleePush: 20,
  meleeCooldown: 0.55,

  // The clock: see timeline.ts
  timeline: DEFAULT_TIMELINE,
  rampMinutes: 10, // `Min` values below apply at the start of the run, `Max` values from this minute on
  // How many wheels may ram at once, and the seconds between rams
  ramSlotsMin: 2,
  ramSlotsMax: 3,
  ramIntervalMin: 2,
  ramIntervalMax: 1.4,
  pushDuration: 25,
  enemyLeashDistance: 130, // hunters left further behind than this rejoin near the player
  // Holdout: constant push, multiplied on top of the timeline
  holdoutSpawnMult: 1.4,
  holdoutCapMult: 1.25,

  // POI crates
  poiRing: 25,
  poiKillsMin: 45,
  poiKillsMax: 180,
  poiIdleSec: 75,
  poiWaveMin: 12,
  poiWaveMax: 35,
  poiHeal: 25,
  // Whoever dies in the ring: the soul leaves the body and flies into the crate
  soulRiseSec: 0.45,
  soulFlySec: 1,
  crateShake: 0.09, // meters, with the crate full
  crateGlow: 1,
  // The same souls charge the Obelisk
  obeliskFillGlow: 1.2, // how much brighter its doorway and beam are when full
  obeliskSoulShake: 0.14, // shake as a soul goes in, when full
  crateInteractRadius: 5,
  // The two powers over each POI: up high until its crate opens, then down at both sides of it to run through
  powerMax: 2, // powers in a run, Old Soldier's not counted. After that the POIs offer to evolve them
  powerIconSize: 2.4, // meters
  powerIconHigh: 11, // meters up while the crate is closed
  powerIconHighScale: 2.2,
  powerIconAside: 5.5, // meters from the crate
  powerIconDropSec: 0.7,
  powerIconReach: 1.7, // meters
  // The crate in the Roadside Graves: the first gun, right on the way. It does not count towards waking the Obelisk
  roadCrateKills: 10,
  roadCrateRing: 20,
  roadCrateWave: 6,
  rarityWeightCommon: 60,
  rarityWeightRare: 30,
  rarityWeightRelic: 10,
  rareDamageBonus: 0.1,
  relicDamageBonus: 0.2,
  cratePistolWeight: 1, // the pistol only drops at Rare or better
  crateSmgWeight: 1,
  crateShotgunWeight: 1,
  crateRifleWeight: 1,
  crateLmgWeight: 1,

  // Closing gas
  gasMainRun: false, // off: it only closes during the holdout and on the exit
  gasHoldoutDuration: 90, // seconds to close in on the Obelisk once the altar is lit
  gasHoldoutRadius: 60, // stays outside the capture ring
  gasGrace: 180, // seconds before it starts to move
  gasCloseDuration: 300, // seconds to close in on the Obelisk
  gasHoldRadius: 240,
  // Once the relic is taken it comes up behind the altar and follows the player to the exit, down to `holdRadius`
  gasChaseStart: 45, // meters behind the altar
  gasChaseSurge: 2, // seconds it takes to get there
  gasChaseSpeed: 15, // m/s: between a run without sprinting and one that sprints whenever it can. Slower in a maze, by as much as the way is longer
  gasExitMargin: 3, // it stops this far outside `holdRadius`
  gasSqueezeSec: 20, // once the best odds are reached, seconds until it has swallowed that circle too
  gasDamageMin: 4, // HP per second on entering
  gasDamageMax: 10,
  gasDamageRamp: 6, // seconds inside to reach the maximum
  gasWarnDistance: 25,

  // Marks around the crosshair that point at whatever hit the player
  hitMarkSec: 1.2, // seconds until one is gone
  hitMarkMergeDeg: 40, // hits closer together than this share a mark

  // HUD: what shows, and for how long
  compassFlySec: 1.3, // seconds the arrow takes from the first crates to the compass
  compassAimDeg: 7, // looking this close to a mark tells what is there
  objectiveSec: 6, // seconds the objective stays once the compass shows the way
  ringTextCaptures: 3, // crates opened, over all runs, until a ring no longer says what to do
  weaponNameSec: 4, // seconds the name of a new gun stays
  statIconSec: 5, // seconds the stat icons stay after a prize. At a machine and in the pause menu they always show

  // The Order throws the crates and stat machines down as the player crosses the breach
  dropFirstSec: 1.2, // seconds after the crossing, for the closest
  dropGapSec: 0.6, // seconds between two places
  dropFallSec: 1.7,
  dropLength: 300, // meters each one is seen falling
  dropSmokeSec: 5, // seconds its trail hangs in the air
  dropShake: 0.7, // up close
  dropShakeRange: 260, // meters

  // Tutorials: key hints that appear when the move would help. See hints.ts
  // Text that stands in the world (titles.ts)
  titleCrossSize: 5.6, // height of the letters. They shrink to fit between walls and under the Obelisk
  titleCrossDist: 55, // meters from the breach
  titleChargeSize: 5,
  titleChargeDist: 45, // meters ahead of the player
  titleChargeFrom: 100, // it appears this close to the awake Obelisk
  titleExitSize: 9,
  titleExitDist: 45,
  titleSeenSec: 2.2, // seconds on screen before it starts to fade
  titleFadeSec: 3,
  titleHudMaxSec: 8, // the HUD comes back by then, even if nobody ever looked at the text
  titleNear: 12, // meters to the camera at which it is gone. It thins out from twice as far

  hintShowSec: 5, // seconds on screen
  hintGapSec: 8, // quiet seconds after any hint
  hintAgainSec: 45, // seconds until the same one may come back
  hintMaxShows: 3, // ignored this often, a hint gives up for good
  hintHitSec: 2, // seconds after a Host's touch in which dashing or jumping away is worth a hint
  hintWalkSec: 5, // seconds of walking, without shooting or being hit, until sprinting is
  hintIdleSec: 6, // seconds of standing still in the HQ until walking is
  hintShootRange: 35, // meters to the closest Host
  hintSlideStamina: 0.35, // share of stamina left in a sprint
  hintHqWalkSec: 0.7, // seconds of walking in the HQ until Shift is
  hintSprintSec: 0.5, // a sprint this long counts as knowing how. The nave is too short for much more
  hintDashes: 3, // so do this many dashes, or one right after a hit
};

export type GameplayConfig = typeof DEFAULT_GAMEPLAY_CONFIG;

export type NumericKey = {
  [K in keyof GameplayConfig]: GameplayConfig[K] extends number ? K : never;
}[keyof GameplayConfig];

/** From `atStart` to `atRamp` over the first `rampMinutes` of the run. */
export function scaleByTime(cfg: GameplayConfig, timeSec: number, atStart: number, atRamp: number): number {
  return atStart + (atRamp - atStart) * Math.max(0, Math.min(1, timeSec / 60 / Math.max(0.1, cfg.rampMinutes)));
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
    ['hostWadeDepth', 'Wading depth (m)', 0.1, 2.5, 0.1],
    ['hostWadeSlow', 'Slowed by water', 0, 0.9, 0.05],
  ]),
  ...folder('Opening', [
    ['openingAlive', 'Max alive', 1, 120, 1],
    ['openingRate', 'Per second', 0.1, 5, 0.1],
    ['openingSideDeg', 'To each side of the view (degrees)', 0, 90, 5],
    ['openingFrontSec', 'Directions last (s)', 2, 60, 1],
    ['openingUnseenRange', 'Unseen: creep within (m)', 0, 60, 1],
    ['openingUnseenPace', 'Unseen: speed ×', 0.1, 1, 0.05],
    ['openingFastSec', 'Fast start: POI within (s)', 0, 300, 5],
    ['openingFastClock', 'Fast start: clock at (s)', 0, 300, 5],
  ]),
  ...folder('Host Spawning', [
    ['hordeStartDelay', 'Quiet start (s)', 0, 60, 1],
    ['hostFronts', 'Directions at once', 1, 6, 1],
    ['hostFrontGapDeg', 'Open side (degrees)', 0, 300, 5],
    ['hostFrontSec', 'Directions last (s)', 3, 180, 1],
    ['hostSpawnSeen', 'In sight, at least (m)', 20, 100, 1],
    ['hostViewDeg', 'In view: to each side (degrees)', 5, 60, 1],
    ['hostViewWait', 'In view: blocked for (s)', 0, 20, 0.5],
    ['hostViewDepth', 'In view: depth (m)', 0, 30, 1],
    ['packSmallMin', 'Small pack, from', 1, 30, 1],
    ['packSmallMax', 'Small pack, to', 1, 30, 1],
    ['packMediumMin', 'Medium pack, from', 1, 30, 1],
    ['packMediumMax', 'Medium pack, to', 1, 30, 1],
    ['packBigMin', 'Big pack, from', 1, 60, 1],
    ['packBigMax', 'Big pack, to', 1, 60, 1],
    ['packMediumShare', 'Medium share', 0, 1, 0.01],
    ['packBigFrom', 'Big ones from (s)', 0, 900, 10],
    ['packBigEvery', 'Big one every (s)', 5, 600, 5],
    ['hostSpawnMin', 'Nearest spawn', 20, 150, 1],
    ['hostSpawnMax', 'Farthest spawn', 20, 150, 1],
    ['hostRecycleDistance', 'Recycle distance', 80, 300, 5],
    ['wheelShare', 'Wheel share', 0, 1, 0.01],
  ]),
  ...folder('Gates', [
    ['gateMax', 'Open at once', 1, 6, 1],
    ['gateOpenSec', 'Tearing open (s)', 0.1, 3, 0.05],
    ['gateHoldSec', 'Stays open (s)', 0, 30, 0.5],
    ['gateWidthMin', 'Narrowest (m)', 1.5, 10, 0.5],
    ['gateWidthMax', 'Widest (m)', 2, 16, 0.5],
    ['gateNear', 'Closes, player nearer than (m)', 5, 55, 1],
    ['gateMachineRadius', 'Clear of machine (m)', 0, 60, 1],
    ['gateMachineNear', 'At the machine, within (m)', 0, 40, 1],
    ['gateMachineSideDeg', 'At the machine, to the side (degrees)', 20, 160, 5],
    ['gateObeliskRadius', 'Clear of Obelisk (m)', 0, 100, 1],
    ['gateTearGap', 'Loud tear every (s)', 0, 10, 0.25],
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
  ...folder('Stat Machine', [
    ['slotCostBase', 'First pull (XP)', 1, 200, 1],
    ['slotCostStep', 'More per pull (XP)', 0, 50, 0.5],
    ['slotSpinSec', 'Spin (s)', 0.1, 3, 0.05],
    ['slotRadius', '[Q] / [E] radius', 1.5, 8, 0.1],
    ['slotSmall', 'Small: weight', 0, 200, 1],
    ['slotSmallHeat', 'Small: less per heat', 0, 50, 1],
    ['slotSmallMin', 'Small: at least', 0, 100, 1],
    ['slotMedium', 'Medium: weight', 0, 200, 1],
    ['slotLarge', 'Large: weight', 0, 200, 1],
    ['slotLargeHeat', 'Large: more per heat', 0, 50, 0.5],
    ['slotJackpotHeat', 'Jackpot: more per heat', 0, 50, 0.5],
    ['slotJackpotAfter', 'Jackpot: heat it starts at', 0, 20, 1],
    ['slotSureAfter', 'Jackpot: sure after', 1, 40, 1],
    ['slotPaySmall', 'Small pays (cards)', 0.1, 3, 0.05],
    ['slotPayMedium', 'Medium pays (cards)', 0.5, 4, 0.25],
    ['slotPayLarge', 'Large pays (cards)', 1, 5, 0.25],
    ['slotMaxWilds', 'Most wild rolls', 0, 7, 1],
  ]),
  ...folder('Wild Rolls', [
    ['wildMaxRank', 'Highest rank', 1, 6, 1],
    ['wildHeal', 'Share of HP per kill', 0, 1, 0.05],
    ['popTargets', 'Corpse Pop: Hosts hit', 1, 10, 1],
    ['popTargetsRank', 'Corpse Pop: more per rank', 0, 5, 1],
    ['popRadius', 'Corpse Pop: range (m)', 1, 12, 0.5],
    ['popDamage', "Corpse Pop: × dead one's health", 0.1, 5, 0.1],
    ['popDelay', 'Corpse Pop: delay (s)', 0, 0.5, 0.01],
    ['ricochetBounces', 'Ricochet: bounces', 1, 10, 1],
    ['ricochetBouncesRank', 'Ricochet: more per rank', 0, 5, 1],
    ['ricochetRange', 'Ricochet: range (m)', 2, 40, 1],
    ['ricochetDamage', 'Ricochet: × gun damage', 0.1, 3, 0.1],
    ['slideReloadShare', 'Slide-Reload: magazine share', 0.1, 1, 0.05],
    ['slideReloadShareRank', 'Slide-Reload: more per rank', 0, 0.5, 0.05],
    ['slideReloadWait', 'Slide-Reload: wait (s)', 0, 15, 0.5],
    ['retaliateRadius', 'Retaliation: range (m)', 1, 15, 0.5],
    ['retaliateRadiusRank', 'Retaliation: more per rank (m)', 0, 5, 0.25],
    ['retaliateDamage', 'Retaliation: × health of a Host', 0, 20, 0.5],
    ['retaliateShock', 'Retaliation: knockdown (× range)', 0, 4, 0.1],
    ['retaliatePush', 'Retaliation: push (m/s)', 0, 40, 1],
    ['retaliateDown', 'Retaliation: time down (s)', 0, 5, 0.1],
    ['retaliateWait', 'Retaliation: wait (s)', 0.5, 30, 0.5],
    ['retaliateWaitRank', 'Retaliation: less per rank (s)', 0, 5, 0.25],
    ['splitRounds', 'Split Shot: extra bullets', 1, 8, 1],
    ['splitRoundsRank', 'Split Shot: more per rank', 0, 4, 1],
    ['splitAngle', 'Split Shot: angle (°)', 0, 15, 0.25],
    ['splitPellets', 'Split Shot: share of pellets', 0, 1, 0.05],
    ['momentumKills', 'Momentum: kills per dash', 1, 60, 1],
    ['momentumKillsRank', 'Momentum: fewer per rank', 0, 20, 1],
    ['momentumWait', 'Momentum: wait (s)', 0, 5, 0.1],
    ['adrenalineNear', 'Adrenaline: Hosts close by', 1, 30, 1],
    ['adrenalineRadius', 'Adrenaline: range (m)', 2, 30, 1],
    ['adrenalineSpeed', 'Adrenaline: speed', 0, 1, 0.01],
    ['adrenalineSpeedRank', 'Adrenaline: speed per rank', 0, 0.5, 0.01],
    ['adrenalineReload', 'Adrenaline: reload speed', 0, 3, 0.05],
    ['adrenalineReloadRank', 'Adrenaline: reload per rank', 0, 1, 0.05],
    ['adrenalineStay', 'Adrenaline: stays (s)', 0, 10, 0.5],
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
    ['shotgunDamage', 'Shotgun pellet damage', 1, 60, 0.5],
    ['shotgunPellets', 'Shotgun pellets', 1, 24, 1],
    ['shotgunSpreadSide', 'Shotgun spread, side (°)', 0, 40, 0.5],
    ['shotgunSpreadUp', 'Shotgun spread, up (°)', 0, 30, 0.5],
    ['shotgunRange', 'Shotgun range (m)', 5, 150, 1],
    ['shotgunFireRate', 'Shotgun shots/s', 0.5, 10, 0.1],
    ['shotgunMagazine', 'Shotgun shells', 1, 12, 1],
    ['shotgunReload', 'Shotgun reload (s)', 0.2, 5, 0.05],
    ['shotgunRecoil', 'Shotgun recoil', 0, 5, 0.05],
    ['shotgunShardsPerRound', 'Shotgun: shards per shell', 1, 20, 1],
    ['shotgunRefillKills', 'Shotgun: Fall in Line+ kills', 1, 60, 1],
    ['rifleDamage', 'Rifle damage', 1, 300, 1],
    ['rifleWidth', 'Rifle bullet width (m)', 0, 2, 0.05],
    ['rifleFireRate', 'Rifle shots/s', 0.3, 6, 0.05],
    ['rifleMagazine', 'Rifle magazine', 1, 40, 1],
    ['rifleReload', 'Rifle reload (s)', 0.2, 6, 0.05],
    ['rifleRecoil', 'Rifle recoil', 0, 5, 0.05],
    ['rifleShardsPerRound', 'Rifle: shards per round', 1, 20, 1],
    ['rifleRefillKills', 'Rifle: Fall in Line+ kills', 1, 60, 1],
    ['lmgDamage', 'Lewis damage', 1, 100, 0.5],
    ['lmgFireRate', 'Lewis shots/s', 1, 15, 0.1],
    ['lmgMagazine', 'Lewis magazine', 1, 150, 1],
    ['lmgReload', 'Lewis reload (s)', 0.2, 8, 0.05],
    ['lmgRecoil', 'Lewis recoil', 0, 3, 0.05],
    ['lmgShardsPerRound', 'Lewis: shards per round', 1, 20, 1],
    ['lmgRefillKills', 'Lewis: Fall in Line+ kills', 1, 60, 1],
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
    ['lastRitesShare', 'Fall in Line: magazine share', 0, 1, 0.05],
    ['lastRitesWidth', 'Fall in Line: width (m)', 0, 3, 0.1],
    ['lastRitesRefillPerRound', 'Fall in Line+: kills per round', 1, 20, 0.5],
    ['emptyHandBowlDown', 'Back Up+: time down', 0.1, 5, 0.1],
    ['ramDashRefund', 'Royalty+: Hosts for a dash', 1, 40, 1],
    ['hammerLaunch', 'Boot+: launch (m)', 0, 30, 0.5],
    ['emptyHandRadius', 'Back Up: range', 0, 20, 0.5],
    ['emptyHandPush', 'Back Up: push', 0, 50, 1],
    ['emptyHandDown', 'Back Up: time down', 0.1, 5, 0.1],
    ['ramDashRadius', 'Royalty: range', 0, 10, 0.1],
    ['ramDashPush', 'Royalty: push', 0, 50, 1],
    ['ramDashDown', 'Royalty: time down', 0.1, 5, 0.1],
    ['hammerBase', 'Boot: crater', 0, 10, 0.1],
    ['hammerPerMeter', 'Boot: + per meter', 0, 2, 0.05],
    ['hammerMax', 'Boot: largest', 1, 30, 0.5],
    ['hammerDamage', 'Boot: damage', 0, 500, 5],
    ['hammerShock', 'Boot: shock ×', 1, 4, 0.1],
    ['harvestOverfill', 'Ammo: most ×', 1, 5, 0.25],
    ['dieFirstWindow', 'Die First: window (s)', 0.5, 20, 0.25],
    ['dieFirstRadius', 'Die First: explosion (m)', 0, 40, 0.5],
    ['dieFirstDamage', 'Die First: damage', 0, 500, 5],
    ['dieFirstWheels', 'Die First: early wheels', 0, 5, 1],
    ['faithMax', 'Faith: at a time', 1, 40, 1],
    ['faithSec', 'Faith: lasts (s)', 1, 60, 1],
    ['faithLure', 'Faith: draws from (m)', 0, 40, 1],
    ['faithSeek', 'Faith: seeks from (m)', 5, 80, 1],
    ['faithSpeed', 'Faith: speed ×', 0.5, 4, 0.1],
    ['faithDamage', 'Faith: damage', 0, 100, 1],
    ['faithHitSec', 'Faith: s between blows', 0.2, 10, 0.1],
    ['faithHurt', 'Faith: harm from Hosts ×', 0, 1, 0.01],
    ['followWidth', 'Follow Me: width (m)', 0.4, 6, 0.1],
    ['followDrySec', 'Follow Me: dries in (s)', 0.5, 20, 0.5],
    ['followBurnSec', 'Follow Me: burns (s)', 0.5, 10, 0.5],
    ['followDamage', 'Follow Me: damage', 0, 200, 1],
    ['followAgain', 'Follow Me: s to burn again', 0, 10, 0.5],
    ['followSelfDamage', 'Follow Me: harm to you', 0, 50, 1],
    ['followSelfTick', 'Follow Me: s between harm', 0.1, 2, 0.1],
    ['followSpreadSec', 'Follow Me+: burning run (s)', 0.2, 6, 0.1],
    ['followJumps', 'Follow Me+: jumps', 0, 10, 1],
    ['followSpreadMax', 'Follow Me+: burning at once', 0, 200, 1],
  ]),
  ...folder('Melee', [
    ['meleeRange', 'Range', 1, 12, 0.25],
    ['meleePush', 'Push (m/s)', 0, 40, 1],
    ['meleeCooldown', 'Gap (s)', 0.1, 2, 0.05],
  ]),
  ...folder('Enemy Rhythm', [
    ['rampMinutes', 'Start → late, minutes', 1, 30, 0.5],
    ['ramSlotsMin', 'Rams at once, start', 1, 20, 1],
    ['ramSlotsMax', 'Rams at once, late', 1, 20, 1],
    ['ramIntervalMin', 'Ram gap (s), start', 0, 5, 0.05],
    ['ramIntervalMax', 'Ram gap (s), late', 0, 5, 0.05],
    ['pushDuration', 'Push (s)', 1, 120, 1],
    ['enemyLeashDistance', 'Leash distance', 85, 400, 5],
  ]),
  ...folder('Obelisk Holdout', [
    ['captureKills', 'Kills, at least', 1, 800, 5],
    ['captureField', 'Kills: × horde limit when lit', 0, 4, 0.1],
    ['captureIdleSec', 'No kills (s)', 5, 600, 5],
    ['captureRing', 'Ring radius', 4, 50, 0.5],
    ['altarInteractRadius', 'Altar [E] radius', 2.5, 12, 0.25],
    ['poisToWake', 'POIs to wake it', 0, 6, 1],
    ['obeliskSleepGlow', 'Beam while asleep', 0, 1, 0.01],
    ['wakeRaySec', 'Waking: light travels (s)', 0.1, 5, 0.1],
    ['wakeShake', 'Waking: shake', 0, 2, 0.05],
    ['wakeShakeSec', 'Waking: shake (s)', 0.1, 10, 0.1],
    ['altarClockMinute', 'Clock jumps to minute', 0, 15, 0.5],
    ['altarClockRate', 'Clock speed after ×', 1, 10, 0.25],
    ['altarWaveFill', 'Field filled when lit', 0, 1, 0.05],
    ['holdoutSpawnMult', 'Spawn rate ×', 0, 5, 0.05],
    ['holdoutCapMult', 'Max alive ×', 0.5, 4, 0.05],
  ]),
  ...folder('POI Crates', [
    ['poiRing', 'Ring radius', 4, 40, 0.5],
    ['poiKillsMin', 'Kills, start', 1, 200, 1],
    ['poiKillsMax', 'Kills, late', 1, 600, 5],
    ['poiIdleSec', 'No kills (s)', 5, 300, 5],
    ['poiWaveMin', 'Wave, start', 0, 60, 1],
    ['poiWaveMax', 'Wave, late', 0, 60, 1],
    ['poiHeal', 'Heal', 0, 100, 1],
    ['soulRiseSec', 'Soul rises (s)', 0.05, 2, 0.05],
    ['soulFlySec', 'Soul flies (s)', 0.2, 4, 0.1],
    ['crateShake', 'Crate shake', 0, 0.4, 0.01],
    ['crateGlow', 'Crate glow', 0, 2, 0.05],
    ['obeliskFillGlow', 'Obelisk glow', 0, 3, 0.05],
    ['obeliskSoulShake', 'Obelisk soul shake', 0, 1, 0.01],
    ['crateInteractRadius', '[E] radius', 2.5, 12, 0.25],
    ['powerMax', 'Most powers', 1, 8, 1],
    ['powerIconSize', 'Power icon: size (m)', 0.5, 6, 0.1],
    ['powerIconHigh', 'Power icon: height, closed (m)', 2, 30, 0.5],
    ['powerIconHighScale', 'Power icon: size, closed (×)', 1, 5, 0.1],
    ['powerIconAside', 'Power icon: from the crate (m)', 3, 12, 0.5],
    ['powerIconDropSec', 'Power icon: comes down in (s)', 0.1, 3, 0.1],
    ['powerIconReach', 'Power icon: reach (m)', 0.5, 5, 0.1],
    ['roadCrateKills', 'Road crate: kills', 1, 100, 1],
    ['roadCrateRing', 'Road crate: ring', 4, 40, 0.5],
    ['roadCrateWave', 'Road crate: wave', 0, 60, 1],
    ['rarityWeightCommon', 'Common weight', 0, 100, 1],
    ['rarityWeightRare', 'Rare weight', 0, 100, 1],
    ['rarityWeightRelic', 'Relic weight', 0, 100, 1],
    ['rareDamageBonus', 'Rare damage +', 0, 1, 0.01],
    ['relicDamageBonus', 'Relic damage +', 0, 1, 0.01],
    ['cratePistolWeight', 'Mannlicher weight', 0, 10, 0.1],
    ['crateSmgWeight', 'MP-18 weight', 0, 10, 0.1],
    ['crateShotgunWeight', 'Double Barrel weight', 0, 10, 0.1],
    ['crateRifleWeight', 'Vetterli weight', 0, 10, 0.1],
    ['crateLmgWeight', 'Lewis Gun weight', 0, 10, 0.1],
  ]),
  ...folder('Relic', [
    ['relicPickupDelay', 'Pickup delay (s)', 0, 5, 0.05],
    ['relicPickupRadius', 'Walk-over radius', 2.5, 10, 0.1],
    ['relicInteractRadius', '[E] radius', 2.5, 14, 0.1],
    ['relicWaveFill', 'Field filled when taken', 0, 1, 0.05],
  ]),
  ...folder('Relics', [
    ['relicRushCommon', 'Leave at once: Common', 0, 100, 1],
    ['relicRushRare', 'Leave at once: Rare', 0, 100, 1],
    ['relicRushEpic', 'Leave at once: Epic', 0, 100, 1],
    ['relicRushLegendary', 'Leave at once: Legendary', 0, 100, 1],
    ['relicHalfCommon', 'Half held: Common', 0, 100, 1],
    ['relicHalfRare', 'Half held: Rare', 0, 100, 1],
    ['relicHalfEpic', 'Half held: Epic', 0, 100, 1],
    ['relicHalfLegendary', 'Half held: Legendary', 0, 100, 1],
    ['relicFullCommon', 'All held: Common', 0, 100, 1],
    ['relicFullRare', 'All held: Rare', 0, 100, 1],
    ['relicFullEpic', 'All held: Epic', 0, 100, 1],
    ['relicFullLegendary', 'All held: Legendary', 0, 100, 1],
    ['relicValueCommon', 'Shelf value: Common', 0, 50, 1],
    ['relicValueRare', 'Shelf value: Rare', 0, 50, 1],
    ['relicValueEpic', 'Shelf value: Epic', 0, 50, 1],
    ['relicValueLegendary', 'Shelf value: Legendary', 0, 100, 1],
    ['testamentCooldown', 'Testament: cooldown (s)', 1, 180, 1],
    ['testamentRadius', 'Testament: radius', 0, 20, 0.5],
    ['testamentPush', 'Testament: push', 0, 50, 1],
    ['testamentDown', 'Testament: down (s)', 0.1, 8, 0.1],
    ['candlePickup', 'Candle: pickup range ×', 1, 5, 0.1],
    ['filterSec', 'Filter: lasts (s)', 0, 60, 1],
    ['filterMult', 'Filter: gas damage ×', 0, 1, 0.05],
    ['rosaryGrace', 'Rosary: safe for (s)', 0, 10, 0.25],
    ['seraphAirJumps', 'Feather: air jumps', 0, 5, 1],
    ['seraphGlideFall', 'Feather: glide fall m/s', 0.5, 15, 0.25],
    ['seraphSlamMult', 'Feather: slam height ×', 1, 5, 0.1],
    ['haloSpeed', 'Halo: speed', 5, 120, 1],
    ['haloRange', 'Halo: range', 5, 100, 1],
    ['haloRadius', 'Halo: width', 0.25, 6, 0.05],
    ['haloDamage', 'Halo: damage', 0, 500, 5],
    ['haloTick', 'Halo: s between hits', 0.02, 0.5, 0.01],
    ['haloCooldown', 'Halo: cooldown', 0, 10, 0.1],
    ['haloSize', 'Halo: size drawn', 0.1, 2, 0.05],
    ['trumpetRadius', 'Trumpet: radius', 2, 60, 1],
    ['trumpetDamage', 'Trumpet: damage', 0, 2000, 10],
    ['trumpetShock', 'Trumpet: knockdown ×', 1, 4, 0.1],
    ['trumpetPush', 'Trumpet: push', 0, 50, 1],
    ['trumpetDown', 'Trumpet: down (s)', 0, 8, 0.1],
    ['trumpetPerWheel', 'Trumpet: fill per wheel', 0, 1, 0.01],
    ['grailShieldMax', 'Grail: most shield × HP', 0, 3, 0.05],
    ['grailDecay', 'Grail: shield loss/s', 0, 30, 0.25],
    ['ophanimPickup', 'Ophanim: pickup radius', 1, 15, 0.25],
    ['ophanimTime', 'Ophanim: s per wheel', 1, 120, 1],
    ['ophanimMaxTime', 'Ophanim: most s', 5, 300, 5],
    ['ophanimMaxRings', 'Ophanim: most rings', 1, 24, 1],
    ['ophanimOrbit', 'Ophanim: orbit radius', 1.5, 15, 0.25],
    ['ophanimHeight', 'Ophanim: height', 0, 4, 0.1],
    ['ophanimSize', 'Ophanim: ring size', 0.2, 1.5, 0.05],
    ['ophanimSpin', 'Ophanim: spin (rad/s)', 0.2, 10, 0.1],
    ['ophanimHitRadius', 'Ophanim: ring width', 0.25, 5, 0.05],
    ['ophanimDamage', 'Ophanim: damage', 0, 500, 5],
    ['ophanimTick', 'Ophanim: s between hits', 0.03, 1, 0.01],
  ]),
  ...folder('Ascension', [
    ['ascendCost', 'Shelf value to burn', 1, 300, 5],
    ['ascendCostStep', '+ per layer', 0, 200, 5],
    ['depthClockRate', 'Clock faster per layer', 0, 1, 0.05],
    ['depthRarity', 'Fewer Commons per layer', 0, 5, 0.1],
  ]),
  ...folder('Exit Breach', [
    ['exitRunMin', 'Nearest (m)', 40, 700, 10],
    ['exitRunMax', 'Farthest (m)', 40, 700, 10],
    ['chaseSideDeg', 'Chase: sides (degrees)', 0, 150, 5],
    ['chaseFrontSec', 'Chase: new directions (s)', 0.5, 30, 0.5],
    ['holdRadius', 'Dare: radius', 8, 60, 1],
    ['holdSec', 'Dare: best odds after (s)', 5, 180, 5],
    ['holdChimeSec', 'Dare: sound every (s)', 1, 60, 1],
    ['exitBlastRadius', 'Blast range', 0, 60, 1],
    ['exitBlastPush', 'Blast push (m/s)', 0, 50, 1],
    ['exitBlastDown', 'Blast time down (s)', 0, 10, 0.1],
    ['exitBlastShake', 'Blast shake', 0, 2, 0.05],
    ['exitBreachRadius', 'Channel radius', 2, 12, 0.25],
    ['exitBreachClearance', 'Prop clearance', 2, 15, 0.5],
    ['extractionChannelDuration', 'Channel (s)', 0.5, 20, 0.1],
    ['extractionDecayMultiplier', 'Decay ×', 0, 10, 0.1],
  ]),
  ...folder('Closing Gas', [
    ['gasHoldoutDuration', 'Holdout closing (s)', 5, 600, 5],
    ['gasHoldoutRadius', 'Holdout radius', 40, 240, 5],
    ['gasGrace', 'Grace (s)', 0, 900, 5],
    ['gasCloseDuration', 'Closing (s)', 10, 900, 5],
    ['gasHoldRadius', 'Obelisk radius', 210, 420, 5],
    ['gasChaseStart', 'Chase: starts behind (m)', 10, 300, 5],
    ['gasChaseSurge', 'Chase: comes up in (s)', 0.1, 10, 0.1],
    ['gasChaseSpeed', 'Chase: speed (m/s)', 1, 40, 0.5],
    ['gasExitMargin', 'Room outside the dare', 0, 30, 1],
    ['gasSqueezeSec', 'Exit swallowed (s)', 5, 300, 5],
    ['gasDamageMin', 'Damage/s, start', 0, 50, 0.5],
    ['gasDamageMax', 'Damage/s, late', 0, 50, 0.5],
    ['gasDamageRamp', 'Damage ramp (s)', 0.1, 30, 0.1],
    ['gasWarnDistance', 'Warning distance', 0, 100, 1],
  ]),
  ...folder('Hit Direction', [
    ['hitMarkSec', 'Mark lasts (s)', 0.2, 5, 0.1],
    ['hitMarkMergeDeg', 'One mark within (degrees)', 5, 120, 5],
  ]),
  ...folder('World Titles', [
    ['titleCrossSize', 'Crossing: letters (m)', 0.5, 20, 0.1],
    ['titleCrossDist', 'Crossing: distance (m)', 15, 200, 1],
    ['titleChargeSize', 'Obelisk: letters (m)', 0.5, 20, 0.1],
    ['titleChargeDist', 'Obelisk: distance (m)', 15, 70, 1],
    ['titleChargeFrom', 'Obelisk: appears within (m)', 50, 250, 5],
    ['titleExitSize', 'Get out: letters (m)', 0.5, 20, 0.1],
    ['titleExitDist', 'Get out: distance (m)', 15, 120, 1],
    ['titleSeenSec', 'Seen before it fades (s)', 0, 10, 0.1],
    ['titleFadeSec', 'Fade (s)', 0.1, 15, 0.1],
    ['titleHudMaxSec', 'HUD back by (s)', 0, 30, 0.5],
    ['titleNear', 'Gone within (m)', 0, 40, 1],
  ]),
  ...folder('HUD', [
    ['compassFlySec', 'Arrow to compass (s)', 0.2, 5, 0.1],
    ['compassAimDeg', 'Compass: names within (degrees)', 1, 30, 1],
    ['objectiveSec', 'Objective stays (s)', 1, 60, 1],
    ['ringTextCaptures', 'Ring text: first crates', 0, 20, 1],
    ['weaponNameSec', 'Gun name stays (s)', 0, 30, 0.5],
    ['statIconSec', 'Stat icons stay (s)', 0, 60, 1],
  ]),
  ...folder('Supply Drop', [
    ['dropFirstSec', 'First after (s)', 0, 10, 0.1],
    ['dropGapSec', 'Between places (s)', 0, 5, 0.05],
    ['dropFallSec', 'Fall (s)', 0.3, 6, 0.1],
    ['dropLength', 'Seen falling (m)', 50, 600, 10],
    ['dropSmokeSec', 'Trail stays (s)', 0.2, 30, 0.2],
    ['dropShake', 'Shake up close', 0, 3, 0.05],
    ['dropShakeRange', 'Shake range (m)', 10, 600, 10],
  ]),
  ...folder('Tutorials', [
    ['hintShowSec', 'On screen (s)', 1, 15, 0.5],
    ['hintGapSec', 'Quiet after a hint (s)', 0, 60, 1],
    ['hintAgainSec', 'Same hint again (s)', 5, 300, 5],
    ['hintMaxShows', 'Gives up after', 1, 10, 1],
    ['hintHitSec', 'After a hit (s)', 0.5, 10, 0.5],
    ['hintWalkSec', 'Sprint: after walking (s)', 1, 60, 1],
    ['hintIdleSec', 'Walk: after standing (s)', 1, 60, 1],
    ['hintShootRange', 'Shoot: Host within (m)', 5, 90, 1],
    ['hintSlideStamina', 'Slide: stamina left', 0.05, 1, 0.05],
    ['hintHqWalkSec', 'Shift: after walking in the HQ (s)', 0, 20, 0.1],
    ['hintSprintSec', 'Sprint learned (s)', 0.2, 5, 0.1],
    ['hintDashes', 'Dash learned (dashes)', 1, 20, 1],
  ]),
];
