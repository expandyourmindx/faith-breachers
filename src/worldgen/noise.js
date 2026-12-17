import { TWO_PI, approxCos, approxSin } from './math.js';

// Deterministic 2D noise functions seeded from an rng stream.
// No Math.random, no DOM, no Three.js.

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function createNoise2D(stream) {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = stream.int(0, i);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const gradX = new Float32Array(256);
  const gradY = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = stream.next() * TWO_PI;
    gradX[i] = approxCos(a);
    gradY[i] = approxSin(a);
  }

  function grad(ix, iy, dx, dy) {
    const idx = perm[(perm[ix & 255] + (iy & 255)) & 255];
    return gradX[idx] * dx + gradY[idx] * dy;
  }

  function sample(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = fade(xf);
    const v = fade(yf);

    const n00 = grad(xi, yi, xf, yf);
    const n10 = grad(xi + 1, yi, xf - 1, yf);
    const n01 = grad(xi, yi + 1, xf, yf - 1);
    const n11 = grad(xi + 1, yi + 1, xf - 1, yf - 1);

    return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
  }

  function fbm(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * sample(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  function ridged(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(sample(x * freq, y * freq));
      sum += amp * n * n;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  return { sample, fbm, ridged };
}
