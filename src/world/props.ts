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

function createDeadTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Main blasted trunk
  const trunk = new THREE.CylinderGeometry(0.14, 0.32, 6.2, 6);
  trunk.translate(0, 3.0, 0);
  parts.push(trunk);

  // Broken jagged branches
  const b1 = new THREE.CylinderGeometry(0.05, 0.13, 2.6, 5);
  b1.translate(0, 1.3, 0);
  b1.rotateZ(0.65);
  b1.rotateY(0.4);
  b1.translate(0, 3.6, 0);
  parts.push(b1);

  const b2 = new THREE.CylinderGeometry(0.04, 0.11, 2.2, 5);
  b2.translate(0, 1.1, 0);
  b2.rotateZ(-0.72);
  b2.rotateY(2.2);
  b2.translate(0, 4.2, 0);
  parts.push(b2);

  const b3 = new THREE.CylinderGeometry(0.03, 0.08, 1.6, 4);
  b3.translate(0, 0.8, 0);
  b3.rotateX(0.55);
  b3.translate(0, 4.9, 0);
  parts.push(b3);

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
  const g = new THREE.ConeGeometry(1.15, 7.5, 5, 1);
  g.translate(0, 3.5, 0);
  // Slightly perturb vertices for jagged fractured basalt look
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > 0.2 && y < 7.0) {
      const jitter = Math.sin(i * 12.9898) * 0.22;
      pos.setXYZ(i, x + jitter, y, z - jitter * 0.8);
    }
  }
  g.computeVertexNormals();
  return g;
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
      color: new THREE.Color('#24201f'),
      bumpMap: textures.barkBump,
      bumpScale: 0.16,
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
      color: new THREE.Color('#3e4147'),
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.35,
      roughness: 0.88,
      metalness: 0.1,
      flatShading: true,
    }),
    stakeGeo: new THREE.CylinderGeometry(0.05, 0.08, 1.5, 4),
    stakeMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#403228'),
      bumpMap: textures.barkBump,
      bumpScale: 0.12,
      roughness: 0.94,
    }),
    stoneMat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#5a5450'),
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.28,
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
