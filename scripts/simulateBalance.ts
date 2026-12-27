/**
 * Headless balance check: `npm run sim`. `-- builds`, `relic`, `stay` or `layers` prints only that table, so they can run at once.
 * `set=popTargets:1,slotWild:8` tries other values, `12.health:3` a row of the timeline. `cards` after it plays with level-up cards instead of the stat machine.
 *
 * Plays whole runs with the real loadout, upgrade, XP and wave code. Only the player is a model:
 * a fixed accuracy, no powers, wild rolls that find someone nearby as often as the crowd is thick, and Hosts that get to touch it once it cannot keep up. Use it to compare
 * builds with each other, not to predict exact survival. Wheels are too rare to be modelled.
 */
import savedGameplay from '../src/game/savedGameplay.json';
import { DEFAULT_GAMEPLAY_CONFIG, GameplayConfig, scaleByTime } from '../src/game/gameConfig';
import { contactDamage, HOST_TYPES, hostTypeIndex } from '../src/game/enemyTypes';
import { Loadout } from '../src/game/loadout';
import { RunState } from '../src/game/runState';
import { isPowerLevel } from '../src/game/powers';
import { MACHINES, POI_MACHINES, SlotLever, SlotLuck } from '../src/game/slots';
import { popTargets, retaliateRadius, retaliateWait, ricochetBounces, slideShare, splitRounds } from '../src/game/wilds';
import { rollDraft, UpgradeDef, UpgradeId } from '../src/game/upgrades';
import { WaveDirector } from '../src/game/waveDirector';
import { relicChance } from '../src/game/relics';
import { RARITIES, rollWeapon, WEAPONS, WeaponDrop } from '../src/game/weapons';

const cfg: GameplayConfig = { ...DEFAULT_GAMEPLAY_CONFIG, ...savedGameplay };
if (process.argv.includes('cards')) cfg.statMachines = false;
for (const pair of (process.argv.find((a) => a.startsWith('set='))?.slice(4) ?? '').split(',').filter(Boolean)) {
  const [key, value] = pair.split(':');
  const [minute, column] = key.split('.');
  const row = cfg.timeline.find((r) => r.minute === Number(minute));
  if (row && column in row) {
    cfg.timeline = cfg.timeline.map((r) => (r === row ? { ...r, [column]: Number(value) } : r));
    continue;
  }
  if (!(key in cfg)) throw new Error(`No such value: ${key}`);
  Object.assign(cfg, { [key]: Number(value) });
}

const ACCURACY = 0.7;
const ENGAGE_DIST = 35; // meters at which the player starts shooting them
const KITE_SEC = 20; // how long the player keeps one from touching once it is in range. A real player outruns walkers for far longer in the open
const TOUCH_SHARE = 0.002; // share of the time those past that get to touch
const SHARD_SHARE = 0.65; // of the shards get collected, plus a bit for each pickup range upgrade
const SHARD_SHARE_UP = 0.07;
const SHARD_DELAY = 5;
const SLIDE_EVERY_SEC = 6; // how often the player slides once it reloads the gun
const BLAST_PER_M2 = 0.12; // Hosts per square meter around a player who gets touched
const POI_TIMES = [60, 165, 270];
// The stat machine: how often the player gets to one, and spends all they have. Not during the holdout or the escape
const MACHINE_FIRST_SEC = 60;
const MACHINE_EVERY_SEC = Number(process.argv.find((a) => a.startsWith('every='))?.slice(6)) || 90;
const HOLDOUT_START = 540;
const RUSH_MINUTES = [1, 2, 4, 6, 8, 9, 10, 11, 12.5]; // when the altar is lit, to see what taking the relic then costs
const RUSH_RUNS = 60;
const STAY_SECONDS = [0, 15, 30, 45, 60]; // held at the exit. The gas is not modelled
const RUN_SPEED = 15.5; // m/s on the way to the exit: sprinting only as long as the stamina lasts
const HOLD_KITE_SEC = 5; // as KITE_SEC, in the small circle around the exit
const STAY_LIT_MINUTES = [1, 9.5];
const OVERRUN_SEC = 30; // this long at the alive limit counts as overrun
const ENDLESS_SEC = 960; // the runs that never light the altar, to find when each build breaks
const DT = 1 / 60;
const RUNS = 200;

let seed = 1;
const rng = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Policy = (options: UpgradeDef[]) => UpgradeDef | null;
const prefer = (order: UpgradeId[]): Policy => (o) => {
  for (const id of order) {
    const hit = o.find((u) => u.id === id);
    if (hit) return hit;
  }
  return o[0];
};
const DPS_ORDER: UpgradeId[] = ['damage', 'fireRate', 'magazine', 'reload'];

const relic = (i: number): WeaponDrop => ({ def: WEAPONS[i], rarity: RARITIES[RARITIES.length - 1] });
/** Which lever each build pulls. A machine leaves less to choose than cards do. */
const levers = new Map<Policy, SlotLever | 'both' | null>();
const BUILDS: Array<{ name: string; pick: Policy; crate: () => WeaponDrop | null }> = [
  { name: 'No upgrades, no crates', pick: () => null, crate: () => null },
  { name: 'All survival', pick: prefer(['armor', 'leech', 'maxHp', 'speed', 'dash']), crate: () => rollWeapon(cfg, rng) },
  { name: 'Random picks', pick: (o) => o[Math.floor(rng() * o.length)], crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage', pick: prefer(DPS_ORDER), crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage, no crates', pick: prefer(DPS_ORDER), crate: () => null },
  { name: 'Lucky: all damage + Relic MP-18', pick: prefer(DPS_ORDER), crate: () => relic(1) },
  { name: 'Lucky: all damage + Relic Double Barrel', pick: prefer(DPS_ORDER), crate: () => relic(2) },
  { name: 'Lucky: all damage + Relic Vetterli', pick: prefer(DPS_ORDER), crate: () => relic(3) },
  { name: 'Lucky: all damage + Relic Lewis Gun', pick: prefer(DPS_ORDER), crate: () => relic(4) },
];

BUILDS.forEach((b, i) => levers.set(b.pick, i === 0 ? null : i === 1 ? 'survival' : i === 2 ? 'both' : 'offense'));

interface Result {
  wilds: number; wildShare: number;
  poiSec: number; holdoutSec: number; endSec: number; kills: number; level: number; dps: number; killTimeRatio: number;
  escapeLost: number; escapeSwarmed: number; escapeLevel: number; escapeEnd: number; escapeDied: number;
  capShare: number; overrunAt: number; damageTaken: number; healed: number; maxTime: number; level2: number; level10: number;
}

function simulate(pick: Policy, crate: () => WeaponDrop | null, endless = false, holdoutStart = HOLDOUT_START, staySec = 0, depth = 0): Result {
  const run = new RunState();
  run.depth = depth;
  run.transition('reliquary');
  run.transition('explore');
  const gun = new Loadout(cfg);
  let cards = 0; // still to be picked
  const director = new WaveDirector(cfg);
  const enemies: Array<{ hp: number; full: number; dmg: number; at: number; xp: number }> = [];
  // Nobody appears in plain sight closer than `hostSpawnSeen`. One of the directions lies ahead of the player
  const aheadShare = cfg.hostSpawnInView ? 1 : 1 / Math.max(1, cfg.hostFronts);
  const seenDepth = cfg.hostSpawnInView ? cfg.hostViewDepth : 0;
  const shards: Array<{ at: number; xp: number }> = [];
  let healed = 0;
  let taken = 0;
  let spawnAcc = 0;
  let contactCd = 0;
  let poiLeft = 0;
  let poiSec = 0;
  let holdout = false;
  let holdoutLeft = 1;
  let holdoutSec = 0;
  let runEnd = endless ? ENDLESS_SEC : Infinity;
  let atCap = 0;
  let escapeAt = Infinity;
  let arriveAt = Infinity;
  let escapeTaken = 0;
  let escapeCap = 0;
  let escapeLevel = 0;
  let escapeDied = 0;
  let hp = 0; // tracked during the escape only, which starts at full health
  let overrunAt = 0;
  let capTime = 0;
  let maxTime = Infinity;
  let level2 = 0;
  let level10 = 0;
  let poi = 0;
  let captured = 0;
  let roadLeft = 1; // the crate on the road, share of its kills still to make
  let holdoutWave = false;
  run.on('player:levelup', ({ level }) => {
    healed += cfg.levelUpHeal;
    if (level === cfg.maxLevel) maxTime = t;
    if (level === 2) level2 = t;
    if (level === 10) level10 = t;
    cards++;
  });
  const luck = new SlotLuck();
  // The one in the graves, and one at every POI taken. The player goes from one to the next
  const machines = [MACHINES[0]];
  const kinds = Math.floor(rng() * POI_MACHINES.length);
  let visits = 0;
  let nextVisit = MACHINE_FIRST_SEC;
  const visitMachine = (): void => {
    const lever = levers.get(pick) ?? null;
    if (lever === null || holdout || t < nextVisit || t > escapeAt) return;
    nextVisit = t + MACHINE_EVERY_SEC;
    const machine = machines[visits++ % machines.length];
    let turn = 0;
    for (;;) {
      let side: SlotLever = lever === 'both' ? (turn++ % 2 ? 'survival' : 'offense') : lever;
      if (lever === 'both' && !luck.open(cfg, machine, side, gun.stacks, gun.wilds)) side = side === 'offense' ? 'survival' : 'offense';
      if (!luck.open(cfg, machine, side, gun.stacks, gun.wilds) || !run.payPull(cfg)) return;
      healed += cfg.levelUpHeal;
      if (run.level === 2) level2 = t;
      if (run.level === 10) level10 = t;
      const prize = luck.pull(cfg, machine, side, gun.stacks, gun.wilds, rng)!;
      if (prize.wild) gun.addWild(prize.wild.id);
      if (prize.upgrade) gun.addUpgrade(prize.upgrade.id, prize.amount);
    }
  };
  const pickCards = (): void => {
    if (cfg.statMachines) {
      visitMachine();
      return;
    }
    for (; cards > 0; cards--) {
      // Powers are not modelled: the pick is simply gone
      if (isPowerLevel(cfg, run.level - cards + 1)) continue;
      const u = pick(rollDraft(cfg, gun.stacks, rng));
      if (u) gun.addUpgrade(u.id);
    }
  };
  const spawn = (n: number): void => {
    for (let i = 0; i < n; i++) {
      const r = rng();
      // Tough groups are a quarter of the size
      const type = HOST_TYPES[hostTypeIndex(r < director.now.quick ? 'quick' : r < director.now.quick + director.now.tough / 4 ? 'tough' : 'host')];
      const from = rng() < aheadShare ? cfg.hostSpawnSeen + rng() * seenDepth : cfg.hostSpawnMin + rng() * (cfg.hostSpawnMax - cfg.hostSpawnMin);
      const walk = (from - ENGAGE_DIST) / cfg[type.speed];
      enemies.push({ hp: cfg[type.health] * director.now.health, full: cfg[type.health] * director.now.health, dmg: cfg[type.damage] * director.now.damage, at: t + walk, xp: cfg[type.xp] });
    }
  };
  let t = 0;
  let wildKills = 0;
  let slideAt = 0;
  let blastAt = 0;
  /** Something hits one of those close to the player: the first at or after `from`. Returns its place, or -1. */
  const hitOne = (from: number): number => {
    for (let i = from; i < enemies.length; i++) if (enemies[i].at <= t) return i;
    return -1;
  };
  const bury = (i: number, heal: number): void => {
    const { xp } = enemies.splice(i, 1)[0];
    healed += gun.healPerKill * heal;
    run.addKill();
    // Picked up some seconds later, as the player gets round to it
    if (rng() < Math.min(1, SHARD_SHARE + gun.stacks.pickup * SHARD_SHARE_UP)) shards.push({ at: t + SHARD_DELAY, xp });
    charge(1);
  };
  /** Up to `count` hits by a wild roll. Each finds someone as often as the crowd is thick. Bodies it kills with `pops` burst. */
  const wildHits = (count: number, damage: number, near: number, pops: number[] | null): void => {
    for (let n = 0; n < count; n++) {
      if (rng() > Math.min(0.9, near / 30)) return;
      const i = hitOne(0);
      if (i < 0) return;
      const full = enemies[i].full;
      enemies[i].hp -= damage;
      if (enemies[i].hp > 0) continue;
      wildKills++;
      pops?.push(full);
      bury(i, cfg.wildHeal);
    }
  };
  const charge = (kills: number): void => {
    if (holdout) holdoutLeft -= kills / run.chargeKills;
    else if (roadLeft > 0) roadLeft -= kills / cfg.roadCrateKills;
    else if (poiLeft > 0) poiLeft -= kills / scaleByTime(cfg, run.hordeSec, cfg.poiKillsMin, cfg.poiKillsMax);
  };
  for (; t < runEnd; t += DT) {
    const healedBefore = healed;
    const takenBefore = taken;
    while (shards.length > 0 && shards[0].at <= t) run.addXp(shards.shift()!.xp, cfg);
    pickCards();
    if (!endless && t >= holdoutStart && holdoutLeft > 0 && poiLeft <= 0 && !holdout) holdout = run.lightAltar(cfg);
    run.tick(DT, cfg);
    director.update(DT, run.hordeSec, holdout, t > cfg.hordeStartDelay, poiLeft > 0, run.opening(cfg));
    if (holdout) {
      holdoutSec += DT;
      holdoutLeft -= DT / cfg.captureIdleSec;
      if (holdoutLeft <= 0) {
        holdout = false;
        run.transition('relic_dropped');
        run.takeRelic(cfg);
        director.update(0, run.hordeSec, false, true);
        spawn(Math.round(director.now.alive * cfg.relicWaveFill) - enemies.length);
        arriveAt = t + (cfg.exitRunMin + cfg.exitRunMax) / 2 / RUN_SPEED;
        runEnd = arriveAt + staySec + cfg.extractionChannelDuration;
        escapeAt = t;
        escapeTaken = taken;
        escapeCap = capTime;
        escapeLevel = run.level;
        hp = cfg.playerMaxHp + gun.bonusMaxHp;
      }
    }
    if (poi < POI_TIMES.length && !holdout && t < escapeAt && t >= POI_TIMES[poi] && poiLeft <= 0) {
      poi++;
      poiLeft = 1;
      spawn(Math.round(scaleByTime(cfg, run.hordeSec, cfg.poiWaveMin, cfg.poiWaveMax)));
    }
    if (poiLeft > 0) {
      poiSec += DT;
      poiLeft -= DT / cfg.poiIdleSec;
    }
    const road = roadLeft <= 0 && roadLeft > -Infinity;
    if (road || (poi > captured && poiLeft <= 0)) {
      if (road) roadLeft = -Infinity;
      else {
        machines.push(POI_MACHINES[(kinds + captured) % POI_MACHINES.length]);
        captured++;
      }
      run.crateOpened('', road, { x: 0, y: 0, z: 0 }, cfg);
      const drop = crate();
      if (drop) {
        healed += cfg.poiHeal;
        if (RARITIES.indexOf(drop.rarity) >= RARITIES.indexOf(gun.weapon.rarity)) gun.equip(drop);
      }
    }
    if (holdout && !holdoutWave) {
      holdoutWave = true;
      spawn(Math.round(director.now.alive * cfg.altarWaveFill) - enemies.length);
    }
    const cap = director.maxActive;
    if (t > cfg.hordeStartDelay && enemies.length < cap) {
      spawnAcc += DT * director.spawnRate;
      while (spawnAcc >= 1) {
        spawnAcc--;
        spawn(1);
      }
    }
    const full = enemies.length >= cap * 0.95;
    if (full) capTime += DT;
    atCap = full ? atCap + DT : 0;
    if (!overrunAt && atCap >= OVERRUN_SEC) overrunAt = t;

    gun.tick(DT);
    if (gun.wilds.slideReload > 0 && t >= slideAt && gun.loadShare(slideShare(cfg, gun.wilds.slideReload))) slideAt = t + Math.max(SLIDE_EVERY_SEC, cfg.slideReloadWait);
    let near = 0;
    for (const e of enemies) if (e.at <= t) near++;
    if (near > 0) {
      if (gun.ammo === 0) gun.startReload();
      else if (gun.tryFire() && rng() < ACCURACY) {
        // Spread and piercing hurt everyone they reach, about five in a crowd. A single bullet carries on what is left
        const { scatter, piercingWidthKey } = gun.weapon.def;
        const crowd = scatter !== undefined || piercingWidthKey !== undefined;
        const full = gun.stats.damage * (scatter ? 2 : 1);
        let dmg = full;
        let first = true;
        const pops: number[] = [];
        for (let i = 0; i < enemies.length && dmg > 0; i++) {
          if (enemies[i].at > t) continue;
          // Later targets need the crowd to line up
          if (!first && rng() > Math.min(crowd ? 0.8 : 0.6, near / 30)) break;
          first = false;
          enemies[i].hp -= dmg;
          dmg = crowd ? full : -enemies[i].hp;
          if (enemies[i].hp <= 0) {
            pops.push(enemies[i].full);
            bury(i--, 1);
          }
        }
        // Half of the extra bullets go wide
        if (gun.wilds.splitShot > 0) wildHits(Math.round(splitRounds(cfg, gun.wilds.splitShot) * (scatter ? 2 : 1) * (0.5 + rng() * 0.5)), gun.stats.damage, near, pops);
        if (gun.wilds.ricochet > 0) wildHits(ricochetBounces(cfg, gun.wilds.ricochet), gun.stats.damage * cfg.ricochetDamage, near, pops);
        if (gun.wilds.corpsePop > 0) for (const health of pops) wildHits(popTargets(cfg, gun.wilds.corpsePop), health * cfg.popDamage, near, null);
      }
    }
    // The blast as the player arrives throws down whoever is there
    if (t >= arriveAt && t - DT < arriveAt) contactCd = Math.max(contactCd, cfg.exitBlastDown);
    contactCd -= DT;
    if (contactCd <= 0) {
      contactCd = cfg.contactInterval;
      let touching = 0;
      let hardest = 0;
      for (const e of enemies) {
        if (e.at + (t >= arriveAt ? HOLD_KITE_SEC : KITE_SEC) > t || rng() >= TOUCH_SHARE) continue;
        touching++;
        hardest = Math.max(hardest, e.dmg);
      }
      if (touching > 0) {
        taken += contactDamage(cfg, hardest, touching) * gun.damageTakenMult;
        if (gun.wilds.retaliation > 0 && t >= blastAt) {
          blastAt = t + retaliateWait(cfg, gun.wilds.retaliation);
          wildHits(Math.round(Math.PI * retaliateRadius(cfg, gun.wilds.retaliation) ** 2 * BLAST_PER_M2), cfg.retaliateDamage * cfg.hostHealth * director.now.health, near, null);
        }
      }
    }
    if (t > escapeAt) {
      hp = Math.min(cfg.playerMaxHp + gun.bonusMaxHp, hp + healed - healedBefore) - (taken - takenBefore);
      if (hp <= 0) escapeDied = 1;
    }
  }
  const base = new Loadout(cfg);
  return {
    wilds: Object.values(gun.wilds).reduce((a, b) => a + b, 0), wildShare: wildKills / Math.max(1, run.kills),
    escapeLost: taken - escapeTaken, escapeSwarmed: (capTime - escapeCap) / Math.max(DT, t - escapeAt), escapeLevel, escapeEnd: run.hordeSec / 60, escapeDied,
    poiSec: poiSec / POI_TIMES.length, holdoutSec, endSec: t, kills: run.kills, level: run.level, dps: gun.stats.sustainedDps, killTimeRatio: gun.stats.sustainedDps / base.stats.sustainedDps,
    capShare: capTime / t, overrunAt: overrunAt || t, damageTaken: taken, healed: healed + gun.bonusMaxHp, maxTime: Math.min(maxTime, t), level2, level10,
  };
}

const only = ['builds', 'relic', 'stay', 'layers'].find((a) => process.argv.includes(a));
if (!only || only === 'builds') {
  console.log(`${RUNS} runs per build\n`);
  const rows = BUILDS.map((b) => {
    const all = Array.from({ length: RUNS }, () => simulate(b.pick, b.crate));
    const endless = Array.from({ length: RUNS / 4 }, () => simulate(b.pick, b.crate, true));
    const avg = (k: keyof Result): number => all.reduce((s, r) => s + r[k], 0) / all.length;
    return {
      build: b.name,
      kills: Math.round(avg('kills')),
      level: Number(avg('level').toFixed(1)),
      ...(cfg.statMachines ? { 'wild ranks': Number(avg('wilds').toFixed(1)), 'wild kills': `${Math.round(avg('wildShare') * 100)}%` } : {}),
      'level 2 at (s)': Math.round(avg('level2')),
      'level 10 at (s)': Math.round(avg('level10')),
      'max level at (s)': Math.round(avg('maxTime')),
      'run (s)': Math.round(avg('endSec')),
      'POI (s)': Math.round(avg('poiSec')),
      'holdout (s)': Math.round(avg('holdoutSec')),
      'end DPS': Math.round(avg('dps')),
      'DPS vs start': `${avg('killTimeRatio').toFixed(2)}x`,
      'overrun at (min)': Number((endless.reduce((s, r) => s + r.overrunAt, 0) / endless.length / 60).toFixed(1)),
      'time swarmed': `${Math.round(avg('capShare') * 100)}%`,
      'HP lost': Math.round(avg('damageTaken')),
      'HP gained': Math.round(avg('healed')),
    };
  });
  console.table(rows);
}

if (!only || only === 'relic') {
  console.log(`Taking the relic: random picks, ${RUSH_RUNS} runs per row. HP lost and deaths are during the escape only, from full health`);
  console.table(RUSH_MINUTES.map((minute) => {
    const all = Array.from({ length: RUSH_RUNS }, () => simulate(BUILDS[2].pick, BUILDS[2].crate, false, minute * 60));
    const avg = (k: keyof Result): number => all.reduce((s, r) => s + r[k], 0) / all.length;
    return {
      'altar lit (min)': minute,
      'holdout (s)': Math.round(avg('holdoutSec')),
      'level at relic': Number(avg('escapeLevel').toFixed(1)),
      'clock at exit (min)': Number(avg('escapeEnd').toFixed(1)),
      'escape swarmed': `${Math.round(avg('escapeSwarmed') * 100)}%`,
      'escape HP lost': Math.round(avg('escapeLost')),
      died: `${Math.round(avg('escapeDied') * 100)}%`,
    };
  }));
}

if (!only || only === 'stay') {
  const worth = [cfg.relicValueCommon, cfg.relicValueRare, cfg.relicValueEpic, cfg.relicValueLegendary];
  console.log(`Holding out at the exit, random picks, ${RUSH_RUNS} runs per row. Hours to the first layer (${cfg.ascendCost}) count the runs lost`);
  console.table(STAY_LIT_MINUTES.flatMap((minute) => STAY_SECONDS.map((sec) => {
    const all = Array.from({ length: RUSH_RUNS }, () => simulate(BUILDS[2].pick, BUILDS[2].crate, false, minute * 60, sec));
    const avg = (k: keyof Result): number => all.reduce((s, r) => s + r[k], 0) / all.length;
    const chance = worth.map((_, i) => relicChance(cfg, i, sec / cfg.holdSec, 0));
    const value = chance.reduce((s, c, i) => s + c * worth[i], 0);
    const runs = cfg.ascendCost / (value * Math.max(0.01, 1 - avg('escapeDied')));
    return {
      'altar lit (min)': minute,
      'held (s)': sec,
      Legendary: `${Math.round(chance[3] * 100)}%`,
      'relic worth': Number(value.toFixed(1)),
      died: `${Math.round(avg('escapeDied') * 100)}%`,
      'run (min)': Number((avg('endSec') / 60).toFixed(1)),
      'runs to a layer': Math.round(runs),
      'hours to a layer': Number(((runs * avg('endSec')) / 3600).toFixed(1)),
    };
  })));
}

if (!only || only === 'layers') {
  console.log(`Layers of Heaven: random picks, ${RUSH_RUNS} runs per cell, deaths in the escape by when the altar is lit`);
  console.table([0, 1, 2, 3].map((depth) => Object.fromEntries([['layers broken', depth], ...[5, 6, 7, 8].map((minute) => {
    let died = 0;
    for (let i = 0; i < RUSH_RUNS; i++) died += simulate(BUILDS[2].pick, BUILDS[2].crate, false, minute * 60, 0, depth).escapeDied;
    return [`lit at ${minute} min`, `${Math.round((died / RUSH_RUNS) * 100)}%`];
  })])));
}

const drops: Record<string, number> = {};
for (let i = 0; i < 100000; i++) {
  const d = rollWeapon(cfg, rng);
  const k = `${d.rarity.name} ${d.def.name}`;
  drops[k] = (drops[k] ?? 0) + 1;
}
console.log('Crate odds:', Object.entries(drops).map(([k, n]) => `${k} ${(n / 1000).toFixed(1)}%`).join(', '));
