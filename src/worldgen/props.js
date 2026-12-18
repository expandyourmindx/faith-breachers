import { readNum } from './configUtil.js';
import { isOnTrail } from './battle.js';
import { PI, TWO_PI, approxCos, approxSin, clamp01, hypot2 } from './math.js';

function selectByTags(manifest, { era, type, biome }) {
  return manifest.filter((p) => {
    if (era && p.era !== era) return false;
    if (type && p.type !== type) return false;
    if (biome && p.biome !== 'all' && p.biome !== biome) return false;
    return true;
  });
}

function pickFrom(list, stream) {
  if (!list.length) return null;
  return list[stream.int(0, list.length - 1)];
}

function sampleHardness(geo, x, z) {
  const { worldSize, gridResolution: res, hardness } = geo;
  if (!hardness) return 0.5;
  const half = worldSize * 0.5;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
  const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
  return hardness[iz * (res + 1) + ix];
}

function eraSinkAndTilt(era, stream, config) {
  if (era === 'ancient') {
    const maxTilt = readNum(config, 'world.props.ancientMaxTilt', 0.35);
    return {
      sink: stream.range(0.35, 0.75),
      tiltX: stream.range(-maxTilt, maxTilt),
      tiltZ: stream.range(-maxTilt, maxTilt),
    };
  }
  if (era === 'WW1') {
    const maxTilt = readNum(config, 'world.props.ww1MaxTilt', 0.18);
    return {
      sink: stream.range(0.1, 0.3),
      tiltX: stream.range(-maxTilt, maxTilt),
      tiltZ: stream.range(-maxTilt, maxTilt),
    };
  }
  const maxTilt = readNum(config, 'world.props.arcTechMaxTilt', 0.08);
  return {
    sink: stream.range(0.0, 0.1),
    tiltX: stream.range(-maxTilt, maxTilt),
    tiltZ: stream.range(-maxTilt, maxTilt),
  };
}

function isExcluded(x, z, { site, pois, paths, trailWidth }) {
  const sp = site.spawn.pos;
  const ep = site.portals.exit.pos;
  const ob = site.obelisk.pos;
  if (hypot2(x - sp.x, z - sp.z) < (site.portals.entry.flattenRadius ?? 7) + 1.5) return true;
  if (hypot2(x - ep.x, z - ep.z) < (site.portals.exit.flattenRadius ?? 6) + 1.5) return true;
  if (hypot2(x - ob.x, z - ob.z) < 9) return true;
  for (const poi of pois) {
    if (hypot2(x - poi.pos.x, z - poi.pos.z) < poi.clearingRadius) return true;
  }
  if (isOnTrail(x, z, paths, trailWidth)) return true;
  return false;
}

function makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, geo) {
  const y = geo.heightAt(x, z) - sink;
  return {
    propId: entry.id,
    era: entry.era,
    type: entry.type,
    x,
    y,
    z,
    scale,
    yaw,
    tiltX,
    tiltZ,
    emitterType: entry.emitterType !== 'none' ? entry.emitterType : null,
    collisionShape: entry.collisionShape,
  };
}

function buildCollider(entry, p) {
  const cs = entry.collisionShape;
  if (!cs || cs.kind === 'none') return null;
  if (cs.kind === 'cylinder') {
    return {
      kind: 'cylinder',
      x: p.x,
      y: p.y,
      z: p.z,
      radius: (cs.radius ?? 1) * p.scale,
      height: (cs.height ?? 2) * p.scale,
    };
  }
  return {
    kind: 'box',
    x: p.x,
    y: p.y,
    z: p.z,
    width: (cs.width ?? 1) * p.scale,
    height: (cs.height ?? 1) * p.scale,
    depth: (cs.depth ?? 1) * p.scale,
    yaw: p.yaw,
  };
}

export function generatePropsAndVignettes({ config, rng, geo, site, battle, pois, paths, manifest }) {
  if (!Array.isArray(manifest) || manifest.length === 0) {
    return { placements: [], colliders: [], emitters: [] };
  }

  const propStream = rng.stream('worldgen.props');
  const vignetteStream = rng.stream('worldgen.vignettes');
  const firstViewStream = rng.stream('worldgen.firstview');

  const trailWidth = readNum(config, 'world.battle.trailWidth', 3.5);
  const scatterBudget = Math.round(readNum(config, 'world.props.scatterCount', 200));
  const largeBudget = Math.round(readNum(config, 'world.props.largePropCount', 14));
  const vignetteCount = Math.round(readNum(config, 'world.props.vignetteCount', 16));

  const exclusions = { site, pois, paths, trailWidth };
  const placements = [];
  const colliders = [];
  const emitters = [];

  const ancientSmall = selectByTags(manifest, { era: 'ancient', type: 'ruin' });
  const ancientLarge = selectByTags(manifest, { era: 'ancient', type: 'large_ruin' });
  const trenchProps = [
    ...selectByTags(manifest, { era: 'WW1', type: 'fortification' }),
    ...selectByTags(manifest, { era: 'WW1', type: 'cover' }),
    ...selectByTags(manifest, { era: 'WW1', type: 'obstacle' }),
  ];
  const ww1Large = selectByTags(manifest, { era: 'WW1', type: 'large_fortification' });
  const treePool = selectByTags(manifest, { era: 'WW1', type: 'foliage' });
  const arcSmall = selectByTags(manifest, { era: 'arc-tech', type: 'wreckage' });
  const arcLarge = selectByTags(manifest, { era: 'arc-tech', type: 'large_wreck' });
  const largePool = [...ancientLarge, ...ww1Large, ...arcLarge];
  const debrisPool = selectByTags(manifest, { era: 'WW1', type: 'debris' });
  const cradleEntry = pickFrom(selectByTags(manifest, { type: 'cradle' }), propStream);
  const obeliskEntry = pickFrom(selectByTags(manifest, { type: 'landmark' }), propStream);

  function addPlacement(entry, x, z, stream, yawOverride = null) {
    if (!entry) return false;
    const [sMin, sMax] = entry.sizeRange ?? [1, 1];
    const scale = stream.range(sMin, sMax);
    const yaw = yawOverride ?? stream.range(-PI, PI);
    const { sink, tiltX, tiltZ } = eraSinkAndTilt(entry.era, stream, config);
    const p = makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, geo);
    placements.push(p);
    const col = buildCollider(entry, p);
    if (col) colliders.push(col);
    if (p.emitterType) emitters.push({ type: p.emitterType, x: p.x, y: p.y, z: p.z });
    return true;
  }

  if (obeliskEntry) {
    const col = buildCollider(obeliskEntry, { ...site.obelisk.pos, scale: 1, yaw: 0 });
    if (col) colliders.push(col);
    if (obeliskEntry.emitterType !== 'none') {
      emitters.push({ type: obeliskEntry.emitterType, ...site.obelisk.pos });
    }
  }

  for (const poi of pois) {
    if (!cradleEntry) continue;
    const col = buildCollider(cradleEntry, { ...poi.pos, scale: 1, yaw: poi.yaw });
    if (col) colliders.push(col);
    if (cradleEntry.emitterType !== 'none') {
      emitters.push({ type: cradleEntry.emitterType, ...poi.pos });
    }
  }

  // 1. First view: one LARGE framing prop at 12-19u inside the starting view cone,
  //    plus a large midground silhouette at 48-78u.
  const sp = site.spawn.pos;
  const fwdX = -approxSin(site.spawn.yaw);
  const fwdZ = -approxCos(site.spawn.yaw);
  const rightX = approxCos(site.spawn.yaw);
  const rightZ = -approxSin(site.spawn.yaw);

  for (const [dMin, dMax, latMin, latMax, pool] of [
    [13, 19, 4.5, 8.0, largePool.length ? largePool : trenchProps],
    [48, 76, 8, 16, largePool.length ? largePool : ancientSmall],
  ]) {
    for (let attempt = 0; attempt < 14; attempt++) {
      const dist = firstViewStream.range(dMin, dMax);
      const side = (attempt % 2 === 0 ? 1 : -1) * firstViewStream.range(latMin, latMax);
      const x = sp.x + fwdX * dist + rightX * side;
      const z = sp.z + fwdZ * dist + rightZ * side;
      if (!geo.isWater(x, z) && !isExcluded(x, z, exclusions)) {
        addPlacement(pickFrom(pool, firstViewStream), x, z, firstViewStream, site.spawn.yaw + 0.45);
        break;
      }
    }
  }

  const ringCx = site.playableCenter.x;
  const ringCz = site.playableCenter.z;
  const ringR = site.playableRadius * 0.92;

  // 2. Story vignettes inside the playable ring.
  for (let v = 0; v < vignetteCount; v++) {
    let cx = 0;
    let cz = 0;
    let ok = false;
    for (let attempt = 0; attempt < 15; attempt++) {
      const ang = vignetteStream.range(0, TWO_PI);
      const r = Math.sqrt(vignetteStream.next()) * ringR;
      cx = ringCx + approxCos(ang) * r;
      cz = ringCz + approxSin(ang) * r;
      if (!geo.isWater(cx, cz) && !isExcluded(cx, cz, exclusions)) {
        ok = true;
        break;
      }
    }
    if (!ok) continue;
    const anchorPool = v % 2 === 0 ? trenchProps : [...ancientSmall, ...arcSmall];
    addPlacement(pickFrom(anchorPool, vignetteStream), cx, cz, vignetteStream);
    const companions = vignetteStream.int(2, 3);
    for (let c = 0; c < companions; c++) {
      const ang = vignetteStream.range(0, TWO_PI);
      const r = vignetteStream.range(1.6, 4.2);
      const px = cx + approxCos(ang) * r;
      const pz = cz + approxSin(ang) * r;
      if (!geo.isWater(px, pz) && !isExcluded(px, pz, exclusions)) {
        const subPool = c === 0 ? debrisPool : trenchProps;
        addPlacement(pickFrom(subPool.length ? subPool : trenchProps, vignetteStream), px, pz, vignetteStream);
      }
    }
  }

  let placed = 0;
  let largePlaced = 0;

  // 3a. Trench lines: sandbags, trench walls, barbed wire flanking trenches.
  for (const tr of battle?.trenches ?? []) {
    if (placed >= scatterBudget) break;
    const steps = 6;
    for (let s = 0; s < steps && placed < scatterBudget; s++) {
      const t = s / (steps - 1);
      const bx = tr.ax + (tr.bx - tr.ax) * t;
      const bz = tr.az + (tr.bz - tr.az) * t;
      const side = propStream.next() < 0.5 ? 1 : -1;
      const px = bx - approxSin(tr.angle ?? 0) * side * propStream.range(3.8, 5.5);
      const pz = bz + approxCos(tr.angle ?? 0) * side * propStream.range(3.8, 5.5);
      if (geo.isWater(px, pz) || isExcluded(px, pz, exclusions)) continue;
      if (addPlacement(pickFrom(trenchProps, propStream), px, pz, propStream, tr.angle ?? 0)) placed++;
    }
  }

  // 3b. No Man's Land & crater wreckage: shell casings, arc-tech coils/tubes, large hulks.
  for (const cr of battle?.craters ?? []) {
    if (placed >= scatterBudget) break;
    if (propStream.next() > 0.48) continue;
    const count = propStream.int(2, 4);
    for (let k = 0; k < count && placed < scatterBudget; k++) {
      const ang = propStream.range(0, TWO_PI);
      const r = cr.radius * propStream.range(0.85, 1.45);
      const px = cr.x + approxCos(ang) * r;
      const pz = cr.z + approxSin(ang) * r;
      if (geo.isWater(px, pz) || isExcluded(px, pz, exclusions)) continue;
      const useLarge = k === 0 && largePlaced < largeBudget && propStream.next() < 0.25 && arcLarge.length;
      const smallChoice = cr.inNoMansLand && k % 2 === 1 && debrisPool.length ? debrisPool : arcSmall;
      const entry = useLarge ? pickFrom(arcLarge, propStream) : pickFrom(smallChoice, propStream);
      if (addPlacement(entry, px, pz, propStream)) {
        placed++;
        if (useLarge) largePlaced++;
      }
    }
  }

  // 3c. Geology-driven clusters: hard-rock outcrops get ancient ruins; lowland/soil gets burned trees.
  const clusterCount = 16;
  for (let c = 0; c < clusterCount && placed < scatterBudget; c++) {
    const angC = propStream.range(0, TWO_PI);
    const rC = Math.sqrt(propStream.next()) * ringR;
    const cx = ringCx + approxCos(angC) * rC;
    const cz = ringCz + approxSin(angC) * rC;
    if (geo.isWater(cx, cz) || isExcluded(cx, cz, exclusions)) continue;

    const hard = sampleHardness(geo, cx, cz);
    const mat = geo.materialAt(cx, cz)?.dominant ?? 'soil';
    const isHardOutcrop = hard >= 0.58 || mat === 'bedrock' || mat === 'scree';

    if (largePlaced < largeBudget && largePool.length) {
      const lPool = isHardOutcrop ? ancientLarge : ww1Large;
      if (addPlacement(pickFrom(lPool.length ? lPool : largePool, propStream), cx, cz, propStream)) {
        placed++;
        largePlaced++;
      }
    }

    const members = propStream.int(5, 9);
    for (let m = 0; m < members && placed < scatterBudget; m++) {
      const ang = propStream.range(0, TWO_PI);
      const dist = propStream.range(3.0, 14.0);
      const px = cx + approxCos(ang) * dist;
      const pz = cz + approxSin(ang) * dist;
      if (geo.isWater(px, pz) || isExcluded(px, pz, exclusions)) continue;
      const pool = isHardOutcrop ? ancientSmall : [...treePool, ...trenchProps];
      if (addPlacement(pickFrom(pool, propStream), px, pz, propStream)) placed++;
    }
  }

  return { placements, colliders, emitters };
}
