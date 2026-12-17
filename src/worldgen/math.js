// Deterministic math utilities for src/worldgen.
// Uses ONLY + - * /, Math.sqrt, Math.floor, Math.abs, Math.min, Math.max,
// and integer/bitwise ops. Identical across Node and all browsers.

export const PI = 3.141592653589793;
export const TWO_PI = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;
export const DEG_TO_RAD = 0.017453292519943295;
export const RAD_TO_DEG = 57.29577951308232;
const LN2 = 0.6931471805599453;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function hypot2(x, y) {
  return Math.sqrt(x * x + y * y);
}

export function wrapAngle(a) {
  let r = a - TWO_PI * Math.floor((a + PI) / TWO_PI);
  if (r > PI) r -= TWO_PI;
  if (r < -PI) r += TWO_PI;
  return r;
}

// Parabolic + cubic refinement sine approximation on [-PI, PI], max error ~0.0011.
export function approxSin(x) {
  const r = wrapAngle(x);
  const y = 1.27323954 * r - 0.405284735 * r * Math.abs(r);
  return 0.225 * (y * Math.abs(y) - y) + y;
}

export function approxCos(x) {
  return approxSin(x + HALF_PI);
}

export function approxTanDeg(deg) {
  const rad = deg * DEG_TO_RAD;
  const c = approxCos(rad);
  if (Math.abs(c) < 1e-4) return 1e4;
  return approxSin(rad) / c;
}

// Fast deterministic atan2 approximation, max error ~0.005 rad.
export function approxAtan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const mn = ax < ay ? ax : ay;
  const mx = ax > ay ? ax : ay;
  const a = mn / mx;
  const s = a * a;
  let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
  if (ay > ax) r = HALF_PI - r;
  if (x < 0) r = PI - r;
  if (y < 0) r = -r;
  return r;
}

// Deterministic exp(x) via base-2 range reduction and 5-term Taylor polynomial.
export function approxExp(x) {
  if (x < -20) return 0;
  if (x > 20) return 485165195.4;
  const k = Math.floor(x / LN2 + 0.5);
  const r = x - k * LN2;
  const r2 = r * r;
  const er = 1 + r + r2 * 0.5 + (r2 * r) * 0.16666667 + (r2 * r2) * 0.04166667;
  if (k >= 0) {
    let p = 1;
    for (let i = 0; i < k; i++) p *= 2;
    return er * p;
  }
  let p = 1;
  for (let i = 0; i < -k; i++) p *= 2;
  return er / p;
}

// Deterministic FNV-1a 32-bit checksum over quantized floats + integer arrays.
export function hashFloat32Array(arr, initHash = 0x811c9dc5) {
  let h = initHash >>> 0;
  for (let i = 0; i < arr.length; i++) {
    // Quantize to 0.001 units so exact float representation is invariant.
    const q = Math.floor(arr[i] * 1000 + 0.5) | 0;
    h ^= q & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >> 16) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (q >> 24) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function hashIntArray(arr, initHash = 0x811c9dc5) {
  let h = initHash >>> 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] | 0;
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
