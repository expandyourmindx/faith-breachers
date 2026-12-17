import { readNum } from './configUtil.js';
import { PI, approxAtan2, approxCos, approxExp, approxSin, hypot2 } from './math.js';

export function distToSegment2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return hypot2(wx, wz);
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  return hypot2(px - (ax + t * vx), pz - (az + t * vz));
}

export function isOnTrail(x, z, paths, trailWidth) {
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (distToSegment2D(x, z, a.x, a.z, b.x, b.z) < trailWidth) {
        return true;
      }
    }
  }
  return false;
}

export function segmentsIntersect2D(ax, az, bx, az2, cx, cz, dx, dz) {
  const cross = (ux, uz, vx, vz) => ux * vz - uz * vx;
  const rX = bx - ax;
  const rZ = az2 - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = cross(rX, rZ, sX, sZ);
  if (Math.abs(denom) < 1e-6) return false;
  const t = cross(cx - ax, cz - az, sX, sZ) / denom;
  const u = cross(cx - ax, cz - az, rX, rZ) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export function generateBattleAndScars({ config, rng, terrain }) {
  const stream = rng.stream('worldgen.battle');
  const crossChance = readNum(config, 'world.battle.crossRouteChance', 0.85);
  const craterCount = Math.round(readNum(config, 'world.battle.craterCount', 42));
  const trenchCount = Math.round(readNum(config, 'world.battle.trenchCount', 6));
  const trenchDepth = readNum(config, 'world.terrain.trenchDepth', 3.0);

  const obX = terrain.obelisk.pos.x;
  const obZ = terrain.obelisk.pos.z;
  const routeAngle = approxAtan2(obZ, obX);
  const crosses = stream.next() < crossChance;

  let cx;
  let cz;
  let lineAngle;
  if (crosses) {
    const t = stream.range(0.28, 0.72);
    cx = obX * t;
    cz = obZ * t;
    const sign = stream.next() < 0.5 ? -1 : 1;
    lineAngle = routeAngle + sign * stream.range(0.65, 1.45);
  } else {
    const perp = routeAngle + (stream.next() < 0.5 ? PI * 0.5 : -PI * 0.5);
    const offset = stream.range(85, 150);
    cx = obX * 0.5 + approxCos(perp) * offset;
    cz = obZ * 0.5 + approxSin(perp) * offset;
    lineAngle = routeAngle + stream.range(-0.25, 0.25);
  }

  const halfLen = stream.range(120, 185);
  const dx = approxCos(lineAngle) * halfLen;
  const dz = approxSin(lineAngle) * halfLen;
  const frontLine = { x1: cx - dx, z1: cz - dz, x2: cx + dx, z2: cz + dz };
  const crossesRoute = segmentsIntersect2D(
    0,
    0,
    obX,
    obZ,
    frontLine.x1,
    frontLine.z1,
    frontLine.x2,
    frontLine.z2
  );

  const res = terrain.gridResolution;
  const worldSize = terrain.worldSize;
  const half = worldSize * 0.5;
  const step = worldSize / res;
  const portalSafe = terrain.portalFlattenRadius + 4;

  // Stamp craters along the front line and No Man's Land.
  const craters = [];
  for (let i = 0; i < craterCount; i++) {
    const along = stream.range(-0.95, 0.95);
    const spread = stream.range(-55, 55);
    const x = cx + dx * along - approxSin(lineAngle) * spread;
    const z = cz + dz * along + approxCos(lineAngle) * spread;
    if (hypot2(x, z) < portalSafe + 8) continue;
    const radius = stream.range(3.5, 9.5);
    const depth = stream.range(1.1, 3.0);
    craters.push({ x, z, radius, depth });

    const minIx = Math.max(0, Math.floor((x - radius * 1.4 + half) / step));
    const maxIx = Math.min(res, Math.ceil((x + radius * 1.4 + half) / step));
    const minIz = Math.max(0, Math.floor((z - radius * 1.4 + half) / step));
    const maxIz = Math.min(res, Math.ceil((z + radius * 1.4 + half) / step));

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = hypot2(gx - x, gz - z);
        if (d > radius * 1.4) continue;
        const idx = iz * (res + 1) + ix;
        const nd = d / radius;
        const bowl = nd < 1 ? -depth * (1 - nd * nd) : 0;
        const rimT = (nd - 1.05) / 0.25;
        const rim = approxExp(-(rimT * rimT)) * depth * 0.28;
        terrain.heights[idx] += bowl + rim;
        terrain.layers.warDamage[idx] = Math.min(1, terrain.layers.warDamage[idx] + 0.35 * (1 - Math.min(1, nd / 1.4)));
      }
    }
  }

  // Stamp dug-in trench network along the battlefront.
  const trenches = [];
  const depthScale = terrain.topology === 'trench_badlands' ? trenchDepth * 1.25 : trenchDepth * 0.75;
  for (let i = 0; i < trenchCount; i++) {
    const along = stream.range(-0.78, 0.78);
    const spread = stream.range(-24, 24);
    const tx = cx + dx * along - approxSin(lineAngle) * spread;
    const tz = cz + dz * along + approxCos(lineAngle) * spread;
    const tAng = lineAngle + stream.range(-0.2, 0.2);
    const tHalf = stream.range(14, 26);
    const ax = tx - approxCos(tAng) * tHalf;
    const az = tz - approxSin(tAng) * tHalf;
    const bx = tx + approxCos(tAng) * tHalf;
    const bz = tz + approxSin(tAng) * tHalf;
    if (distToSegment2D(0, 0, ax, az, bx, bz) < portalSafe + 6) continue;

    trenches.push({ ax, az, bx, bz, angle: tAng });
    const trenchRadius = 3.6;
    const minIx = Math.max(0, Math.floor((Math.min(ax, bx) - trenchRadius * 2 + half) / step));
    const maxIx = Math.min(res, Math.ceil((Math.max(ax, bx) + trenchRadius * 2 + half) / step));
    const minIz = Math.max(0, Math.floor((Math.min(az, bz) - trenchRadius * 2 + half) / step));
    const maxIz = Math.min(res, Math.ceil((Math.max(az, bz) + trenchRadius * 2 + half) / step));

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = distToSegment2D(gx, gz, ax, az, bx, bz);
        if (d > trenchRadius * 1.6) continue;
        const idx = iz * (res + 1) + ix;
        const nd = d / trenchRadius;
        if (nd < 1) {
          terrain.heights[idx] -= depthScale * (1 - nd * nd);
        }
        terrain.layers.warDamage[idx] = Math.min(1, terrain.layers.warDamage[idx] + 0.35);
      }
    }
  }

  // Update cached obelisk and spawn heights after battle scarring.
  terrain.obelisk.pos.y = terrain.heightAt(obX, obZ);
  terrain.spawn.pos.y = terrain.heightAt(0, 0);

  return {
    frontLine,
    crossesRoute,
    craters,
    trenches,
  };
}
