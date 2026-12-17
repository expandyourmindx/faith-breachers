export function readNum(config, path, fallback = 0) {
  const v = config.get(path);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Reads a min/max pair from config, swapping them if min > max so
 * inverted tuning ranges never crash world generation.
 */
export function readRange(config, minPath, maxPath, fallbackMin = 0, fallbackMax = 1) {
  const a = readNum(config, minPath, fallbackMin);
  const b = readNum(config, maxPath, fallbackMax);
  return a <= b ? [a, b] : [b, a];
}
