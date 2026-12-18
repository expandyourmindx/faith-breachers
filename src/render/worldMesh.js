import * as THREE from 'three';
import { resolveActivePreset } from './atmosphere.js';
import { createPropObject } from './propFactory.js';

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

  const cBed = readColorArray(config, ovOn ? `${prefix}.ground.bedrockColor` : 'world.materials.colors.bedrock', '#6c6258');
  const cScree = readColorArray(config, 'world.materials.colors.scree', '#5d554d');
  const cSed = readColorArray(config, 'world.materials.colors.sediment', '#7d6045');
  const cGrav = readColorArray(config, 'world.materials.colors.gravel', '#767168');
  const cSand = readColorArray(config, ovOn ? `${prefix}.ground.sandColor` : 'world.materials.colors.sand', '#cbb07a');
  const cMud = readColorArray(config, ovOn ? `${prefix}.ground.mudColor` : 'world.materials.colors.mud', '#3b3126');
  const cSoil = readColorArray(config, ovOn ? `${prefix}.ground.soilColor` : 'world.materials.colors.soil', '#606443');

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
  const dummy = new THREE.Object3D();

  for (const [propId, list] of grouped) {
    const entry = byId.get(propId);
    if (!entry) continue;
    const ph = entry.placeholder ?? { shape: 'box', dimensions: [1, 1, 1], color: '#888888' };
    const [w = 1, h = 1, d = 1] = ph.dimensions ?? [1, 1, 1];
    let geom;
    switch (ph.shape) {
      case 'cylinder':
        geom = new THREE.CylinderGeometry(w, w, h, 8);
        break;
      case 'cone':
        geom = new THREE.ConeGeometry(w, h, 7);
        break;
      default:
        geom = new THREE.BoxGeometry(w, h, d);
        break;
    }
    geom.translate(0, h * 0.5, 0);

    const mat = new THREE.MeshStandardMaterial({
      color: ph.color ?? '#888888',
      roughness: 0.85,
      flatShading: true,
      emissive: ph.emissive ? new THREE.Color(ph.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: ph.emissive ? 0.35 : 0,
    });

    const inst = new THREE.InstancedMesh(geom, mat, list.length);
    inst.rotation.order = 'YXZ';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.tiltX ?? 0, p.yaw ?? 0, p.tiltZ ?? 0, 'YXZ');
      dummy.scale.setScalar(p.scale ?? 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
  return group;
}

function buildPoiLandmarks(world, propsManifest) {
  const pois = world.pois ?? [];
  if (!pois.length) return null;
  const group = new THREE.Group();
  const cradleEntry = Array.isArray(propsManifest) ? propsManifest.find((p) => p.type === 'cradle') : null;

  for (const poi of pois) {
    const pGroup = new THREE.Group();
    pGroup.position.set(poi.pos.x, poi.pos.y, poi.pos.z);
    pGroup.rotation.y = poi.yaw ?? 0;

    // Tall unique landmark element + beacon tip (never a sky-beam).
    const h = poi.tallHeight ?? 22;
    const spireGeom =
      poi.type === 'relic_relay_emplacement'
        ? new THREE.CylinderGeometry(0.35, 1.2, h, 6)
        : poi.type === 'blasted_timber_grove'
          ? new THREE.ConeGeometry(2.2, h, 6)
          : new THREE.BoxGeometry(2.4, h, 2.4);
    spireGeom.translate(0, h * 0.5, 0);
    const spireMat = new THREE.MeshStandardMaterial({
      color: '#464d56',
      roughness: 0.85,
      flatShading: true,
    });
    pGroup.add(new THREE.Mesh(spireGeom, spireMat));

    const tipGeom = new THREE.OctahedronGeometry(1.1, 0);
    const tipMat = new THREE.MeshBasicMaterial({ color: poi.lightColor ?? '#7ef9ff' });
    const tip = new THREE.Mesh(tipGeom, tipMat);
    tip.position.y = h + 1.0;
    pGroup.add(tip);

    if (cradleEntry) {
      const ph = cradleEntry.placeholder ?? { dimensions: [1.1, 2.2, 1.1], color: '#7b5e3b', emissive: '#66d9ff' };
      const cGeom = new THREE.CylinderGeometry(ph.dimensions[0], ph.dimensions[0], ph.dimensions[1], 8);
      cGeom.translate(0, ph.dimensions[1] * 0.5, 0);
      const cMat = new THREE.MeshStandardMaterial({
        color: ph.color,
        emissive: ph.emissive,
        emissiveIntensity: 0.4,
        flatShading: true,
      });
      const cradle = new THREE.Mesh(cGeom, cMat);
      cradle.position.set(3.5, 0, 0);
      pGroup.add(cradle);
    }

    group.add(pGroup);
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
  const poiGroup = buildPoiLandmarks(world, propsManifest);
  if (poiGroup) group.add(poiGroup);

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
