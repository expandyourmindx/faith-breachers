import { readNum } from '../configUtil.js';
import { clamp01, smoothstep } from '../math.js';

export const MATERIAL_NAMES = Object.freeze([
  'bedrock',
  'scree',
  'sediment',
  'gravel',
  'sand',
  'mud',
  'soil',
]);

export function computeMaterials({ config, uplift, erosion, water }) {
  const { heights, res, cellSize, topology } = uplift;
  const { hardness, eroded, deposited, talus } = erosion;
  const { lakeMask, riverMask, flowAcc } = water;
  const stride = res + 1;
  const total = heights.length;

  const bedrockSlopeMin = readNum(config, 'world.materials.thresholds.bedrockSlopeMin', 0.58);
  const bedrockErosionMin = readNum(config, 'world.materials.thresholds.bedrockErosionMin', 0.45);
  const screeTalusMin = readNum(config, 'world.materials.thresholds.screeTalusMin', 0.14);
  const sedimentDepositMin = readNum(config, 'world.materials.thresholds.sedimentDepositMin', 0.10);
  const gravelFlowMin = readNum(config, 'world.materials.thresholds.gravelFlowMin', 160);
  const sandDistMax = readNum(config, 'world.materials.thresholds.sandDistMax', 14);
  const sandHeightMax = readNum(config, 'world.materials.thresholds.sandHeightMax', 3.2);
  const mudWetDistMax = readNum(config, 'world.materials.thresholds.mudWetDistMax', 24);
  const mudHeightMax = readNum(config, 'world.materials.thresholds.mudHeightMax', 2.4);
  const mudFlowMin = readNum(config, 'world.materials.thresholds.mudFlowMin', 22);

  // 1. Fast 2-pass chamfer distance transform to nearest water cell.
  const distCells = new Float32Array(total);
  const nearestWaterH = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (lakeMask[i] === 1 || riverMask[i] === 1) {
      distCells[i] = 0;
      nearestWaterH[i] = heights[i];
    } else {
      distCells[i] = 1e6;
      nearestWaterH[i] = heights[i];
    }
  }

  const DIAG = 1.41421356;
  // Forward pass
  for (let iz = 0; iz <= res; iz++) {
    for (let ix = 0; ix <= res; ix++) {
      const i = iz * stride + ix;
      let d = distCells[i];
      let wh = nearestWaterH[i];
      if (ix > 0 && distCells[i - 1] + 1 < d) {
        d = distCells[i - 1] + 1;
        wh = nearestWaterH[i - 1];
      }
      if (iz > 0) {
        if (distCells[i - stride] + 1 < d) {
          d = distCells[i - stride] + 1;
          wh = nearestWaterH[i - stride];
        }
        if (ix > 0 && distCells[i - stride - 1] + DIAG < d) {
          d = distCells[i - stride - 1] + DIAG;
          wh = nearestWaterH[i - stride - 1];
        }
        if (ix < res && distCells[i - stride + 1] + DIAG < d) {
          d = distCells[i - stride + 1] + DIAG;
          wh = nearestWaterH[i - stride + 1];
        }
      }
      distCells[i] = d;
      nearestWaterH[i] = wh;
    }
  }
  // Backward pass
  for (let iz = res; iz >= 0; iz--) {
    for (let ix = res; ix >= 0; ix--) {
      const i = iz * stride + ix;
      let d = distCells[i];
      let wh = nearestWaterH[i];
      if (ix < res && distCells[i + 1] + 1 < d) {
        d = distCells[i + 1] + 1;
        wh = nearestWaterH[i + 1];
      }
      if (iz < res) {
        if (distCells[i + stride] + 1 < d) {
          d = distCells[i + stride] + 1;
          wh = nearestWaterH[i + stride];
        }
        if (ix < res && distCells[i + stride + 1] + DIAG < d) {
          d = distCells[i + stride + 1] + DIAG;
          wh = nearestWaterH[i + stride + 1];
        }
        if (ix > 0 && distCells[i + stride - 1] + DIAG < d) {
          d = distCells[i + stride - 1] + DIAG;
          wh = nearestWaterH[i + stride - 1];
        }
      }
      distCells[i] = d;
      nearestWaterH[i] = wh;
    }
  }

  // 2. Compute smooth normalized weights for all 7 materials per vertex.
  const weights = new Float32Array(total * 7);
  const slopes = new Float32Array(total);
  const bMat = `biomes.${topology}.materials`;
  const mudWeightScale = readNum(config, `${bMat}.mudWeightScale`, 1.15);
  const sandWeightScale = readNum(config, `${bMat}.sandWeightScale`, 0.7);
  const sandSlopeScale = readNum(config, `${bMat}.sandSlopeScale`, 0.8);
  const soilWeightScale = readNum(config, `${bMat}.soilWeightScale`, 0.28);

  for (let iz = 0; iz <= res; iz++) {
    const zD = iz > 0 ? iz - 1 : 0;
    const zU = iz < res ? iz + 1 : res;
    for (let ix = 0; ix <= res; ix++) {
      const xL = ix > 0 ? ix - 1 : 0;
      const xR = ix < res ? ix + 1 : res;
      const i = iz * stride + ix;

      const dx = (heights[iz * stride + xR] - heights[iz * stride + xL]) / ((xR - xL) * cellSize);
      const dz = (heights[zU * stride + ix] - heights[zD * stride + ix]) / ((zU - zD) * cellSize);
      const slope = Math.sqrt(dx * dx + dz * dz);
      slopes[i] = slope;

      const distW = distCells[i] * cellSize;
      const hAboveW = Math.max(0, heights[i] - nearestWaterH[i]);
      const flow = flowAcc[i];
      const er = eroded[i];
      const dep = deposited[i];
      const tal = talus[i];
      const hard = hardness[i];

      const wBedrock =
        Math.max(
          smoothstep(bedrockSlopeMin * 0.6, bedrockSlopeMin * 1.15, slope),
          smoothstep(bedrockErosionMin * 0.4, bedrockErosionMin * 1.25, er) * 0.9
        ) *
        (0.65 + 0.55 * hard);

      const wScree =
        smoothstep(screeTalusMin * 0.3, screeTalusMin * 1.4, tal) *
        smoothstep(0.14, 0.45, slope) *
        1.15;

      const wGravel =
        riverMask[i] === 1
          ? 1.25
          : smoothstep(gravelFlowMin * 0.3, gravelFlowMin * 1.1, flow) *
            (1 - smoothstep(0.5, 0.9, slope));

      const flatMask = 1 - smoothstep(0.08, 0.36, slope);
      const nearMudDist = 1 - smoothstep(mudWetDistMax * 0.3, mudWetDistMax, distW);
      const lowMudH = 1 - smoothstep(mudHeightMax * 0.3, mudHeightMax, hAboveW);
      const wetFlow = smoothstep(mudFlowMin * 0.4, mudFlowMin * 1.5, flow);
      const wMud =
        (nearMudDist * lowMudH * flatMask * mudWeightScale + wetFlow * flatMask * 0.65) *
        (lakeMask[i] === 1 ? 1.5 : 1.0);

      const nearSandDist = 1 - smoothstep(sandDistMax * 0.3, sandDistMax, distW);
      const lowSandH = 1 - smoothstep(sandHeightMax * 0.35, sandHeightMax, hAboveW);
      const modSlope = smoothstep(0.04, 0.2, slope) * (1 - smoothstep(0.45, 0.78, slope));
      const wSand = nearSandDist * lowSandH * (sandWeightScale + sandSlopeScale * modSlope);

      const wSediment =
        smoothstep(sedimentDepositMin * 0.3, sedimentDepositMin * 1.4, dep) *
        (1 - smoothstep(0.32, 0.65, slope)) *
        1.1;

      const wSoil = soilWeightScale * (1 - smoothstep(0.24, 0.55, slope));

      const sum = wBedrock + wScree + wSediment + wGravel + wSand + wMud + wSoil;
      const inv = sum > 1e-6 ? 1 / sum : 1;
      const base = i * 7;
      weights[base] = wBedrock * inv;
      weights[base + 1] = wScree * inv;
      weights[base + 2] = wSediment * inv;
      weights[base + 3] = wGravel * inv;
      weights[base + 4] = wSand * inv;
      weights[base + 5] = wMud * inv;
      weights[base + 6] = sum > 1e-6 ? wSoil * inv : 1;
    }
  }

  return { weights, slopes };
}

export function sampleMaterialAt(world, x, z) {
  const { worldSize, gridResolution: res, materialWeights, stratumIdx } = world;
  const half = worldSize * 0.5;
  const stride = res + 1;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
  const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
  const idx = iz * stride + ix;
  const base = idx * 7;

  let bestName = 'soil';
  let bestW = -1;
  const outWeights = {};
  for (let m = 0; m < 7; m++) {
    const w = materialWeights ? materialWeights[base + m] : m === 6 ? 1 : 0;
    const name = MATERIAL_NAMES[m];
    outWeights[name] = w;
    if (w > bestW) {
      bestW = w;
      bestName = name;
    }
  }
  return {
    dominant: bestName,
    weights: outWeights,
    stratumIdx: stratumIdx ? stratumIdx[idx] : 0,
  };
}
