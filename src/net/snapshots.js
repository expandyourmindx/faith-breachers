import { TICK_RATE } from '../core/time.js';
import { SNAPSHOT_RATE, INTERP_DELAY_SNAPSHOTS } from './constants.js';

const MAX_BUFFERED = 32;
const DRIFT_CORRECTION = 0.1;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
}

// Returns a snapshot-shaped object between a and b. Entities only in b
// appear at b's values; entities only in a are dropped.
export function interpolateSnapshots(a, b, alpha) {
  if (!a || a === b || alpha >= 1) return b;
  if (alpha <= 0) return a;
  const prev = new Map();
  for (const e of a.entities) prev.set(e.id, e);
  const entities = b.entities.map((e) => {
    const p = prev.get(e.id);
    if (!p) return e;
    return {
      ...e,
      p: [lerp(p.p[0], e.p[0], alpha), lerp(p.p[1], e.p[1], alpha), lerp(p.p[2], e.p[2], alpha)],
      yaw: lerpAngle(p.yaw, e.yaw, alpha),
      pitch: lerp(p.pitch, e.pitch, alpha),
    };
  });
  return { tick: lerp(a.tick, b.tick, alpha), entities };
}

// Buffers snapshots received at SNAPSHOT_RATE and samples them a fixed delay
// behind the newest one, interpolating between the two that bracket it.
export function createSnapshotBuffer() {
  const ticksPerSnapshot = TICK_RATE / SNAPSHOT_RATE;
  const delayTicks = INTERP_DELAY_SNAPSHOTS * ticksPerSnapshot;
  const buffer = [];
  let clock = null;

  return {
    push(snapshot) {
      const last = buffer[buffer.length - 1];
      if (last && snapshot.tick <= last.tick) return;
      buffer.push(snapshot);
      while (buffer.length > MAX_BUFFERED) buffer.shift();
    },
    sample(dtSec) {
      if (buffer.length === 0) return null;
      const target = buffer[buffer.length - 1].tick - delayTicks;
      clock = clock === null ? target : clock + dtSec * TICK_RATE;
      const err = target - clock;
      if (Math.abs(err) > delayTicks * 2) clock = target;
      else if (Math.abs(err) > ticksPerSnapshot) clock += err * DRIFT_CORRECTION;

      if (clock <= buffer[0].tick) return buffer[0];
      for (let i = buffer.length - 1; i > 0; i--) {
        const a = buffer[i - 1];
        if (a.tick <= clock) {
          const b = buffer[i];
          return interpolateSnapshots(a, b, Math.min(1, (clock - a.tick) / (b.tick - a.tick)));
        }
      }
      return buffer[buffer.length - 1];
    },
  };
}
