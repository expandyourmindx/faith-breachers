// Phase 2b + Exit Portal fix acceptance test.
// Run: node tools/phase2bTest.mjs
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld } from '../src/worldgen/world.js';
import { distToSegment2D, isOnTrail } from '../src/worldgen/battle.js';
import { hypot2 } from '../src/worldgen/math.js';
import { loadNodeConfig } from './lib/nodeConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = loadNodeConfig(resolve(ROOT, 'config'));
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'props/props.json'), 'utf8')).props;

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

// 1. Determinism
const w1 = generateWorld({ config: cfg, seed: 12345, propsManifest: manifest });
const w2 = generateWorld({ config: cfg, seed: 12345, propsManifest: manifest });
check('determinism: same seed -> identical checksum', w1.checksumHex === w2.checksumHex, w1.checksumHex);
check(
  'determinism: same seed -> identical placement count',
  w1.placements.length === w2.placements.length,
  `${w1.placements.length} props`
);

// 2. Reference seeds (4 topologies) for Node vs Browser comparison
console.log('\n--- Reference seeds (4 topologies, with props.json) ---');
for (const seed of [1, 3, 4, 5]) {
  const w = generateWorld({ config: cfg, seed, propsManifest: manifest });
  const m = w.metrics;
  console.log(
    `  seed=${seed} ${w.topology.padEnd(24)} chk=${m.checksumHex} | walk=${(m.walkablePct * 100).toFixed(1)}% | exit=${w.portals.exit.dashTimeSec.toFixed(1)}s | pois=${m.poiCount} | props=${m.placementCount} | time=${m.timings.totalMs.toFixed(0)}ms`
  );
}

// 3. 50-seed sweep
const SEEDS = 50;
const exitStraight = [];
const exitRouteLen = [];
const exitDash = [];
const exitAngle = [];
let exitVisCount = 0;
let rerolledSeeds = 0;

let obOut = 0;
let yawOut = 0;
let battleCrossings = 0;
let poiVisTotal = 0;
let poiTotal = 0;
let exclusionViolations = 0;
let waterViolations = 0;
let waterBudgetViolations = 0;
let unreachableMain = 0;
let unreachableExit = 0;
let unreachablePoi = 0;
const genTimes = [];

const trailWidth = cfg.get('world.battle.trailWidth');

let poiWaterViolations = 0;
let holdoutWaterViolations = 0;
let spawnWaterViolations = 0;
let exitWaterViolations = 0;

for (let i = 1; i <= SEEDS; i++) {
  const seed = 2000 + i * 7919;
  const w = generateWorld({ config: cfg, seed, propsManifest: manifest });
  const m = w.metrics;
  genTimes.push(m.timings.totalMs);

  const ex = w.portals.exit;
  exitStraight.push(ex.distanceFromObelisk);
  exitRouteLen.push(ex.routeLength);
  exitDash.push(ex.dashTimeSec);
  exitAngle.push(ex.angleOffApproachDeg);
  if (ex.visibleFromHoldout) exitVisCount++;
  if (m.rerollCount > 0) rerolledSeeds++;

  if (w.isWater(w.obelisk.pos.x, w.obelisk.pos.z)) holdoutWaterViolations++;
  if (w.isWater(w.spawn.pos.x, w.spawn.pos.z)) spawnWaterViolations++;
  if (w.isWater(ex.pos.x, ex.pos.z)) exitWaterViolations++;

  if (w.obelisk.distance < 150 || w.obelisk.distance > 300) obOut++;
  if (w.spawn.facingOffsetDeg < 15 || w.spawn.facingOffsetDeg > 40) yawOut++;
  if (w.battle.crossesRoute) battleCrossings++;

  for (const poi of w.pois) {
    poiTotal++;
    if (poi.visible100to150) poiVisTotal++;
    if (!poi.spawnReachable || !poi.obeliskReachable) unreachablePoi++;
    if (w.isWater(poi.pos.x, poi.pos.z)) poiWaterViolations++;
  }

  if (!w.routes.spawnToObelisk.reachable) unreachableMain++;
  if (!w.routes.obeliskToExit.reachable) unreachableExit++;

  const isMire = w.topology === 'flooded_arc_mire';
  const wCap = isMire ? 0.40 : 0.08;
  if (w.battle.waterPctAfterScarring > wCap + 0.005) waterBudgetViolations++;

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

console.log('\n--- Exit Portal Fix (50 seeds) ---');
console.log(`  Obelisk->Exit straight dist: ${range(exitStraight)}u (avg ${avg(exitStraight)}u)`);
console.log(`  Holdout edge->Exit route len: ${range(exitRouteLen)}u (avg ${avg(exitRouteLen)}u)`);
console.log(`  Dash time: ${range(exitDash)}s (avg ${avg(exitDash)}s, target 20..35s)`);
console.log(`  Angle off approach: ${range(exitAngle)}deg (avg ${avg(exitAngle)}deg, min 60deg)`);
console.log(`  Visible from holdout: ${exitVisCount}/${SEEDS} (${((exitVisCount / SEEDS) * 100).toFixed(1)}%)`);
console.log(`  Seeds needing rerolls: ${rerolledSeeds}/${SEEDS}`);

console.log('\n--- Phase 2b Rule Stats (50 seeds) ---');
console.log(`  genTime: ${range(genTimes)}ms (avg ${avg(genTimes)}ms)`);
console.log(`  Obelisk distance violations [150,300]: ${obOut}`);
console.log(`  Spawn facing violations [15,40]deg: ${yawOut}`);
console.log(`  Battle line crosses spawn->Obelisk: ${battleCrossings}/${SEEDS} (${((battleCrossings / SEEDS) * 100).toFixed(1)}%)`);
console.log(`  POI visibility (100..150u): ${poiVisTotal}/${poiTotal} (${((poiVisTotal / poiTotal) * 100).toFixed(1)}%)`);
console.log(`  Exclusion violations: ${exclusionViolations} | Water prop violations: ${waterViolations}`);
console.log(`  Water budget violations after scarring: ${waterBudgetViolations}`);

check('all 50 seeds spawn->Obelisk reachable', unreachableMain === 0, `${unreachableMain} failed`);
check('all 50 seeds holdout->Exit reachable', unreachableExit === 0, `${unreachableExit} failed`);
check('all 50 seeds spawn->POI & POI->Obelisk reachable', unreachablePoi === 0, `${unreachablePoi} failed`);
check('0 exclusion violations', exclusionViolations === 0, `${exclusionViolations}`);
check('0 water prop violations', waterViolations === 0, `${waterViolations}`);
check('0 water budget violations after scarring', waterBudgetViolations === 0, `${waterBudgetViolations}`);
check('all 50 seeds Obelisk/holdout on land', holdoutWaterViolations === 0, `${holdoutWaterViolations}`);
check('all 50 seeds spawn on land', spawnWaterViolations === 0, `${spawnWaterViolations}`);
check('all 50 seeds Exit Portal on land', exitWaterViolations === 0, `${exitWaterViolations}`);
check('all 50 seeds every POI clearing on land', poiWaterViolations === 0, `${poiWaterViolations}`);

if (failed) {
  console.error(`\n${failed} Phase 2b check(s) failed`);
  process.exit(1);
}
console.log('\nall Phase 2b checks passed');
