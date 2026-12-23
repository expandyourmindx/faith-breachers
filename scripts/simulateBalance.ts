/**
 * Headless balance check: `npm run sim`.
 *
 * Plays whole runs with the real loadout, upgrade, XP and wave code. Only the player is a model:
 * a fixed accuracy, no powers, and Hosts that get to touch it once it cannot keep up. Use it to compare
 * builds with each other, not to predict exact survival. Wheels are too rare to be modelled.
 */
import savedGameplay from '../src/game/savedGameplay.json';
import { DEFAULT_GAMEPLAY_CONFIG, GameplayConfig, scaleByTime } from '../src/game/gameConfig';
import { contactDamage, HOST_TYPES, hostTypeIndex } from '../src/game/enemyTypes';
import { Loadout } from '../src/game/loadout';
import { RunState } from '../src/game/runState';
import { isPowerLevel } from '../src/game/powers';
import { rollDraft, UpgradeDef, UpgradeId } from '../src/game/upgrades';
import { WaveDirector } from '../src/game/waveDirector';
import { RARITIES, rollWeapon, WEAPONS, WeaponDrop } from '../src/game/weapons';

const cfg: GameplayConfig = { ...DEFAULT_GAMEPLAY_CONFIG, ...savedGameplay };

const ACCURACY = 0.7;
const ENGAGE_DIST = 35; // meters at which the player starts shooting them
const KITE_SEC = 20; // how long the player keeps one from touching once it is in range
const TOUCH_SHARE = 0.002; // share of the time those past that get to touch
const SHARD_SHARE = 0.65; // of the shards get collected, plus a bit for each pickup range upgrade
const SHARD_SHARE_UP = 0.07;
const SHARD_DELAY = 5;
const POI_TIMES = [60, 165, 270];
const HOLDOUT_START = 540;
const EXTRACT_SEC = 40;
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
const BUILDS: Array<{ name: string; pick: Policy; crate: () => WeaponDrop | null }> = [
  { name: 'No upgrades, no crates', pick: () => null, crate: () => null },
  { name: 'All survival', pick: prefer(['armor', 'leech', 'maxHp', 'speed', 'dash']), crate: () => rollWeapon(cfg, rng) },
  { name: 'Random picks', pick: (o) => o[Math.floor(rng() * o.length)], crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage', pick: prefer(DPS_ORDER), crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage, no crates', pick: prefer(DPS_ORDER), crate: () => null },
  { name: 'Lucky: all damage + Relic MP-18', pick: prefer(DPS_ORDER), crate: () => relic(1) },
  { name: 'Lucky: all damage + Relic Double Barrel', pick: prefer(DPS_ORDER), crate: () => relic(2) },
  { name: 'Lucky: all damage + Relic Vetterli', pick: prefer(DPS_ORDER), crate: () => relic(3) },
];

interface Result {
  poiSec: number; holdoutSec: number; endSec: number; kills: number; level: number; dps: number; killTimeRatio: number;
  capShare: number; overrunAt: number; damageTaken: number; healed: number; maxTime: number; level2: number; level10: number;
}

function simulate(pick: Policy, crate: () => WeaponDrop | null, endless = false): Result {
  const run = new RunState();
  run.transition('reliquary');
  run.transition('explore');
  const gun = new Loadout(cfg);
  const director = new WaveDirector(cfg);
  const enemies: Array<{ hp: number; dmg: number; at: number; xp: number }> = [];
  const { hostSpawnMin, hostSpawnMax } = cfg;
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
  let overrunAt = 0;
  let capTime = 0;
  let maxTime = Infinity;
  let level2 = 0;
  let level10 = 0;
  let poi = 0;
  let captured = 0;
  let holdoutWave = false;
  run.on('player:levelup', ({ level }) => {
    healed += cfg.levelUpHeal;
    if (level === cfg.maxLevel) maxTime = t;
    if (level === 2) level2 = t;
    if (level === 10) level10 = t;
    // Powers are not modelled: the pick is simply gone
    if (isPowerLevel(cfg, level)) return;
    const u = pick(rollDraft(cfg, gun.stacks, rng));
    if (u) gun.addUpgrade(u.id);
  });
  const spawn = (n: number): void => {
    for (let i = 0; i < n; i++) {
      const r = rng();
      // Tough groups are a quarter of the size
      const type = HOST_TYPES[hostTypeIndex(r < director.now.quick ? 'quick' : r < director.now.quick + director.now.tough / 4 ? 'tough' : 'host')];
      const walk = (hostSpawnMin + rng() * (hostSpawnMax - hostSpawnMin) - ENGAGE_DIST) / cfg[type.speed];
      enemies.push({ hp: cfg[type.health] * director.now.health, dmg: cfg[type.damage] * director.now.damage, at: t + walk, xp: cfg[type.xp] });
    }
  };
  let t = 0;
  const charge = (kills: number): void => {
    if (holdout) holdoutLeft -= kills / scaleByTime(cfg, t, cfg.captureKillsMin, cfg.captureKillsMax);
    else if (poiLeft > 0) poiLeft -= kills / scaleByTime(cfg, t, cfg.poiKillsMin, cfg.poiKillsMax);
  };
  for (; t < runEnd; t += DT) {
    while (shards.length > 0 && shards[0].at <= t) run.addXp(shards.shift()!.xp, cfg);
    if (!endless && t >= HOLDOUT_START && holdoutLeft > 0 && poiLeft <= 0) holdout = true;
    director.update(DT, t, holdout, t > cfg.hordeStartDelay, poiLeft > 0);
    if (holdout) {
      holdoutSec += DT;
      holdoutLeft -= DT / cfg.captureIdleSec;
      if (holdoutLeft <= 0) {
        holdout = false;
        runEnd = t + EXTRACT_SEC;
      }
    }
    if (poi < POI_TIMES.length && t >= POI_TIMES[poi] && poiLeft <= 0) {
      poi++;
      poiLeft = 1;
      spawn(Math.round(scaleByTime(cfg, t, cfg.poiWaveMin, cfg.poiWaveMax)));
    }
    if (poiLeft > 0) {
      poiSec += DT;
      poiLeft -= DT / cfg.poiIdleSec;
    }
    if (poi > captured && poiLeft <= 0) {
      captured++;
      const drop = crate();
      if (drop) {
        healed += cfg.poiHeal;
        if (RARITIES.indexOf(drop.rarity) >= RARITIES.indexOf(gun.weapon.rarity)) gun.equip(drop);
      }
    }
    if (holdout && !holdoutWave) {
      holdoutWave = true;
      spawn(Math.round(scaleByTime(cfg, t, cfg.holdoutWaveMin, cfg.holdoutWaveMax)));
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
        for (let i = 0; i < enemies.length && dmg > 0; i++) {
          if (enemies[i].at > t) continue;
          // Later targets need the crowd to line up
          if (!first && rng() > Math.min(crowd ? 0.8 : 0.6, near / 30)) break;
          first = false;
          enemies[i].hp -= dmg;
          dmg = crowd ? full : -enemies[i].hp;
          if (enemies[i].hp <= 0) {
            const { xp } = enemies.splice(i--, 1)[0];
            healed += gun.healPerKill;
            run.addKill();
            // Picked up some seconds later, as the player gets round to it
            if (rng() < Math.min(1, SHARD_SHARE + gun.stacks.pickup * SHARD_SHARE_UP)) shards.push({ at: t + SHARD_DELAY, xp });
            charge(1);
          }
        }
      }
    }
    contactCd -= DT;
    if (contactCd <= 0) {
      contactCd = cfg.contactInterval;
      let touching = 0;
      let hardest = 0;
      for (const e of enemies) {
        if (e.at + KITE_SEC > t || rng() >= TOUCH_SHARE) continue;
        touching++;
        hardest = Math.max(hardest, e.dmg);
      }
      if (touching > 0) taken += contactDamage(cfg, hardest, touching) * gun.damageTakenMult;
    }
  }
  const base = new Loadout(cfg);
  return {
    poiSec: poiSec / POI_TIMES.length, holdoutSec, endSec: t, kills: run.kills, level: run.level, dps: gun.stats.sustainedDps, killTimeRatio: gun.stats.sustainedDps / base.stats.sustainedDps,
    capShare: capTime / t, overrunAt: overrunAt || t, damageTaken: taken, healed: healed + gun.bonusMaxHp, maxTime: Math.min(maxTime, t), level2, level10,
  };
}

console.log(`${RUNS} runs per build\n`);
const rows = BUILDS.map((b) => {
  const all = Array.from({ length: RUNS }, () => simulate(b.pick, b.crate));
  const endless = Array.from({ length: RUNS / 4 }, () => simulate(b.pick, b.crate, true));
  const avg = (k: keyof Result): number => all.reduce((s, r) => s + r[k], 0) / all.length;
  return {
    build: b.name,
    kills: Math.round(avg('kills')),
    level: Number(avg('level').toFixed(1)),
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

const drops: Record<string, number> = {};
for (let i = 0; i < 100000; i++) {
  const d = rollWeapon(cfg, rng);
  const k = `${d.rarity.name} ${d.def.name}`;
  drops[k] = (drops[k] ?? 0) + 1;
}
console.log('Crate odds:', Object.entries(drops).map(([k, n]) => `${k} ${(n / 1000).toFixed(1)}%`).join(', '));
