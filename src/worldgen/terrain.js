import { PI, TWO_PI, approxAtan2, approxCos, approxExp, approxSin, hypot2 } from './math.js';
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
  return approxAtan2(approxSin(a), approxCos(a));
}

function distToSeg(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return hypot2(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return hypot2(px - (ax + t * vx), pz - (az + t * vz));
}

export function generateTerrain({ config, rng }) {
  const worldSize = readNum(config, 'world.terrain.worldSize', 800);
  const res = Math.max(16, Math.round(readNum(config, 'world.terrain.gridResolution', 192)));
  const amp = readNum(config, 'world.terrain.baseHeightScale', 22);
  const detailAmp = readNum(config, 'world.terrain.detailAmplitude', 0.35);
  const basaltHeight = readNum(config, 'world.terrain.basaltMesaHeight', 32);
  const bowlDepth = readNum(config, 'world.terrain.calderaBowlDepth', 22);
  const rimHeight = readNum(config, 'world.terrain.calderaRimHeight', 20);
  const mireHeight = readNum(config, 'world.terrain.mireIslandHeight', 7.5);
  const baseWaterLevel = readNum(config, 'world.terrain.waterLevel', -2.0);
  const extremeChance = readNum(config, 'world.terrain.extremeRollChance', 0.15);

  const terrainStream = rng.stream('worldgen.terrain');
  const configuredTopo = config.get('world.terrain.topology');
  const topology =
    TOPOLOGIES.includes(configuredTopo)
      ? configuredTopo
      : TOPOLOGIES[terrainStream.int(0, TOPOLOGIES.length - 1)];

  const extremeFlood = terrainStream.next() < extremeChance;
  const extremeCrater = terrainStream.next() < extremeChance;

  const baseNoise = createNoise2D(terrainStream);
  const detailNoise = createNoise2D(terrainStream);

  // Independent variation layers.
  const warNoise = createNoise2D(rng.stream('worldgen.layers.warDamage'));
  const warAngle = rng.stream('worldgen.layers.warDamage').range(0, TWO_PI);
  const warDirX = approxCos(warAngle);
  const warDirZ = approxSin(warAngle);

  const moistNoise = createNoise2D(rng.stream('worldgen.layers.moisture'));
  const coldNoise = createNoise2D(rng.stream('worldgen.layers.cold'));
  const ruinsNoise = createNoise2D(rng.stream('worldgen.layers.ruins'));

  // Structure placement first (still on worldgen.structure) so landforms can
  // intentionally create sightline blockers along the spawn-to-Obelisk route.
  const structStream = rng.stream('worldgen.structure');
  const [obMin, obMax] = readRange(config, 'world.obeliskDistanceMin', 'world.obeliskDistanceMax', 150, 300);
  const [offMin, offMax] = readRange(config, 'world.spawnFacingOffsetMin', 'world.spawnFacingOffsetMax', 15, 40);
  const [flatMin, flatMax] = readRange(config, 'world.portalFlattenRadiusMin', 'world.portalFlattenRadiusMax', 6, 8);

  const obeliskDist = structStream.range(obMin, obMax);
  const obeliskAngle = structStream.range(0, TWO_PI);
  const obeliskX = approxCos(obeliskAngle) * obeliskDist;
  const obeliskZ = approxSin(obeliskAngle) * obeliskDist;

  const facingOffsetDeg = structStream.range(offMin, offMax);
  const facingSign = structStream.next() < 0.5 ? -1 : 1;
  const toObeliskYaw = approxAtan2(-obeliskX, -obeliskZ);
  const spawnYaw = wrapAngle(toObeliskYaw + facingSign * (facingOffsetDeg * PI) / 180);
  const portalFlattenRadius = structStream.range(flatMin, flatMax);

  const half = worldSize * 0.5;
  const step = worldSize / res;
  const waterLevel =
    topology === 'flooded_arc_mire'
      ? baseWaterLevel + (extremeFlood ? 2.2 : 1.0)
      : extremeFlood
        ? baseWaterLevel + 2.0
        : baseWaterLevel;

  // Signature landform primitives per topology (drawn from terrainStream).
  const basaltColumns = [];
  if (topology === 'shattered_basalt_spires') {
    const clusterCount = 18;
    for (let c = 0; c < clusterCount; c++) {
      const cx = terrainStream.range(-half * 0.78, half * 0.78);
      const cz = terrainStream.range(-half * 0.78, half * 0.78);
      if (hypot2(cx, cz) < 32 || hypot2(cx - obeliskX, cz - obeliskZ) < 28) continue;
      const cols = terrainStream.int(2, 4);
      for (let k = 0; k < cols; k++) {
        const ang = terrainStream.range(0, TWO_PI);
        const off = terrainStream.range(0, 18);
        basaltColumns.push({
          x: cx + approxCos(ang) * off,
          z: cz + approxSin(ang) * off,
          r: terrainStream.range(9, 22),
          h: terrainStream.range(12, basaltHeight),
        });
      }
    }
  }

  // Caldera parameters + 3-4 rim breaches.
  const calderaX = obeliskX * 0.48 + terrainStream.range(-30, 30);
  const calderaZ = obeliskZ * 0.48 + terrainStream.range(-30, 30);
  const calderaRadius = extremeCrater ? terrainStream.range(175, 220) : terrainStream.range(125, 165);
  const rimBreaches = [
    approxAtan2(-calderaZ, -calderaX), // entry breach facing spawn
    approxAtan2(obeliskZ - calderaZ, obeliskX - calderaX), // breach toward Obelisk
    terrainStream.range(0, TWO_PI),
    terrainStream.range(0, TWO_PI),
  ];

  // Flooded Arc-Mire islands + narrow land bridges.
  const mireIslands = [];
  const mireBridges = [];
  if (topology === 'flooded_arc_mire') {
    mireIslands.push({ x: 0, z: 0, r: 24, h: mireHeight });
    mireIslands.push({ x: obeliskX, z: obeliskZ, r: 28, h: mireHeight + 1.5 });
    for (let i = 0; i < 10; i++) {
      const ang = terrainStream.range(0, TWO_PI);
      const d = terrainStream.range(45, half * 0.72);
      mireIslands.push({
        x: approxCos(ang) * d,
        z: approxSin(ang) * d,
        r: terrainStream.range(22, 46),
        h: terrainStream.range(mireHeight * 0.65, mireHeight * 1.15),
      });
    }
    // Bridge from spawn through 2 stepping-stone islands to Obelisk.
    const mid1 = {
      x: obeliskX * 0.35 + terrainStream.range(-25, 25),
      z: obeliskZ * 0.35 + terrainStream.range(-25, 25),
      r: 22,
      h: mireHeight * 0.85,
    };
    const mid2 = {
      x: obeliskX * 0.7 + terrainStream.range(-25, 25),
      z: obeliskZ * 0.7 + terrainStream.range(-25, 25),
      r: 22,
      h: mireHeight * 0.9,
    };
    mireIslands.push(mid1, mid2);
    mireBridges.push(
      { ax: 0, az: 0, bx: mid1.x, bz: mid1.z, w: 6.5 },
      { ax: mid1.x, az: mid1.z, bx: mid2.x, bz: mid2.z, w: 6.5 },
      { ax: mid2.x, az: mid2.z, bx: obeliskX, bz: obeliskZ, w: 6.5 }
    );
  }

  // Trench Badlands ridge angle.
  const ridgeAngle = terrainStream.range(0, PI);
  const ridgeCos = approxCos(ridgeAngle);
  const ridgeSin = approxSin(ridgeAngle);

  const count = (res + 1) * (res + 1);
  const heights = new Float32Array(count);
  const warDamage = new Float32Array(count);
  const moisture = new Float32Array(count);
  const cold = new Float32Array(count);
  const ruins = new Float32Array(count);

  for (let iz = 0; iz <= res; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= res; ix++) {
      const x = -half + ix * step;
      const idx = iz * (res + 1) + ix;

      // 1. Variation layers in [0, 1].
      const gradProj = (x * warDirX + z * warDirZ) / half;
      const war = clamp01(0.5 + 0.5 * gradProj + 0.32 * warNoise.fbm(x * 0.0045, z * 0.0045, 3));
      const moistBias = topology === 'flooded_arc_mire' ? 0.25 : 0;
      const moist = clamp01(0.5 + moistBias + 0.65 * moistNoise.fbm(x * 0.0038, z * 0.0038, 3));
      const cld = clamp01(0.5 + 0.65 * coldNoise.fbm(x * 0.0032, z * 0.0032, 3));
      const rui = clamp01(0.45 + 0.7 * ruinsNoise.fbm(x * 0.0055, z * 0.0055, 3));

      warDamage[idx] = war;
      moisture[idx] = moist;
      cold[idx] = cld;
      ruins[idx] = rui;

      // 2. Low-frequency macro landform + minimal surface texture.
      const macro = baseNoise.fbm(x * 0.0022, z * 0.0022, 3);
      const micro = detailNoise.fbm(x * 0.02, z * 0.02, 2) * detailAmp;
      let h = macro * (amp * 0.32) + micro;

      if (topology === 'trench_badlands') {
        // Broad eroded ridges and deep gullies.
        const u = x * ridgeCos + z * ridgeSin;
        const v = -x * ridgeSin + z * ridgeCos;
        const ridge = approxSin(u * 0.015 + macro * 2.2) * (amp * 0.45);
        const sv = approxSin(v * 0.012);
        const gully = -approxExp(-(sv * sv) * 14) * (amp * 0.38);
        h += ridge + gully;
      } else if (topology === 'impact_caldera') {
        // One huge bowl with a raised rim and carved rim breaches.
        const dx = x - calderaX;
        const dz = z - calderaZ;
        const dist = hypot2(dx, dz);
        const nd = dist / calderaRadius;
        const bowl = -bowlDepth * approxExp(-nd * nd * 2.6);
        const ang = approxAtan2(dz, dx);
        let breachMask = 1.0;
        for (const ba of rimBreaches) {
          const da = Math.abs(wrapAngle(ang - ba));
          breachMask *= smoothstep(0.12, 0.34, da);
        }
        const rimT = (nd - 1.0) / 0.22;
        const rim = rimHeight * breachMask * approxExp(-(rimT * rimT));
        h += bowl + rim;
      } else if (topology === 'flooded_arc_mire') {
        // Low basin below waterLevel with raised islands and narrow land bridges.
        let basin = waterLevel - 2.6 + macro * 1.8 + micro * 0.5;
        let lift = 0;
        for (const isl of mireIslands) {
          const d = hypot2(x - isl.x, z - isl.z);
          if (d < isl.r * 1.35) {
            const t = 1 - smoothstep(isl.r * 0.55, isl.r * 1.35, d);
            lift = Math.max(lift, t * isl.h);
          }
        }
        for (const br of mireBridges) {
          const d = distToSeg(x, z, br.ax, br.az, br.bx, br.bz);
          if (d < br.w * 1.6) {
            const t = 1 - smoothstep(br.w * 0.65, br.w * 1.6, d);
            lift = Math.max(lift, t * (mireHeight * 0.62));
          }
        }
        h = basin + lift;
      } else if (topology === 'shattered_basalt_spires') {
        // Flat-topped stepped basalt columns & mesas with walkable passages.
        let mesaLift = 0;
        for (const col of basaltColumns) {
          const d = hypot2(x - col.x, z - col.z);
          if (d < col.r * 1.25) {
            const t = 1 - smoothstep(col.r * 0.68, col.r * 1.25, d);
            mesaLift = Math.max(mesaLift, t * col.h);
          }
        }
        h = macro * (amp * 0.22) + mesaLift + micro;
      }

      heights[idx] = h;
    }
  }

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

  const rawOriginHeight = heightAt(0, 0);
  const portalHeight = Math.max(rawOriginHeight, waterLevel + 1.4);

  // Flatten ONLY 6-8 units around Entry Portal.
  const blendOuter = portalFlattenRadius + 3;
  for (let iz = 0; iz <= res; iz++) {
    const z = -half + iz * step;
    if (Math.abs(z) > blendOuter) continue;
    for (let ix = 0; ix <= res; ix++) {
      const x = -half + ix * step;
      if (Math.abs(x) > blendOuter) continue;
      const d = hypot2(x, z);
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
