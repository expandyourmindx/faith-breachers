import { readNum } from '../configUtil.js';
import { approxTanDeg, clamp01 } from '../math.js';

// Stage 3 (Hydraulic droplet erosion) and Stage 4 (Hardness-dependent thermal erosion).
export function runErosion({ config, rng, uplift, strata }) {
  const { heights, worldSize, res, cellSize } = uplift;
  const half = worldSize * 0.5;
  const stride = res + 1;

  // --- Stage 3: Hydraulic droplet erosion ---
  const hStream = rng.stream('worldgen.geology.hydraulic');
  const dropletCount = Math.round(readNum(config, 'world.geology.hydraulic.dropletCount', 32000));
  const maxSteps = Math.round(readNum(config, 'world.geology.hydraulic.maxSteps', 48));
  const inertia = readNum(config, 'world.geology.hydraulic.inertia', 0.18);
  const capacityMult = readNum(config, 'world.geology.hydraulic.sedimentCapacity', 4.2);
  const erodeSpeed = readNum(config, 'world.geology.hydraulic.erodeSpeed', 0.38);
  const depositSpeed = readNum(config, 'world.geology.hydraulic.depositSpeed', 0.28);
  const evaporateSpeed = readNum(config, 'world.geology.hydraulic.evaporateSpeed', 0.025);
  const gravity = readNum(config, 'world.geology.hydraulic.gravity', 4.0);
  const hardnessRatio = Math.max(1, readNum(config, 'world.geology.strata.hardnessRatio', 12));

  const minSedimentCap = 0.01;
  const eroded = new Float32Array(heights.length);
  const deposited = new Float32Array(heights.length);
  const talusDeposit = new Float32Array(heights.length);

  for (let d = 0; d < dropletCount; d++) {
    let px = hStream.range(2, res - 3);
    let pz = hStream.range(2, res - 3);
    let dirX = 0;
    let dirZ = 0;
    let speed = 1;
    let water = 1;
    let sediment = 0;

    for (let step = 0; step < maxSteps; step++) {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      if (ix < 1 || ix >= res - 1 || iz < 1 || iz >= res - 1) break;

      const fx = px - ix;
      const fz = pz - iz;
      const idx = iz * stride + ix;

      const h00 = heights[idx];
      const h10 = heights[idx + 1];
      const h01 = heights[idx + stride];
      const h11 = heights[idx + stride + 1];

      const gx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
      const gz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const curH = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;

      dirX = dirX * inertia - gx * (1 - inertia);
      dirZ = dirZ * inertia - gz * (1 - inertia);
      const len = Math.sqrt(dirX * dirX + dirZ * dirZ);
      if (len < 1e-5) break;
      dirX /= len;
      dirZ /= len;

      const nx = px + dirX;
      const nz = pz + dirZ;
      const nix = Math.floor(nx);
      const niz = Math.floor(nz);
      if (nix < 1 || nix >= res - 1 || niz < 1 || niz >= res - 1) break;

      const nfx = nx - nix;
      const nfz = nz - niz;
      const nidx = niz * stride + nix;
      const newH =
        heights[nidx] * (1 - nfx) * (1 - nfz) +
        heights[nidx + 1] * nfx * (1 - nfz) +
        heights[nidx + stride] * (1 - nfx) * nfz +
        heights[nidx + stride + 1] * nfx * nfz;

      const deltaH = newH - curH;
      const cap = Math.max(-deltaH * speed * water * capacityMult, minSedimentCap);

      if (sediment > cap || deltaH > 0) {
        const dep = deltaH > 0 ? Math.min(deltaH, sediment) : (sediment - cap) * depositSpeed;
        sediment -= dep;
        const w00 = (1 - fx) * (1 - fz);
        const w10 = fx * (1 - fz);
        const w01 = (1 - fx) * fz;
        const w11 = fx * fz;
        heights[idx] += dep * w00;
        heights[idx + 1] += dep * w10;
        heights[idx + stride] += dep * w01;
        heights[idx + stride + 1] += dep * w11;
        deposited[idx] += dep * w00;
        deposited[idx + 1] += dep * w10;
        deposited[idx + stride] += dep * w01;
        deposited[idx + stride + 1] += dep * w11;
      } else {
        const wx = -half + px * cellSize;
        const wz = -half + pz * cellSize;
        const hard = strata.hardnessAt(wx, curH, wz);
        const resist = 1 / (1 + hard * (hardnessRatio - 1));
        const erode = Math.min((cap - sediment) * erodeSpeed * resist, -deltaH);
        sediment += erode;
        const w00 = (1 - fx) * (1 - fz);
        const w10 = fx * (1 - fz);
        const w01 = (1 - fx) * fz;
        const w11 = fx * fz;
        heights[idx] -= erode * w00;
        heights[idx + 1] -= erode * w10;
        heights[idx + stride] -= erode * w01;
        heights[idx + stride + 1] -= erode * w11;
        eroded[idx] += erode * w00;
        eroded[idx + 1] += erode * w10;
        eroded[idx + stride] += erode * w01;
        eroded[idx + stride + 1] += erode * w11;
      }

      const sq = speed * speed - deltaH * gravity;
      speed = sq > 0.01 ? Math.sqrt(sq) : 0.1;
      water *= 1 - evaporateSpeed;
      px = nx;
      pz = nz;
      if (water < 0.02) break;
    }
  }

  // --- Stage 4: Hardness-dependent thermal erosion ---
  const thermalIters = Math.round(readNum(config, 'world.geology.thermal.iterations', 28));
  const thermalRate = readNum(config, 'world.geology.thermal.rate', 0.42);
  const softDeg = readNum(config, 'world.geology.thermal.softTalusDeg', 33);
  const hardDeg = readNum(config, 'world.geology.thermal.hardTalusDeg', 80);

  const softTan = approxTanDeg(softDeg) * cellSize;
  const hardTan = approxTanDeg(hardDeg) * cellSize;
  const delta = new Float32Array(heights.length);

  const nOff = [-1, 1, -stride, stride, -stride - 1, -stride + 1, stride - 1, stride + 1];
  const nScale = [1, 1, 1, 1, 1.41421356, 1.41421356, 1.41421356, 1.41421356];

  for (let iter = 0; iter < thermalIters; iter++) {
    delta.fill(0);
    for (let iz = 1; iz < res; iz++) {
      const wz = -half + iz * cellSize;
      for (let ix = 1; ix < res; ix++) {
        const idx = iz * stride + ix;
        const h = heights[idx];
        const wx = -half + ix * cellSize;
        const hard = strata.hardnessAt(wx, h, wz);
        const talus = softTan + hard * (hardTan - softTan);

        let maxExcess = 0;
        let maxN = -1;
        for (let k = 0; k < 8; k++) {
          const ni = idx + nOff[k];
          const excess = h - heights[ni] - talus * nScale[k];
          if (excess > maxExcess) {
            maxExcess = excess;
            maxN = ni;
          }
        }
        if (maxN !== -1) {
          const move = maxExcess * 0.5 * thermalRate;
          delta[idx] -= move;
          delta[maxN] += move;
          talusDeposit[maxN] += move;
        }
      }
    }
    for (let i = 0; i < heights.length; i++) {
      heights[i] += delta[i];
    }
  }

  // Sample final surface rock hardness and exposed stratum index at each grid cell.
  const hardness = new Float32Array(heights.length);
  const stratumIdx = new Uint8Array(heights.length);
  for (let iz = 0; iz <= res; iz++) {
    const wz = -half + iz * cellSize;
    for (let ix = 0; ix <= res; ix++) {
      const idx = iz * stride + ix;
      const wx = -half + ix * cellSize;
      hardness[idx] = clamp01(strata.hardnessAt(wx, heights[idx], wz));
      stratumIdx[idx] = strata.stratumAt(wx, heights[idx], wz);
    }
  }

  return { hardness, eroded, deposited, talus: talusDeposit, stratumIdx };
}
