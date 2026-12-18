// Part B acceptance tests: arrival test, sightline rhythm, size ladder, determinism, and routes.
// Run: node tools/partBTest.mjs
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld } from '../src/worldgen/world.js';
import { isOnTrail } from '../src/worldgen/battle.js';
import { hasLineOfSight } from '../src/worldgen/pathfinding.js';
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

// 11a. Determinism
const w1 = generateWorld({ config: cfg, seed: 1001, propsManifest: manifest, vignettesManifest });
const w2 = generateWorld({ config: cfg, seed: 1001, propsManifest: manifest, vignettesManifest });
check('determinism: same seed -> identical checksum', w1.checksumHex === w2.checksumHex, w1.checksumHex);

console.log('\n--- Reference Basalt Seeds (for Node vs Browser) ---');
for (const s of [1, 2, 3, 4]) {
  const w = generateWorld({ config: cfg, seed: s, propsManifest: manifest, vignettesManifest });
  const m = w.metrics;
  console.log(
    `  seed=${s} chk=${m.checksumHex} | cols=${m.heroColumns} spires=${m.heroSpires} sky=${m.heroSkyline} | time=${m.timings.totalMs.toFixed(0)}ms`
  );
}

// 11b. Arrival Test (20 seeds): standing at base looking straight ahead (FOV 70 -> tan(35deg)=0.7002), top above screen.
const TAN_HALF_FOV = 0.7002075;
let arrivalTotal = 0;
let arrivalPass = 0;
const arrivalByTier = { monumental: { pass: 0, total: 0 }, colossal: { pass: 0, total: 0 } };

for (let i = 1; i <= 20; i++) {
  const w = generateWorld({ config: cfg, seed: 3000 + i * 101, propsManifest: manifest, vignettesManifest });
  const hero = w.heroLandforms;

  for (const c of hero.columns) {
    if (c.tier !== 'monumental' && c.tier !== 'colossal') continue;
    const dist = c.radius + 10;
    const topY = c.y + c.height;
    const eyeY = c.y + 3.6;
    const ok = topY - eyeY > dist * TAN_HALF_FOV;
    arrivalTotal++;
    arrivalByTier[c.tier].total++;
    if (ok) {
      arrivalPass++;
      arrivalByTier[c.tier].pass++;
    }
  }
  for (const sp of hero.spires) {
    if (sp.tier !== 'monumental' && sp.tier !== 'colossal') continue;
    const dist = sp.radius + 10;
    const topY = sp.y + sp.height;
    const eyeY = sp.y + 4.1;
    const ok = topY - eyeY > dist * TAN_HALF_FOV;
    arrivalTotal++;
    arrivalByTier[sp.tier].total++;
    if (ok) {
      arrivalPass++;
      arrivalByTier[sp.tier].pass++;
    }
  }
}
console.log(
  `\n--- 11b. Arrival Test (20 seeds): ${arrivalPass}/${arrivalTotal} (${((arrivalPass / Math.max(1, arrivalTotal)) * 100).toFixed(1)}%) | monumental ${arrivalByTier.monumental.pass}/${arrivalByTier.monumental.total} | colossal ${arrivalByTier.colossal.pass}/${arrivalByTier.colossal.total} ---`
);

// 11c. Sightline Rhythm (4 seeds): sample forward sightline distance along spawn->Obelisk route.
console.log('\n--- 11c. Sightline Rhythm along spawn->Obelisk (4 seeds) ---');
for (const s of [1, 2, 3, 4]) {
  const w = generateWorld({ config: cfg, seed: s, propsManifest: manifest, vignettesManifest });
  const pts = w.routes.spawnToObelisk.points;
  const curve = [];
  const samples = 10;
  for (let k = 0; k < samples; k++) {
    const idx = Math.min(pts.length - 2, Math.floor((k / samples) * (pts.length - 1)));
    const a = pts[idx];
    const b = pts[Math.min(pts.length - 1, idx + 2)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = hypot2(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const eyeY = w.heightAt(a.x, a.z) + 1.6;
    let clearDist = 0;
    for (let d = 20; d <= 360; d += 20) {
      const tx = a.x + dirX * d;
      const tz = a.z + dirZ * d;
      const ty = w.heightAt(tx, tz) + 1.6;
      if (hasLineOfSight({ geo: w, ax: a.x, ay: eyeY, az: a.z, bx: tx, by: ty, bz: tz })) {
        clearDist = d;
      } else {
        break;
      }
    }
    curve.push(clearDist);
  }
  console.log(`  seed=${s}: [${curve.join(', ')}] (min ${Math.min(...curve)}u, max ${Math.max(...curve)}u)`);
}

// 11d & 11g. 50-seed Size Ladder + Routes + Exclusions
const SEEDS = 50;
const counts = { human: [], building: [], monumental: [], colossal: [] };
const times = [];
let unreachableMain = 0;
let unreachableExit = 0;
let unreachablePoi = 0;
let exclusionViolations = 0;
const trailWidth = cfg.get('world.battle.trailWidth');

for (let i = 1; i <= SEEDS; i++) {
  const seed = 2000 + i * 7919;
  const w = generateWorld({ config: cfg, seed, propsManifest: manifest, vignettesManifest });
  times.push(w.metrics.timings.totalMs);

  const sc = { ...w.heroLandforms.sizeCounts };
  for (const p of w.placements) {
    if (sc[p.tier] !== undefined) sc[p.tier]++;
  }
  for (const k of ['human', 'building', 'monumental', 'colossal']) counts[k].push(sc[k]);

  if (!w.routes.spawnToObelisk.reachable) unreachableMain++;
  if (!w.routes.obeliskToExit.reachable) unreachableExit++;
  for (const poi of w.pois) {
    if (!poi.spawnReachable || !poi.obeliskReachable) unreachablePoi++;
  }

  const sp = w.spawn.pos;
  const ep = w.portals.exit.pos;
  const ob = w.obelisk.pos;
  for (const p of w.placements) {
    if (hypot2(p.x - sp.x, p.z - sp.z) < (w.portals.entry.flattenRadius ?? 7)) exclusionViolations++;
    if (hypot2(p.x - ep.x, p.z - ep.z) < (w.portals.exit.flattenRadius ?? 6)) exclusionViolations++;
    if (hypot2(p.x - ob.x, p.z - ob.z) < 8.5) exclusionViolations++;
    for (const poi of w.pois) {
      if (hypot2(p.x - poi.pos.x, p.z - poi.pos.z) < poi.clearingRadius - 0.5) exclusionViolations++;
    }
    if (isOnTrail(p.x, p.z, w.paths, trailWidth - 0.5)) exclusionViolations++;
  }
}

const range = (arr) => `${Math.min(...arr)}..${Math.max(...arr)}`;
const avg = (arr) => (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1);

console.log('\n--- 11d. Size Ladder Counts per Map (50 seeds) ---');
for (const k of ['human', 'building', 'monumental', 'colossal']) {
  console.log(`  ${k.padEnd(12)}: ${range(counts[k])} (avg ${avg(counts[k])})`);
}
console.log(`  genTime: ${Math.min(...times).toFixed(1)}..${Math.max(...times).toFixed(1)}ms (avg ${avg(times)}ms)`);

check('arrival test >= 95% pass', arrivalPass / Math.max(1, arrivalTotal) >= 0.95, `${arrivalPass}/${arrivalTotal}`);
check('all 50 seeds spawn->Obelisk reachable', unreachableMain === 0, `${unreachableMain}`);
check('all 50 seeds holdout->Exit reachable', unreachableExit === 0, `${unreachableExit}`);
check('all 50 seeds spawn->POI & POI->Obelisk reachable', unreachablePoi === 0, `${unreachablePoi}`);
check('0 exclusion violations', exclusionViolations === 0, `${exclusionViolations}`);
check('all 50 seeds generated under 5000ms', Math.max(...times) < 5000, `max=${Math.max(...times).toFixed(0)}ms`);

if (failed) {
  console.error(`\n${failed} Part B check(s) failed`);
  process.exit(1);
}
console.log('\nall Part B checks passed');
