// Seeded PRNG (mulberry32) with named, independent sub-streams.
// Each stream's seed is derived from (root seed, stream name), so adding a new
// stream or drawing more numbers from one never shifts another's sequence.

export function hashString(str) {
  // FNV-1a, 32-bit.
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mix32(x) {
  // murmur3 finalizer: spreads nearby inputs across the full 32-bit range.
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  return hashString(String(seed));
}

export function createStream(seed) {
  let a = seed >>> 0;

  function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    range(min, max) {
      return min + (max - min) * next();
    },
    int(min, maxInclusive) {
      return min + Math.floor(next() * (maxInclusive - min + 1));
    },
    getState() {
      return a;
    },
    setState(state) {
      a = state >>> 0;
    },
  };
}

export function createRng(seed) {
  const root = normalizeSeed(seed);
  const streams = new Map();
  return {
    seed: root,
    stream(name) {
      let s = streams.get(name);
      if (!s) {
        s = createStream(mix32(root ^ hashString(name)));
        streams.set(name, s);
      }
      return s;
    },
  };
}
