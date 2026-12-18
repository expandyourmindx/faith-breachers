import * as THREE from 'three';
import { resolveActivePreset } from './atmosphere.js';
import { buildPartGeometry, createPropObject, getParametricPropGeometry, hasParametricGenerator } from './propFactory.js?v=3';
import { buildShardSpireGeometry } from './propGenerators.js';

function hash01(i) {
  let x = (i ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296 - 0.5;
}

function readColorArray(config, path, fallback) {
  const c = new THREE.Color(config?.get(path) ?? fallback);
  return [c.r, c.g, c.b];
}

function computeTerrainVertexColors(world, config) {
  const { heights, materialWeights, stratumIdx } = world;
  const count = heights.length;
  const colors = new Float32Array(count * 3);

  const { prefix } = resolveActivePreset(config, world);
  const ovOn = Boolean(config?.get(`${prefix}.ground.overrideEnabled`));
  const bMat = `biomes.${world.topology}.materials`;

  const cBed = readColorArray(config, ovOn ? `${prefix}.ground.bedrockColor` : `${bMat}.bedrockColor`, '#6c6258');
  const cScree = readColorArray(config, `${bMat}.screeColor`, '#5d554d');
  const cSed = readColorArray(config, `${bMat}.sedimentColor`, '#7d6045');
  const cGrav = readColorArray(config, `${bMat}.gravelColor`, '#767168');
  const cSand = readColorArray(config, ovOn ? `${prefix}.ground.sandColor` : `${bMat}.sandColor`, '#cbb07a');
  const cMud = readColorArray(config, ovOn ? `${prefix}.ground.mudColor` : `${bMat}.mudColor`, '#3b3126');
  const cSoil = readColorArray(config, ovOn ? `${prefix}.ground.soilColor` : `${bMat}.soilColor`, '#606443');

  const tint = ovOn ? readColorArray(config, `${prefix}.ground.tintColor`, '#ffffff') : [1, 1, 1];
  const tintStr = ovOn ? (config?.get(`${prefix}.ground.tintStrength`) ?? 0) : 0;

  const strataColors = [
    readColorArray(config, 'world.materials.colors.stratum0', '#8a7660'),
    readColorArray(config, 'world.materials.colors.stratum1', '#524a45'),
    readColorArray(config, 'world.materials.colors.stratum2', '#9c856b'),
    readColorArray(config, 'world.materials.colors.stratum3', '#433f46'),
    readColorArray(config, 'world.materials.colors.stratum4', '#7a614b'),
    readColorArray(config, 'world.materials.colors.stratum5', '#5c5752'),
  ];

  const variation = config?.get('world.materials.colorVariation') ?? 0.06;

  for (let i = 0; i < count; i++) {
    const base = i * 7;
    const wBed = materialWeights ? materialWeights[base] : 0;
    const wScree = materialWeights ? materialWeights[base + 1] : 0;
    const wSed = materialWeights ? materialWeights[base + 2] : 0;
    const wGrav = materialWeights ? materialWeights[base + 3] : 0;
    const wSand = materialWeights ? materialWeights[base + 4] : 0;
    const wMud = materialWeights ? materialWeights[base + 5] : 0;
    const wSoil = materialWeights ? materialWeights[base + 6] : 1;

    const st = strataColors[(stratumIdx ? stratumIdx[i] : 0) % 6];
    const bedR = cBed[0] * 0.3 + st[0] * 0.7;
    const bedG = cBed[1] * 0.3 + st[1] * 0.7;
    const bedB = cBed[2] * 0.3 + st[2] * 0.7;

    let r =
      bedR * wBed +
      cScree[0] * wScree +
      cSed[0] * wSed +
      cGrav[0] * wGrav +
      cSand[0] * wSand +
      cMud[0] * wMud +
      cSoil[0] * wSoil;
    let g =
      bedG * wBed +
      cScree[1] * wScree +
      cSed[1] * wSed +
      cGrav[1] * wGrav +
      cSand[1] * wSand +
      cMud[1] * wMud +
      cSoil[1] * wSoil;
    let b =
      bedB * wBed +
      cScree[2] * wScree +
      cSed[2] * wSed +
      cGrav[2] * wGrav +
      cSand[2] * wSand +
      cMud[2] * wMud +
      cSoil[2] * wSoil;

    if (tintStr > 0) {
      r = r * (1 - tintStr) + tint[0] * tintStr;
      g = g * (1 - tintStr) + tint[1] * tintStr;
      b = b * (1 - tintStr) + tint[2] * tintStr;
    }

    const v = hash01(i) * variation;
    colors[i * 3] = Math.min(1, Math.max(0, r + v));
    colors[i * 3 + 1] = Math.min(1, Math.max(0, g + v));
    colors[i * 3 + 2] = Math.min(1, Math.max(0, b + v));
  }

  return colors;
}

function buildGeologyTerrainMesh(world, config) {
  const res = world.gridResolution;
  const size = world.worldSize;
  const smoothGeom = new THREE.PlaneGeometry(size, size, res, res);
  smoothGeom.rotateX(-Math.PI / 2);

  const pos = smoothGeom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, world.heights[i]);
  }
  const initialColors = computeTerrainVertexColors(world, config);
  smoothGeom.setAttribute('color', new THREE.BufferAttribute(initialColors, 3));
  smoothGeom.computeVertexNormals();

  let faceGeom = null;
  function getFaceGeom() {
    if (!faceGeom) {
      faceGeom = smoothGeom.toNonIndexed();
      faceGeom.computeVertexNormals();
    }
    return faceGeom;
  }

  function applyFaceColorsFromSmooth(smoothColors) {
    const fg = getFaceGeom();
    const idx = smoothGeom.getIndex();
    const fCol = fg.attributes.color;
    const triCount = idx.count / 3;
    for (let t = 0; t < triCount; t++) {
      const i0 = idx.getX(t * 3) * 3;
      const r = smoothColors[i0];
      const g = smoothColors[i0 + 1];
      const b = smoothColors[i0 + 2];
      const o = t * 3;
      fCol.setXYZ(o, r, g, b);
      fCol.setXYZ(o + 1, r, g, b);
      fCol.setXYZ(o + 2, r, g, b);
    }
    fCol.needsUpdate = true;
  }

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(smoothGeom, mat);
  if (config?.get('world.materials.perFaceColor')) {
    applyFaceColorsFromSmooth(initialColors);
    mesh.geometry = faceGeom;
  }

  function updateColors() {
    const next = computeTerrainVertexColors(world, config);
    const attr = smoothGeom.attributes.color;
    attr.array.set(next);
    attr.needsUpdate = true;
    const perFace = Boolean(config?.get('world.materials.perFaceColor'));
    if (perFace) {
      applyFaceColorsFromSmooth(next);
      mesh.geometry = faceGeom;
    } else {
      mesh.geometry = smoothGeom;
    }
  }

  function disposeExtra() {
    smoothGeom.dispose();
    if (faceGeom) faceGeom.dispose();
  }

  return { mesh, updateColors, disposeExtra };
}

function buildSmoothLakes(world, waterMat) {
  const group = new THREE.Group();
  for (const lk of world.lakes ?? []) {
    const w = Math.max(4, lk.maxX - lk.minX);
    const d = Math.max(4, lk.maxZ - lk.minZ);
    const geom = new THREE.PlaneGeometry(w, d);
    geom.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geom, waterMat);
    mesh.position.set((lk.minX + lk.maxX) * 0.5, lk.waterLevel, (lk.minZ + lk.maxZ) * 0.5);
    group.add(mesh);
  }
  return group;
}

function buildSmoothRivers(world, waterMat) {
  const rivers = world.rivers ?? [];
  if (!rivers.length) return null;

  const positions = [];
  const indices = [];
  let vOffset = 0;

  for (const rv of rivers) {
    const pts = rv.points;
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz;
      const nz = tx;
      const halfW = Math.min(4.2, 1.4 + Math.sqrt(p.flow ?? 200) * 0.05);
      const y = p.y + 0.22;
      positions.push(p.x - nx * halfW, y, p.z - nz * halfW);
      positions.push(p.x + nx * halfW, y, p.z + nz * halfW);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = vOffset + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vOffset += pts.length * 2;
  }

  if (!positions.length) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, waterMat);
}

function buildWaterfalls(world) {
  const wfs = world.waterfalls ?? [];
  if (!wfs.length) return null;
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xa8ecff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });

  for (const wf of wfs) {
    const h = Math.max(1.5, wf.yTop - wf.yBottom + 0.6);
    const geom = new THREE.PlaneGeometry(3.6, h);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(wf.x, (wf.yTop + wf.yBottom) * 0.5 + 0.2, wf.z);
    mesh.rotation.y = Math.atan2(wf.dirX, wf.dirZ);
    group.add(mesh);
  }
  return group;
}

function buildInstancedProps(world, propsManifest) {
  const placements = world.placements ?? [];
  if (!placements.length || !Array.isArray(propsManifest) || !propsManifest.length) return null;
  const byId = new Map(propsManifest.map((p) => [p.id, p]));
  const grouped = new Map();
  for (const p of placements) {
    if (!grouped.has(p.propId)) grouped.set(p.propId, []);
    grouped.get(p.propId).push(p);
  }

  const group = new THREE.Group();
  const parentObj = new THREE.Object3D();
  parentObj.rotation.order = 'YXZ';
  const partObj = new THREE.Object3D();
  const worldMat = new THREE.Matrix4();

  for (const [propId, list] of grouped) {
    const entry = byId.get(propId);
    if (!entry) continue;

    if (hasParametricGenerator(propId)) {
      const geom = getParametricPropGeometry(entry, { seed: 1, lod: 'full' });
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.06,
        flatShading: true,
      });
      const inst = new THREE.InstancedMesh(geom, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        parentObj.position.set(p.x, p.y, p.z);
        parentObj.rotation.set(p.tiltX ?? 0, p.yaw ?? 0, p.tiltZ ?? 0, 'YXZ');
        parentObj.scale.setScalar(p.scale ?? 1);
        parentObj.updateMatrix();
        inst.setMatrixAt(i, parentObj.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      continue;
    }

    const ph = entry.placeholder ?? { shape: 'box', dimensions: [1, 1, 1], color: '#888888' };
    const parts =
      Array.isArray(ph.parts) && ph.parts.length > 0
        ? ph.parts
        : [
            {
              shape: ph.shape,
              size: ph.dimensions ?? [1, 1, 1],
              offset: [0, ph.shape === 'torus_arch' ? 0.2 : (ph.dimensions?.[1] ?? 1) * 0.5, 0],
              rotation: [0, 0, 0],
              color: ph.color,
              emissive: ph.emissive,
            },
          ];

    for (const part of parts) {
      const geom = buildPartGeometry(part.shape, part.size ?? [1, 1, 1]);
      const mat = new THREE.MeshStandardMaterial({
        color: part.color ?? '#888888',
        roughness: 0.85,
        flatShading: true,
        emissive: part.emissive ? new THREE.Color(part.emissive) : new THREE.Color(0x000000),
        emissiveIntensity: part.emissive ? 0.42 : 0,
      });

      const [ox = 0, oy = 0, oz = 0] = part.offset ?? [0, 0, 0];
      const [rx = 0, ry = 0, rz = 0] = part.rotation ?? [0, 0, 0];
      partObj.position.set(ox, oy, oz);
      partObj.rotation.set(rx, ry, rz);
      partObj.scale.set(1, 1, 1);
      partObj.updateMatrix();

      const inst = new THREE.InstancedMesh(geom, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        parentObj.position.set(p.x, p.y, p.z);
        parentObj.rotation.set(p.tiltX ?? 0, p.yaw ?? 0, p.tiltZ ?? 0, 'YXZ');
        parentObj.scale.setScalar(p.scale ?? 1);
        parentObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, partObj.matrix);
        inst.setMatrixAt(i, worldMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  }
  return group;
}

async function buildPoiLandmarks(world, propsManifest) {
  const pois = world.pois ?? [];
  if (!pois.length) return null;
  const group = new THREE.Group();
  const byId = new Map((propsManifest ?? []).map((p) => [p.id, p]));
  const cradleEntry = (propsManifest ?? []).find((p) => p.type === 'cradle');

  for (const poi of pois) {
    const pGroup = new THREE.Group();
    pGroup.position.set(poi.pos.x, poi.pos.y, poi.pos.z);
    pGroup.rotation.y = poi.yaw ?? 0;

    const poiEntry = byId.get(`poi_${poi.type}`);
    if (poiEntry) {
      pGroup.add(await createPropObject(poiEntry));
    }

    if (cradleEntry) {
      const cradle = await createPropObject(cradleEntry);
      cradle.position.set(3.5, 0, 0);
      pGroup.add(cradle);
    }

    group.add(pGroup);
  }
  return group;
}

function buildHeroLandforms(world, config) {
  const hero = world.heroLandforms;
  if (!hero?.enabled) return null;

  const group = new THREE.Group();
  const cx0 = world.playableCenter?.x ?? 0;
  const cz0 = world.playableCenter?.z ?? 0;
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';

  const basaltColors = [
    new THREE.Color('#202226'),
    new THREE.Color('#292b30'),
    new THREE.Color('#34302f'),
    new THREE.Color('#3f2f29'),
  ];

  // 1. Chunked Hexagonal Basalt Columns (4 spatial quadrants for frustum culling).
  if (hero.columns?.length) {
    const colGeom = new THREE.CylinderGeometry(1, 1, 1, 6);
    colGeom.translate(0, 0.5, 0);
    const colMat = new THREE.MeshStandardMaterial({ roughness: 0.88, flatShading: true });
    const chunks = [[], [], [], []];
    for (const c of hero.columns) {
      const q = (c.x >= cx0 ? 1 : 0) | (c.z >= cz0 ? 2 : 0);
      chunks[q].push(c);
    }
    for (const list of chunks) {
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(colGeom, colMat, list.length);
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(c.tiltX ?? 0, c.yaw ?? 0, c.tiltZ ?? 0, 'YXZ');
        dummy.scale.set(c.radius, c.height, c.radius);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, basaltColors[(c.colorIdx ?? 0) % basaltColors.length]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // 2. Chunked Shard Spires (4 spatial quadrants).
  if (hero.spires?.length) {
    const spireGeom = buildShardSpireGeometry(
      { segments: 5, sides: 6, height: 1, baseRadius: 1, leanDeg: 10, twistDeg: 20, jaggedness: 0.24, tipChip: 0.65 },
      7,
      { lod: 'full' }
    );
    const spireMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, flatShading: true });
    const spireTints = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#e6e2de'),
      new THREE.Color('#d4cec9'),
      new THREE.Color('#c8b8ae'),
    ];
    const chunks = [[], [], [], []];
    for (const s of hero.spires) {
      const q = (s.x >= cx0 ? 1 : 0) | (s.z >= cz0 ? 2 : 0);
      chunks[q].push(s);
    }
    for (const list of chunks) {
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(spireGeom, spireMat, list.length);
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(s.tiltX ?? 0, s.yaw ?? 0, s.tiltZ ?? 0, 'YXZ');
        dummy.scale.set(s.radius, s.height, s.radius * 0.82);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, spireTints[(s.colorIdx ?? 0) % spireTints.length]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // 3. Human-scale details at monumental & colossal bases (stairs, doorways, statues).
  if (hero.humanDetails?.length) {
    const byKind = { stairs: [], doorway: [], statue: [] };
    for (const d of hero.humanDetails) {
      if (byKind[d.kind]) byKind[d.kind].push(d);
    }
    const specs = [
      ['stairs', new THREE.BoxGeometry(2.6, 1.4, 2.2), '#8c867c'],
      ['doorway', new THREE.BoxGeometry(1.6, 2.8, 0.8), '#14161a'],
      ['statue', new THREE.BoxGeometry(0.85, 2.6, 0.85), '#a8a296'],
    ];
    for (const [kind, geom, col] of specs) {
      const list = byKind[kind];
      if (!list.length) continue;
      geom.translate(0, kind === 'stairs' ? 0.7 : 1.35, 0);
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, flatShading: true });
      const inst = new THREE.InstancedMesh(geom, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(0, d.yaw ?? 0, 0, 'YXZ');
        dummy.scale.setScalar(d.scale ?? 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  }

  // 4. Layered Skyline Silhouettes (3-4 layers receding into haze).
  if (hero.skyline?.length) {
    const { prefix } = resolveActivePreset(config, world);
    const horizonCol = new THREE.Color(config?.get(`${prefix}.sky.horizonColor`) ?? '#3a2420');
    const baseDark = new THREE.Color('#18161a');

    const skySpireGeom = new THREE.ConeGeometry(1, 1, 4);
    skySpireGeom.translate(0, 0.5, 0);
    const skyCliffGeom = new THREE.CylinderGeometry(1, 1, 1, 6);
    skyCliffGeom.translate(0, 0.5, 0);

    const byLayer = new Map();
    for (const item of hero.skyline) {
      if (!byLayer.has(item.layer)) byLayer.set(item.layer, { spire: [], cliff: [] });
      byLayer.get(item.layer)[item.kind === 'cliff' ? 'cliff' : 'spire'].push(item);
    }

    for (const [layer, buckets] of byLayer) {
      const tHaze = Math.min(0.85, 0.25 + layer * 0.22);
      const col = baseDark.clone().lerp(horizonCol, tHaze);
      const mat = new THREE.MeshBasicMaterial({ color: col, fog: true });

      for (const [kind, geom] of [
        ['spire', skySpireGeom],
        ['cliff', skyCliffGeom],
      ]) {
        const list = buckets[kind];
        if (!list.length) continue;
        const inst = new THREE.InstancedMesh(geom, mat, list.length);
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          dummy.position.set(s.x, s.y, s.z);
          dummy.rotation.set(s.tiltX ?? 0, s.yaw ?? 0, s.tiltZ ?? 0, 'YXZ');
          dummy.scale.set(s.radius, s.height, s.radius);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
        group.add(inst);
      }
    }
  }

  return group;
}

export async function createWorldGroup(world, propsManifest, config) {
  const group = new THREE.Group();
  const terrain = buildGeologyTerrainMesh(world, config);
  group.add(terrain.mesh);

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x226888,
    roughness: 0.18,
    metalness: 0.25,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });

  group.add(buildSmoothLakes(world, waterMat));
  const riverMesh = buildSmoothRivers(world, waterMat);
  if (riverMesh) group.add(riverMesh);
  const wfGroup = buildWaterfalls(world);
  if (wfGroup) group.add(wfGroup);

  if (Array.isArray(propsManifest) && propsManifest.length) {
    const byId = new Map(propsManifest.map((p) => [p.id, p]));
    if (world.obelisk && byId.has('obelisk')) {
      const ob = await createPropObject(byId.get('obelisk'));
      ob.position.set(world.obelisk.pos.x, world.obelisk.pos.y, world.obelisk.pos.z);
      group.add(ob);
    }
    if (world.portals?.entry && byId.has('entry_portal')) {
      const ep = await createPropObject(byId.get('entry_portal'));
      ep.position.set(world.portals.entry.pos.x, world.portals.entry.pos.y, world.portals.entry.pos.z);
      ep.rotation.y = world.spawn?.yaw ?? 0;
      group.add(ep);
    }
    if (world.portals?.exit && byId.has('exit_portal')) {
      const xp = await createPropObject(byId.get('exit_portal'));
      xp.position.set(world.portals.exit.pos.x, world.portals.exit.pos.y, world.portals.exit.pos.z);
      group.add(xp);
    }
  }

  const propGroup = buildInstancedProps(world, propsManifest);
  if (propGroup) group.add(propGroup);
  const poiGroup = await buildPoiLandmarks(world, propsManifest);
  if (poiGroup) group.add(poiGroup);
  const heroGroup = buildHeroLandforms(world, config);
  if (heroGroup) group.add(heroGroup);

  function dispose() {
    terrain.disposeExtra();
    group.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  function updateWaterAppearance() {
    const { prefix } = resolveActivePreset(config, world);
    const baseHex = config?.get(`${prefix}.water.color`) ?? '#226888';
    const skyHex = config?.get(`${prefix}.sky.horizonColor`) ?? '#242b33';
    const reflect = config?.get(`${prefix}.water.skyReflect`) ?? 0.3;
    const opacity = config?.get(`${prefix}.water.opacity`) ?? 0.82;
    waterMat.color.set(baseHex).lerp(new THREE.Color(skyHex), reflect);
    waterMat.opacity = opacity;
  }
  updateWaterAppearance();

  return { group, updateMaterialColors: terrain.updateColors, updateWaterAppearance, dispose };
}
