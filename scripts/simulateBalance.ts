/**
 * Headless balance check: `npm run sim`.
 *
 * Plays whole runs with the real loadout, upgrade, XP and wave code. Only the player is a model:
 * a fixed accuracy, and a chance per second that each nearby enemy lands a ram. Use it to compare
 * builds with each other, not to predict exact survival.
 */
import savedGameplay from '../src/game/savedGameplay.json';
import savedEnemy from '../src/enemies/savedEnemy.json';
import { DEFAULT_GAMEPLAY_CONFIG, GameplayConfig, scaleByLevel } from '../src/game/gameConfig';
import { Loadout } from '../src/game/loadout';
import { RunState } from '../src/game/runState';
import { rollDraft, UpgradeDef, UpgradeId } from '../src/game/upgrades';
import { WaveDirector } from '../src/game/waveDirector';
import { RARITIES, rollWeapon, WEAPONS, WeaponDrop } from '../src/game/weapons';

const cfg: GameplayConfig = { ...DEFAULT_GAMEPLAY_CONFIG, ...savedGameplay };

const ACCURACY = 0.7;
const ARRIVAL_SEC = 4.5; // 62-80 m spawn ring at hunting speed
const ENGAGED_MAX = 12; // enemies close enough to ram at the same time
const RAM_PER_ENEMY_SEC = 0.012; // landed rams, after dodging
const HIT_COOLDOWN = 0.5;
const POI_TIMES = [60, 165, 270];
const HOLDOUT_START = 400;
const RUN_END = HOLDOUT_START + cfg.captureDuration + 40;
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
const DPS_ORDER: UpgradeId[] = ['damage', 'fireRate', 'crit', 'magazine', 'reload', 'pierce'];

const best: WeaponDrop = { def: WEAPONS[1], rarity: RARITIES[RARITIES.length - 1] };
const BUILDS: Array<{ name: string; pick: Policy; crate: () => WeaponDrop | null }> = [
  { name: 'No upgrades, no crates', pick: () => null, crate: () => null },
  { name: 'All survival', pick: prefer(['armor', 'leech', 'maxHp', 'speed', 'dash']), crate: () => rollWeapon(cfg, rng) },
  { name: 'Random picks', pick: (o) => o[Math.floor(rng() * o.length)], crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage', pick: prefer(DPS_ORDER), crate: () => rollWeapon(cfg, rng) },
  { name: 'All damage, no crates', pick: prefer(DPS_ORDER), crate: () => null },
  { name: 'Lucky: all damage + Relic MP-18', pick: prefer(DPS_ORDER), crate: () => best },
];

interface Result {
  kills: number; level: number; dps: number; ttk: number; killTimeRatio: number;
  capShare: number; damageTaken: number; healed: number; maxTime: number;
}

function simulate(pick: Policy, crate: () => WeaponDrop | null): Result {
  const run = new RunState();
  run.transition('reliquary');
  run.transition('explore');
  const gun = new Loadout(cfg);
  const director = new WaveDirector(cfg);
  const enemies: Array<{ hp: number; dmg: number; at: number }> = [];
  let healed = 0;
  let taken = 0;
  let spawnAcc = 0;
  let hitCd = 0;
  let capTime = 0;
  let maxTime = RUN_END;
  let poi = 0;
  let holdoutWave = false;
  run.on('player:levelup', ({ level }) => {
    healed += cfg.levelUpHeal;
    if (level === cfg.maxLevel) maxTime = t;
    const u = pick(rollDraft(cfg, gun.stacks, rng));
    if (u) gun.addUpgrade(u.id);
  });
  const spawn = (n: number): void => {
    for (let i = 0; i < n; i++) {
      enemies.push({ hp: savedEnemy.maxHealth * director.hpMult, dmg: savedEnemy.damage * director.damageMult, at: t + ARRIVAL_SEC });
    }
  };
  let t = 0;
  for (; t < RUN_END; t += DT) {
    const holdout = t >= HOLDOUT_START && t < HOLDOUT_START + cfg.captureDuration;
    director.update(DT, run.level, holdout, t > 15);
    if (poi < POI_TIMES.length && t >= POI_TIMES[poi]) {
      poi++;
      spawn(Math.round(scaleByLevel(cfg, run.level, cfg.poiWaveMin, cfg.poiWaveMax)));
      const drop = crate();
      if (drop) {
        healed += cfg.poiHeal;
        const old = gun.stats.sustainedDps;
        const prev = gun.weapon;
        gun.equip(drop);
        if (gun.stats.sustainedDps < old) gun.equip(prev);
      }
    }
    if (holdout && !holdoutWave) {
      holdoutWave = true;
      spawn(Math.round(scaleByLevel(cfg, run.level, cfg.holdoutWaveMin, cfg.holdoutWaveMax)));
    }
    if (t > 15 && enemies.length < director.maxActive) {
      spawnAcc += DT * director.spawnRate;
      while (spawnAcc >= 1) {
        spawnAcc--;
        spawn(1);
      }
    }
    if (enemies.length >= director.maxActive * 0.95) capTime += DT;

    gun.tick(DT);
    let near = 0;
    for (const e of enemies) if (e.at <= t) near++;
    if (near > 0) {
      if (gun.ammo === 0) gun.startReload();
      else if (gun.tryFire() && rng() < ACCURACY) {
        let dmg = gun.rollDamage(rng);
        let shots = 1 + gun.pierce;
        for (let i = 0; i < enemies.length && shots > 0; i++) {
          if (enemies[i].at > t) continue;
          // Later targets need the crowd to line up
          if (shots <= gun.pierce && rng() > Math.min(0.6, near / 30)) break;
          enemies[i].hp -= dmg;
          dmg *= cfg.pierceFalloff;
          shots--;
          if (enemies[i].hp <= 0) {
            enemies.splice(i--, 1);
            healed += gun.healPerKill;
            run.addKill();
            run.addXp(1, cfg);
          }
        }
      }
    }
    hitCd -= DT;
    if (hitCd <= 0 && rng() < Math.min(near, ENGAGED_MAX) * RAM_PER_ENEMY_SEC * DT) {
      hitCd = HIT_COOLDOWN;
      taken += savedEnemy.damage * director.damageMult * gun.damageTakenMult;
    }
  }
  const hp = savedEnemy.maxHealth * director.hpMult;
  const ttk = hp / (gun.stats.sustainedDps * ACCURACY);
  const base = new Loadout(cfg);
  const baseTtk = savedEnemy.maxHealth / (base.stats.sustainedDps * ACCURACY);
  return {
    kills: run.kills, level: run.level, dps: gun.stats.sustainedDps, ttk, killTimeRatio: baseTtk / ttk,
    capShare: capTime / RUN_END, damageTaken: taken, healed: healed + gun.bonusMaxHp, maxTime,
  };
}

console.log(`${RUNS} runs per build, ${Math.round(RUN_END / 60 * 10) / 10} minutes each\n`);
const rows = BUILDS.map((b) => {
  const all = Array.from({ length: RUNS }, () => simulate(b.pick, b.crate));
  const avg = (k: keyof Result): number => all.reduce((s, r) => s + r[k], 0) / all.length;
  return {
    build: b.name,
    kills: Math.round(avg('kills')),
    level: Number(avg('level').toFixed(1)),
    'max level at (s)': Math.round(avg('maxTime')),
    'end DPS': Math.round(avg('dps')),
    'kill speed vs start': `${avg('killTimeRatio').toFixed(2)}x`,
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
