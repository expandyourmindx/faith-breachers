// Reads tuning values from the injected config object. Missing values warn
// once and fall back to 0 so a bad config never crashes the tick loop.
const warned = new Set();

export function tuning(sim, path) {
  const value = sim.config.get(path);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    if (!warned.has(path)) {
      warned.add(path);
      console.warn(`[sim] Missing numeric config "${path}"; using 0.`);
    }
    return 0;
  }
  return value;
}

export function emit(sim, type, data) {
  sim.bus.emit({ type, tick: sim.state.tick, ...data });
}

export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function finiteOr(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
