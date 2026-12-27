/**
 * Map check: `npm run maps`. `-- valley` checks one place, `-- valley 40` more seeds, `-- valley 12 out.png` also
 * draws the maps from above. Exits with 1 if a place breaks a promise.
 *
 * Every map must show the Obelisk from the breach, let the player sprint without snagging or being thrown into the
 * air, leave room to run, and let the horde reach them. The last two use the game's real controller and horde.
 * Whether places feel distinct is for the user to judge, from views through the breach.
 */
import './headless';
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import savedGameplay from '../src/game/savedGameplay.json';
import { DEFAULT_GAMEPLAY_CONFIG } from '../src/game/gameConfig';
import { GasZone } from '../src/game/gasZone';
import { HostSystem } from '../src/enemies/hostSystem';
import { ExplorerControls } from '../src/ui/controls';
import { WorldSampler } from '../src/world/biomes';
import { placeHouse } from '../src/world/city';
import { CollisionWorld } from '../src/world/collision';
import { findExitBreachSpot } from '../src/world/exitBreach';
import { checkMap } from '../src/world/mapCheck';
import { PLACE_IDS } from '../src/world/places';
import { PylonMeshes } from '../src/world/pylonMesh';
import { GAS_START_RADIUS, type PlaceId, type WorldParams } from '../src/world/types';

const DT = 1 / 60;
const HEAVY_SEEDS = 5; // the bot and the horde are slow, so they only get this many maps
const BOT_RUNS = 40;
const BOT_SEC = 8;
const HORDE_SPOTS = 3;
const HORDE_SIZE = 60;
const HORDE_SEC = 45;
const EXITS = 4; // per map
const RUN_SPEED = 13.5; // m/s on the way to the exit, without sprinting
const LIMITS = { exitShortPct: 5, gasPct: 5, launchesPerMin: 2, slowedPct: 5, hordePct: 85, looksShort: 12, deadEndPct: 3, rejectedPct: 25 };

// The drawn terrain's grid, as ChunkManager builds it
const ORIGIN = -528;
const SPACING = 88 / 48;
const SIZE = 577;

const args = process.argv.slice(2);
const only = args.filter((a) => (PLACE_IDS as string[]).includes(a)) as PlaceId[];
const seeds = Number(args.find((a) => /^\d+$/.test(a))) || 30;
const picture = args.find((a) => a.endsWith('.png'));

let r = 1;
const rand = (): number => (r = (r * 16807) % 2147483647) / 2147483647;
const at = (list: number[], share: number): number => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(share * s.length))];
};
const line = (name: string, value: string, bad = false): void => console.log(`  ${bad ? 'FAIL' : ' ok '}  ${name.padEnd(46)}${value}`);

function makeMap(place: PlaceId, k: number): { sampler: WorldSampler; params: WorldParams } {
  const params: WorldParams = {
    seed: `check-${k}`, place, holdMap: false, atmosphere: 'crimson', fogDensity: 0.01, waterLevel: 0.4, spikeIntensity: 1,
    warScars: 1, foliageDensity: 1, wallCoverage: 0.2, wallHeight: 1, groundRelief: 1, flyMode: false,
  };
  const sampler = new WorldSampler(params.seed, place);
  sampler.initLayout(params);
  return { sampler, params };
}

function drawHeights(sampler: WorldSampler, params: WorldParams): void {
  const heights = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) heights[j * SIZE + i] = sampler.sample(ORIGIN + i * SPACING, ORIGIN + j * SPACING, params).height;
  sampler.setHeightGrid({ origin: ORIGIN, spacing: SPACING, size: SIZE, heights });
}

/** The trees of a forest and the feet of pylons. No other props are on the map, only the ground. */
function trees(sampler: WorldSampler, params: WorldParams): CollisionWorld {
  const out = new CollisionWorld();
  for (const t of sampler.trunks) if (t.kind !== 'fallen') out.addCircle(t.x, t.z, t.radius, sampler.groundHeight(t.x, t.z, params) + t.height * 0.9);
  const pylons = sampler.land?.pylons;
  if (pylons) new PylonMeshes(new THREE.MeshStandardMaterial()).build(pylons, (x, z) => sampler.groundHeight(x, z, params), out);
  for (const h of sampler.land?.houses ?? []) placeHouse(h, (x, z) => sampler.groundHeight(x, z, params), out);
  return out;
}

/** Sprints in a straight line from random spots, straight into any tree in the way. */
function sprint(sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld, t: { time: number; launches: number; slow: number }): void {
  for (let b = 0; b < BOT_RUNS; b++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 340;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (sampler.sample(x, z, params).wallDistance < 15) continue;
    const cam = new THREE.PerspectiveCamera();
    const c = new ExplorerControls(cam, { addEventListener() {} } as unknown as HTMLElement) as unknown as Record<string, any>;
    c.enabled = true;
    c.sprintArmed = true;
    c.yaw = rand() * Math.PI * 2;
    c.keys.add('KeyW');
    c.keys.add('ShiftLeft');
    cam.position.set(x, sampler.groundHeight(x, z, params) + 2.15, z);
    const full = c.stats.baseSpeed * c.stats.sprintSpeedMult * DT;
    let air = 0;
    for (let i = 0; i < BOT_SEC * 60; i++) {
      c.stamina = 100;
      const { x: px, z: pz } = cam.position;
      c.update(DT, sampler, params, collisions);
      const { x: nx, z: nz } = cam.position;
      // Rock walls are meant to stop you
      if (Math.hypot(nx, nz) > GAS_START_RADIUS - 10 || sampler.sample(nx, nz, params).wallDistance < 9) break;
      if (i < 30) continue;
      t.time += DT;
      if (Math.hypot(nx - px, nz - pz) < full * 0.5) t.slow += DT;
      if (!c.grounded) air += DT;
      else {
        if (air > 0.2) t.launches++;
        air = 0;
      }
    }
  }
}

/** Rolls exits: how far each is from the altar on foot, and seconds of gas for someone who runs there without sprinting. */
function exits(sampler: WorldSampler, params: WorldParams, meters: number[], gassed: number[]): void {
  const cfg = { ...DEFAULT_GAMEPLAY_CONFIG, ...savedGameplay };
  const a = sampler.layout!.obeliskPos;
  const end = sampler.layout!.samplePathAt(1);
  // About where the altar is
  const ax = a.x - end.dirX * 20;
  const az = a.z - end.dirZ * 20;
  const collisions = trees(sampler, params);
  const from = sampler.routes?.survey(ax, az) ?? null;
  const walk = (x: number, z: number): number => (from ? from.meters(x, z) : Math.hypot(x - ax, z - az));
  for (let k = 0; k < EXITS; k++) {
    const e = findExitBreachSpot(sampler, params, collisions, cfg, walk);
    const far = walk(e.x, e.z);
    meters.push(far);
    const out = sampler.routes?.survey(e.x, e.z) ?? null;
    const gas = new GasZone(cfg, GAS_START_RADIUS);
    gas.reset(a.x, a.z);
    gas.closeOnAltar(ax, az);
    for (let t = 0; t < 40; t += 0.1) gas.update(0.1, ax, az);
    gas.closeOnExit(e.x, e.z, ax, az, far);
    let x = ax;
    let z = az;
    let inGas = 0;
    for (let t = 0; t < 120 && Math.hypot(e.x - x, e.z - z) > cfg.holdRadius; t += 0.1) {
      const to = out?.ahead(x, z, 2) ?? e;
      const d = Math.hypot(to.x - x, to.z - z) || 1;
      x += ((to.x - x) / d) * RUN_SPEED * 0.1;
      z += ((to.z - z) / d) * RUN_SPEED * 0.1;
      gas.update(0.1, x, z);
      if (gas.inside) inGas += 0.1;
    }
    gassed.push(inGas);
  }
}

/** Share of a crowd that gets to a player who stands still, from wherever the game spawns it. */
function horde(sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld): number[] {
  const cfg = { ...DEFAULT_GAMEPLAY_CONFIG, ...savedGameplay };
  const out: number[] = [];
  for (let k = 0; k < HORDE_SPOTS; k++) {
    let x = 0;
    let z = 0;
    do {
      x = (rand() * 2 - 1) * 330;
      z = (rand() * 2 - 1) * 330;
    } while (sampler.sample(x, z, params).wallDistance < 12);
    const hosts = new HostSystem(new THREE.Scene(), cfg as typeof DEFAULT_GAMEPLAY_CONFIG);
    const player = new THREE.Vector3(x, sampler.groundHeight(x, z, params) + 2.15, z);
    const look = x + z; // any direction. Not `rand`, or every other check would run on other spots
    hosts.facings.push({ x: Math.cos(look), z: Math.sin(look) });
    hosts.obelisk = sampler.layout!.obeliskPos;
    hosts.spawnWave(HORDE_SIZE, [player], sampler, params);
    const list = (hosts as unknown as { hosts: Array<{ x: number; z: number; near?: boolean }> }).hosts;
    for (let i = 0; i < HORDE_SEC * 30; i++) {
      hosts.stream(1 / 30, 0, 0, [player], sampler, params); // the rest of the wave, as room is found
      hosts.update(1 / 30, [player], sampler, params, collisions);
    }
    // Those who never found a place to rise count as missing
    const missing = (hosts as unknown as { owed: number }).owed + hosts.gates.waiting;
    if (list.length + missing > 0) out.push(list.filter((h) => Math.hypot(h.x - x, h.z - z) < 14).length / (list.length + missing));
  }
  return out;
}

/** Of 12 directions from open ground, how many can be run for 60 m. Few of them means a pocket to be cornered in. */
function waysOut(sampler: WorldSampler, params: WorldParams): number[] {
  const out: number[] = [];
  for (let i = 0; i < 80; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 380;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (sampler.sample(x, z, params).wallDistance < 4) continue;
    let ways = 0;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      let free = true;
      for (let t = 6; t <= 60 && free; t += 6) free = sampler.sample(x + Math.cos(a) * t, z + Math.sin(a) * t, params).wallDistance > 1;
      if (free) ways++;
    }
    out.push(ways);
  }
  return out;
}

/**
 * For places where rock fills the land: of the spots a player can stand on, how many are a trap. A crowd as wide as a
 * canyon closes in from each side in turn, and the player must still get 80 m away.
 */
function deadEnds(sampler: WorldSampler): { dead: number; spots: number } {
  const cell = 4;
  const n = Math.ceil((GAS_START_RADIUS * 2) / cell);
  const crowd = 15 / cell;
  const far = 80 / cell;
  const open = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell - GAS_START_RADIUS;
      const z = (j + 0.5) * cell - GAS_START_RADIUS;
      if (Math.hypot(x, z) < GAS_START_RADIUS && sampler.walls!.distance(x, z) > 2) open[j * n + i] = 1;
    }
  }
  const seen = new Int32Array(n * n);
  const steps = new Int16Array(n * n);
  const queue = new Int32Array(n * n);
  let stamp = 0;
  /** Whether anyone gets `far` from `start` past a crowd around (bi, bj). */
  const escapes = (start: number, bi: number, bj: number): boolean => {
    stamp++;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = stamp;
    steps[start] = 0;
    for (let q = 0; q < tail; q++) {
      const c = queue[q];
      if (steps[c] >= far) return true;
      for (const o of [1, -1, n, -n]) {
        const next = c + o;
        if (next < 0 || next >= n * n || !open[next] || seen[next] === stamp || Math.hypot((next % n) - bi, Math.floor(next / n) - bj) < crowd) continue;
        seen[next] = stamp;
        steps[next] = steps[c] + 1;
        queue[tail++] = next;
      }
    }
    return false;
  };
  const out = { dead: 0, spots: 0 };
  while (out.spots < 120) {
    const start = Math.floor(rand() * n * n);
    if (!open[start]) continue;
    out.spots++;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (escapes(start, (start % n) + Math.cos(a) * (22 / cell), Math.floor(start / n) + Math.sin(a) * (22 / cell))) continue;
      out.dead++;
      break;
    }
  }
  return out;
}

const TILE = 300;
const tiles: Uint8Array[] = [];

/** One map from above, the Obelisk's direction up. Light is high, green are POIs, white is rock, yellow leaning slabs and pylons. */
function draw(sampler: WorldSampler, params: WorldParams): void {
  const img = new Uint8Array(TILE * TILE * 3);
  const b = sampler.breach!;
  const ob = sampler.layout!.obeliskPos;
  const dots: Array<[number, number, number, number[]]> = [
    [ob.x, ob.z, 20, [255, 30, 30]],
    [b.x, b.z, 16, [0, 255, 255]],
    ...sampler.pois.map((p): [number, number, number, number[]] => [p.center.x, p.center.z, 14, [60, 255, 90]]),
    ...(sampler.land?.prows ?? []).map((p): [number, number, number, number[]] => [p.x, p.z, 12, [255, 210, 0]]),
    ...(sampler.land?.arches ?? []).map((a): [number, number, number, number[]] => [(a.ax + a.bx) / 2, (a.az + a.bz) / 2, 8, [255, 210, 0]]),
    ...(sampler.land?.pylons ?? []).map((p): [number, number, number, number[]] => [p.x, p.z, 7, [255, 210, 0]]),
  ];
  const wood = new Set(sampler.trunks.filter((t) => t.kind !== 'fallen').map((t) => Math.floor(t.x / 5) * 4096 + Math.floor(t.z / 5)));
  for (let py = 0; py < TILE; py++) {
    for (let px = 0; px < TILE; px++) {
      const v = ((px - TILE / 2) * 920) / TILE;
      const u = ((TILE / 2 - py) * 920) / TILE;
      const x = b.dirX * u - b.dirZ * v;
      const z = b.dirZ * u + b.dirX * v;
      let c = [18, 18, 20];
      if (Math.hypot(x, z) < 460) {
        const s = sampler.sample(x, z, params);
        const w = s.biomes;
        const light = 0.55 + Math.min(1, Math.max(0, s.height) / 45) * 0.9;
        c = [135, 55, 45].map((_, i) => ([135, 55, 45][i] * w.tundra + [125, 115, 105][i] * w.burned + [95, 108, 130][i] * w.spikes + [110, 84, 52][i] * w.trenches) * light);
        if (s.height < params.waterLevel) c = [40, 90, 140];
        if (s.pathFactor > 0.4) c = [205, 185, 160];
        if (s.wallDistance < 0) c = [240, 240, 240];
        if (wood.has(Math.floor(x / 5) * 4096 + Math.floor(z / 5))) c = [30, 26, 25];
      }
      for (const [dx, dz, size, color] of dots) if (Math.hypot(x - dx, z - dz) < size) c = color;
      img.set(c.map((q) => Math.min(255, q)), (py * TILE + px) * 3);
    }
  }
  tiles.push(img);
}

function savePng(file: string): void {
  const cols = 4;
  const w = cols * TILE;
  const h = Math.ceil(tiles.length / cols) * TILE;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  tiles.forEach((t, i) => {
    for (let y = 0; y < TILE; y++) raw.set(t.subarray(y * TILE * 3, (y + 1) * TILE * 3), (Math.floor(i / cols) * TILE + y) * (w * 3 + 1) + 1 + (i % cols) * TILE * 3);
  });
  const crc = (b: Buffer): number => {
    let c = ~0;
    for (const v of b) {
      c ^= v;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

let failed = false;
for (const place of only.length > 0 ? only : PLACE_IDS) {
  console.log(`\n${place}: ${seeds} maps`);
  const reports = [];
  const ways: number[] = [];
  const crowd: number[] = [];
  const ends = { dead: 0, spots: 0 };
  const walls: number[] = [];
  const exitMeters: number[] = [];
  const exitGas: number[] = [];
  const bot = { time: 0, launches: 0, slow: 0 };
  const reasons: Record<string, number> = {};
  let checkMs = 0;
  let good = 0;
  for (let k = 0; k < seeds; k++) {
    const { sampler, params } = makeMap(place, k);
    const t0 = performance.now();
    const rep = checkMap(sampler, params);
    checkMs += performance.now() - t0;
    for (const p of new Set(rep.problems)) reasons[p] = (reasons[p] ?? 0) + 1;
    if (picture && tiles.length < 24) draw(sampler, params);
    // The game throws these out and rolls again, so only the rest are played on
    if (rep.problems.length > 0) continue;
    reports.push(rep);
    walls.push(sampler.walls!.count);
    exits(sampler, params, exitMeters, exitGas);
    if (sampler.routes) {
      const e = deadEnds(sampler);
      ends.dead += e.dead;
      ends.spots += e.spots;
    } else ways.push(...waysOut(sampler, params));
    if (good++ >= HEAVY_SEEDS) continue;
    drawHeights(sampler, params);
    const collisions = trees(sampler, params);
    sprint(sampler, params, collisions, bot);
    crowd.push(...horde(sampler, params, collisions));
  }
  const check = (name: string, value: number, unit: string, bad: boolean, digits = 0): void => {
    line(name, value.toFixed(digits) + unit, bad);
    failed ||= bad;
  };
  const rejected = (100 * (seeds - reports.length)) / seeds;
  check('Maps thrown out and rolled again', rejected, ` %  ${JSON.stringify(reasons)}`, rejected > LIMITS.rejectedPct);
  if (reports.length === 0) continue;
  check('Obelisk hidden, worst map', 100 * Math.max(...reports.map((q) => q.hidden)), ' % from the breach', false);
  check('', 100 * Math.max(...reports.map((q) => q.hiddenFromNave)), ' % from the back of the nave', false);
  check('Launched into the air while sprinting', (bot.launches / bot.time) * 60, ' a minute', (bot.launches / bot.time) * 60 > LIMITS.launchesPerMin, 1);
  check('Slowed below half speed while sprinting', (100 * bot.slow) / bot.time, ' % of the time', (100 * bot.slow) / bot.time > LIMITS.slowedPct, 1);
  if (ends.spots > 0) check('Spots where one crowd traps the player', (100 * ends.dead) / ends.spots, ' %', (100 * ends.dead) / ends.spots > LIMITS.deadEndPct, 1);
  else {
    const cornered = (100 * ways.filter((w) => w < 4).length) / ways.length;
    check('Open ground with few ways to run', cornered, ` %  (median ${at(ways, 0.5)} of 12 directions free)`, cornered > LIMITS.looksShort, 1);
  }
  const arrived = (100 * crowd.reduce((a, b) => a + b, 0)) / crowd.length;
  check(`Horde that reaches a standing player in ${HORDE_SEC} s`, arrived, ` %  (worst spot ${(100 * Math.min(...crowd)).toFixed(0)} %)`, arrived < LIMITS.hordePct);
  const short = (100 * exitMeters.filter((m) => !(m >= DEFAULT_GAMEPLAY_CONFIG.exitRunMin * 0.75)).length) / exitMeters.length;
  check('Exits too close to be chased to', short, ` %  (${at(exitMeters, 0).toFixed(0)}-${at(exitMeters, 1).toFixed(0)} m on foot, median ${at(exitMeters, 0.5).toFixed(0)})`, short > LIMITS.exitShortPct);
  const gassed = (100 * exitGas.filter((s) => s > 2).length) / exitGas.length;
  check('Gas catches a run without sprinting', gassed, ` %  (worst ${Math.max(...exitGas).toFixed(0)} s in it)`, gassed > LIMITS.gasPct);
  check('Rock walls', at(walls, 0.5), ` (${Math.min(...walls)}-${Math.max(...walls)})`, false);
  check('Quick check in the game', checkMs / seeds, ' ms', false);
}
if (picture) savePng(picture);
process.exit(failed ? 1 : 0);
