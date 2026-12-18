import { readNum } from './configUtil.js';
import {
  HALF_PI,
  PI,
  approxAtan2,
  approxCos,
  approxExp,
  approxSin,
  approxTanDeg,
  clamp01,
  hypot2,
  wrapAngle,
} from './math.js';
import { detectChokepoints, findAStarPath } from './pathfinding.js';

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

function findNaturalAnchor(geo, points, stream) {
  const { worldSize, gridResolution: res, heights, slopes, riverMask } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;

  let bestScore = -1e9;
  let bestPt = points[Math.floor(points.length * 0.5)];
  let bestType = 'ridge';
  let bestTangent = 0;

  const iStart = Math.max(1, Math.floor(points.length * 0.25));
  const iEnd = Math.min(points.length - 2, Math.floor(points.length * 0.75));

  for (let i = iStart; i <= iEnd; i += 2) {
    const p = points[i];
    const gx = clamp01((p.x + half) / worldSize) * res;
    const gz = clamp01((p.z + half) / worldSize) * res;
    const ix = Math.min(res - 1, Math.max(1, Math.floor(gx + 0.5)));
    const iz = Math.min(res - 1, Math.max(1, Math.floor(gz + 0.5)));
    const idx = iz * stride + ix;

    const isRiver = riverMask[idx] === 1;
    const s = slopes ? slopes[idx] : 0;
    const h = heights[idx];

    const dhx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
    const dhz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
    const gradAngle = approxAtan2(dhz, dhx);
    const tangent = wrapAngle(gradAngle + HALF_PI);

    const avgN =
      (heights[idx - 2] + heights[idx + 2] + heights[idx - 2 * stride] + heights[idx + 2 * stride]) * 0.25;
    const prom = h - avgN;

    let score = s * 1.4 + Math.max(0, prom) * 0.25 + stream.range(0, 0.15);
    let kind = s > 0.45 ? 'escarpment' : 'ridge';
    if (isRiver) {
      score += 1.6;
      kind = 'river';
    }
    if (score > bestScore) {
      bestScore = score;
      bestPt = p;
      bestType = kind;
      bestTangent = tangent;
    }
  }

  return { pt: bestPt, anchorType: bestType, tangent: bestTangent };
}

function recomputeLocalSlopes(geo, minIx, maxIx, minIz, maxIz) {
  const { heights, slopes, worldSize, gridResolution: res } = geo;
  const stride = res + 1;
  const cellSize = worldSize / res;
  const x0 = Math.max(1, minIx);
  const x1 = Math.min(res - 1, maxIx);
  const z0 = Math.max(1, minIz);
  const z1 = Math.min(res - 1, maxIz);
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      const idx = iz * stride + ix;
      const dx = (heights[idx + 1] - heights[idx - 1]) / (2 * cellSize);
      const dz = (heights[idx + stride] - heights[idx - stride]) / (2 * cellSize);
      slopes[idx] = Math.sqrt(dx * dx + dz * dz);
    }
  }
}

export function generateBattleAndScars({ config, rng, geo, site }) {
  const trenchStream = rng.stream('worldgen.era.trench');
  const arcStream = rng.stream('worldgen.era.arctech');

  const crossChance = readNum(config, 'world.battle.crossRouteChance', 0.85);
  const craterBudget = Math.round(readNum(config, 'world.battle.craterCount', 42));
  const trenchDepth = readNum(config, 'world.terrain.trenchDepth', 3.0);

  const maxRouteSlopeDeg = readNum(config, 'world.site.maxRouteSlopeDeg', 35);
  const maxRouteTan = approxTanDeg(maxRouteSlopeDeg);
  const moveSpeed = readNum(config, 'player.moveSpeed', 6);
  const waterSpeedMult = readNum(config, 'player.waterSpeedMultiplier', 0.5);

  const spX = site.spawn.pos.x;
  const spZ = site.spawn.pos.z;
  const obX = site.obelisk.pos.x;
  const obZ = site.obelisk.pos.z;
  const exX = site.portals.exit.pos.x;
  const exZ = site.portals.exit.pos.z;

  const routePts = site.routes.spawnToObelisk.points;
  const routeAngle = approxAtan2(obZ - spZ, obX - spX);
  const crosses = trenchStream.next() < crossChance;

  const anchor = findNaturalAnchor(geo, routePts, trenchStream);
  let cx = anchor.pt.x;
  let cz = anchor.pt.z;
  let lineAngle = anchor.tangent;
  const anchorType = anchor.anchorType;

  if (crosses) {
    const diff = Math.abs(wrapAngle(lineAngle - routeAngle));
    if (diff < 0.52 || diff > PI - 0.52) {
      const sign = trenchStream.next() < 0.5 ? -1 : 1;
      lineAngle = wrapAngle(routeAngle + sign * trenchStream.range(0.75, 1.45));
    }
  } else {
    const perp = routeAngle + (trenchStream.next() < 0.5 ? HALF_PI : -HALF_PI);
    const offset = trenchStream.range(85, 150);
    cx = (spX + obX) * 0.5 + approxCos(perp) * offset;
    cz = (spZ + obZ) * 0.5 + approxSin(perp) * offset;
    lineAngle = wrapAngle(routeAngle + trenchStream.range(-0.25, 0.25));
  }

  const halfLen = trenchStream.range(120, 165);
  const tanX = approxCos(lineAngle);
  const tanZ = approxSin(lineAngle);
  const frontLine = {
    x1: cx - tanX * halfLen,
    z1: cz - tanZ * halfLen,
    x2: cx + tanX * halfLen,
    z2: cz + tanZ * halfLen,
  };
  const crossesRoute = segmentsIntersect2D(
    spX,
    spZ,
    obX,
    obZ,
    frontLine.x1,
    frontLine.z1,
    frontLine.x2,
    frontLine.z2
  );

  // Defended side faces Obelisk; Attackers face from Spawn.
  const normX = -tanZ;
  const normZ = tanX;
  const dotOb = (obX - cx) * normX + (obZ - cz) * normZ;
  const defSign = dotOb >= 0 ? 1 : -1;
  const defX = normX * defSign;
  const defZ = normZ * defSign;
  const attX = -defX;
  const attZ = -defZ;
  const attYaw = approxAtan2(-attX, -attZ);
  const defYaw = approxAtan2(-defX, -defZ);

  const entrySafe = (site.portals.entry.flattenRadius ?? 7) + 8;
  const exitSafe = (site.portals.exit.flattenRadius ?? 6) + 8;
  const obSafe = 18;
  function inSafeZone(x, z) {
    if (hypot2(x - spX, z - spZ) < entrySafe) return true;
    if (hypot2(x - exX, z - exZ) < exitSafe) return true;
    if (hypot2(x - obX, z - obZ) < obSafe) return true;
    return false;
  }

  // 1. Sectors (left, center, right) with held vs broke outcomes.
  const sectorNames = ['left', 'center', 'right'];
  const sectors = [];
  let heldCount = 0;
  let brokeCount = 0;
  for (let s = 0; s < 3; s++) {
    const tMid = -0.66 + s * 0.66;
    const wobble = trenchStream.range(-8, 8);
    const sx = cx + tanX * (halfLen * tMid) + defX * wobble;
    const sz = cz + tanZ * (halfLen * tMid) + defZ * wobble;
    const outcome = trenchStream.next() < 0.55 ? 'held' : 'broke';
    if (outcome === 'held') heldCount++;
    else brokeCount++;
    sectors.push({
      index: s,
      name: sectorNames[s],
      x: sx,
      z: sz,
      outcome,
      tMid,
    });
  }
  // Ensure at least one sector broke or held for interesting stories when all 3 match rarely.
  if (brokeCount === 0 && trenchStream.next() < 0.7) {
    const idx = trenchStream.int(0, 2);
    sectors[idx].outcome = 'broke';
    heldCount--;
    brokeCount++;
  }

  // 2. Defensive works: front trench, support trench, zigzag comm trenches, MG nests, wire belts, artillery, command post.
  const frontTrenches = [];
  const supportTrenches = [];
  const commTrenches = [];
  const jumpOffTrenches = [];

  for (let s = 0; s < 3; s++) {
    const sec = sectors[s];
    const segHalf = halfLen * 0.28;
    const ang = wrapAngle(lineAngle + trenchStream.range(-0.14, 0.14));
    const ax = sec.x - approxCos(ang) * segHalf;
    const az = sec.z - approxSin(ang) * segHalf;
    const bx = sec.x + approxCos(ang) * segHalf;
    const bz = sec.z + approxSin(ang) * segHalf;
    frontTrenches.push({ ax, az, bx, bz, angle: ang, kind: 'front', sectorIdx: s });

    // Support trench 28-36u behind front on defended side.
    const supOff = trenchStream.range(28, 36);
    const sax = ax + defX * supOff;
    const saz = az + defZ * supOff;
    const sbx = bx + defX * supOff;
    const sbz = bz + defZ * supOff;
    supportTrenches.push({ ax: sax, az: saz, bx: sbx, bz: sbz, angle: ang, kind: 'support', sectorIdx: s });

    // Zigzag communication trench linking front and support.
    const midX = (sec.x + sec.x + defX * supOff) * 0.5 + tanX * trenchStream.range(-9, 9);
    const midZ = (sec.z + sec.z + defZ * supOff) * 0.5 + tanZ * trenchStream.range(-9, 9);
    commTrenches.push({
      ax: sec.x,
      az: sec.z,
      bx: midX,
      bz: midZ,
      angle: approxAtan2(midZ - sec.z, midX - sec.x),
      kind: 'comm',
      sectorIdx: s,
    });
    commTrenches.push({
      ax: midX,
      az: midZ,
      bx: sec.x + defX * supOff,
      bz: sec.z + defZ * supOff,
      angle: approxAtan2(sec.z + defZ * supOff - midZ, sec.x + defX * supOff - midX),
      kind: 'comm',
      sectorIdx: s,
    });
  }

  // Machine-gun nests at salients / sector boundaries.
  const mgNests = [];
  for (let s = 0; s < 3; s++) {
    const sec = sectors[s];
    const nx = sec.x + defX * 3.5 + tanX * trenchStream.range(-10, 10);
    const nz = sec.z + defZ * 3.5 + tanZ * trenchStream.range(-10, 10);
    if (!inSafeZone(nx, nz) && !geo.isWater(nx, nz)) {
      mgNests.push({ x: nx, z: nz, yaw: attYaw, sectorIdx: s, intact: sec.outcome === 'held' });
    }
  }

  // Wire belts in front of the line, parallel to it.
  const wireBelts = [];
  for (let s = 0; s < 3; s++) {
    const sec = sectors[s];
    const wOff = trenchStream.range(12, 18);
    const segHalf = halfLen * 0.3;
    const wax = sec.x + attX * wOff - tanX * segHalf;
    const waz = sec.z + attZ * wOff - tanZ * segHalf;
    const wbx = sec.x + attX * wOff + tanX * segHalf;
    const wbz = sec.z + attZ * wOff + tanZ * segHalf;
    wireBelts.push({
      ax: wax,
      az: waz,
      bx: wbx,
      bz: wbz,
      angle: lineAngle,
      intact: sec.outcome === 'held',
      sectorIdx: s,
    });
  }

  // Artillery batteries (2 batteries of 2-4 guns) behind the ridge on reverse slope.
  const artilleryBatteries = [];
  for (let b = 0; b < 2; b++) {
    const along = b === 0 ? -0.45 : 0.45;
    const back = trenchStream.range(58, 92);
    const bx = cx + tanX * (halfLen * along) + defX * back;
    const bz = cz + tanZ * (halfLen * along) + defZ * back;
    if (inSafeZone(bx, bz) || geo.isWater(bx, bz)) continue;
    const gunCount = trenchStream.int(2, 4);
    const guns = [];
    for (let g = 0; g < gunCount; g++) {
      const gOff = (g - (gunCount - 1) * 0.5) * 8.5;
      const gx = bx + tanX * gOff;
      const gz = bz + tanZ * gOff;
      if (!inSafeZone(gx, gz) && !geo.isWater(gx, gz)) {
        guns.push({ x: gx, z: gz, yaw: attYaw });
      }
    }
    if (guns.length > 0) {
      artilleryBatteries.push({ x: bx, z: bz, yaw: attYaw, gunCount: guns.length, guns });
    }
  }

  // Command post & dugouts behind support line.
  const commandPosts = [];
  {
    const back = trenchStream.range(44, 58);
    const px = cx + tanX * trenchStream.range(-25, 25) + defX * back;
    const pz = cz + tanZ * trenchStream.range(-25, 25) + defZ * back;
    if (!inSafeZone(px, pz) && !geo.isWater(px, pz)) {
      commandPosts.push({ x: px, z: pz, yaw: defYaw });
    }
  }

  // 3. Attack: jump-off trench on far side of No Man's Land + 2-3 attack axes.
  const nmlDepth = trenchStream.range(58, 82);
  for (let j = 0; j < 2; j++) {
    const along = j === 0 ? -0.35 : 0.35;
    const jx = cx + tanX * (halfLen * along) + attX * nmlDepth;
    const jz = cz + tanZ * (halfLen * along) + attZ * nmlDepth;
    const jHalf = 28;
    jumpOffTrenches.push({
      ax: jx - tanX * jHalf,
      az: jz - tanZ * jHalf,
      bx: jx + tanX * jHalf,
      bz: jz + tanZ * jHalf,
      angle: lineAngle,
      kind: 'jumpoff',
    });
  }

  const attackAxes = [];
  const axisCount = trenchStream.int(2, 3);
  for (let a = 0; a < axisCount; a++) {
    const sec = sectors[a % sectors.length];
    const startX = sec.x + attX * nmlDepth + tanX * trenchStream.range(-12, 12);
    const startZ = sec.z + attZ * nmlDepth + tanZ * trenchStream.range(-12, 12);
    const endOff = sec.outcome === 'broke' ? trenchStream.range(38, 65) : -trenchStream.range(16, 24);
    const endX = sec.x + defX * endOff;
    const endZ = sec.z + defZ * endOff;
    const midX = (startX + endX) * 0.5 + tanX * trenchStream.range(-8, 8);
    const midZ = (startZ + endZ) * 0.5 + tanZ * trenchStream.range(-8, 8);
    attackAxes.push({
      sectorIdx: sec.index,
      outcome: sec.outcome,
      dirAngle: approxAtan2(endZ - startZ, endX - startX),
      points: [
        { x: startX, z: startZ },
        { x: midX, z: midZ },
        { x: endX, z: endZ },
      ],
    });
  }

  // 4. Arc-tech engagement: crosses or reuses a broke sector (or center).
  const brokeSectors = sectors.filter((s) => s.outcome === 'broke');
  const arcTarget = brokeSectors.length > 0 ? brokeSectors[0] : sectors[1];
  const arcAng = wrapAngle(routeAngle + arcStream.range(-0.45, 0.45));
  const arcAxis = [
    { x: arcTarget.x - approxCos(arcAng) * 55, z: arcTarget.z - approxSin(arcAng) * 55 },
    { x: arcTarget.x, z: arcTarget.z },
    { x: arcTarget.x + approxCos(arcAng) * 55, z: arcTarget.z + approxSin(arcAng) * 55 },
  ];
  const deathSites = [];
  for (let d = 0; d < 3; d++) {
    const t = d === 0 ? 0.5 : arcStream.range(0.15, 0.85);
    const p0 = arcAxis[0];
    const p2 = arcAxis[2];
    const dx = p0.x + (p2.x - p0.x) * t + arcStream.range(-14, 14);
    const dz = p0.z + (p2.z - p0.z) * t + arcStream.range(-14, 14);
    if (!inSafeZone(dx, dz) && !geo.isWater(dx, dz)) {
      deathSites.push({ x: dx, z: dz, yaw: arcAng, sectorIdx: arcTarget.index });
    }
  }

  // 5. Carve trenches and craters into terrain (skipping safe zones).
  const res = geo.gridResolution;
  const worldSize = geo.worldSize;
  const half = worldSize * 0.5;
  const step = worldSize / res;
  const stride = res + 1;

  const isMire = geo.topology === 'flooded_arc_mire';
  const waterBudgetMax = readNum(
    config,
    `biomes.${geo.topology}.geology.waterBudgetMax`,
    isMire ? 0.38 : 0.08
  );
  const totalCells = stride * stride;
  let waterCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (geo.lakeMask[i] === 1 || geo.riverMask[i] === 1) waterCells++;
  }

  let sMinIx = res;
  let sMaxIx = 0;
  let sMinIz = res;
  let sMaxIz = 0;

  function stampCrater(x, z, radius, depth, inNoMansLand, kind) {
    if (inSafeZone(x, z)) return null;
    const minIx = Math.max(1, Math.floor((x - radius * 1.4 + half) / step));
    const maxIx = Math.min(res - 1, Math.ceil((x + radius * 1.4 + half) / step));
    const minIz = Math.max(1, Math.floor((z - radius * 1.4 + half) / step));
    const maxIz = Math.min(res - 1, Math.ceil((z + radius * 1.4 + half) / step));
    if (minIx < sMinIx) sMinIx = minIx;
    if (maxIx > sMaxIx) sMaxIx = maxIx;
    if (minIz < sMinIz) sMinIz = minIz;
    if (maxIz > sMaxIz) sMaxIz = maxIz;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = hypot2(gx - x, gz - z);
        if (d > radius * 1.4) continue;
        const idx = iz * stride + ix;
        const nd = d / radius;
        const bowl = nd < 1 ? -depth * (1 - nd * nd) : 0;
        const rimT = (nd - 1.05) / 0.25;
        const rim = approxExp(-(rimT * rimT)) * depth * 0.25;
        geo.heights[idx] += bowl + rim;

        if (nd < 0.62 && geo.flowAcc && geo.flowAcc[idx] > 28 && geo.lakeMask[idx] === 0 && geo.riverMask[idx] === 0) {
          if ((waterCells + 1) / totalCells <= waterBudgetMax) {
            geo.lakeMask[idx] = 1;
            waterCells++;
          }
        }
      }
    }
    return { x, z, radius, depth, inNoMansLand, kind };
  }

  const craters = [];
  // Preparatory barrage craters (front line + No Man's Land).
  for (let i = 0; i < craterBudget; i++) {
    const along = trenchStream.range(-0.92, 0.92);
    const spread = trenchStream.range(-4, nmlDepth * 0.88);
    const x = cx + tanX * (halfLen * along) + attX * spread;
    const z = cz + tanZ * (halfLen * along) + attZ * spread;
    const c = stampCrater(x, z, trenchStream.range(3.2, 8.2), trenchStream.range(1.0, 2.5), spread > 6, 'barrage');
    if (c) craters.push(c);
  }
  // Breach craters on broke sectors.
  for (const sec of brokeSectors) {
    const c = stampCrater(sec.x + attX * 14, sec.z + attZ * 14, trenchStream.range(6.0, 9.0), 2.4, true, 'breach');
    if (c) craters.push(c);
  }
  // Counter-battery craters around artillery positions.
  for (const bat of artilleryBatteries) {
    for (let k = 0; k < 3; k++) {
      const ang = trenchStream.range(0, PI * 2);
      const r = trenchStream.range(6, 18);
      const c = stampCrater(bat.x + approxCos(ang) * r, bat.z + approxSin(ang) * r, trenchStream.range(3.5, 6.5), 1.6, false, 'counter_battery');
      if (c) craters.push(c);
    }
  }

  // Carve trenches into heights.
  const allTrenches = [...frontTrenches, ...supportTrenches, ...commTrenches, ...jumpOffTrenches];
  const carvedTrenches = [];
  const depthScale = geo.topology === 'trench_badlands' ? trenchDepth * 1.15 : trenchDepth * 0.72;
  for (const tr of allTrenches) {
    if (
      distToSegment2D(spX, spZ, tr.ax, tr.az, tr.bx, tr.bz) < entrySafe + 6 ||
      distToSegment2D(exX, exZ, tr.ax, tr.az, tr.bx, tr.bz) < exitSafe + 6 ||
      distToSegment2D(obX, obZ, tr.ax, tr.az, tr.bx, tr.bz) < obSafe + 4
    ) {
      continue;
    }
    carvedTrenches.push(tr);
    const trenchRadius = tr.kind === 'comm' ? 2.6 : 3.4;
    const minIx = Math.max(1, Math.floor((Math.min(tr.ax, tr.bx) - trenchRadius * 2 + half) / step));
    const maxIx = Math.min(res - 1, Math.ceil((Math.max(tr.ax, tr.bx) + trenchRadius * 2 + half) / step));
    const minIz = Math.max(1, Math.floor((Math.min(tr.az, tr.bz) - trenchRadius * 2 + half) / step));
    const maxIz = Math.min(res - 1, Math.ceil((Math.max(tr.az, tr.bz) + trenchRadius * 2 + half) / step));
    if (minIx < sMinIx) sMinIx = minIx;
    if (maxIx > sMaxIx) sMaxIx = maxIx;
    if (minIz < sMinIz) sMinIz = minIz;
    if (maxIz > sMaxIz) sMaxIz = maxIz;

    for (let iz = minIz; iz <= maxIz; iz++) {
      const gz = -half + iz * step;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const gx = -half + ix * step;
        const d = distToSegment2D(gx, gz, tr.ax, tr.az, tr.bx, tr.bz);
        if (d > trenchRadius * 1.6) continue;
        const idx = iz * stride + ix;
        const nd = d / trenchRadius;
        if (nd < 1) {
          geo.heights[idx] -= depthScale * (1 - nd * nd);
        }
      }
    }
  }

  if (sMinIx <= sMaxIx && sMinIz <= sMaxIz) {
    recomputeLocalSlopes(geo, sMinIx - 2, sMaxIx + 2, sMinIz - 2, sMaxIz + 2);
  }

  // 6. Rerun required A* routes after scarring.
  let mainRoute = findAStarPath({
    geo,
    startX: spX,
    startZ: spZ,
    goalX: obX,
    goalZ: obZ,
    maxSlopeTan: maxRouteTan,
    moveSpeed,
    waterSpeedMultiplier: waterSpeedMult,
  });

  const exAng = approxAtan2(exZ - obZ, exX - obX);
  const holdR = site.gasBands.holdoutRingRadius;
  const edgeX = obX + approxCos(exAng) * holdR;
  const edgeZ = obZ + approxSin(exAng) * holdR;
  let exitRoute = findAStarPath({
    geo,
    startX: edgeX,
    startZ: edgeZ,
    goalX: exX,
    goalZ: exZ,
    maxSlopeTan: maxRouteTan,
    moveSpeed,
    waterSpeedMultiplier: waterSpeedMult,
    maxExpansions: 28000,
  });

  if (!mainRoute.reachable || !exitRoute.reachable) {
    const fallbackSlope = maxRouteTan * 1.4;
    if (!mainRoute.reachable) {
      mainRoute = findAStarPath({
        geo,
        startX: spX,
        startZ: spZ,
        goalX: obX,
        goalZ: obZ,
        maxSlopeTan: fallbackSlope,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
      });
    }
    if (!exitRoute.reachable) {
      exitRoute = findAStarPath({
        geo,
        startX: edgeX,
        startZ: edgeZ,
        goalX: exX,
        goalZ: exZ,
        maxSlopeTan: fallbackSlope,
        moveSpeed,
        waterSpeedMultiplier: waterSpeedMult,
        maxExpansions: 28000,
      });
    }
  }

  site.routes.spawnToObelisk = {
    reachable: mainRoute.reachable,
    points: mainRoute.points,
    length: mainRoute.length,
    travelTimeSec: mainRoute.travelTimeSec,
    chokepoints: detectChokepoints({ geo, points: mainRoute.points, maxSlopeTan: maxRouteTan }),
  };
  site.routes.obeliskToExit = {
    reachable: exitRoute.reachable,
    points: exitRoute.points,
    length: exitRoute.length,
    travelTimeSec: exitRoute.travelTimeSec,
    dashTimeSec: exitRoute.travelTimeSec,
  };
  site.portals.exit.dashTimeSec = exitRoute.travelTimeSec;
  site.portals.exit.routeLength = exitRoute.length;
  site.gasBands.spawnToObeliskTimeSec = mainRoute.travelTimeSec;
  site.gasBands.timingOk = mainRoute.travelTimeSec <= site.gasBands.firstWaveSeconds;

  site.obelisk.pos.y = geo.heightAt(obX, obZ);
  site.spawn.pos.y = geo.heightAt(spX, spZ);
  site.portals.entry.pos.y = site.spawn.pos.y;
  site.portals.exit.pos.y = geo.heightAt(exX, exZ);

  return {
    frontLine,
    crossesRoute,
    anchorType,
    center: { x: cx, z: cz },
    lineAngle,
    defendedDir: { x: defX, z: defZ },
    attackerDir: { x: attX, z: attZ },
    defYaw,
    attYaw,
    sectors,
    heldCount,
    brokeCount,
    frontTrenches: carvedTrenches.filter((t) => t.kind === 'front'),
    supportTrenches: carvedTrenches.filter((t) => t.kind === 'support'),
    commTrenches: carvedTrenches.filter((t) => t.kind === 'comm'),
    jumpOffTrenches: carvedTrenches.filter((t) => t.kind === 'jumpoff'),
    trenches: carvedTrenches,
    mgNests,
    wireBelts,
    artilleryBatteries,
    commandPosts,
    attackAxes,
    craters,
    arctech: {
      axis: arcAxis,
      deathSites,
      targetSector: arcTarget.name,
    },
    noMansLandCenter: { x: cx + attX * (nmlDepth * 0.45), z: cz + attZ * (nmlDepth * 0.45) },
    waterPctAfterScarring: waterCells / totalCells,
  };
}
