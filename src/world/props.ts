import * as THREE from 'three';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

export interface SharedPropAssets {
  textures: ProceduralTextureSet;
  grassGeo: THREE.BufferGeometry;
  grassMat: THREE.MeshStandardMaterial;
  deadTreeGeo: THREE.BufferGeometry;
  deadTreeMat: THREE.MeshStandardMaterial;
  pineTreeGeo: THREE.BufferGeometry;
  pineTreeMat: THREE.MeshStandardMaterial;
  spikeGeo: THREE.BufferGeometry;
  spikeMat: THREE.MeshStandardMaterial;
  stakeGeo: THREE.BufferGeometry;
  stakeMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshBasicMaterial;
  glowCoreMat: THREE.MeshBasicMaterial;
}

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    positions.set(pos.array as Float32Array, vOffset * 3);
    if (norm) {
      normals.set(norm.array as Float32Array, vOffset * 3);
    }
    if (uv) {
      uvs.set(uv.array as Float32Array, vOffset * 2);
    }
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        indices[iOffset + i] = idx[i] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function createRedGrassGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.ConeGeometry(0.16, 0.85, 3, 1);
    g.translate(0, 0.42, 0);
    const angle = (i / 4) * Math.PI * 2 + 0.3;
    g.rotateZ((Math.random() - 0.5) * 0.45);
    g.rotateY(angle);
    g.translate(Math.cos(angle) * 0.14, 0, Math.sin(angle) * 0.14);
    blades.push(g);
  }
  return mergeGeometriesSimple(blades);
}

function makeLimb(
  rTop: number,
  rBot: number,
  len: number,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  radialSegs = 5
): { geo: THREE.BufferGeometry; tip: THREE.Vector3 } {
  const nDir = dir.clone().normalize();
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, radialSegs);
  geo.translate(0, len * 0.5, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nDir);
  geo.applyQuaternion(quat);
  geo.translate(origin.x, origin.y, origin.z);
  const tip = origin.clone().addScaledVector(nDir, len);
  return { geo, tip };
}

function createDeadTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Root flare buttresses anchored into ground
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const root = makeLimb(
      0.16,
      0.26,
      1.15,
      new THREE.Vector3(Math.cos(a) * 0.36, -0.25, Math.sin(a) * 0.36),
      new THREE.Vector3(-Math.cos(a) * 0.35, 0.95, -Math.sin(a) * 0.35),
      5
    );
    parts.push(root.geo);
  }

  // Crooked, gnarled multi-segment trunk reaching skyward
  const s1 = makeLimb(0.22, 0.32, 2.8, new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.08, 1.0, 0.04), 6);
  const s2 = makeLimb(0.14, 0.22, 2.6, s1.tip, new THREE.Vector3(-0.14, 1.0, 0.08), 6);
  const s3 = makeLimb(0.075, 0.14, 2.3, s2.tip, new THREE.Vector3(0.12, 1.0, -0.1), 5);
  const s4 = makeLimb(0.03, 0.075, 1.6, s3.tip, new THREE.Vector3(-0.18, 0.96, 0.12), 4);
  parts.push(s1.geo, s2.geo, s3.geo, s4.geo);

  // Reaching primary boughs + fine broken secondary twigs
  const branches: Array<{ o: THREE.Vector3; d: THREE.Vector3; rB: number; rT: number; len: number }> = [
    { o: s1.tip.clone().multiplyScalar(0.95), d: new THREE.Vector3(0.85, 0.55, 0.35), rB: 0.13, rT: 0.05, len: 2.8 },
    { o: s2.tip.clone().multiplyScalar(0.92), d: new THREE.Vector3(-0.82, 0.62, -0.28), rB: 0.11, rT: 0.04, len: 2.5 },
    { o: s2.tip.clone().multiplyScalar(0.98), d: new THREE.Vector3(0.22, 0.72, -0.78), rB: 0.095, rT: 0.038, len: 2.2 },
    { o: s3.tip.clone().multiplyScalar(0.9), d: new THREE.Vector3(-0.55, 0.85, 0.6), rB: 0.065, rT: 0.025, len: 1.9 },
    { o: s3.tip.clone().multiplyScalar(0.98), d: new THREE.Vector3(0.68, 0.78, -0.3), rB: 0.055, rT: 0.02, len: 1.6 },
  ];

  for (const br of branches) {
    const main = makeLimb(br.rT, br.rB, br.len, br.o, br.d, 5);
    parts.push(main.geo);
    // Secondary gnarled twig splitting upward
    const twigDir = br.d.clone().add(new THREE.Vector3((br.d.z) * 0.45, 0.65, (-br.d.x) * 0.45));
    const twig = makeLimb(br.rT * 0.45, br.rT, br.len * 0.58, main.tip.clone().lerp(br.o, 0.32), twigDir, 4);
    parts.push(twig.geo);
  }

  return mergeGeometriesSimple(parts);
}

function createPineTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.22, 2.5, 5);
  trunk.translate(0, 1.25, 0);
  parts.push(trunk);

  const tiers = [
    { r: 1.5, h: 2.8, y: 3.0 },
    { r: 1.15, h: 2.5, y: 4.5 },
    { r: 0.75, h: 2.1, y: 5.9 },
  ];
  for (const t of tiers) {
    const cone = new THREE.ConeGeometry(t.r, t.h, 6);
    cone.translate(0, t.y, 0);
    parts.push(cone);
  }
  return mergeGeometriesSimple(parts);
}

function createRockSpikeGeometry(): THREE.BufferGeometry {
  // Asymmetric, canted megalithic basalt slab cluster (inspired by Rocky Spiked Landscape.jpg)
  const parts: THREE.BufferGeometry[] = [];

  const mainSlab = new THREE.CylinderGeometry(0.35, 1.95, 9.5, 5, 2);
  mainSlab.scale(1.45, 1.0, 0.68);
  mainSlab.translate(0, 4.2, 0);
  const pos = mainSlab.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Sweep the top obliquely like a jutting tectonic shard
    const sweep = (y / 9.5) * 1.9;
    const jitter = Math.sin(i * 12.9898) * 0.28;
    pos.setXYZ(i, x + sweep + jitter, y, z - jitter * 0.6);
  }
  mainSlab.computeVertexNormals();
  parts.push(mainSlab);

  // Flanking secondary jagged buttress shard
  const shardA = new THREE.ConeGeometry(1.15, 5.4, 5, 1);
  shardA.scale(1.25, 1.0, 0.72);
  shardA.translate(0, 2.2, 0);
  shardA.rotateZ(-0.34);
  shardA.translate(-1.2, 0, 0.5);
  shardA.computeVertexNormals();
  parts.push(shardA);

  // Low counter-shard anchoring the opposite flank
  const shardB = new THREE.ConeGeometry(0.95, 3.8, 4, 1);
  shardB.translate(0, 1.5, 0);
  shardB.rotateZ(0.28);
  shardB.rotateY(0.9);
  shardB.translate(1.35, 0, -0.45);
  shardB.computeVertexNormals();
  parts.push(shardB);

  return mergeGeometriesSimple(parts);
}

export function createSharedPropAssets(): SharedPropAssets {
  const textures = createProceduralTextures();

  return {
    textures,
    grassGeo: createRedGrassGeometry(),
    grassMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#962820'),
      roughness: 0.9,
      metalness: 0.04,
    }),
    deadTreeGeo: createDeadTreeGeometry(),
    deadTreeMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6b5a52'),
      map: textures.barkAlbedo,
      normalMap: textures.barkNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: textures.barkRoughness,
      roughness: 0.96,
      metalness: 0.02,
    }),
    pineTreeGeo: createPineTreeGeometry(),
    pineTreeMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1d2b1f'),
      roughness: 0.9,
      metalness: 0.02,
    }),
    spikeGeo: createRockSpikeGeometry(),
    spikeMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7a7c84'),
      map: textures.rockAlbedo,
      normalMap: textures.rockNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: textures.rockRoughness,
      roughness: 0.9,
      metalness: 0.1,
      flatShading: true,
    }),
    stakeGeo: new THREE.CylinderGeometry(0.05, 0.08, 1.5, 4),
    stakeMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7a6252'),
      map: textures.barkAlbedo,
      normalMap: textures.barkNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: textures.barkRoughness,
      roughness: 0.94,
    }),
    stoneMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9c948c'),
      map: textures.stoneAlbedo,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: textures.stoneRoughness,
      roughness: 0.9,
      metalness: 0.08,
      flatShading: true,
    }),
    beaconMat: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff8c38'),
      transparent: true,
      opacity: 0.72,
    }),
    glowCoreMat: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff2e1f'),
    }),
  };
}
