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

function makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, geo, eventTag) {
  const y = geo.heightAt(x, z) - sink;
  return {
    propId: entry.id,
    era: entry.era,
    type: entry.type,
    tier: entry.tier ?? (entry.type?.startsWith('large_') ? 'building' : 'human'),
    event: eventTag,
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

export function generatePropsAndVignettes({
  config,
  rng,
  geo,
  site,
  battle,
  pois,
  paths,
  manifest,
  vignettesManifest = [],
  debugForceVignette = null,
}) {
  if (!Array.isArray(manifest) || manifest.length === 0) {
    return { placements: [], colliders: [], emitters: [], vignettes: [], ancientCount: 0 };
  }

  const ancientStream = rng.stream('worldgen.era.ancient');
  const trenchPropStream = rng.stream('worldgen.era.trench.props');
  const arcPropStream = rng.stream('worldgen.era.arctech.props');
  const vignetteStream = rng.stream('worldgen.vignettes');
  const firstViewStream = rng.stream('worldgen.firstview');

  const includeAncient = config.get(`biomes.${geo.topology}.propKit.includeAncient`) !== false;
  const includeWW1 = config.get(`biomes.${geo.topology}.propKit.includeWW1`) !== false;
  const includeArcTech = config.get(`biomes.${geo.topology}.propKit.includeArcTech`) !== false;
  const vignettesEnabled = config.get(`biomes.${geo.topology}.vignettes.enabled`) !== false;

  const trailWidth = readNum(config, 'world.battle.trailWidth', 3.5);
  const largeBudget = Math.round(readNum(config, 'world.props.largePropCount', 14));
  const exclusions = { site, pois, paths, trailWidth };

  const allowedStr = config.get(`biomes.${geo.topology}.propKit.allowedPropIds`);
  const allowedSet =
    typeof allowedStr === 'string' && allowedStr.trim().length > 0
      ? new Set(allowedStr.split(',').map((s) => s.trim()).filter(Boolean))
      : null;
  const kitManifest = allowedSet ? manifest.filter((p) => allowedSet.has(p.id)) : manifest;

  const byId = new Map(kitManifest.map((p) => [p.id, p]));
  const allById = new Map(manifest.map((p) => [p.id, p]));
  const placements = [];
  const colliders = [];
  const emitters = [];
  const placedVignettes = [];
  let largePlaced = 0;

  function addPlacement(entry, x, z, stream, yawOverride = null, scaleOverride = null, eventTag = 'battle', ignoreExclusions = false) {
    if (!entry) return false;
    if (geo.isWater(x, z) || (!ignoreExclusions && isExcluded(x, z, exclusions))) return false;
    const [sMin, sMax] = entry.sizeRange ?? [1, 1];
    const scale = scaleOverride ?? stream.range(sMin, sMax);
    const yaw = yawOverride ?? stream.range(-PI, PI);
    const { sink, tiltX, tiltZ } = eventTag.startsWith('vignette:')
      ? { sink: 0, tiltX: 0, tiltZ: 0 }
      : eraSinkAndTilt(entry.era, stream, config);
    const p = makePlacement(entry, x, z, scale, yaw, sink, tiltX, tiltZ, geo, eventTag);
    placements.push(p);
    const col = buildCollider(entry, p);
    if (col) colliders.push(col);
    if (p.emitterType) emitters.push({ type: p.emitterType, x: p.x, y: p.y, z: p.z });
    return true;
  }

  const cradleEntry = pickFrom(selectByTags(kitManifest, { type: 'cradle' }), trenchPropStream);
  const obeliskEntry = pickFrom(selectByTags(kitManifest, { type: 'landmark' }), ancientStream);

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

  const ancientSmall = selectByTags(kitManifest, { era: 'ancient', type: 'ruin' });
  const ancientLarge = selectByTags(kitManifest, { era: 'ancient', type: 'large_ruin' });
  const ancientMonumental = selectByTags(kitManifest, { era: 'ancient', type: 'monumental_ruin' });
  const sandbags = byId.get('sandbags');
  const trenchWall = byId.get('trench_wall');
  const barbedWire = byId.get('barbed_wire');
  const casings = byId.get('shell_casings');
  const bastionWall = byId.get('broken_bastion_wall');
  const burnedTree = byId.get('burned_tree');
  const arcCoil = byId.get('arc_coil');
  const arcTube = byId.get('arc_tube');
  const wreckedHulk = byId.get('wrecked_hulk');

  // --- First View framing (reacting to geology + battle) ---
  const sp = site.spawn.pos;
  const fwdX = -approxSin(site.spawn.yaw);
  const fwdZ = -approxCos(site.spawn.yaw);
  const rightX = approxCos(site.spawn.yaw);
  const rightZ = -approxSin(site.spawn.yaw);
  const fgPool = [bastionWall, wreckedHulk, ...ancientLarge].filter(Boolean);
  for (const [dMin, dMax, latMin, latMax] of [
    [13, 19, 4.5, 8.0],
    [48, 76, 8, 16],
  ]) {
    for (let attempt = 0; attempt < 14; attempt++) {
      const dist = firstViewStream.range(dMin, dMax);
      const side = (attempt % 2 === 0 ? 1 : -1) * firstViewStream.range(latMin, latMax);
      const x = sp.x + fwdX * dist + rightX * side;
      const z = sp.z + fwdZ * dist + rightZ * side;
      if (addPlacement(pickFrom(fgPool, firstViewStream), x, z, firstViewStream, site.spawn.yaw + 0.45, null, 'first_view')) {
        break;
      }
    }
  }

  // --- ERA 1: ANCIENT RUINS (hard-rock outcrops & high ground, ignoring battle lines) ---
  const ringCx = site.playableCenter.x;
  const ringCz = site.playableCenter.z;
  const ringR = site.playableRadius * 0.9;
  let ancientCount = 0;
  if (includeAncient) {
    // Place 2 monumental ancient ruins on hard-rock / high ground for true scale contrast.
    let monPlaced = 0;
    for (let m = 0; m < 18 && monPlaced < 2 && ancientMonumental.length; m++) {
      const ang = ancientStream.range(0, TWO_PI);
      const r = ancientStream.range(ringR * 0.25, ringR * 0.85);
      const mx = ringCx + approxCos(ang) * r;
      const mz = ringCz + approxSin(ang) * r;
      const hard = sampleHardness(geo, mx, mz);
      if (hard < 0.45 && m < 10) continue;
      if (addPlacement(pickFrom(ancientMonumental, ancientStream), mx, mz, ancientStream, null, null, 'ancient_monumental')) {
        monPlaced++;
        ancientCount++;
      }
    }

    for (let c = 0; c < 14; c++) {
      let cx = 0;
      let cz = 0;
      let found = false;
      for (let a = 0; a < 10; a++) {
        const ang = ancientStream.range(0, TWO_PI);
        const r = Math.sqrt(ancientStream.next()) * ringR;
        cx = ringCx + approxCos(ang) * r;
        cz = ringCz + approxSin(ang) * r;
        const hard = sampleHardness(geo, cx, cz);
        const mat = geo.materialAt(cx, cz)?.dominant ?? 'soil';
        if ((hard >= 0.56 || mat === 'bedrock' || mat === 'scree') && !geo.isWater(cx, cz) && !isExcluded(cx, cz, exclusions)) {
          found = true;
          break;
        }
      }
      if (!found) continue;
      if (largePlaced < largeBudget && ancientLarge.length) {
        if (addPlacement(pickFrom(ancientLarge, ancientStream), cx, cz, ancientStream, null, null, 'ancient_outcrop')) {
          largePlaced++;
          ancientCount++;
        }
      }
      const members = ancientStream.int(2, 4);
      for (let m = 0; m < members; m++) {
        const ang = ancientStream.range(0, TWO_PI);
        const d = ancientStream.range(3.0, 11.0);
        if (addPlacement(pickFrom(ancientSmall, ancientStream), cx + approxCos(ang) * d, cz + approxSin(ang) * d, ancientStream, null, null, 'ancient_outcrop')) {
          ancientCount++;
        }
      }
    }
  }

  // --- ERA 2: TRENCH WAR AS EVIDENCE ---
  if (includeWW1) {
    for (const tr of [...(battle.frontTrenches ?? []), ...(battle.supportTrenches ?? [])]) {
    const len = hypot2(tr.bx - tr.ax, tr.bz - tr.az);
    const steps = Math.max(3, Math.floor(len / 7));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const bx = tr.ax + (tr.bx - tr.ax) * t;
      const bz = tr.az + (tr.bz - tr.az) * t;
      const px = bx + battle.attackerDir.x * 3.8;
      const pz = bz + battle.attackerDir.z * 3.8;
      const entry = s % 3 === 0 ? trenchWall : sandbags;
      addPlacement(entry, px, pz, trenchPropStream, battle.attYaw, null, 'trench_parapet');
    }
  }

  // 2b. Wire belts parallel to front line (cut at broke sectors).
  for (const belt of battle.wireBelts ?? []) {
    const len = hypot2(belt.bx - belt.ax, belt.bz - belt.az);
    const steps = Math.max(4, Math.floor(len / 5.5));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      if (!belt.intact && t > 0.32 && t < 0.68) continue; // breached gap in wire!
      const wx = belt.ax + (belt.bx - belt.ax) * t;
      const wz = belt.az + (belt.bz - belt.az) * t;
      addPlacement(barbedWire, wx, wz, trenchPropStream, belt.angle, null, 'wire_belt');
    }
  }

  // 2c. MG nests & shell casings.
  for (const nest of battle.mgNests ?? []) {
    addPlacement(sandbags, nest.x + battle.attackerDir.x * 1.8, nest.z + battle.attackerDir.z * 1.8, trenchPropStream, nest.yaw, 1.1, 'mg_nest');
    addPlacement(casings, nest.x - battle.attackerDir.x * 1.0, nest.z - battle.attackerDir.z * 1.0, trenchPropStream, null, 1.2, 'mg_nest');
  }

  // 2d. Artillery batteries (guns pointing at target + ammo dumps/casings).
  for (const bat of battle.artilleryBatteries ?? []) {
    for (const gun of bat.guns) {
      if (largePlaced < largeBudget && addPlacement(bastionWall, gun.x, gun.z, trenchPropStream, gun.yaw, 0.72, 'artillery_gun')) {
        largePlaced++;
      }
      addPlacement(sandbags, gun.x + battle.attackerDir.x * 3.2, gun.z + battle.attackerDir.z * 3.2, trenchPropStream, gun.yaw, 1.05, 'artillery_gun');
      addPlacement(casings, gun.x - battle.attackerDir.x * 2.5, gun.z - battle.attackerDir.z * 2.5, trenchPropStream, null, 1.3, 'artillery_ammo');
    }
  }

  // 2e. Attack axes: wrecks & debris oriented along movement direction.
  for (const axis of battle.attackAxes ?? []) {
    const pts = axis.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const count = axis.outcome === 'broke' ? 5 : 4;
      for (let k = 0; k < count; k++) {
        const t = (k + 0.3) / count;
        const px = a.x + (b.x - a.x) * t + trenchPropStream.range(-4, 4);
        const pz = a.z + (b.z - a.z) * t + trenchPropStream.range(-4, 4);
        const entry = k === 0 && axis.outcome === 'held' ? barbedWire : casings;
        addPlacement(entry, px, pz, trenchPropStream, axis.dirAngle, null, 'attack_axis');
      }
    }
  }

  // 2f. Shelled woodland around Blasted Timber Grove & lowland near water.
  const grovePoi = pois.find((p) => p.type === 'blasted_timber_grove');
  if (grovePoi && burnedTree) {
    for (let t = 0; t < 12; t++) {
      const ang = (t * TWO_PI) / 12 + trenchPropStream.range(-0.2, 0.2);
      const r = trenchPropStream.range(grovePoi.clearingRadius + 3, grovePoi.clearingRadius + 24);
      addPlacement(burnedTree, grovePoi.pos.x + approxCos(ang) * r, grovePoi.pos.z + approxSin(ang) * r, trenchPropStream, null, null, 'shelled_grove');
    }
  }
  }

  // --- ERA 3: ARC-TECH ENGAGEMENT (on top of trench war's remains) ---
  if (includeArcTech) {
    for (const ds of battle.arctech?.deathSites ?? []) {
      if (largePlaced < largeBudget && wreckedHulk) {
        if (addPlacement(wreckedHulk, ds.x, ds.z, arcPropStream, ds.yaw, null, 'arctech_wreck')) {
          largePlaced++;
        }
      }
      for (let k = 0; k < 3; k++) {
        const ang = arcPropStream.range(0, TWO_PI);
        const r = arcPropStream.range(3.5, 9.5);
        addPlacement(k % 2 === 0 ? arcCoil : arcTube, ds.x + approxCos(ang) * r, ds.z + approxSin(ang) * r, arcPropStream, null, null, 'arctech_wreck');
      }
    }
  }

  // --- VIGNETTES AS AUTHORED TEMPLATES (placed only at matching battle events) ---
  const DEG_TO_RAD = PI / 180;
  function sampleSlopeAt(x, z) {
    const dx = (geo.heightAt(x + 2, z) - geo.heightAt(x - 2, z)) * 0.25;
    const dz = (geo.heightAt(x, z + 2) - geo.heightAt(x, z - 2)) * 0.25;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function placeTemplate(tpl, x, z, yaw, stream, { ignoreConstraints = false } = {}) {
    if (!tpl) return false;
    if (geo.isWater(x, z)) return false;
    if (!ignoreConstraints) {
      if (isExcluded(x, z, exclusions)) return false;
      if (Array.isArray(tpl.allowedBiomes) && !tpl.allowedBiomes.includes('all') && !tpl.allowedBiomes.includes(geo.topology)) {
        return false;
      }
      if (tpl.maxSlope != null && sampleSlopeAt(x, z) > tpl.maxSlope) {
        return false;
      }
      const minSp = tpl.minSpacing ?? 0;
      if (minSp > 0) {
        for (let i = 0; i < placedVignettes.length; i++) {
          const pv = placedVignettes[i];
          if (pv.id === tpl.id && hypot2(pv.x - x, pv.z - z) < minSp) return false;
        }
      }
    }

    const cosY = approxCos(yaw);
    const sinY = approxSin(yaw);
    let anyPlaced = false;
    for (const part of tpl.parts ?? []) {
      if (part.hidden) continue;
      const entry = allById.get(part.propId);
      if (!entry) continue;
      const v = part.variation;
      if (v && (v.omitChance ?? 0) > 0 && stream.next() < v.omitChance) continue;

      const rawOff = part.offset ?? [0, 0, 0];
      let ox = rawOff[0] ?? 0;
      const oy = rawOff.length >= 3 ? (rawOff[1] ?? 0) : 0;
      let oz = rawOff.length >= 3 ? (rawOff[2] ?? 0) : (rawOff[1] ?? 0);
      if (v && (v.posJitter ?? 0) > 0) {
        ox += stream.range(-v.posJitter, v.posJitter);
        oz += stream.range(-v.posJitter, v.posJitter);
      }

      const wx = x + ox * cosY - oz * sinY;
      const wz = z + ox * sinY + oz * cosY;

      let partYaw = part.rot ? (part.rot[1] ?? 0) : (part.yaw ?? 0);
      if (v && (v.rotJitterDeg ?? 0) > 0) {
        const rj = v.rotJitterDeg * DEG_TO_RAD;
        partYaw += stream.range(-rj, rj);
      }

      let partScale = Array.isArray(part.scale) ? (part.scale[0] ?? 1) : (part.scale ?? 1);
      if (v && (v.scaleMin != null || v.scaleMax != null)) {
        const sMin = v.scaleMin ?? 1;
        const sMax = v.scaleMax ?? 1;
        if (sMax >= sMin) partScale *= stream.range(sMin, sMax);
      }

      const beforeLen = placements.length;
      if (addPlacement(entry, wx, wz, stream, yaw + partYaw, partScale, `vignette:${tpl.id}`, ignoreConstraints)) {
        if (oy !== 0 && placements.length > beforeLen) {
          placements[placements.length - 1].y += oy;
        }
        anyPlaced = true;
      }
    }
    if (anyPlaced) {
      placedVignettes.push({ id: tpl.id, eventType: tpl.eventType, label: tpl.label, x, z });
    }
    return anyPlaced;
  }

  if (vignettesEnabled) {
    const byEvent = new Map();
    for (const tpl of vignettesManifest) {
      if (!byEvent.has(tpl.eventType)) byEvent.set(tpl.eventType, []);
      byEvent.get(tpl.eventType).push(tpl);
    }

    function placeVignetteAt(eventType, x, z, yaw) {
      const tpls = byEvent.get(eventType);
      if (!tpls?.length) return;
      const validTpls = tpls.filter(
        (t) => !Array.isArray(t.allowedBiomes) || t.allowedBiomes.includes('all') || t.allowedBiomes.includes(geo.topology)
      );
      if (!validTpls.length) return;
      const tpl = pickFrom(validTpls, vignetteStream);
      placeTemplate(tpl, x, z, yaw, vignetteStream);
    }

    for (const sec of battle.sectors ?? []) {
      const ev = sec.outcome === 'held' ? 'sector_held' : 'sector_broke';
      placeVignetteAt(ev, sec.x + battle.defendedDir.x * 5, sec.z + battle.defendedDir.z * 5, battle.attYaw);
    }
    for (const bat of battle.artilleryBatteries ?? []) {
      placeVignetteAt('artillery_battery', bat.x, bat.z, bat.yaw);
    }
    for (const cp of battle.commandPosts ?? []) {
      placeVignetteAt('command_post', cp.x, cp.z, cp.yaw);
    }
    if (battle.supportTrenches?.length) {
      const st = battle.supportTrenches[Math.floor(battle.supportTrenches.length * 0.5)];
      placeVignetteAt('support_line', (st.ax + st.bx) * 0.5, (st.az + st.bz) * 0.5, st.angle ?? 0);
    }
    if (battle.noMansLandCenter) {
      placeVignetteAt('no_mans_land', battle.noMansLandCenter.x, battle.noMansLandCenter.z, battle.lineAngle);
    }
    if (battle.arctech?.deathSites?.length) {
      const ds = battle.arctech.deathSites[0];
      placeVignetteAt('arctech_engagement', ds.x, ds.z, ds.yaw);
    }
    if (byEvent.has('cliff_landmark') && battle.terrain?.ridgePoints?.length) {
      const rp = battle.terrain.ridgePoints[Math.floor(battle.terrain.ridgePoints.length * 0.5)];
      if (rp) placeVignetteAt('cliff_landmark', rp.x, rp.z, battle.lineAngle ?? 0);
    }
  }

  // Debug-only Try in world placement (never runs unless debugForceVignette URL param is set)
  if (debugForceVignette) {
    const tpl = vignettesManifest.find((v) => v.id === debugForceVignette);
    if (tpl) {
      const tryStream = rng.stream('debugTryVignette');
      const sp = site.spawn.pos;
      const fwdX = -approxSin(site.spawn.yaw);
      const fwdZ = -approxCos(site.spawn.yaw);
      const leftX = -fwdZ;
      const leftZ = fwdX;
      for (let d = 14; d <= 34; d += 4) {
        const tx = sp.x + fwdX * d + leftX * 7;
        const tz = sp.z + fwdZ * d + leftZ * 7;
        if (!geo.isWater(tx, tz) && placeTemplate(tpl, tx, tz, site.spawn.yaw + PI, tryStream, { ignoreConstraints: true })) {
          break;
        }
      }
    }
  }

  return {
    placements,
    colliders,
    emitters,
    vignettes: placedVignettes,
    ancientCount,
  };
}
