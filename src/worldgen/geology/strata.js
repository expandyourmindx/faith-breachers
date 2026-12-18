import { readNum } from '../configUtil.js';
import { TWO_PI, approxCos, approxSin, clamp01 } from '../math.js';

// Stage 2: 3D layered rock strata with hardness in [0, 1].
// Hard layers erode 8-15x slower than soft ones and hold steeper talus cliffs.
export function createStrata({ config, rng, topology }) {
  const stream = rng.stream('worldgen.geology.strata');
  const strataProfile = config.get(`biomes.${topology}.geology.strataProfile`) ?? 'caprock_alternating';
  const layerThickness = Math.max(1.5, readNum(config, 'world.geology.strata.layerThickness', 7.5));
  const tiltStrength = readNum(config, 'world.geology.strata.tiltStrength', 0.08);
  const foldAmp = readNum(config, 'world.geology.strata.foldAmplitude', 6.0);

  const tiltAngle = stream.range(0, TWO_PI);
  const tiltMag = stream.range(0.01, tiltStrength);
  const tiltX = approxCos(tiltAngle) * tiltMag;
  const tiltZ = approxSin(tiltAngle) * tiltMag;
  const foldDirX = approxCos(tiltAngle + 1.1);
  const foldDirZ = approxSin(tiltAngle + 1.1);
  const foldFreq = stream.range(0.008, 0.018);
  const phase = stream.range(0, TWO_PI);

  function strataPosAt(x, y, z) {
    const fold = foldAmp * approxSin((x * foldDirX + z * foldDirZ) * foldFreq + phase);
    return (y + tiltX * x + tiltZ * z + fold) / layerThickness;
  }

  function stratumAt(x, y, z) {
    const s = Math.floor(strataPosAt(x, y, z));
    return ((s % 6) + 6) % 6;
  }

  function hardnessAt(x, y, z) {
    const strataPos = strataPosAt(x, y, z);
    const wave = 0.5 + 0.5 * approxSin(strataPos * TWO_PI);

    if (strataProfile === 'caprock_alternating') {
      // Hard caprock bands (0.85-0.96) over very soft underlying strata (0.10-0.25).
      return wave > 0.52 ? 0.86 + (wave - 0.52) * 0.22 : 0.10 + wave * 0.28;
    }
    if (strataProfile === 'soft_sedimentary') {
      // Predominantly soft strata with thin resistant ribs.
      return wave > 0.78 ? 0.62 : 0.14 + wave * 0.26;
    }
    if (strataProfile === 'fractured_rim') {
      return 0.24 + wave * 0.54;
    }
    // alluvial_silt: soft alluvial silt with harder bedrock highs.
    return y > 1.5 ? clamp01(0.45 + wave * 0.38) : clamp01(0.12 + wave * 0.24);
  }

  return { hardnessAt, stratumAt };
}
