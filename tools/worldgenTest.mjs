// Worldgen determinism and 50-seed rule stats. Run: node tools/worldgenTest.mjs
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld } from '../src/worldgen/world.js';
import { TOPOLOGIES } from '../src/worldgen/geology/uplift.js';
import { isOnTrail } from '../src/worldgen/battle.js';
import { loadNodeConfig } from './lib/nodeConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'props/props.json'), 'utf8')).props;

function hashWorld(w) {
  const h = createHash('sha256');
  h.update(Buffer.from(w.heights.buffer));
  h.update(Buffer.from(w.layers.warDamage.buffer));
  h.update(Buffer.from(w.layers.moisture.buffer));
  h.update(Buffer.from(w.layers.cold.buffer));
  h.update(Buffer.from(w.layers.ruins.buffer));
  h.update(
    JSON.stringify({
      topology: w.topology,
      spawn: w.spawn,
      obelisk: w.obelisk,
      battle: w.battle,
      pois: w.pois,
      paths: w.paths,
      placements: w.placements,
      colliders: w.colliders,
      emitters: w.emitters,
    })
  );
  return h.digest('hex');
}

function hashHeights(w) {
  return createHash('sha256').update(Buffer.from(w.heights.buffer)).digest('hex');
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

// --- Test (a): Determinism & pass-2 isolation ---
const cfg = loadNodeConfig(resolve(ROOT, 'config'));
const w1 = generateWorld({ config: cfg, seed: 12345, manifest });
const w2 = generateWorld({ config: cfg, seed: 12345, manifest });
const wDiff = generateWorld({ config: cfg, seed: 67890, manifest });

const h1 = hashWorld(w1);
const h2 = hashWorld(w2);
const hDiff = hashWorld(wDiff);
check('same seed + config -> identical world hash', h1 === h2, h1.slice(0, 12));
check('different seed -> different world hash', h1 !== hDiff, `${h1.slice(0, 8)} vs ${hDiff.slice(0, 8)}`);

const cfgVignette = loadNodeConfig(resolve(ROOT, 'config'), { 'world.props.vignetteCount': 35 });
const wVig = generateWorld({ config: cfgVignette, seed: 12345, manifest });
check(
  'changing vignetteCount does not change terrain heights',
  hashHeights(w1) === hashHeights(wVig),
  `placements: ${w1.placements.length} -> ${wVig.placements.length}`
);

// --- Test (g part 2): Swapped Min/Max pair ---
const cfgSwapped = loadNodeConfig(resolve(ROOT, 'config'), {
  'world.obeliskDistanceMin': 300,
  'world.obeliskDistanceMax': 150,
  'world.spawnFacingOffsetMin': 40,
  'world.spawnFacingOffsetMax': 15,
});
const wSwap = generateWorld({ config: cfgSwapped, seed: 12345, manifest });
check(
  'swapped Min/Max pair does not crash and stays in range',
  wSwap.obelisk.distance >= 150 &&
    wSwap.obelisk.distance <= 300 &&
    wSwap.spawn.facingOffsetDeg >= 15 &&
    wSwap.spawn.facingOffsetDeg <= 40,
  `obDist=${wSwap.obelisk.distance.toFixed(1)}, offset=${wSwap.spawn.facingOffsetDeg.toFixed(1)}deg`
);

// --- Test (b): Rule stats over 50 seeds ---
const SEEDS = 50;
const obMin = cfg.get('world.obeliskDistanceMin');
const obMax = cfg.get('world.obeliskDistanceMax');
const offMin = cfg.get('world.spawnFacingOffsetMin');
const offMax = cfg.get('world.spawnFacingOffsetMax');
const trailWidth = cfg.get('world.battle.trailWidth');

let obOut = 0;
let offOut = 0;
let crossings = 0;
let propViolations = 0;
let totalProps = 0;
const topoCounts = Object.fromEntries(TOPOLOGIES.map((t) => [t, 0]));

for (let i = 1; i <= SEEDS; i++) {
  const w = generateWorld({ config: cfg, seed: 1000 + i * 7919, manifest });
  if (w.obelisk.distance < obMin || w.obelisk.distance > obMax) obOut++;
  if (w.spawn.facingOffsetDeg < offMin || w.spawn.facingOffsetDeg > offMax) offOut++;
  topoCounts[w.topology] = (topoCounts[w.topology] ?? 0) + 1;
  if (w.battle.crossesRoute) crossings++;

  for (const p of w.placements) {
    totalProps++;
    if (Math.hypot(p.x, p.z) < w.portalFlattenRadius) propViolations++;
    for (const poi of w.pois) {
      if (Math.hypot(p.x - poi.pos.x, p.z - poi.pos.z) < poi.clearingRadius) propViolations++;
    }
    if (isOnTrail(p.x, p.z, w.paths, trailWidth)) propViolations++;
  }
}

console.log('\n--- 50-seed rule stats ---');
console.log('Topology distribution:', topoCounts);
console.log(`Battle line crosses spawn->Obelisk: ${crossings}/${SEEDS} (${((crossings / SEEDS) * 100).toFixed(1)}%)`);
console.log(`Total props checked: ${totalProps}, violations: ${propViolations}`);

check('50 seeds: obelisk distance always in [150, 300]', obOut === 0, `${obOut} out of range`);
check('50 seeds: spawn facing offset always in [15, 40]', offOut === 0, `${offOut} out of range`);
check('50 seeds: all 4 topologies represented', TOPOLOGIES.every((t) => topoCounts[t] > 0));
check('50 seeds: zero props in clearings, flat zone, or trails', propViolations === 0);

if (failed) {
  console.error(`\n${failed} worldgen check(s) failed`);
  process.exit(1);
}
console.log('\nall worldgen checks passed');
