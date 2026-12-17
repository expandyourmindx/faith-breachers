// Geology Phase 1 acceptance tests (a) and (d). Run: node tools/geologyTest.mjs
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

// --- Test (a): Checksum determinism ---
const w1 = generateWorld({ config: cfg, seed: 12345 });
const w2 = generateWorld({ config: cfg, seed: 12345 });
const wDiff = generateWorld({ config: cfg, seed: 67890 });

check('same seed twice -> identical checksum', w1.checksumHex === w2.checksumHex, w1.checksumHex);
check('different seed -> different checksum', w1.checksumHex !== wDiff.checksumHex, `${w1.checksumHex} vs ${wDiff.checksumHex}`);

console.log('\n--- Reference checksums (for Node vs Browser comparison) ---');
for (const topo of TOPOLOGIES) {
  const c = { get: (p) => (p === 'world.terrain.topology' ? topo : cfg.get(p)) };
  const w = generateWorld({ config: c, seed: 1001 });
  console.log(`  ${topo.padEnd(24)} seed=1001  chk=${w.checksumHex}`);
}

// --- Test (d): 50-seed distribution ---
const SEEDS = 50;
const statsByTopo = Object.fromEntries(
  TOPOLOGIES.map((t) => [t, { count: 0, water: [], walk: [], wf: [], ms: [] }])
);

const flags = [];
for (let i = 1; i <= SEEDS; i++) {
  const seed = 2000 + i * 7919;
  const w = generateWorld({ config: cfg, seed });
  const m = w.metrics;
  const bucket = statsByTopo[m.topology];
  bucket.count++;
  bucket.water.push(m.waterPct * 100);
  bucket.walk.push(m.walkablePct * 100);
  bucket.wf.push(m.waterfallCount);
  bucket.ms.push(m.timings.totalMs);

  const isMire = m.topology === 'flooded_arc_mire';
  const wMin = isMire ? 24 : 3;
  const wMax = isMire ? 38 : 8;
  if (m.waterPct * 100 < wMin - 0.5 || m.waterPct * 100 > wMax + 0.5) {
    flags.push(`seed ${seed} (${m.topology}): water ${(m.waterPct * 100).toFixed(1)}% outside [${wMin}, ${wMax}]%`);
  }
  if (m.walkablePct < 0.72 || m.walkablePct > 0.99) {
    flags.push(`seed ${seed} (${m.topology}): walkable ${(m.walkablePct * 100).toFixed(1)}%`);
  }
  if (m.waterfallCount > 3) {
    flags.push(`seed ${seed} (${m.topology}): waterfalls ${m.waterfallCount} > 3`);
  }
  if (m.timings.totalMs > 5000) {
    flags.push(`seed ${seed} (${m.topology}): gen time ${m.timings.totalMs.toFixed(0)}ms > 5000ms`);
  }
}

const range = (arr) => `${Math.min(...arr).toFixed(1)}..${Math.max(...arr).toFixed(1)}`;
const avg = (arr) => (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1);

console.log('\n--- 50-seed Geology Distribution ---');
for (const topo of TOPOLOGIES) {
  const b = statsByTopo[topo];
  if (!b.count) {
    console.log(`  ${topo}: 0 seeds`);
    continue;
  }
  console.log(
    `  ${topo.padEnd(24)} n=${String(b.count).padEnd(2)} | water=${range(b.water)}% (avg ${avg(b.water)}%) | walk=${range(b.walk)}% | wf=${Math.min(...b.wf)}..${Math.max(...b.wf)} | time=${range(b.ms)}ms (avg ${avg(b.ms)}ms)`
  );
}
console.log(`Flags (${flags.length}):`, flags.length ? flags.slice(0, 10) : 'none');

check('all 50 seeds generated under 5000ms', flags.every((f) => !f.includes('5000ms')));
check('all 50 seeds waterfallCount <= 3', flags.every((f) => !f.includes('waterfalls')));

if (failed) {
  console.error(`\n${failed} geology check(s) failed`);
  process.exit(1);
}
console.log('\nall geology checks passed');
