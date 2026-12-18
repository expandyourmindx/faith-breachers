import { readNum } from './configUtil.js';
import { isOnTrail } from './battle.js';
import { TWO_PI, approxCos, approxSin, clamp01, hypot2 } from './math.js';

function sampleGrid(arr, geo, x, z, fallback = 0) {
  if (!arr) return fallback;
  const { worldSize, gridResolution: res } = geo;
  const half = worldSize * 0.5;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
  const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
  return arr[iz * (res + 1) + ix];
}

function isProtected(x, z, radius, site, pois, paths, trailWidth) {
  const sp = site.spawn.pos;
  const ep = site.portals.exit.pos;
  const ob = site.obelisk.pos;
  if (hypot2(x - sp.x, z - sp.z) < (site.portals.entry.flattenRadius ?? 7) + radius + 5) return true;
  if (hypot2(x - ep.x, z - ep.z) < (site.portals.exit.flattenRadius ?? 6) + radius + 5) return true;
  if (hypot2(x - ob.x, z - ob.z) < 16 + radius) return true;
  for (const poi of pois) {
    if (hypot2(x - poi.pos.x, z - poi.pos.z) < poi.clearingRadius + radius + 3) return true;
  }
  if (isOnTrail(x, z, paths, trailWidth + radius + 1.5)) return true;
  return false;
}

export function generateHeroLandforms({ config, rng, geo, site, pois, paths }) {
  const prefix = `biomes.${geo.topology}.heroLandforms`;
  const enabled = Boolean(config.get(`${prefix}.enabled`));
  if (!enabled) {
    return {
      enabled: false,
      columns: [],
      spires: [],
      humanDetails: [],
      skyline: [],
      walkableSurfaces: [],
      colliders: [],
      sizeCounts: { human: 0, building: 0, monumental: 0, colossal: 0 },
    };
  }

  const stream = rng.stream('worldgen.heroLandforms');
  const spireHeightScale = readNum(config, `${prefix}.spireHeightScale`, 1.25);
  const spireSharpness = readNum(config, `${prefix}.spireSharpness`, 1.2);
  const spireLean = readNum(config, `${prefix}.spireLean`, 1.15);
  const maxStepHeight = readNum(config, `${prefix}.maxStepHeight`, 0.75);
  const baseColR = readNum(config, `${prefix}.columnRadius`, 3.8);
  const colossalCount = Math.round(readNum(config, `${prefix}.colossalTowerCount`, 1));
  const monumentalCount = Math.round(readNum(config, `${prefix}.monumentalPlateauCount`, 4));
  const terraceCount = Math.round(readNum(config, `${prefix}.terraceClusterCount`, 6));
  const shardClusterCount = Math.round(readNum(config, `${prefix}.shardClusterCount`, 14));
  const rubbleCount = Math.round(readNum(config, `${prefix}.rubbleCount`, 45));
  const skylineLayers = Math.round(readNum(config, `${prefix}.skylineLayers`, 3));
  const trailWidth = readNum(config, 'world.battle.trailWidth', 3.5);

  const cx0 = site.playableCenter.x;
  const cz0 = site.playableCenter.z;
  const ringR = site.playableRadius;

  const columns = [];
  const spires = [];
  const humanDetails = [];
  const skyline = [];
  const walkableSurfaces = [];
  const colliders = [];
  const sizeCounts = { human: 0, building: 0, monumental: 0, colossal: 0 };

  function addColumn(col) {
    columns.push(col);
    if (col.walkableTop) {
      walkableSurfaces.push({
        x: col.x,
        z: col.z,
        radius: col.radius * 0.92,
        topY: col.y + col.height,
      });
    } else if (col.height >= 3.5 && hypot2(col.x - cx0, col.z - cz0) < ringR + 45) {
      colliders.push({
        kind: 'cylinder',
        x: col.x,
        y: col.y,
        z: col.z,
        radius: col.radius * 0.95,
        height: col.height,
      });
    }
  }

  function addHumanDetailsAtBase(x, z, radius, baseYaw) {
    // Stairs + doorway + carved monolith figures so colossal/monumental scale reads instantly.
    const dx = approxCos(baseYaw);
    const dz = approxSin(baseYaw);
    const sx = x + dx * (radius + 1.4);
    const sz = z + dz * (radius + 1.4);
    const sy = geo.heightAt(sx, sz);
    humanDetails.push({ kind: 'stairs', x: sx, y: sy, z: sz, yaw: baseYaw, scale: 1.0 });
    humanDetails.push({ kind: 'doorway', x: x + dx * (radius + 0.3), y: sy, z: z + dz * (radius + 0.3), yaw: baseYaw, scale: 1.0 });
    const sideX = -dz;
    const sideZ = dx;
    humanDetails.push({ kind: 'statue', x: sx + sideX * 2.4, y: sy, z: sz + sideZ * 2.4, yaw: baseYaw, scale: 1.0 });
  }

  // 1. COLOSSAL (150m+): 1 lone colossal column tower at ring edge + 2 organ-pipe cliff clusters.
  for (let i = 0; i < colossalCount; i++) {
    let best = null;
    for (let a = 0; a < 18; a++) {
      const ang = stream.range(0, TWO_PI);
      const d = stream.range(ringR * 0.86, ringR * 1.04);
      const x = cx0 + approxCos(ang) * d;
      const z = cz0 + approxSin(ang) * d;
      if (geo.isWater(x, z) || isProtected(x, z, 14, site, pois, paths, trailWidth)) continue;
      const hard = sampleGrid(geo.hardness, geo, x, z, 0.5);
      if (!best || hard > best.hard) best = { x, z, hard, ang };
    }
    if (best) {
      const y = geo.heightAt(best.x, best.z) - 4;
      const mainH = stream.range(155, 188);
      const mainR = stream.range(11, 15);
      addColumn({
        x: best.x,
        y,
        z: best.z,
        radius: mainR,
        height: mainH,
        yaw: stream.range(0, TWO_PI),
        tiltX: stream.range(-0.04, 0.04),
        tiltZ: stream.range(-0.04, 0.04),
        colorIdx: 0,
        tier: 'colossal',
        walkableTop: false,
      });
      // Organ-pipe flanking columns around the colossal tower.
      for (let k = 0; k < 6; k++) {
        const ka = (k * TWO_PI) / 6 + stream.range(-0.2, 0.2);
        const kr = mainR * 0.95;
        const kx = best.x + approxCos(ka) * kr;
        const kz = best.z + approxSin(ka) * kr;
        addColumn({
          x: kx,
          y: geo.heightAt(kx, kz) - 4,
          z: kz,
          radius: mainR * stream.range(0.45, 0.65),
          height: mainH * stream.range(0.55, 0.92),
          yaw: ka,
          tiltX: stream.range(-0.05, 0.05),
          tiltZ: stream.range(-0.05, 0.05),
          colorIdx: k % 4,
          tier: 'colossal',
          walkableTop: false,
        });
      }
      addHumanDetailsAtBase(best.x, best.z, mainR, best.ang + 3.14159);
      sizeCounts.colossal++;
    }
  }

  // Organ-pipe column cliffs at escarpment edges around ring boundary.
  for (let c = 0; c < 2; c++) {
    const ang = stream.range(0, TWO_PI);
    const d = stream.range(ringR * 0.96, ringR * 1.15);
    const bx = cx0 + approxCos(ang) * d;
    const bz = cz0 + approxSin(ang) * d;
    if (geo.isWater(bx, bz) || isProtected(bx, bz, 12, site, pois, paths, trailWidth)) continue;
    const baseH = stream.range(150, 170);
    for (let k = 0; k < 5; k++) {
      const ox = bx + approxCos(ang + 1.57) * (k - 2) * 8.5;
      const oz = bz + approxSin(ang + 1.57) * (k - 2) * 8.5;
      addColumn({
        x: ox,
        y: geo.heightAt(ox, oz) - 4,
        z: oz,
        radius: stream.range(5.0, 7.2),
        height: baseH * stream.range(0.75, 1.02),
        yaw: ang,
        tiltX: stream.range(-0.04, 0.04),
        tiltZ: stream.range(-0.04, 0.04),
        colorIdx: k % 4,
        tier: 'colossal',
        walkableTop: false,
      });
    }
    addHumanDetailsAtBase(bx, bz, 7.5, ang + 3.14159);
    sizeCounts.colossal++;
  }

  // 2. MONUMENTAL (30..80m): Stepped hex column plateaus/mesas on hard caprock (vista points).
  for (let m = 0; m < monumentalCount; m++) {
    let best = null;
    for (let a = 0; a < 20; a++) {
      const ang = stream.range(0, TWO_PI);
      const d = stream.range(ringR * 0.28, ringR * 0.82);
      const x = cx0 + approxCos(ang) * d;
      const z = cz0 + approxSin(ang) * d;
      if (geo.isWater(x, z) || isProtected(x, z, 11, site, pois, paths, trailWidth)) continue;
      const hard = sampleGrid(geo.hardness, geo, x, z, 0.5);
      const h = geo.heightAt(x, z);
      const score = hard * 0.6 + clamp01((h - geo.metrics.minHeight) / Math.max(8, geo.metrics.relief)) * 0.4;
      if (!best || score > best.score) best = { x, z, score, ang };
    }
    if (!best) continue;
    const gY = geo.heightAt(best.x, best.z);
    const platH = stream.range(32, 54);
    const platR = stream.range(7.5, 10.5);
    addColumn({
      x: best.x,
      y: gY - 2,
      z: best.z,
      radius: platR,
      height: platH,
      yaw: stream.range(0, TWO_PI),
      tiltX: 0,
      tiltZ: 0,
      colorIdx: m % 4,
      tier: 'monumental',
      walkableTop: true,
    });
    // Stepped perimeter columns around the plateau.
    for (let k = 0; k < 5; k++) {
      const ka = (k * TWO_PI) / 5 + stream.range(-0.15, 0.15);
      const kx = best.x + approxCos(ka) * (platR * 0.92);
      const kz = best.z + approxSin(ka) * (platR * 0.92);
      const stepH = platH * stream.range(0.45, 0.85);
      addColumn({
        x: kx,
        y: geo.heightAt(kx, kz) - 2,
        z: kz,
        radius: platR * 0.48,
        height: stepH,
        yaw: ka,
        tiltX: 0,
        tiltZ: 0,
        colorIdx: (m + k) % 4,
        tier: 'building',
        walkableTop: true,
      });
    }
    addHumanDetailsAtBase(best.x, best.z, platR, best.ang + 3.14159);
    sizeCounts.monumental++;
  }

  // 3. WALKABLE COLUMN TERRACES (Mid-scale, climbable steps <= maxStepHeight).
  for (let t = 0; t < terraceCount; t++) {
    const ang = stream.range(0, TWO_PI);
    const d = stream.range(ringR * 0.18, ringR * 0.78);
    const bx = cx0 + approxCos(ang) * d;
    const bz = cz0 + approxSin(ang) * d;
    if (geo.isWater(bx, bz) || isProtected(bx, bz, baseColR * 2, site, pois, paths, trailWidth)) continue;

    const dirAng = stream.range(0, TWO_PI);
    const dx = approxCos(dirAng);
    const dz = approxSin(dirAng);
    const steps = stream.int(4, 7);
    const baseG = geo.heightAt(bx, bz);
    let curTop = baseG + maxStepHeight;

    for (let s = 0; s < steps; s++) {
      const sx = bx + dx * (s * baseColR * 1.45);
      const sz = bz + dz * (s * baseColR * 1.45);
      if (geo.isWater(sx, sz) || isProtected(sx, sz, baseColR, site, pois, paths, trailWidth)) break;
      const gY = geo.heightAt(sx, sz);
      const colBottom = gY - 2.0;
      const colH = Math.max(1.2, curTop - colBottom);
      addColumn({
        x: sx,
        y: colBottom,
        z: sz,
        radius: baseColR,
        height: colH,
        yaw: dirAng,
        tiltX: 0,
        tiltZ: 0,
        colorIdx: s % 4,
        tier: 'building',
        walkableTop: true,
      });
      curTop += maxStepHeight * stream.range(0.75, 1.0);
    }
    sizeCounts.building++;
  }

  // 4. SHARD SPIRES & SPIKED RIDGES (leaning jagged shards forming compressed canyons).
  for (let c = 0; c < shardClusterCount; c++) {
    let best = null;
    for (let a = 0; a < 18; a++) {
      const ang = stream.range(0, TWO_PI);
      const d = stream.range(32, ringR * 0.96);
      const x = cx0 + approxCos(ang) * d;
      const z = cz0 + approxSin(ang) * d;
      if (geo.isWater(x, z) || isProtected(x, z, 6.5, site, pois, paths, trailWidth)) continue;
      const slope = sampleGrid(geo.slopes, geo, x, z, 0.1);
      const hard = sampleGrid(geo.hardness, geo, x, z, 0.5);
      const score = slope * 0.55 + hard * 0.45 + stream.range(0, 0.25);
      if (!best || score > best.score) best = { x, z, score };
    }
    if (!best) continue;

    const count = stream.int(3, 5);
    const clusterLeanYaw = stream.range(0, TWO_PI);
    for (let k = 0; k < count; k++) {
      const ka = stream.range(0, TWO_PI);
      const kd = k === 0 ? 0 : stream.range(5.0, 15.0);
      const sx = best.x + approxCos(ka) * kd;
      const sz = best.z + approxSin(ka) * kd;
      if (geo.isWater(sx, sz) || isProtected(sx, sz, 4.5, site, pois, paths, trailWidth)) continue;

      const isMon = k === 0 && c % 2 === 0;
      const rawH = isMon ? stream.range(34, 62) : stream.range(16, 30);
      const height = rawH * spireHeightScale;
      const radius = (isMon ? stream.range(4.2, 6.8) : stream.range(2.4, 4.4)) / Math.max(0.5, spireSharpness);
      const leanMag = stream.range(0.18, 0.46) * spireLean;
      const leanYaw = clusterLeanYaw + stream.range(-0.4, 0.4);
      const tiltX = approxCos(leanYaw) * leanMag;
      const tiltZ = approxSin(leanYaw) * leanMag;
      const sy = geo.heightAt(sx, sz) - 2.5;

      spires.push({
        x: sx,
        y: sy,
        z: sz,
        radius,
        height,
        yaw: stream.range(0, TWO_PI),
        tiltX,
        tiltZ,
        colorIdx: (c + k) % 4,
        tier: height >= 30 ? 'monumental' : 'building',
      });
      colliders.push({
        kind: 'cylinder',
        x: sx,
        y: sy,
        z: sz,
        radius: radius * 0.85,
        height,
      });
      if (height >= 30) sizeCounts.monumental++;
      else sizeCounts.building++;
    }
  }

  // 5. SMALL TOPPLED HEX RUBBLE ON TALUS SLOPES.
  for (let r = 0; r < rubbleCount; r++) {
    for (let a = 0; a < 8; a++) {
      const ang = stream.range(0, TWO_PI);
      const d = stream.range(18, ringR * 0.94);
      const rx = cx0 + approxCos(ang) * d;
      const rz = cz0 + approxSin(ang) * d;
      if (geo.isWater(rx, rz) || isProtected(rx, rz, 2.0, site, pois, paths, trailWidth)) continue;
      const tal = sampleGrid(geo.talus, geo, rx, rz, 0);
      const slp = sampleGrid(geo.slopes, geo, rx, rz, 0);
      if (tal < 0.02 && slp < 0.14 && a < 6) continue;
      addColumn({
        x: rx,
        y: geo.heightAt(rx, rz) - 0.35,
        z: rz,
        radius: stream.range(0.65, 1.3),
        height: stream.range(2.2, 4.6),
        yaw: stream.range(0, TWO_PI),
        tiltX: stream.range(1.05, 1.48),
        tiltZ: stream.range(-0.35, 0.35),
        colorIdx: r % 4,
        tier: 'human',
        walkableTop: false,
      });
      sizeCounts.human++;
      break;
    }
  }

  // 6. SKYLINE SILHOUETTES (3-4 concentric layers of jagged spire crowns & column cliffs).
  for (let layer = 0; layer < skylineLayers; layer++) {
    const layerR = 490 + layer * 185;
    const count = 28 + layer * 8;
    for (let i = 0; i < count; i++) {
      const ang = (i * TWO_PI) / count + stream.range(-0.08, 0.08);
      const d = layerR + stream.range(-45, 45);
      const sx = cx0 + approxCos(ang) * d;
      const sz = cz0 + approxSin(ang) * d;
      const sy = -45;
      const isCliff = i % 4 === 0;
      const h = (isCliff ? stream.range(165, 245) : stream.range(150, 275)) * (1 + layer * 0.22) * spireHeightScale;
      const r = isCliff ? stream.range(18, 32) : stream.range(14, 28) / Math.max(0.6, spireSharpness);
      skyline.push({
        x: sx,
        y: sy,
        z: sz,
        radius: r,
        height: h,
        yaw: stream.range(0, TWO_PI),
        tiltX: isCliff ? 0 : stream.range(-0.28, 0.28) * spireLean,
        tiltZ: isCliff ? 0 : stream.range(-0.28, 0.28) * spireLean,
        layer,
        kind: isCliff ? 'cliff' : 'spire',
      });
    }
  }

  return {
    enabled: true,
    columns,
    spires,
    humanDetails,
    skyline,
    walkableSurfaces,
    colliders,
    sizeCounts,
  };
}
