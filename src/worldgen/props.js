import { readNum } from './configUtil.js';
import { isOnTrail } from './battle.js';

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

function isExcluded(x, z, { terrain, pois, paths, trailWidth }) {
  if (Math.hypot(x, z) < terrain.portalFlattenRadius) return true;
  if (Math.hypot(x - terrain.obelisk.pos.x, z - terrain.obelisk.pos.z) < 9) return true;
  for (const poi of pois) {
    if (Math.hypot(x - poi.pos.x, z - poi.pos.z) < poi.clearingRadius) return true;
  }
  if (isOnTrail(x, z, paths, trailWidth)) return true;
  return false;
}

function makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, terrain) {
  const y = terrain.heightAt(x, z) - sink;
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

export function generatePropsAndVignettes({ config, rng, terrain, pois, paths, manifest }) {
  const propStream = rng.stream('worldgen.props');
  const vignetteStream = rng.stream('worldgen.vignettes');
  const firstViewStream = rng.stream('worldgen.firstview');

  const trailWidth = readNum(config, 'world.battle.trailWidth', 3.5);
  const scatterCount = Math.round(readNum(config, 'world.props.scatterCount', 220));
  const vignetteCount = Math.round(readNum(config, 'world.props.vignetteCount', 16));

  const exclusions = { terrain, pois, paths, trailWidth };
  const placements = [];
  const colliders = [];
  const emitters = [];

  const ancientPool = selectByTags(manifest, { era: 'ancient', type: 'ruin' });
  const ww1Pool = [
    ...selectByTags(manifest, { era: 'WW1', type: 'fortification' }),
    ...selectByTags(manifest, { era: 'WW1', type: 'cover' }),
    ...selectByTags(manifest, { era: 'WW1', type: 'obstacle' }),
    ...selectByTags(manifest, { era: 'WW1', type: 'foliage' }),
  ];
  const arcPool = selectByTags(manifest, { era: 'arc-tech', type: 'wreckage' });
  const debrisPool = selectByTags(manifest, { era: 'WW1', type: 'debris' });
  const cradleEntry = pickFrom(selectByTags(manifest, { type: 'cradle' }), propStream);
  const obeliskEntry = pickFrom(selectByTags(manifest, { type: 'landmark' }), propStream);

  function addPlacement(entry, x, z, stream, scaleOverride = null) {
    if (!entry) return;
    const [sMin, sMax] = entry.sizeRange ?? [1, 1];
    const scale = scaleOverride ?? stream.range(sMin, sMax);
    const yaw = stream.range(-Math.PI, Math.PI);
    const { sink, tiltX, tiltZ } = eraSinkAndTilt(entry.era, stream, config);
    const p = makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, terrain);
    placements.push(p);
    const col = buildCollider(entry, p);
    if (col) colliders.push(col);
    if (p.emitterType) {
      emitters.push({ type: p.emitterType, x: p.x, y: p.y, z: p.z });
    }
  }

  // Obelisk collider & emitter.
  if (obeliskEntry) {
    const col = buildCollider(obeliskEntry, {
      x: terrain.obelisk.pos.x,
      y: terrain.obelisk.pos.y,
      z: terrain.obelisk.pos.z,
      scale: 1,
      yaw: 0,
    });
    if (col) colliders.push(col);
    if (obeliskEntry.emitterType !== 'none') {
      emitters.push({ type: obeliskEntry.emitterType, ...terrain.obelisk.pos });
    }
  }

  // POI Armament Cradles (inside POI clearings — intentional centerpiece).
  for (const poi of pois) {
    if (cradleEntry) {
      const col = buildCollider(cradleEntry, {
        x: poi.pos.x,
        y: poi.pos.y,
        z: poi.pos.z,
        scale: 1,
        yaw: poi.yaw,
      });
      if (col) colliders.push(col);
      if (cradleEntry.emitterType !== 'none') {
        emitters.push({ type: cradleEntry.emitterType, ...poi.pos });
      }
    }
  }

  // 1. First-view composition: foreground (10-20u) and midground (45-85u) along spawn.yaw.
  const fwdX = -Math.sin(terrain.spawn.yaw);
  const fwdZ = -Math.cos(terrain.spawn.yaw);
  const rightX = Math.cos(terrain.spawn.yaw);
  const rightZ = -Math.sin(terrain.spawn.yaw);

  for (const [dMin, dMax, lateral, pool] of [
    [12, 18, 4.5, [...ww1Pool, ...arcPool]],
    [48, 75, 10, [...ancientPool, ...arcPool]],
  ]) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const dist = firstViewStream.range(dMin, dMax);
      const side = (attempt % 2 === 0 ? 1 : -1) * firstViewStream.range(lateral * 0.6, lateral);
      const x = fwdX * dist + rightX * side;
      const z = fwdZ * dist + rightZ * side;
      if (!terrain.isWater(x, z) && !isExcluded(x, z, exclusions)) {
        addPlacement(pickFrom(pool, firstViewStream), x, z, firstViewStream);
        break;
      }
    }
  }

  // 2. Story vignettes: small clusters found up close.
  const half = terrain.worldSize * 0.42;
  for (let v = 0; v < vignetteCount; v++) {
    let cx = 0;
    let cz = 0;
    let ok = false;
    for (let attempt = 0; attempt < 15; attempt++) {
      cx = vignetteStream.range(-half, half);
      cz = vignetteStream.range(-half, half);
      if (!terrain.isWater(cx, cz) && !isExcluded(cx, cz, exclusions)) {
        ok = true;
        break;
      }
    }
    if (!ok) continue;

    // Anchor + 2-3 small companion props.
    const anchorPool = v % 2 === 0 ? ww1Pool : [...ancientPool, ...arcPool];
    addPlacement(pickFrom(anchorPool, vignetteStream), cx, cz, vignetteStream);
    const companions = vignetteStream.int(2, 3);
    for (let c = 0; c < companions; c++) {
      const ang = vignetteStream.range(0, Math.PI * 2);
      const r = vignetteStream.range(1.5, 4.0);
      const px = cx + Math.cos(ang) * r;
      const pz = cz + Math.sin(ang) * r;
      if (!terrain.isWater(px, pz) && !isExcluded(px, pz, exclusions)) {
        const subPool = c === 0 ? debrisPool : ww1Pool;
        addPlacement(pickFrom(subPool.length ? subPool : ww1Pool, vignetteStream), px, pz, vignetteStream);
      }
    }
  }

  // 3. Era-layered scatter across the map (ancient -> WW1 -> arc-tech).
  for (let i = 0; i < scatterCount; i++) {
    const x = propStream.range(-half, half);
    const z = propStream.range(-half, half);
    if (terrain.isWater(x, z) || isExcluded(x, z, exclusions)) continue;

    const roll = propStream.next();
    let pool;
    if (roll < 0.28) pool = ancientPool;
    else if (roll < 0.78) pool = ww1Pool;
    else pool = arcPool;

    addPlacement(pickFrom(pool, propStream), x, z, propStream);
  }

  return { placements, colliders, emitters };
}
