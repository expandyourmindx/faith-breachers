import * as THREE from 'three';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

export interface SharedPropAssets {
  textures: ProceduralTextureSet;
  grassGeo: THREE.BufferGeometry;
  mossGeo: THREE.BufferGeometry;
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

function mergeGeometriesSimple(geos: THREE.BufferGeometry[], includeColors = false): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = includeColors ? new Float32Array(totalVerts * 3) : null;
  const indices = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    positions.set(pos.array as Float32Array, vOffset * 3);
    if (norm) {
      normals.set(norm.array as Float32Array, vOffset * 3);
    }
    if (uv) {
      uvs.set(uv.array as Float32Array, vOffset * 2);
    }
    if (colors) {
      if (col) {
        colors.set(col.array as Float32Array, vOffset * 3);
      } else {
        for (let i = 0; i < pos.count * 3; i++) colors[vOffset * 3 + i] = 1;
      }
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
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function paintGeometry(geo: THREE.BufferGeometry, bottomColor: THREE.Color, topColor: THREE.Color, yMin: number, yMax: number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const span = Math.max(0.001, yMax - yMin);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - yMin) / span));
    c.copy(bottomColor).lerp(topColor, t);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** A low cushion of heather: leaves pointing out of a dome, dark inside and rust red at the tips. */
function createMossGeometry(): THREE.BufferGeometry {
  const LEAVES = 64;
  const pos: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const cols: number[] = [];
  const root = new THREE.Color('#2a0a0a');
  const tips = ['#7c1f1a', '#8a2a1c', '#64181a', '#a04a26', '#7d2219'].map((c) => new THREE.Color(c));
  for (let i = 0; i < LEAVES; i++) {
    const k = (i + 0.5) / LEAVES;
    const a = i * 2.39996;
    const up = 1 - k * 0.94;
    const flat = Math.sqrt(1 - up * up);
    const out = new THREE.Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat);
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const from = new THREE.Vector3(out.x * 0.5, up * 0.12 - 0.02, out.z * 0.5);
    const reach = 0.17 + 0.17 * Math.sin(i * 12.9) ** 2;
    const tip = from.clone().addScaledVector(out, reach);
    tip.y += 0.05;
    const w = 0.032 + 0.012 * Math.sin(i * 7.7);
    for (const [p, c] of [[from.clone().addScaledVector(side, -w), root], [from.clone().addScaledVector(side, w), root], [tip, tips[i % tips.length]]] as const) {
      pos.push(p.x, p.y, p.z);
      // Lit like the ground it grows on, or half of the leaves would be black
      normal.push(out.x * 0.35, 0.94, out.z * 0.35);
      cols.push(c.r, c.g, c.b);
    }
    uv.push(0, 0, 1, 0, 0.5, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return geo;
}

function createRedGrassGeometry(): THREE.BufferGeometry {
  // Slender, wind-bent arching crimson grass blades (replaces chunky red cones)
  const blades: THREE.BufferGeometry[] = [];
  const rootCol = new THREE.Color('#3b0e0b');
  const tipCol = new THREE.Color('#a63226');
  const bladeCount = 6;
  const segs = 3;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + Math.sin(b * 4.1) * 0.3;
    const height = 0.55 + (Math.sin(b * 2.7) * 0.5 + 0.5) * 0.45;
    const baseWidth = 0.042;
    const lean = 0.22 + (Math.cos(b * 3.3) * 0.5 + 0.5) * 0.24;
    const radialOff = 0.04 + (b % 3) * 0.05;

    const verts: number[] = [];
    const uvs: number[] = [];
    const cols: number[] = [];
    const idx: number[] = [];
    const c = new THREE.Color();

    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const sideX = -dirZ;
    const sideZ = dirX;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = baseWidth * (1 - t * 0.92);
      const y = t * height;
      const bend = t * t * lean;
      const cx = dirX * (radialOff + bend);
      const cz = dirZ * (radialOff + bend);

      verts.push(cx - sideX * w, y, cz - sideZ * w);
      verts.push(cx + sideX * w, y, cz + sideZ * w);
      uvs.push(0, t, 1, t);

      c.copy(rootCol).lerp(tipCol, t);
      cols.push(c.r, c.g, c.b, c.r, c.g, c.b);

      if (s < segs) {
        const i = s * 2;
        idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    blades.push(g);
  }
  return mergeGeometriesSimple(blades, true);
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
  // Bleak, wind-beaten WW1 conifer with flared roots, crooked bark trunk, broken lower limbs,
  // and 6 deeply serrated, drooping bough tiers (vertex-colored in 1 draw call).
  const parts: THREE.BufferGeometry[] = [];
  const barkDark = new THREE.Color('#2a201b');
  const barkMid = new THREE.Color('#47382f');
  const needleInner = new THREE.Color('#131b14');
  const needleOuter = new THREE.Color('#2f4430');

  // 1. Anchoring root buttresses
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    const root = makeLimb(
      0.11,
      0.24,
      0.95,
      new THREE.Vector3(Math.cos(a) * 0.34, -0.18, Math.sin(a) * 0.34),
      new THREE.Vector3(-Math.cos(a) * 0.42, 0.88, -Math.sin(a) * 0.42),
      5
    );
    parts.push(paintGeometry(root.geo, barkDark, barkMid, -0.2, 0.8));
  }

  // 2. Slightly crooked multi-segment trunk
  const t1 = makeLimb(0.18, 0.28, 2.7, new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.04, 1.0, 0.02), 6);
  const t2 = makeLimb(0.11, 0.18, 2.8, t1.tip, new THREE.Vector3(-0.06, 1.0, 0.03), 6);
  const t3 = makeLimb(0.045, 0.11, 2.6, t2.tip, new THREE.Vector3(0.04, 1.0, -0.04), 5);
  parts.push(
    paintGeometry(t1.geo, barkDark, barkMid, 0, 2.7),
    paintGeometry(t2.geo, barkDark, barkMid, 2.5, 5.4),
    paintGeometry(t3.geo, barkDark, barkMid, 5.2, 8.0)
  );

  // 3. Exposed broken dead lower limbs beneath the foliage canopy
  const deadLimbs: Array<{ o: THREE.Vector3; d: THREE.Vector3; rB: number; len: number }> = [
    { o: new THREE.Vector3(0.05, 1.45, 0.02), d: new THREE.Vector3(0.9, -0.15, 0.35), rB: 0.065, len: 1.05 },
    { o: new THREE.Vector3(0.02, 1.9, -0.03), d: new THREE.Vector3(-0.85, -0.08, -0.45), rB: 0.06, len: 1.15 },
    { o: new THREE.Vector3(-0.02, 2.25, 0.04), d: new THREE.Vector3(0.25, -0.12, -0.92), rB: 0.05, len: 0.9 },
  ];
  for (const dl of deadLimbs) {
    const limb = makeLimb(0.015, dl.rB, dl.len, dl.o, dl.d, 4);
    parts.push(paintGeometry(limb.geo, barkDark, barkMid, dl.o.y - 0.3, dl.o.y + 0.4));
  }

  // 4. Six ragged, asymmetric, drooping conifer bough skirts (replaces smooth stacked cones)
  const tiers = [
    { y: 2.35, r: 2.05, h: 1.55, seed: 1.1, leanX: 0.06, leanZ: -0.03 },
    { y: 3.35, r: 1.78, h: 1.5, seed: 2.4, leanX: -0.05, leanZ: 0.05 },
    { y: 4.35, r: 1.48, h: 1.45, seed: 3.7, leanX: 0.04, leanZ: 0.06 },
    { y: 5.3, r: 1.18, h: 1.38, seed: 5.2, leanX: -0.06, leanZ: -0.04 },
    { y: 6.18, r: 0.88, h: 1.25, seed: 6.8, leanX: 0.03, leanZ: -0.05 },
    { y: 6.95, r: 0.56, h: 1.2, seed: 8.3, leanX: 0.02, leanZ: 0.03 },
  ];

  const radialSegs = 14;
  for (const tier of tiers) {
    const cone = new THREE.ConeGeometry(tier.r, tier.h, radialSegs, 2);
    const pos = cone.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const rad = Math.hypot(x, z);
      const normY = (y + tier.h * 0.5) / tier.h; // 0 = bottom rim, 1 = peak

      if (rad > 0.02) {
        const ang = Math.atan2(z, x);
        // Deep alternating bough notches so silhouette reads like individual branches
        const boughWave = Math.sin(ang * 7 + tier.seed) * 0.28 + Math.cos(ang * 3 - tier.seed * 1.4) * 0.16;
        const microJit = Math.sin(ang * 13 + tier.seed * 2.1) * 0.08;
        const rScale = Math.max(0.45, 1.0 + (boughWave + microJit) * (1 - normY * 0.65));
        x *= rScale;
        z *= rScale;

        // Heavy organic droop at outer tips
        const droop = (1 - normY) * (0.28 + Math.max(0, boughWave) * 0.55) * (tier.r * 0.32);
        y -= droop;

        // Slight wind-beaten asymmetry
        x += tier.leanX * (1 - normY);
        z += tier.leanZ * (1 - normY);
      }

      pos.setXYZ(i, x, y, z);

      // Shade inner underside dark charcoal-olive, outer tips lighter mossy pine
      const edgeT = Math.min(1, (rad / tier.r) * 0.85 + normY * 0.25);
      c.copy(needleInner).lerp(needleOuter, edgeT);
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }

    cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    cone.rotateY(tier.seed * 0.9);
    cone.translate(tier.leanX * 0.5, tier.y, tier.leanZ * 0.5);
    cone.computeVertexNormals();
    parts.push(cone);
  }

  return mergeGeometriesSimple(parts, true);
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
    mossGeo: createMossGeometry(),
    grassMat: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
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
      vertexColors: true,
      bumpMap: textures.barkRoughness,
      bumpScale: 0.14,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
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
