// Phase 2c acceptance test: battle simulation, era passes, vignettes, battle log, and routes.
// Run: node tools/phase2cTest.mjs
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld } from '../src/worldgen/world.js';
import { isOnTrail } from '../src/worldgen/battle.js';
import { hypot2 } from '../src/worldgen/math.js';
import { loadNodeConfig } from './lib/nodeConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = loadNodeConfig(resolve(ROOT, 'config'));
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'props/props.json'), 'utf8')).props;
const vignettesManifest = JSON.parse(readFileSync(resolve(ROOT, 'props/vignettes.json'), 'utf8')).vignettes;

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

// 1. Determinism
const w1 = generateWorld({ config: cfg, seed: 12345, propsManifest: manifest, vignettesManifest });
const w2 = generateWorld({ config: cfg, seed: 12345, propsManifest: manifest, vignettesManifest });
check('determinism: same seed -> identical checksum', w1.checksumHex === w2.checksumHex, w1.checksumHex);
check('determinism: same seed -> identical battleLog', w1.battleLog === w2.battleLog);

// 2. 4 topology seeds (1, 3, 4, 5)
console.log('\n--- 4 Topology Seeds (Battle Logs & Checksums) ---');
for (const seed of [1, 3, 4, 5]) {
  const w = generateWorld({ config: cfg, seed, propsManifest: manifest, vignettesManifest });
  const m = w.metrics;
  console.log(`  seed=${seed} (${w.topology}) chk=${m.checksumHex} empty=${(m.emptyGroundPct * 100).toFixed(1)}% vig=${m.vignetteCount}`);
  console.log(`    log: ${w.battleLog}`);
}

// 3. 50-seed sweep
const SEEDS = 50;
let crossings = 0;
let totalHeld = 0;
let totalBroke = 0;
const vignetteCounts = {};
const emptyPcts = [];
let unreachableMain = 0;
let unreachableExit = 0;
let unreachablePoi = 0;
let exclusionViolations = 0;
let waterViolations = 0;
const trailWidth = cfg.get('world.battle.trailWidth');

for (let i = 1; i <= SEEDS; i++) {
  const seed = 2000 + i * 7919;
  const w = generateWorld({ config: cfg, seed, propsManifest: manifest, vignettesManifest });
  if (w.battle.crossesRoute) crossings++;
  totalHeld += w.battle.heldCount;
  totalBroke += w.battle.brokeCount;
  emptyPcts.push(w.metrics.emptyGroundPct * 100);

  for (const v of w.vignettes) {
    vignetteCounts[v.id] = (vignetteCounts[v.id] || 0) + 1;
  }

  if (!w.routes.spawnToObelisk.reachable) unreachableMain++;
  if (!w.routes.obeliskToExit.reachable) unreachableExit++;
  for (const poi of w.pois) {
    if (!poi.spawnReachable || !poi.obeliskReachable) unreachablePoi++;
  }

  const sp = w.spawn.pos;
  const ep = w.portals.exit.pos;
  const ob = w.obelisk.pos;
  for (const p of w.placements) {
    if (w.isWater(p.x, p.z)) waterViolations++;
    if (hypot2(p.x - sp.x, p.z - sp.z) < (w.portals.entry.flattenRadius ?? 7)) exclusionViolations++;
    if (hypot2(p.x - ep.x, p.z - ep.z) < (w.portals.exit.flattenRadius ?? 6)) exclusionViolations++;
    if (hypot2(p.x - ob.x, p.z - ob.z) < 8.5) exclusionViolations++;
    for (const poi of w.pois) {
      if (hypot2(p.x - poi.pos.x, p.z - poi.pos.z) < poi.clearingRadius - 0.5) exclusionViolations++;
    }
    if (isOnTrail(p.x, p.z, w.paths, trailWidth - 0.5)) exclusionViolations++;
  }
}

const range = (arr) => `${Math.min(...arr).toFixed(1)}..${Math.max(...arr).toFixed(1)}`;
const avg = (arr) => (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1);

console.log('\n--- 50-seed Phase 2c Summary ---');
console.log(`  Front line crosses spawn->Obelisk: ${crossings}/${SEEDS} (${((crossings / SEEDS) * 100).toFixed(1)}%)`);
console.log(`  Sectors held vs broke: ${totalHeld} held (${((totalHeld / (totalHeld + totalBroke)) * 100).toFixed(1)}%) vs ${totalBroke} broke (${((totalBroke / (totalHeld + totalBroke)) * 100).toFixed(1)}%)`);
console.log(`  Empty ground inside ring: ${range(emptyPcts)}% (avg ${avg(emptyPcts)}%)`);
console.log(`  Vignette counts by type:`, vignetteCounts);

check('all 50 seeds spawn->Obelisk reachable', unreachableMain === 0, `${unreachableMain}`);
check('all 50 seeds holdout->Exit reachable', unreachableExit === 0, `${unreachableExit}`);
check('all 50 seeds spawn->POI & POI->Obelisk reachable', unreachablePoi === 0, `${unreachablePoi}`);
check('0 exclusion violations', exclusionViolations === 0, `${exclusionViolations}`);
check('0 water prop violations', waterViolations === 0, `${waterViolations}`);

if (failed) {
  console.error(`\n${failed} Phase 2c check(s) failed`);
  process.exit(1);
}
console.log('\nall Phase 2c checks passed');
