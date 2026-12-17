import * as THREE from 'three';
import { createPropObject } from './propFactory.js';

const TOPOLOGY_PALETTES = {
  trench_badlands: { low: [0.24, 0.21, 0.17], high: [0.44, 0.39, 0.32] },
  impact_caldera: { low: [0.19, 0.18, 0.19], high: [0.42, 0.35, 0.28] },
  flooded_arc_mire: { low: [0.16, 0.22, 0.19], high: [0.34, 0.36, 0.29] },
  shattered_basalt_spires: { low: [0.17, 0.19, 0.22], high: [0.37, 0.40, 0.45] },
};

function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function buildTerrainMesh(world) {
  const res = world.gridResolution;
  const size = world.worldSize;
  const geom = new THREE.PlaneGeometry(size, size, res, res);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const pal = TOPOLOGY_PALETTES[world.topology] ?? TOPOLOGY_PALETTES.trench_badlands;
  const { warDamage, moisture, cold, ruins } = world.layers;

  for (let i = 0; i < pos.count; i++) {
    const h = world.heights[i];
    pos.setY(i, h);

    const elevT = Math.min(1, Math.max(0, (h + 12) / 36));
    let [r, g, b] = lerp3(pal.low, pal.high, elevT);

    // Combine independent variation layers into terrain vertex color.
    const war = warDamage[i];
    const moist = moisture[i];
    const cld = cold[i];
    const rui = ruins[i];

    // War damage: scorched umber/charcoal.
    r = r * (1 - war * 0.45) + 0.16 * war * 0.45;
    g = g * (1 - war * 0.45) + 0.12 * war * 0.45;
    b = b * (1 - war * 0.45) + 0.10 * war * 0.45;

    // Moisture: darker mossy/muddy tint.
    r *= 1 - moist * 0.22;
    g = g * (1 - moist * 0.12) + 0.05 * moist;
    b *= 1 - moist * 0.18;

    // Cold: pale frost desaturation.
    const frost = cld * 0.28;
    r = r * (1 - frost) + 0.62 * frost;
    g = g * (1 - frost) + 0.68 * frost;
    b = b * (1 - frost) + 0.74 * frost;

    // Ruins: subtle slate stone tint.
    const stone = rui * 0.18;
    r = r * (1 - stone) + 0.42 * stone;
    g = g * (1 - stone) + 0.43 * stone;
    b = b * (1 - stone) + 0.45 * stone;

    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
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

export async function createWorldGroup(world, propsManifest) {
  const group = new THREE.Group();
  const terrainMesh = buildTerrainMesh(world);
  const waterMesh = buildWaterMesh(world);
  group.add(terrainMesh, waterMesh);

  const byId = new Map(propsManifest.map((p) => [p.id, p]));
  const portalEntry = byId.get('entry_portal');
  const obeliskEntry = byId.get('obelisk');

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
