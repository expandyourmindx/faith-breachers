import * as THREE from 'three';

function buildGeologyTerrainMesh(world) {
  const res = world.gridResolution;
  const size = world.worldSize;
  const step = size / res;
  const stride = res + 1;

  const geom = new THREE.PlaneGeometry(size, size, res, res);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const { heights, hardness } = world;

  let minH = heights[0];
  let maxH = heights[0];
  for (let i = 1; i < heights.length; i++) {
    if (heights[i] < minH) minH = heights[i];
    if (heights[i] > maxH) maxH = heights[i];
  }
  const span = Math.max(1, maxH - minH);

  for (let iz = 0; iz <= res; iz++) {
    for (let ix = 0; ix <= res; ix++) {
      const i = iz * stride + ix;
      const h = heights[i];
      pos.setY(i, h);

      // Neutral debug coloring: elevation + slope + rock hardness blended smoothly.
      const elevT = Math.min(1, Math.max(0, (h - minH) / span));
      const hard = hardness ? hardness[i] : 0.5;

      const iL = iz * stride + Math.max(0, ix - 1);
      const iR = iz * stride + Math.min(res, ix + 1);
      const iD = Math.max(0, iz - 1) * stride + ix;
      const iU = Math.min(res, iz + 1) * stride + ix;
      const dx = (heights[iR] - heights[iL]) / (2 * step);
      const dz = (heights[iU] - heights[iD]) / (2 * step);
      const slope = Math.min(1, Math.hypot(dx, dz) * 0.9);

      // Base neutral value from elevation (0.28..0.68)
      const base = 0.28 + elevT * 0.40;
      // Hardness tint: hard strata slightly cooler slate, soft strata slightly warmer clay
      let r = base + (0.5 - hard) * 0.08;
      let g = base + (0.5 - hard) * 0.03;
      let b = base + (hard - 0.5) * 0.10;

      // Steep slopes / cliffs darken toward dark charcoal rock
      const cliff = Math.max(0, (slope - 0.30) / 0.70);
      r = r * (1 - cliff * 0.65) + 0.14 * cliff * 0.65;
      g = g * (1 - cliff * 0.65) + 0.14 * cliff * 0.65;
      b = b * (1 - cliff * 0.65) + 0.16 * cliff * 0.65;

      colors[i * 3] = Math.min(1, Math.max(0, r));
      colors[i * 3 + 1] = Math.min(1, Math.max(0, g));
      colors[i * 3 + 2] = Math.min(1, Math.max(0, b));
    }
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.05,
    flatShading: true,
  });

  return new THREE.Mesh(geom, mat);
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

export async function createWorldGroup(world) {
  const group = new THREE.Group();
  group.add(buildGeologyTerrainMesh(world));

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
