import type { WorldSampler } from './biomes';
import { GAS_START_RADIUS, type WorldParams } from './types';

/** Where the player looks from: in the breach, and deep in the nave, whose floor is lower. */
const EYE = 2.15;
const NAVE_BACK = 25.5;
const NAVE_DROP = 3.6;
const OBELISK_HEIGHT = 200;
const OBELISK_HALF_WIDTH = 12;
/** The top two thirds must show, so nobody has to be told where to go. */
const MAX_HIDDEN = 1 / 3;
const OPEN_CELL = 10;
/** Streets and canyons need a closer look. */
const MAZE_CELL = 5;
/** Steepest rise between neighbouring cells that still counts as a way through. */
const MAX_CLIMB = 0.9;
const WALL_ROOM = 3;
/** Share of the open ground that must be connected. */
const MIN_CONNECTED = 0.95;
/** Most a POI's flat pad may stand above or below the land around it, over the width of its edge. */
const MAX_PAD_STEP = 17;

export interface MapReport {
  /** Share of the Obelisk's height hidden from the breach and from the back of the nave, 0-1. */
  hidden: number;
  hiddenFromNave: number;
  /** Share of the open ground that can be walked to from the breach. */
  connected: number;
  /** Largest step around a POI's pad, in meters. */
  padStep: number;
  problems: string[];
}

/** Share of the Obelisk hidden behind the ground from `back` meters inside the breach, `side` meters off its middle. */
function hiddenShare(sampler: WorldSampler, params: WorldParams, back: number, eyeY: number, side: number): number {
  const layout = sampler.layout!;
  const from = sampler.breach!;
  const ob = layout.obeliskPos;
  const dx = ob.x - from.x;
  const dz = ob.z - from.z;
  const dist = Math.hypot(dx, dz);
  const ux = dx / dist;
  const uz = dz / dist;
  // Nothing lower than the breach's own sill can be seen from inside
  let slope = back > 0 ? (from.y - eyeY) / back : -Infinity;
  // A roof may hide the top
  let under = Infinity;
  for (let t = 3; t < dist - 45; t += 3) {
    const off = (side * (t + back)) / (dist + back);
    const h = sampler.sample(from.x + ux * t - uz * off, from.z + uz * t + ux * off, params).height;
    slope = Math.max(slope, (h - eyeY) / (t + back));
    under = Math.min(under, (sampler.roofHeight(from.x + ux * t - uz * off, from.z + uz * t + ux * off, params) - eyeY) / (t + back));
  }
  const base = sampler.sample(ob.x, ob.z, params).height;
  const top = Math.max(0, base + OBELISK_HEIGHT - (eyeY + under * (dist + back)));
  return Math.max(0, Math.min(1, (Math.max(0, eyeY + slope * (dist + back) - base) + top) / OBELISK_HEIGHT));
}

/**
 * Whether a map keeps the promises every place has to keep: the Obelisk shows through the breach, and every POI and
 * nearly all open ground can be reached on foot. Reads only the generator, so a bad map is thrown out before it is
 * built. `npm run maps` tests far more, with the real player controller and horde.
 */
export function checkMap(sampler: WorldSampler, params: WorldParams): MapReport {
  const problems: string[] = [];
  const layout = sampler.layout!;
  const breachY = sampler.breach!.y;

  let hidden = 0;
  let hiddenFromNave = 0;
  for (const side of [-OBELISK_HALF_WIDTH, 0, OBELISK_HALF_WIDTH]) {
    hidden = Math.max(hidden, hiddenShare(sampler, params, 0, breachY + EYE, side));
    hiddenFromNave = Math.max(hiddenFromNave, hiddenShare(sampler, params, NAVE_BACK, breachY - NAVE_DROP + EYE, side));
  }
  if (Math.max(hidden, hiddenFromNave) > MAX_HIDDEN) problems.push('Obelisk hidden');
  if (sampler.land && blockedByProw(sampler)) problems.push('leaning rock in front of the Obelisk');

  // Flood the open ground from the breach
  const CELL = sampler.routes ? MAZE_CELL : OPEN_CELL;
  const n = Math.ceil((GAS_START_RADIUS * 2) / CELL);
  const at = (i: number): number => -GAS_START_RADIUS + (i + 0.5) * CELL;
  const heights = new Float32Array(n * n).fill(NaN);
  let open = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (Math.hypot(at(i), at(j)) > GAS_START_RADIUS - CELL) continue;
      const s = sampler.sample(at(i), at(j), params);
      if (s.wallDistance < WALL_ROOM) continue;
      heights[j * n + i] = s.height;
      open++;
    }
  }
  const cell = (v: number): number => Math.max(0, Math.min(n - 1, Math.floor((v + GAS_START_RADIUS) / CELL)));
  const reached = new Uint8Array(n * n);
  const start = cell(layout.spawnPos.z) * n + cell(layout.spawnPos.x);
  const stack = [start];
  reached[start] = 1;
  let count = 0;
  while (stack.length > 0) {
    const c = stack.pop()!;
    count++;
    const i = c % n;
    for (const next of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, c - n, c + n]) {
      if (next < 0 || next >= n * n || reached[next] || Number.isNaN(heights[next])) continue;
      if (Math.abs(heights[next] - heights[c]) > MAX_CLIMB * CELL) continue;
      reached[next] = 1;
      stack.push(next);
    }
  }
  const connected = count / open;
  if (connected < MIN_CONNECTED) problems.push('cut-off ground');
  const near = (x: number, z: number): boolean => {
    const i = cell(x);
    const j = cell(z);
    for (let oz = -2; oz <= 2; oz++) for (let ox = -2; ox <= 2; ox++) if (reached[(j + oz) * n + i + ox]) return true;
    return false;
  };
  if (!near(layout.obeliskPos.x, layout.obeliskPos.z)) problems.push('Obelisk out of reach');

  if (!sampler.graves) problems.push('no room for the graves');
  else if (!near(sampler.graves.center.x, sampler.graves.center.z)) problems.push('graves out of reach');

  let padStep = 0;
  for (const poi of sampler.pois) {
    if (!near(poi.center.x, poi.center.z)) problems.push('POI out of reach');
    if (!sampler.land || poi === sampler.megaStatues) continue;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const h = sampler.sample(poi.center.x + Math.cos(a) * 66, poi.center.z + Math.sin(a) * 66, params, false).height;
      padStep = Math.max(padStep, Math.abs(h - poi.groundY));
    }
  }
  if (padStep > MAX_PAD_STEP) problems.push('POI cut into a slope');

  return { hidden, hiddenFromNave, connected, padStep, problems };
}

/** The slabs are models, not ground, so `hiddenShare` cannot see them. */
function blockedByProw(sampler: WorldSampler): boolean {
  const from = sampler.breach!;
  const ob = sampler.layout!.obeliskPos;
  const len = Math.hypot(ob.x - from.x, ob.z - from.z);
  const ux = (ob.x - from.x) / len;
  const uz = (ob.z - from.z) / len;
  return sampler.land!.prows.some((p) =>
    [-1, 0, 1].some((end) => {
      const x = p.x + p.dirX * p.a * end - from.x;
      const z = p.z + p.dirZ * p.a * end - from.z;
      const along = x * ux + z * uz;
      return along > 0 && along < len && Math.abs(x * uz - z * ux) < p.b * 0.8 + (OBELISK_HALF_WIDTH * along) / len;
    })
  );
}
