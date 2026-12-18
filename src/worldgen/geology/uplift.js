import { readNum } from '../configUtil.js';
import {
  TWO_PI,
  approxCos,
  approxExp,
  approxSin,
  clamp01,
  hypot2,
  smoothstep,
} from '../math.js';

export const TOPOLOGIES = Object.freeze([
  'trench_badlands',
  'impact_caldera',
  'flooded_arc_mire',
  'shattered_basalt_spires',
]);

export function generateUplift({ config, rng }) {
  const worldSize = readNum(config, 'world.terrain.worldSize', 1200);
  const res = Math.max(32, Math.round(readNum(config, 'world.terrain.gridResolution', 224)));
  const playableRadius = readNum(config, 'world.geology.uplift.playableRadius', 260);
  const backdropStartRadius = readNum(config, 'world.geology.uplift.backdropStartRadius', 450);
  const stream = rng.stream('worldgen.geology.uplift');
  const configuredTopo = config.get('world.terrain.topology');
  const enabledTopos = TOPOLOGIES.filter((t) => config.get(`biomes.${t}.enabled`) !== false);
  const autoPool = enabledTopos.length > 0 ? enabledTopos : ['shattered_basalt_spires'];
  const topology = TOPOLOGIES.includes(configuredTopo)
    ? configuredTopo
    : autoPool.length === 1
      ? autoPool[0]
      : autoPool[stream.int(0, autoPool.length - 1)];

  const relief = readNum(
    config,
    `biomes.${topology}.geology.reliefScale`,
    readNum(config, 'world.geology.uplift.reliefScale', 42)
  );
  const backdropHeight = readNum(
    config,
    `biomes.${topology}.geology.backdropHeight`,
    readNum(config, 'world.geology.uplift.backdropHeight', 54)
  );
  const cfgVariant = Math.round(
    readNum(
      config,
      `biomes.${topology}.geology.variant`,
      readNum(config, 'world.geology.uplift.variant', -1)
    )
  );
  const variant = cfgVariant >= 0 && cfgVariant <= 2 ? cfgVariant : stream.int(0, 2);

  // Randomized layout transform per seed.
  const rot = stream.range(0, TWO_PI);
  const cosR = approxCos(rot);
  const sinR = approxSin(rot);
  const ox = stream.range(-85, 85);
  const oz = stream.range(-85, 85);
  const scaleInv = 1 / stream.range(0.85, 1.18);

  // Variant-specific random features drawn deterministically.
  const spires = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * TWO_PI) / 16 + stream.range(-0.22, 0.22);
    const d = stream.range(55, backdropStartRadius * 0.85);
    spires.push({
      x: approxCos(a) * d,
      z: approxSin(a) * d,
      r: stream.range(18, 40),
      h: relief * stream.range(0.55, 1.05),
    });
  }

  const breaches = [
    stream.range(0, TWO_PI),
    stream.range(0, TWO_PI),
    stream.range(0, TWO_PI),
  ];

  const islands = [];
  for (let i = 0; i < 9; i++) {
    const a = (i * TWO_PI) / 9 + stream.range(-0.3, 0.3);
    const d = i === 0 ? stream.range(0, 35) : stream.range(55, backdropStartRadius * 0.82);
    islands.push({
      x: approxCos(a) * d,
      z: approxSin(a) * d,
      r: stream.range(28, 52),
      h: relief * stream.range(0.22, 0.36),
    });
  }

  const count = (res + 1) * (res + 1);
  const heights = new Float32Array(count);
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;

  for (let iz = 0; iz <= res; iz++) {
    const wz = -half + iz * cellSize;
    for (let ix = 0; ix <= res; ix++) {
      const wx = -half + ix * cellSize;
      const idx = iz * (res + 1) + ix;

      // Local rotated/shifted coordinates for layout variety.
      const dx = (wx - ox) * scaleInv;
      const dz = (wz - oz) * scaleInv;
      const lx = dx * cosR + dz * sinR;
      const lz = -dx * sinR + dz * cosR;
      const distL = hypot2(lx, lz);
      const distW = hypot2(wx, wz);

      let h = 0;

      if (topology === 'shattered_basalt_spires') {
        if (variant === 0) {
          // High central upland plateau with a perched lake basin + escarpment + outlying spires.
          const plat = (1 - smoothstep(75, 125, distL)) * (relief * 0.92);
          const perchedBowl = -approxExp(-((distL / 38) * (distL / 38))) * (relief * 0.24);
          const stepShelf = (1 - smoothstep(135, 185, distL)) * (relief * 0.28);
          h = plat + perchedBowl + stepShelf;
        } else if (variant === 1) {
          // Twin separated mesa plateaus with a deep tectonic gorge between them.
          const p1 = (1 - smoothstep(50, 95, hypot2(lx - 88, lz))) * (relief * 0.95);
          const p2 = (1 - smoothstep(55, 100, hypot2(lx + 88, lz))) * (relief * 0.85);
          const gorge = -approxExp(-((lx / 28) * (lx / 28))) * (relief * 0.35);
          h = Math.max(p1, p2) + gorge;
        } else {
          // Escarpment amphitheater: high crescent plateau dropping into a valley basin.
          const crescent = smoothstep(-40, 45, lz) * (1 - smoothstep(140, 220, distL)) * (relief * 0.95);
          const valleyBowl = -approxExp(-((hypot2(lx, lz + 70) / 70) * (hypot2(lx, lz + 70) / 70))) * (relief * 0.28);
          h = crescent + valleyBowl;
        }
        for (let s = 0; s < 7; s++) {
          const sp = spires[s];
          const d = hypot2(wx - sp.x, wz - sp.z);
          if (d < sp.r * 1.4) {
            const lift = (1 - smoothstep(sp.r * 0.55, sp.r * 1.35, d)) * sp.h;
            if (lift > h) h = lift;
          }
        }
      } else if (topology === 'impact_caldera') {
        const calR = variant === 1 ? 160 : 145;
        const ex = variant === 2 ? lx * 0.8 : lx;
        const ez = variant === 2 ? lz * 1.2 : lz;
        const dCal = hypot2(ex, ez);
        const nd = dCal / calR;
        const bowl = -relief * 0.48 * approxExp(-(nd * nd * 2.1));

        // Rim breaches.
        let breachMask = 1.0;
        const bCount = variant === 1 ? 2 : 3;
        for (let b = 0; b < bCount; b++) {
          const ba = breaches[b];
          const bx = approxCos(ba);
          const bz = approxSin(ba);
          const dot = dCal > 1 ? (lx * bx + lz * bz) / dCal : 0;
          breachMask *= 1 - smoothstep(0.82, 0.96, dot) * 0.85;
        }
        const rimT = (nd - 1.0) / 0.26;
        const rimAmp = variant === 2 ? relief * (0.42 + 0.26 * clamp01(lx / calR)) : relief * 0.52;
        const rim = rimAmp * breachMask * approxExp(-(rimT * rimT));
        const innerPeak = variant === 1 ? relief * 0.26 * approxExp(-((nd / 0.28) * (nd / 0.28))) : 0;
        h = bowl + rim + innerPeak + relief * 0.16;
      } else if (topology === 'trench_badlands') {
        if (variant === 0) {
          // Tilted cuesta ridges + deep structural troughs.
          const cuesta = approxSin(lx * 0.022) * (relief * 0.48) + lx * 0.05;
          const cross = approxCos(lz * 0.015) * (relief * 0.22);
          h = cuesta + cross + relief * 0.25;
        } else if (variant === 1) {
          // Converging valley basin with stepped side benches.
          const valley = smoothstep(18, 175, Math.abs(lx)) * (relief * 0.72);
          const bench = Math.floor(clamp01(Math.abs(lx) / 180) * 3) * (relief * 0.14);
          const slope = lz * 0.06;
          h = valley * 0.65 + bench + slope;
        } else {
          // Broad dissected dome with radial fault valleys.
          const dome = (1 - smoothstep(40, 240, distL)) * (relief * 0.85);
          const fault1 = -approxExp(-((lx / 24) * (lx / 24))) * (relief * 0.42);
          const fault2 = -approxExp(-((lz / 26) * (lz / 26))) * (relief * 0.32);
          h = dome + fault1 + fault2;
        }
      } else {
        // flooded_arc_mire: low basin with high water table, channels, and raised islands.
        const base =
          variant === 1
            ? -relief * 0.16 + lx * 0.035 + approxSin(lz * 0.03) * 2.2
            : variant === 2
              ? -relief * 0.18 + approxExp(-((lx / 24) * (lx / 24))) * (relief * 0.34)
              : -relief * 0.2 + approxSin(lx * 0.014) * 1.8;
        let islLift = 0;
        for (const isl of islands) {
          const d = hypot2(wx - isl.x, wz - isl.z);
          if (d < isl.r * 1.4) {
            const l = (1 - smoothstep(isl.r * 0.45, isl.r * 1.35, d)) * isl.h;
            if (l > islLift) islLift = l;
          }
        }
        h = base + islLift;
      }

      // Dramatic backdrop relief outside backdropStartRadius, with 2 drainage outlets
      // so the interior doesn't turn into one giant sealed bathtub.
      if (distW > backdropStartRadius) {
        const tBack = smoothstep(backdropStartRadius, half * 0.96, distW);
        const ridge = 0.65 + 0.35 * approxSin(wx * 0.025 + wz * 0.018);
        let outletMask = 1.0;
        for (let b = 0; b < 2; b++) {
          const bx = approxCos(breaches[b]);
          const bz = approxSin(breaches[b]);
          const dot = distW > 1 ? (wx * bx + wz * bz) / distW : 0;
          outletMask *= 1 - smoothstep(0.88, 0.98, dot) * 0.92;
        }
        h += tBack * backdropHeight * ridge * outletMask;
      }

      heights[idx] = h;
    }
  }

  return {
    topology,
    variant,
    worldSize,
    res,
    cellSize,
    playableRadius,
    backdropStartRadius,
    heights,
  };
}
