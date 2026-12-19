import * as THREE from 'three';

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise on a periodic integer grid so textures wrap seamlessly */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, p, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  return { canvas, ctx, img };
}

function finalizeTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  stoneAlbedo: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
}

export function createProceduralTextures(): ProceduralTextureSet {
  const size = 256;

  // --- 1. Terrain Albedo Detail (neutral grey grain multiplied over biome vertex colors) ---
  const tAlb = makeCanvas(size);
  const tBump = makeCanvas(size);
  const tRough = makeCanvas(size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const macro = tileFbm(u, v, 6, 4, 101);
      const grit = tileFbm(u, v, 24, 2, 202);
      const speckle = hash2(x, y, 303);

      // Albedo detail centered around ~205 so vertex colors stay rich while gaining painterly grit
      const albVal = Math.max(95, Math.min(255, Math.round(155 + macro * 68 + grit * 34 + (speckle - 0.5) * 26)));
      tAlb.img.data[idx] = albVal;
      tAlb.img.data[idx + 1] = albVal;
      tAlb.img.data[idx + 2] = Math.max(85, albVal - 4);
      tAlb.img.data[idx + 3] = 255;

      // Bump height (multi-octave rocky/soil micro-relief)
      const bumpVal = Math.max(0, Math.min(255, Math.round((macro * 0.55 + grit * 0.35 + speckle * 0.1) * 255)));
      tBump.img.data[idx] = bumpVal;
      tBump.img.data[idx + 1] = bumpVal;
      tBump.img.data[idx + 2] = bumpVal;
      tBump.img.data[idx + 3] = 255;

      // Roughness: patchy damp mud glints (0.48) vs dry rough ash/soil (0.96)
      const wetPatch = macro < 0.42 ? 0.5 + (macro / 0.42) * 0.32 : 0.88 + grit * 0.1;
      const roughVal = Math.max(115, Math.min(250, Math.round(wetPatch * 255)));
      tRough.img.data[idx] = roughVal;
      tRough.img.data[idx + 1] = roughVal;
      tRough.img.data[idx + 2] = roughVal;
      tRough.img.data[idx + 3] = 255;
    }
  }
  tAlb.ctx.putImageData(tAlb.img, 0, 0);
  tBump.ctx.putImageData(tBump.img, 0, 0);
  tRough.ctx.putImageData(tRough.img, 0, 0);

  // --- 2. Weathered Brutalist Stone / Basalt (for Obelisk, bastion walls, bridges, ruins) ---
  const sAlb = makeCanvas(size);
  const sBump = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const base = tileFbm(u, v, 4, 4, 401);
      // Horizontal masonry/sedimentary strata streaks
      const strata = Math.sin(v * Math.PI * 16 + base * 2.4) * 0.5 + 0.5;
      const pit = hash2(x, y, 505);

      const sv = Math.max(70, Math.min(245, Math.round(115 + base * 78 + strata * 26 + (pit - 0.5) * 32)));
      sAlb.img.data[idx] = sv;
      sAlb.img.data[idx + 1] = Math.max(66, sv - 3);
      sAlb.img.data[idx + 2] = Math.max(64, sv - 6);
      sAlb.img.data[idx + 3] = 255;

      const sb = Math.max(0, Math.min(255, Math.round((base * 0.5 + strata * 0.35 + pit * 0.15) * 255)));
      sBump.img.data[idx] = sb;
      sBump.img.data[idx + 1] = sb;
      sBump.img.data[idx + 2] = sb;
      sBump.img.data[idx + 3] = 255;
    }
  }
  sAlb.ctx.putImageData(sAlb.img, 0, 0);
  sBump.ctx.putImageData(sBump.img, 0, 0);

  // --- 3. Vertical Cracked Charred Bark / Timber Bump ---
  const bBump = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const grain = tileFbm(u * 2.0, v * 0.5, 8, 3, 601);
      const ridge = Math.sin(u * Math.PI * 28 + grain * 3.0) * 0.5 + 0.5;
      const bv = Math.max(0, Math.min(255, Math.round((grain * 0.55 + ridge * 0.45) * 255)));
      bBump.img.data[idx] = bv;
      bBump.img.data[idx + 1] = bv;
      bBump.img.data[idx + 2] = bv;
      bBump.img.data[idx + 3] = 255;
    }
  }
  bBump.ctx.putImageData(bBump.img, 0, 0);

  return {
    terrainAlbedo: finalizeTexture(tAlb.canvas, 6, 6, true),
    terrainBump: finalizeTexture(tBump.canvas, 6, 6, false),
    terrainRoughness: finalizeTexture(tRough.canvas, 6, 6, false),
    stoneAlbedo: finalizeTexture(sAlb.canvas, 2, 2, true),
    stoneBump: finalizeTexture(sBump.canvas, 2, 2, false),
    barkBump: finalizeTexture(bBump.canvas, 1, 2, false),
  };
}
