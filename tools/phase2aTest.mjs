// Phase 2a acceptance test: 50 seeds site selection, portals, gas bands, A* routes.
// Run: node tools/phase2aTest.mjs
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld } from '../src/worldgen/world.js';
import { TOPOLOGIES } from '../src/worldgen/geology/uplift.js';
import { loadNodeConfig } from './lib/nodeConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = loadNodeConfig(resolve(ROOT, 'config'));

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

// 1. Determinism check
const w1 = generateWorld({ config: cfg, seed: 12345 });
const w2 = generateWorld({ config: cfg, seed: 12345 });
check('determinism: same seed -> identical checksum', w1.checksumHex === w2.checksumHex, w1.checksumHex);
check(
  'determinism: same seed -> identical route length',
  w1.routes.spawnToObelisk.length === w2.routes.spawnToObelisk.length,
  `${w1.routes.spawnToObelisk.length.toFixed(2)}u`
);

// 2. Reference seeds per topology (for spawn-view & Node vs Browser)
console.log('\n--- Reference seeds (one per topology, seed=1001) ---');
for (const topo of TOPOLOGIES) {
  const c = { get: (p) => (p === 'world.terrain.topology' ? topo : cfg.get(p)) };
  const w = generateWorld({ config: c, seed: 1001 });
  const m = w.metrics;
  console.log(
    `  ${topo.padEnd(24)} chk=${m.checksumHex} | world=${w.worldSize}u | ringWalk=${(m.walkablePct * 100).toFixed(1)}% | route=${m.routeLength.toFixed(0)}u (${m.routeTimeSec.toFixed(1)}s/${m.firstWaveSeconds}s) | obVis=${m.obeliskVisible} | cp=${m.chokepointCount} | time=${m.timings.totalMs.toFixed(0)}ms`
  );
}

// 3. 50-seed sweep
const SEEDS = 50;
const walks = [];
const times = [];
const routeTimes = [];
const routeLens = [];
let obVisibleCount = 0;
let rerolledSeeds = 0;
const reasonCounts = {};
let unreachableMain = 0;
let unreachableExit = 0;
let timingFlags = [];
let worldSize = 0;
let firstWaveSec = 0;

for (let i = 1; i <= SEEDS; i++) {
  const seed = 2000 + i * 7919;
  const w = generateWorld({ config: cfg, seed });
  const m = w.metrics;
  worldSize = w.worldSize;
  firstWaveSec = m.firstWaveSeconds;

  walks.push(m.walkablePct * 100);
  times.push(m.timings.totalMs);
  routeTimes.push(m.routeTimeSec);
  routeLens.push(m.routeLength);
  if (m.obeliskVisible) obVisibleCount++;
  if (m.rerollCount > 0) {
    rerolledSeeds++;
    for (const r of m.rerollReasons) {
      reasonCounts[r] = (reasonCounts[r] || 0) + 1;
    }
  }
  if (!w.routes.spawnToObelisk.reachable) unreachableMain++;
  if (!w.routes.obeliskToExit.reachable) unreachableExit++;
  if (!m.timingOk) {
    timingFlags.push(`seed ${seed}: ${m.routeTimeSec.toFixed(1)}s > ${m.firstWaveSeconds}s`);
  }
}

const range = (arr) => `${Math.min(...arr).toFixed(1)}..${Math.max(...arr).toFixed(1)}`;
const avg = (arr) => (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1);

console.log('\n--- 50-seed Phase 2a Summary ---');
console.log(`  worldSize: ${worldSize}x${worldSize}u | firstWave: ${firstWaveSec}s`);
console.log(`  genTime: ${range(times)}ms (avg ${avg(times)}ms)`);
console.log(`  ringWalkable% (excl water): ${range(walks)}% (avg ${avg(walks)}%)`);
console.log(`  routeLength: ${range(routeLens)}u (avg ${avg(routeLens)}u)`);
console.log(`  routeTravelTime: ${range(routeTimes)}s (avg ${avg(routeTimes)}s vs ${firstWaveSec}s wave)`);
console.log(`  obeliskVisibleFromSpawn: ${obVisibleCount}/${SEEDS} (${((obVisibleCount / SEEDS) * 100).toFixed(1)}%)`);
console.log(`  rerolledSeeds: ${rerolledSeeds}/${SEEDS} | reasons: ${JSON.stringify(reasonCounts)}`);
console.log(`  timingFlags (${timingFlags.length}):`, timingFlags.length ? timingFlags : 'none');

check('all 50 seeds spawn->Obelisk reachable', unreachableMain === 0, `${unreachableMain} unreachable`);
check('all 50 seeds Obelisk->Exit reachable', unreachableExit === 0, `${unreachableExit} unreachable`);
check('all 50 seeds generated under 5000ms', Math.max(...times) < 5000, `max=${Math.max(...times).toFixed(0)}ms`);

if (failed) {
  console.error(`\n${failed} Phase 2a check(s) failed`);
  process.exit(1);
}
console.log('\nall Phase 2a checks passed');
