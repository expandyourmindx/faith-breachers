import * as THREE from 'three';
import { createPropObject } from './propFactory.js';
import { isOnTrail } from '../worldgen/battle.js';

const TOPOLOGY_PALETTES = {
  trench_badlands: { low: [0.34, 0.29, 0.22], high: [0.56, 0.49, 0.38] },
  impact_caldera: { low: [0.28, 0.24, 0.24], high: [0.52, 0.43, 0.36] },
  flooded_arc_mire: { low: [0.22, 0.28, 0.24], high: [0.44, 0.46, 0.36] },
  shattered_basalt_spires: { low: [0.24, 0.26, 0.30], high: [0.46, 0.50, 0.56] },
};

function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function buildTerrainMesh(world) {
  const res = world.gridResolution;
  const size = world.worldSize;
  const half = size * 0.5;
  const step = size / res;
  const geom = new THREE.PlaneGeometry(size, size, res, res);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const pal = TOPOLOGY_PALETTES[world.topology] ?? TOPOLOGY_PALETTES.trench_badlands;
  const { warDamage, moisture, cold, ruins } = world.layers;
  const paths = world.paths ?? [];

  for (let iz = 0; iz <= res; iz++) {
    const z = -half + iz * step;
    for (let ix = 0; ix <= res; ix++) {
      const x = -half + ix * step;
      const i = iz * (res + 1) + ix;
      const h = world.heights[i];
      pos.setY(i, h);

      const elevT = Math.min(1, Math.max(0, (h + 14) / 42));
      let [r, g, b] = lerp3(pal.low, pal.high, elevT);

      // Finite-difference slope for cliff/rock shading.
      const iL = iz * (res + 1) + Math.max(0, ix - 1);
      const iR = iz * (res + 1) + Math.min(res, ix + 1);
      const iD = Math.max(0, iz - 1) * (res + 1) + ix;
      const iU = Math.min(res, iz + 1) * (res + 1) + ix;
      const dx = (world.heights[iR] - world.heights[iL]) / (2 * step);
      const dz = (world.heights[iU] - world.heights[iD]) / (2 * step);
      const slope = Math.min(1, Math.hypot(dx, dz) * 1.15);

      const war = warDamage[i];
      const moist = moisture[i];
      const cld = cold[i];
      const rui = ruins[i];

      // War damage: scorches toward dark brown/black.
      const scorch = war * 0.65;
      r = r * (1 - scorch) + 0.09 * scorch;
      g = g * (1 - scorch) + 0.07 * scorch;
      b = b * (1 - scorch) + 0.05 * scorch;

      // Moisture: darkens ground.
      const wet = moist * 0.42;
      r *= 1 - wet;
      g *= 1 - wet * 0.85;
      b *= 1 - wet * 0.9;

      // Cold: lightens toward pale frost.
      const frost = cld * 0.36;
      r = r * (1 - frost) + 0.78 * frost;
      g = g * (1 - frost) + 0.83 * frost;
      b = b * (1 - frost) + 0.88 * frost;

      // Ruins: slate stone tint.
      const stone = rui * 0.22;
      r = r * (1 - stone) + 0.44 * stone;
      g = g * (1 - stone) + 0.45 * stone;
      b = b * (1 - stone) + 0.48 * stone;

      // Steep slopes & cliff faces get a darker rock tone for landform contrast.
      const cliff = Math.max(0, (slope - 0.28) / 0.72);
      r = r * (1 - cliff * 0.7) + 0.13 * cliff * 0.7;
      g = g * (1 - cliff * 0.7) + 0.13 * cliff * 0.7;
      b = b * (1 - cliff * 0.7) + 0.15 * cliff * 0.7;

      if (paths.length && isOnTrail(x, z, paths, 2.4)) {
        r = r * 0.5 + 0.42 * 0.5;
        g = g * 0.5 + 0.36 * 0.5;
        b = b * 0.5 + 0.28 * 0.5;
      }

      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildWaterMesh(world) {
  const geom = new THREE.PlaneGeometry(world.worldSize, world.worldSize);
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1d3b44,
    roughness: 0.25,
    metalness: 0.2,
    transparent: true,
    opacity: 0.78,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = world.waterLevel;
  return mesh;
}

function buildPlaceholderGeometry(ph) {
  const [w = 1, h = 1, d = 1] = ph?.dimensions ?? [1, 1, 1];
  switch (ph?.shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(w, w, h, 8);
    case 'cone':
      return new THREE.ConeGeometry(w, h, 7);
    case 'box':
    default:
      return new THREE.BoxGeometry(w, h, d);
  }
}

function buildInstancedProps(world, byId) {
  const group = new THREE.Group();
  const byPropId = new Map();
  for (const p of world.placements ?? []) {
    if (!byPropId.has(p.propId)) byPropId.set(p.propId, []);
    byPropId.get(p.propId).push(p);
  }

  const dummy = new THREE.Object3D();
  for (const [propId, list] of byPropId) {
    const entry = byId.get(propId);
    if (!entry) continue;
    const ph = entry.placeholder ?? { shape: 'box', dimensions: [1, 1, 1], color: '#888888' };
    const [, h = 1] = ph.dimensions ?? [1, 1, 1];
    const geom = buildPlaceholderGeometry(ph);
    geom.translate(0, h * 0.5, 0);

    const mat = new THREE.MeshStandardMaterial({
      color: ph.color ?? '#888888',
      roughness: 0.85,
      flatShading: true,
      emissive: ph.emissive ? new THREE.Color(ph.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: ph.emissive ? 0.35 : 0,
    });

    const inst = new THREE.InstancedMesh(geom, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.tiltX, p.yaw, p.tiltZ);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
  return group;
}

function buildPoiLandmark(poi) {
  const group = new THREE.Group();
  group.position.set(poi.pos.x, poi.pos.y, poi.pos.z);
  group.rotation.y = poi.yaw;

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.9, flatShading: true });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.7, metalness: 0.35, flatShading: true });
  const glowMat = new THREE.MeshStandardMaterial({
    color: poi.lightColor,
    emissive: poi.lightColor,
    emissiveIntensity: 1.2,
  });

  if (poi.type === 'shattered_trench_redoubt') {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 1.4), stoneMat);
      wall.position.set(Math.cos(a) * 9.5, 1.6, Math.sin(a) * 9.5);
      wall.rotation.y = -a + Math.PI / 2;
      group.add(wall);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, poi.tallHeight, 6), ironMat);
    pole.position.set(6, poi.tallHeight * 0.5, 0);
    const banner = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.2, 0.15), new THREE.MeshStandardMaterial({ color: 0x7c2d2d, flatShading: true }));
    banner.position.set(8.2, poi.tallHeight - 2.2, 0);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), glowMat);
    beacon.position.set(6, poi.tallHeight, 0);
    group.add(pole, banner, beacon);
  } else if (poi.type === 'fallen_siege_construct') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 7), ironMat);
    hull.position.set(-8, 2.5, 0);
    hull.rotation.z = 0.25;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2, poi.tallHeight, 2.2), ironMat);
    arm.position.set(-6, poi.tallHeight * 0.48, 3.2);
    arm.rotation.z = -0.28;
    const joint = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), glowMat);
    joint.position.set(-9, poi.tallHeight * 0.85, 3.2);
    group.add(hull, arm, joint);
  } else if (poi.type === 'blasted_timber_grove') {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, poi.tallHeight, 6), stoneMat);
    tower.position.set(7.5, poi.tallHeight * 0.5, 0);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), glowMat);
    lamp.position.set(7.5, poi.tallHeight + 0.5, 0);
    group.add(tower, lamp);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const trunk = new THREE.Mesh(new THREE.ConeGeometry(0.9, 11 + (i % 3) * 2.5, 6), new THREE.MeshStandardMaterial({ color: 0x2a2420, flatShading: true }));
      trunk.position.set(Math.cos(a) * 10.5, 5.5, Math.sin(a) * 10.5);
      trunk.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.12;
      group.add(trunk);
    }
  } else {
    // relic_relay_emplacement
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.3, poi.tallHeight, 4), ironMat);
    mast.position.set(0, poi.tallHeight * 0.5, -8);
    const dish = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.8, 8), ironMat);
    dish.position.set(0, poi.tallHeight * 0.72, -6.5);
    dish.rotation.x = Math.PI * 0.45;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), glowMat);
    tip.position.set(0, poi.tallHeight + 0.6, -8);
    group.add(mast, dish, tip);
  }

  const light = new THREE.PointLight(poi.lightColor, 6, 28, 2);
  light.position.set(0, Math.min(10, poi.tallHeight * 0.45), 0);
  group.add(light);
  return group;
}

export async function createWorldGroup(world, propsManifest) {
  const group = new THREE.Group();
  const terrainMesh = buildTerrainMesh(world);
  const waterMesh = buildWaterMesh(world);
  group.add(terrainMesh, waterMesh);

  const byId = new Map(propsManifest.map((p) => [p.id, p]));
  const portalEntry = byId.get('entry_portal');
  const obeliskEntry = byId.get('obelisk');
  const cradleEntry = byId.get('armament_cradle');

  if (portalEntry && world.portals?.entry) {
    const portalObj = await createPropObject(portalEntry);
    const { pos, yaw } = world.portals.entry;
    portalObj.position.set(pos.x, pos.y, pos.z);
    portalObj.rotation.y = yaw;
    group.add(portalObj);
  }

  if (obeliskEntry && world.obelisk) {
    const obObj = await createPropObject(obeliskEntry);
    const { pos } = world.obelisk;
    obObj.position.set(pos.x, pos.y, pos.z);
    group.add(obObj);
  }

  for (const poi of world.pois ?? []) {
    group.add(buildPoiLandmark(poi));
    if (cradleEntry) {
      const cradle = await createPropObject(cradleEntry);
      cradle.position.set(poi.pos.x, poi.pos.y, poi.pos.z);
      cradle.rotation.y = poi.yaw;
      group.add(cradle);
    }
  }

  group.add(buildInstancedProps(world, byId));

  function dispose() {
    group.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  return { group, dispose };
}
