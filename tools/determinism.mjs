// Headless determinism test. Run: node tools/determinism.mjs
// Runs the sim twice with the same seed and the same recorded command list
// for 600 ticks (including dummy spawns) and requires identical results.
// Also checks that a different seed diverges, that RNG streams are
// independent, and that a guest's commands never affect the host player.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSim } from '../src/sim/sim.js';
import { createRng } from '../src/core/rng.js';
import { CommandType } from '../src/core/protocol.js';
import { loadNodeConfig } from './lib/nodeConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = loadNodeConfig(resolve(ROOT, 'config'));
const TICKS = 600;
const HOST = 0;
const GUEST = 1;

// A recorded session: host and guest join, the host walks and looks around,
// fires and interacts, spawns dummies; the guest walks a circle.
function recordCommands({ withGuest = true } = {}) {
  const cmds = [];
  const c = (tick, playerId, type, payload = null) => cmds.push({ playerId, tick, type, payload });
  c(1, HOST, CommandType.JOIN);
  if (withGuest) {
    c(1, GUEST, CommandType.JOIN);
    c(2, GUEST, CommandType.MOVE, { x: 0, z: 1 });
  }
  c(5, HOST, CommandType.MOVE, { x: 0, z: 1 });
  c(90, HOST, CommandType.MOVE, { x: 1, z: 1 });
  c(200, HOST, CommandType.MOVE, { x: -1, z: 0 });
  c(320, HOST, CommandType.MOVE, { x: 0, z: -1 });
  c(500, HOST, CommandType.MOVE, { x: 0, z: 0 });
  for (let t = 10; t < 400; t += 7) {
    c(t, HOST, CommandType.LOOK, { yaw: Math.sin(t * 0.05) * 2.5, pitch: Math.cos(t * 0.03) * 0.4 });
  }
  for (const t of [30, 31, 120, 300, 450, 599]) c(t, HOST, CommandType.DEBUG_SPAWN);
  c(150, HOST, CommandType.FIRE);
  c(151, HOST, CommandType.INTERACT);
  if (withGuest) {
    for (let t = 3; t <= TICKS; t++) {
      c(t, GUEST, CommandType.LOOK, { yaw: (t / 60) * ((Math.PI * 2) / 8), pitch: 0 });
    }
  }
  return cmds;
}

function run(seed, commands) {
  const sim = createSim({ config, seed });
  const byTick = new Map();
  for (const cmd of commands) {
    if (!byTick.has(cmd.tick)) byTick.set(cmd.tick, []);
    byTick.get(cmd.tick).push(structuredClone(cmd));
  }
  const events = [];
  for (let t = 1; t <= TICKS; t++) {
    sim.step(byTick.get(t) ?? []);
    events.push(...sim.bus.flush());
  }
  return { snapshot: sim.snapshot(), events };
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const commands = recordCommands();
const a = run(12345, commands);
const b = run(12345, commands);
const c = run(67890, commands);
const sa = JSON.stringify(a.snapshot);

check('same seed + same commands -> identical final snapshot', sa === JSON.stringify(b.snapshot), `${sa.length} bytes, tick ${a.snapshot.tick}`);
check('same seed + same commands -> identical event stream', JSON.stringify(a.events) === JSON.stringify(b.events), `${a.events.length} events`);
check('different seed -> different final snapshot', sa !== JSON.stringify(c.snapshot));

const dummies = a.snapshot.entities.filter((e) => e.type === 'dummy');
check('6 dummies spawned', dummies.length === 6, `got ${dummies.length}`);
const ids = a.snapshot.entities.map((e) => e.id);
check('entity IDs unique and increasing', ids.every((id, i) => i === 0 || id > ids[i - 1]), ids.join(','));
const spawnEvents = a.events.filter((e) => e.type === 'entitySpawned').length;
check('one entitySpawned event per entity', spawnEvents === a.snapshot.entities.length, `${spawnEvents} events`);
check('snapshot is plain JSON data', JSON.stringify(JSON.parse(sa)) === sa);

// Adding a new stream, or drawing heavily from one, never shifts another.
const r1 = createRng(12345);
const r2 = createRng(12345);
for (let i = 0; i < 1000; i++) r2.stream('somethingNew').next();
r2.stream('worldgen').next();
const s1 = Array.from({ length: 5 }, () => r1.stream('spawns').next());
const s2 = Array.from({ length: 5 }, () => r2.stream('spawns').next());
check('rng streams are independent', JSON.stringify(s1) === JSON.stringify(s2));

// The host player's state must not depend on what the guest does.
const solo = run(12345, recordCommands({ withGuest: false }));
const hostOf = (r) => r.snapshot.entities.find((e) => e.type === 'player' && e.pid === HOST);
const hostWithGuest = hostOf(a);
const hostSolo = hostOf(solo);
check(
  'guest commands do not affect host player',
  JSON.stringify([hostWithGuest.p, hostWithGuest.yaw, hostWithGuest.pitch]) ===
    JSON.stringify([hostSolo.p, hostSolo.yaw, hostSolo.pitch]),
  `host at x ${hostWithGuest.p[0].toFixed(3)} z ${hostWithGuest.p[2].toFixed(3)}`
);

if (failed) {
  console.error(`\n${failed} determinism check(s) failed`);
  process.exit(1);
}
console.log('\nall determinism checks passed');
