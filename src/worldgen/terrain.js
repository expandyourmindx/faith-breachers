import { createNoise2D } from './noise.js';
import { readNum, readRange } from './configUtil.js';

export const TOPOLOGIES = Object.freeze([
  'trench_badlands',
  'impact_caldera',
  'flooded_arc_mire',
  'shattered_basalt_spires',
]);

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function generateTerrain({ config, rng }) {
  const worldSize = readNum(config, 'world.terrain.worldSize', 800);
  const res = Math.max(16, Math.round(readNum(config, 'world.terrain.gridResolution', 192)));
  const amp = readNum(config, 'world.terrain.baseHeightScale', 18);
  const baseWaterLevel = readNum(config, 'world.terrain.waterLevel', -1.5);
  const extremeChance = readNum(config, 'world.terrain.extremeRollChance', 0.15);

  const terrainStream = rng.stream('worldgen.terrain');
  const configuredTopo = config.get('world.terrain.topology');
  const topology =
    TOPOLOGIES.includes(configuredTopo)
      ? configuredTopo
      : TOPOLOGIES[terrainStream.int(0, TOPOLOGIES.length - 1)];

  // Extreme roll flags (drawn from terrainStream before noise setup).
  const extremeFlood = terrainStream.next() < extremeChance;
  const extremeCrater = terrainStream.next() < extremeChance;

  const baseNoise = createNoise2D(terrainStream);
  const detailNoise = createNoise2D(terrainStream);

  // Independent variation layers: each uses its own RNG sub-stream.
  const warNoise = createNoise2D(rng.stream('worldgen.layers.warDamage'));
  const warAngle = rng.stream('worldgen.layers.warDamage').range(0, Math.PI * 2);
  const warDirX = Math.cos(warAngle);
  const warDirZ = Math.sin(warAngle);

  const moistNoise = createNoise2D(rng.stream('worldgen.layers.moisture'));
  const coldNoise = createNoise2D(rng.stream('worldgen.layers.cold'));
  const ruinsNoise = createNoise2D(rng.stream('worldgen.layers.ruins'));

  // Macro topology parameters drawn deterministically from terrainStream.
  const calderaOffsetX = terrainStream.range(-40, 40);
  const calderaOffsetZ = terrainStream.range(-40, 40);
  const calderaRadius = extremeCrater ? terrainStream.range(180, 240) : terrainStream.range(110, 165);
  const trenchAngle = terrainStream.range(0, Math.PI);
  const trenchCos = Math.cos(trenchAngle);
  const trenchSin = Math.sin(trenchAngle);

  const count = (res + 1) * (res + 1);
  const heights = new Float32Array(count);
  const warDamage = new Float32Array(count);
  const moisture = new Float32Array(count);
  const cold = new Float32Array(count);
  const ruins = new Float32Array(count);

  const half = worldSize * 0.5;
  const step = worldSize / res;
  const waterLevel =
    topology === 'flooded_arc_mire'
      ? baseWaterLevel + (extremeFlood ? 3.5 : 1.5)
      : extremeFlood
        ? baseWaterLevel + 2.5
        : baseWaterLevel;

  for (let iz = 0; iz <= res; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= res; ix++) {
      const x = -half + ix * step;
      const idx = iz * (res + 1) + ix;

      // 1. Independent variation layers in [0, 1].
      const gradProj = (x * warDirX + z * warDirZ) / half; // -1..1 across map
      const war = clamp01(0.5 + 0.45 * gradProj + 0.35 * warNoise.fbm(x * 0.005, z * 0.005, 3));
      const moistBias = topology === 'flooded_arc_mire' ? 0.25 : 0;
      const moist = clamp01(0.5 + moistBias + 0.65 * moistNoise.fbm(x * 0.004, z * 0.004, 3));
      const cld = clamp01(0.5 + 0.65 * coldNoise.fbm(x * 0.0035, z * 0.0035, 3));
      const rui = clamp01(0.45 + 0.7 * ruinsNoise.fbm(x * 0.006, z * 0.006, 3));

      warDamage[idx] = war;
      moisture[idx] = moist;
      cold[idx] = cld;
      ruins[idx] = rui;

      // 2. Macro topology heightfield.
      const macro = baseNoise.fbm(x * 0.0032, z * 0.0032, 4);
      const micro = detailNoise.fbm(x * 0.018, z * 0.018, 2) * 1.4;
      let h = macro * amp * 0.45 + micro;

      if (topology === 'trench_badlands') {
        // Rolling ridges cut by sunken parallel trench corridors & shell-pocked flats.
        const u = x * trenchCos + z * trenchSin;
        const v = -x * trenchSin + z * trenchCos;
        const warp = baseNoise.fbm(x * 0.008, z * 0.008, 2) * 24;
        const trenchBand = Math.abs(Math.sin((u + warp) * 0.045));
        const trenchCut = (1 - smoothstep(0.08, 0.28, trenchBand)) * (amp * 0.32);
        const ridge = Math.sin(v * 0.018) * (amp * 0.22);
        h += ridge - trenchCut;
      } else if (topology === 'impact_caldera') {
        // Central/offset crater bowl with raised rim and radial blast gullies.
        const dx = x - calderaOffsetX;
        const dz = z - calderaOffsetZ;
        const dist = Math.hypot(dx, dz);
        const normDist = dist / calderaRadius;
        const bowl = -amp * 0.75 * Math.exp(-normDist * normDist * 2.2);
        const rim = amp * 0.7 * Math.exp(-Math.pow((normDist - 1.0) / 0.28, 2));
        const ang = Math.atan2(dz, dx);
        const gullies = Math.sin(ang * 12 + macro * 4) * smoothstep(0.3, 1.3, normDist) * (amp * 0.1);
        h += bowl + rim + gullies;
      } else if (topology === 'flooded_arc_mire') {
        // Low-lying basin with flooded channels and raised mud islands/causeways.
        const channel = Math.abs(baseNoise.fbm(x * 0.007, z * 0.007, 3));
        const island = smoothstep(0.1, 0.32, channel) * (amp * 0.45);
        h = waterLevel - 2.6 + island + macro * (amp * 0.35) + micro * 0.6;
      } else if (topology === 'shattered_basalt_spires') {
        // Terraced plateaus and sharp ridged basalt spires blocking sightlines.
        const r = detailNoise.ridged(x * 0.0085, z * 0.0085, 3);
        const spire = Math.pow(r, 2.2) * (amp * 1.65);
        const terrace = Math.round(macro * 5) / 5 * (amp * 0.4);
        h = terrace + spire + micro * 0.5;
      }

      // War damage adds subtle churned roughness.
      h += war * detailNoise.sample(x * 0.04, z * 0.04) * 1.1;
      heights[idx] = h;
    }
  }

  // Bilinear height query on the generated grid.
  function heightAt(x, z) {
    const gx = clamp01((x + half) / worldSize) * res;
    const gz = clamp01((z + half) / worldSize) * res;
    const x0 = Math.min(res - 1, Math.floor(gx));
    const z0 = Math.min(res - 1, Math.floor(gz));
    const tx = gx - x0;
    const tz = gz - z0;

    const i00 = z0 * (res + 1) + x0;
    const h00 = heights[i00];
    const h10 = heights[i00 + 1];
    const h01 = heights[i00 + res + 1];
    const h11 = heights[i00 + res + 2];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return h0 + (h1 - h0) * tz;
  }

  // 3. Structure placement: Entry Portal at (0,0), Obelisk 150-300 units away,
  //    spawn facing 15-40 deg off the Obelisk, flatten ONLY 6-8 units around Entry Portal.
  const structStream = rng.stream('worldgen.structure');
  const [obMin, obMax] = readRange(config, 'world.obeliskDistanceMin', 'world.obeliskDistanceMax', 150, 300);
  const [offMin, offMax] = readRange(config, 'world.spawnFacingOffsetMin', 'world.spawnFacingOffsetMax', 15, 40);
  const [flatMin, flatMax] = readRange(config, 'world.portalFlattenRadiusMin', 'world.portalFlattenRadiusMax', 6, 8);

  const obeliskDist = structStream.range(obMin, obMax);
  const obeliskAngle = structStream.range(0, Math.PI * 2);
  const obeliskX = Math.cos(obeliskAngle) * obeliskDist;
  const obeliskZ = Math.sin(obeliskAngle) * obeliskDist;

  const facingOffsetDeg = structStream.range(offMin, offMax);
  const facingSign = structStream.next() < 0.5 ? -1 : 1;
  const toObeliskYaw = Math.atan2(-obeliskX, -obeliskZ);
  const spawnYaw = wrapAngle(toObeliskYaw + facingSign * (facingOffsetDeg * Math.PI) / 180);

  const portalFlattenRadius = structStream.range(flatMin, flatMax);
  const rawOriginHeight = heightAt(0, 0);
  const portalHeight = Math.max(rawOriginHeight, waterLevel + 1.2);

  // Flatten only within portalFlattenRadius (plus a short 3-unit blend skirt).
  const blendOuter = portalFlattenRadius + 3;
  for (let iz = 0; iz <= res; iz++) {
    const z = -half + iz * step;
    if (Math.abs(z) > blendOuter) continue;
    for (let ix = 0; ix <= res; ix++) {
      const x = -half + ix * step;
      if (Math.abs(x) > blendOuter) continue;
      const d = Math.hypot(x, z);
      if (d >= blendOuter) continue;
      const idx = iz * (res + 1) + ix;
      const t = smoothstep(portalFlattenRadius, blendOuter, d);
      heights[idx] = portalHeight + (heights[idx] - portalHeight) * t;
    }
  }

  const obeliskY = heightAt(obeliskX, obeliskZ);

  function isWater(x, z) {
    return heightAt(x, z) < waterLevel;
  }

  return {
    topology,
    worldSize,
    gridResolution: res,
    waterLevel,
    heights,
    layers: { warDamage, moisture, cold, ruins },
    portalFlattenRadius,
    spawn: {
      pos: { x: 0, y: portalHeight, z: 0 },
      yaw: spawnYaw,
      facingOffsetDeg,
    },
    obelisk: {
      pos: { x: obeliskX, y: obeliskY, z: obeliskZ },
      distance: obeliskDist,
      angle: obeliskAngle,
    },
    heightAt,
    isWater,
  };
}
