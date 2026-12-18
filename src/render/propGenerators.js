import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Deterministic 32-bit PRNG (Mulberry32) so every client generates identical props.
 */
export function createPropRng(seed = 1) {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  if (s === 0) s = 1;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
  };
}

function hashVec3(x, y, z, seed = 0) {
  const ix = Math.round(x * 1000);
  const iy = Math.round(y * 1000);
  const iz = Math.round(z * 1000);
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Prepares a BufferGeometry for flat-shaded vertex-colored merging.
 * Shared vertices (by position) receive identical jitter so meshes stay watertight.
 */
export function bakePart(
  srcGeom,
  {
    color = '#888888',
    pos = [0, 0, 0],
    rot = [0, 0, 0],
    scale = [1, 1, 1],
    jitter = 0,
    jitterSeed = 0,
    colorVar = 0.06,
    faceVar = 0.04,
    rng = null,
  } = {}
) {
  let g = srcGeom.index ? srcGeom.toNonIndexed() : srcGeom.clone();
  if (g.attributes.uv) g.deleteAttribute('uv');

  if (jitter > 0) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const jx = (hashVec3(vx, vy, vz, jitterSeed + 11) - 0.5) * 2 * jitter;
      const jy = (hashVec3(vx, vy, vz, jitterSeed + 29) - 0.5) * 2 * jitter;
      const jz = (hashVec3(vx, vy, vz, jitterSeed + 47) - 0.5) * 2 * jitter;
      p.setXYZ(i, vx + jx, vy + jy, vz + jz);
    }
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'YXZ'));
  m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(scale[0], scale[1], scale[2]));
  g.applyMatrix4(m);
  g.computeVertexNormals();

  const baseCol = new THREE.Color(color);
  const partShift = rng ? (rng.next() - 0.5) * 2 * colorVar : 0;
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 3) {
    const fShift = rng ? (rng.next() - 0.5) * 2 * faceVar : 0;
    const r = Math.min(1, Math.max(0, baseCol.r + partShift + fShift));
    const gr = Math.min(1, Math.max(0, baseCol.g + partShift + fShift));
    const b = Math.min(1, Math.max(0, baseCol.b + partShift + fShift));
    for (let k = 0; k < 3; k++) {
      const idx = (i + k) * 3;
      colors[idx] = r;
      colors[idx + 1] = gr;
      colors[idx + 2] = b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function mergeBakedParts(parts) {
  if (!parts.length) return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

export function countGeometryTriangles(geom) {
  if (!geom) return 0;
  if (geom.index) return Math.floor(geom.index.count / 3);
  const pos = geom.attributes?.position;
  return pos ? Math.floor(pos.count / 3) : 0;
}

export function countObjectStats(obj) {
  let triangles = 0;
  let drawCalls = 0;
  obj.traverse((child) => {
    if (child.isMesh && child.geometry) {
      drawCalls += child.isInstancedMesh ? 1 : 1;
      triangles += countGeometryTriangles(child.geometry);
    }
  });
  return { triangles, drawCalls };
}

function makeStandardMaterial(opts = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.88,
    metalness: opts.metalness ?? 0.06,
    flatShading: true,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissive ? 0.42 : 0,
  });
}

function makeBasaltPalette(rng) {
  return rng.pick(['#2d3036', '#383b42', '#423d3a', '#4d3a32', '#33363d']);
}

function makeStonePalette(rng) {
  return rng.pick(['#a8a195', '#969084', '#b8b0a3', '#847e74', '#756f66']);
}

function makeSandbagPalette(rng) {
  return rng.pick(['#a8966e', '#998762', '#8c7a56', '#b3a178', '#7e6f4f']);
}

// ---------------------------------------------------------------------------
// 1. SHARD SPIRE (Hero Landform)
// ---------------------------------------------------------------------------
export function buildShardSpireGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const segCount = isDist ? 3 : Math.max(3, Math.min(6, Math.round(params.segments ?? 5)));
  const sides = isDist ? 5 : Math.max(5, Math.min(7, Math.round(params.sides ?? 6)));
  const height = params.height ?? 28;
  const baseRadius = params.baseRadius ?? 3.8;
  const leanDeg = params.leanDeg ?? 14;
  const twistDeg = params.twistDeg ?? 22;
  const jaggedness = isDist ? (params.jaggedness ?? 0.28) * 0.4 : (params.jaggedness ?? 0.28);
  const offsetAmount = params.offsetAmount ?? 0.55;
  const tipChip = params.tipChip ?? 0.65;

  const leanRad = (leanDeg * Math.PI) / 180;
  const leanAz = rng.range(0, Math.PI * 2);
  const dirX = Math.cos(leanAz);
  const dirZ = Math.sin(leanAz);

  const parts = [];
  const segH = height / segCount;
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curYaw = rng.range(0, Math.PI * 2);

  for (let i = 0; i < segCount; i++) {
    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    const rBottom = baseRadius * Math.pow(1 - t0 * 0.78, 0.85) * rng.range(0.92, 1.08);
    const isTop = i === segCount - 1;
    const rTop = isTop
      ? Math.max(0.12, baseRadius * 0.14 * (1 - tipChip * 0.5))
      : baseRadius * Math.pow(1 - t1 * 0.78, 0.85) * rng.range(0.9, 1.08);

    const h = segH * rng.range(0.96, 1.16);
    const geom = new THREE.CylinderGeometry(rTop, rBottom, h, sides, 1);
    geom.translate(0, h * 0.5, 0);

    // Chip the top segment diagonally
    if (isTop && tipChip > 0.1) {
      const pos = geom.attributes.position;
      const chipAngle = rng.range(0, Math.PI * 2);
      const cx = Math.cos(chipAngle);
      const cz = Math.sin(chipAngle);
      for (let v = 0; v < pos.count; v++) {
        const py = pos.getY(v);
        if (py > h * 0.55) {
          const px = pos.getX(v);
          const pz = pos.getZ(v);
          const dot = px * cx + pz * cz;
          if (dot > 0) {
            pos.setY(v, py - dot * tipChip * 1.4);
          }
        }
      }
    }

    const stepLean = leanRad * (0.4 + t0 * 0.85);
    const rotX = dirZ * stepLean + rng.range(-0.04, 0.04);
    const rotZ = -dirX * stepLean + rng.range(-0.04, 0.04);
    const segEuler = new THREE.Euler(rotX, curYaw, rotZ, 'YXZ');

    parts.push(
      bakePart(geom, {
        color: makeBasaltPalette(rng),
        pos: [curX, curY, curZ],
        rot: [rotX, curYaw, rotZ],
        scale: [1, 1, rng.range(0.76, 0.96)],
        jitter: jaggedness * rBottom * 0.42,
        jitterSeed: seed * 31 + i * 17,
        colorVar: 0.07,
        rng,
      })
    );
    geom.dispose();

    const tipOffset = new THREE.Vector3(0, h * 0.78, 0).applyEuler(segEuler);
    const jitterOff = Math.min(rTop * 0.25, offsetAmount * rBottom * 0.22);
    curX += tipOffset.x + rng.range(-jitterOff, jitterOff);
    curY += tipOffset.y;
    curZ += tipOffset.z + rng.range(-jitterOff, jitterOff);
    curYaw += ((twistDeg * Math.PI) / 180) * rng.range(0.6, 1.3);
  }

  // Base anchor shards
  if (!isDist) {
    const skirtCount = rng.int(3, 5);
    for (let s = 0; s < skirtCount; s++) {
      const a = (s / skirtCount) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const dist = baseRadius * rng.range(0.75, 1.25);
      const sh = height * rng.range(0.14, 0.28);
      const sr = baseRadius * rng.range(0.28, 0.46);
      const g = new THREE.ConeGeometry(sr, sh, 5);
      g.translate(0, sh * 0.5, 0);
      parts.push(
        bakePart(g, {
          color: makeBasaltPalette(rng),
          pos: [Math.cos(a) * dist, -0.2, Math.sin(a) * dist],
          rot: [Math.sin(a) * rng.range(0.2, 0.45), rng.range(0, 6), -Math.cos(a) * rng.range(0.2, 0.45)],
          jitter: jaggedness * sr * 0.35,
          jitterSeed: seed * 97 + s,
          rng,
        })
      );
      g.dispose();
    }
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 2. BASALT COLUMN GROUP (Hero Landform)
// ---------------------------------------------------------------------------
export function buildBasaltColumnGroupGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const count = isDist ? 5 : Math.max(4, Math.min(16, Math.round(params.columnCount ?? 9)));
  const maxHeight = params.height ?? 11;
  const colRadius = params.columnRadius ?? 1.05;
  const bevelAmount = params.bevelAmount ?? 0.35;
  const toppledCount = isDist ? 0 : Math.max(0, Math.min(6, Math.round(params.toppledCount ?? 3)));

  const parts = [];
  const placed = [];

  for (let i = 0; i < count; i++) {
    let cx = 0;
    let cz = 0;
    if (i > 0) {
      const ring = i < 7 ? 1 : 2;
      const angle = ((i - 1) / 6) * Math.PI * 2 + ring * 0.45 + rng.range(-0.18, 0.18);
      const dist = colRadius * (ring === 1 ? 1.85 : 3.35) * rng.range(0.92, 1.12);
      cx = Math.cos(angle) * dist;
      cz = Math.sin(angle) * dist;
    }
    const tierFactor = i === 0 ? 1.0 : Math.max(0.28, 1.0 - (i / count) * 0.65 + rng.range(-0.15, 0.15));
    const h = maxHeight * tierFactor;
    const r = colRadius * rng.range(0.86, 1.12);
    placed.push({ cx, cz, h, r });

    const bodyH = isDist ? h : Math.max(0.5, h - r * bevelAmount);
    const body = new THREE.CylinderGeometry(r * 0.98, r, bodyH, 6);
    body.translate(0, bodyH * 0.5, 0);
    const yaw = rng.range(0, Math.PI / 3);
    const tiltX = rng.range(-0.04, 0.04);
    const tiltZ = rng.range(-0.04, 0.04);
    const colHex = makeBasaltPalette(rng);

    parts.push(
      bakePart(body, {
        color: colHex,
        pos: [cx, 0, cz],
        rot: [tiltX, yaw, tiltZ],
        jitter: isDist ? 0 : 0.04,
        jitterSeed: seed * 13 + i,
        rng,
      })
    );
    body.dispose();

    // Beveled / broken cap
    if (!isDist) {
      const capH = r * bevelAmount * rng.range(0.7, 1.5);
      const cap = new THREE.CylinderGeometry(r * 0.72, r * 0.98, capH, 6);
      cap.translate(0, capH * 0.5, 0);
      // Fracture one side of the top
      if (rng.chance(0.65)) {
        const pos = cap.attributes.position;
        const fx = rng.range(-1, 1);
        const fz = rng.range(-1, 1);
        for (let v = 0; v < pos.count; v++) {
          if (pos.getY(v) > capH * 0.5) {
            const slope = (pos.getX(v) * fx + pos.getZ(v) * fz) * 0.35;
            pos.setY(v, Math.max(0.05, pos.getY(v) + slope));
          }
        }
      }
      parts.push(
        bakePart(cap, {
          color: '#3f4248',
          pos: [cx, bodyH - 0.02, cz],
          rot: [tiltX, yaw, tiltZ],
          rng,
        })
      );
      cap.dispose();
    }
  }

  // Toppled column segments at the base
  for (let t = 0; t < toppledCount; t++) {
    const a = rng.range(0, Math.PI * 2);
    const dist = colRadius * rng.range(2.6, 4.4);
    const segLen = colRadius * rng.range(1.6, 2.8);
    const segR = colRadius * rng.range(0.65, 0.9);
    const seg = new THREE.CylinderGeometry(segR, segR * 0.95, segLen, 6);
    parts.push(
      bakePart(seg, {
        color: makeBasaltPalette(rng),
        pos: [Math.cos(a) * dist, segR * 0.65, Math.sin(a) * dist],
        rot: [Math.PI * 0.5 + rng.range(-0.22, 0.22), rng.range(0, Math.PI * 2), rng.range(-0.2, 0.2)],
        jitter: 0.03,
        jitterSeed: seed * 53 + t,
        rng,
      })
    );
    seg.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 3. RIDGE CROWN STRIP (Hero Landform)
// ---------------------------------------------------------------------------
export function buildRidgeCrownStripGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const spikeCount = isDist ? 6 : Math.max(4, Math.min(16, Math.round(params.spikeCount ?? 9)));
  const length = params.length ?? 24;
  const height = params.height ?? 10;
  const width = params.width ?? 4.2;
  const leanDeg = params.leanDeg ?? 18;

  const parts = [];
  // Spine plinth
  const plinth = new THREE.BoxGeometry(length * 0.96, height * 0.16, width * 0.85);
  plinth.translate(0, height * 0.08, 0);
  parts.push(
    bakePart(plinth, {
      color: '#25262b',
      jitter: isDist ? 0 : 0.25,
      jitterSeed: seed * 7,
      rng,
    })
  );
  plinth.dispose();

  const leanRad = (leanDeg * Math.PI) / 180;
  for (let i = 0; i < spikeCount; i++) {
    const t = spikeCount === 1 ? 0.5 : i / (spikeCount - 1);
    const env = Math.sin(t * Math.PI) * 0.55 + 0.45;
    const x = (t - 0.5) * length * 0.9 + rng.range(-0.4, 0.4);
    const z = rng.range(-width * 0.18, width * 0.18);
    const sh = height * env * rng.range(0.65, 1.25);
    const sr = (length / spikeCount) * rng.range(0.45, 0.72);
    const cone = new THREE.ConeGeometry(sr, sh, isDist ? 4 : 5);
    cone.translate(0, sh * 0.5, 0);

    parts.push(
      bakePart(cone, {
        color: makeBasaltPalette(rng),
        pos: [x, height * 0.05, z],
        rot: [rng.range(-0.18, 0.18), rng.range(0, Math.PI), leanRad * rng.range(0.5, 1.3) * (rng.chance(0.8) ? 1 : -1)],
        scale: [1, 1, rng.range(0.65, 0.95)],
        jitter: isDist ? 0 : sr * 0.18,
        jitterSeed: seed * 41 + i,
        rng,
      })
    );
    cone.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 4. TEMPLE FRONT (Monumental Ancient)
// ---------------------------------------------------------------------------
export function buildTempleFrontGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const width = params.width ?? 24;
  const height = params.height ?? 32;
  const depth = params.depth ?? 10;
  const colCount = isDist ? 4 : Math.max(4, Math.min(8, Math.round(params.columnCount ?? 6)));
  const brokenCols = isDist ? 1 : Math.max(0, Math.min(colCount - 1, Math.round(params.brokenColumns ?? 2)));
  const pedimentDamage = params.pedimentDamage ?? 0.45;

  const parts = [];
  const podiumH = height * 0.1;
  const colH = height * 0.68;
  const entabH = height * 0.11;
  const pedH = height * 0.14;

  // Stepped podium
  const podium = new THREE.BoxGeometry(width, podiumH, depth);
  podium.translate(0, podiumH * 0.5, 0);
  parts.push(bakePart(podium, { color: '#8a8378', jitter: isDist ? 0 : 0.12, jitterSeed: seed + 1, rng }));
  podium.dispose();

  // Human-scale front steps (make 2m player feel tiny)
  if (!isDist) {
    const steps = 6;
    const stepW = width * 0.55;
    for (let s = 0; s < steps; s++) {
      const sh = podiumH / steps;
      const sd = 0.65;
      const stepG = new THREE.BoxGeometry(stepW - s * 0.35, sh, sd * (steps - s));
      parts.push(
        bakePart(stepG, {
          color: makeStonePalette(rng),
          pos: [0, sh * (s + 0.5), depth * 0.5 + (steps - s) * sd * 0.5 - 0.3],
          rng,
        })
      );
      stepG.dispose();
    }
  }

  // Dark inner cella wall + human-scale doorway
  const wallG = new THREE.BoxGeometry(width * 0.72, colH * 0.92, depth * 0.38);
  wallG.translate(0, podiumH + colH * 0.46, -depth * 0.18);
  parts.push(bakePart(wallG, { color: '#5c574f', jitter: isDist ? 0 : 0.1, jitterSeed: seed + 3, rng }));
  wallG.dispose();

  const doorG = new THREE.BoxGeometry(2.4, 3.8, 1.4);
  doorG.translate(0, podiumH + 1.9, depth * 0.02);
  parts.push(bakePart(doorG, { color: '#141518', colorVar: 0, faceVar: 0, rng }));
  doorG.dispose();

  // Choose which columns are broken/fallen
  const brokenIndices = new Set();
  for (let b = 0; b < brokenCols; b++) {
    brokenIndices.add(rng.int(0, colCount - 1));
  }

  const colSpan = width * 0.84;
  const colZ = depth * 0.32;
  const colR = Math.min(1.35, (colSpan / colCount) * 0.32);

  for (let i = 0; i < colCount; i++) {
    const cx = colCount === 1 ? 0 : -colSpan * 0.5 + (i / (colCount - 1)) * colSpan;
    const isBroken = brokenIndices.has(i);
    const intactRatio = isBroken ? rng.range(0.28, 0.58) : 1.0;

    // Column base
    if (!isDist) {
      const baseG = new THREE.BoxGeometry(colR * 2.5, colR * 0.9, colR * 2.5);
      parts.push(bakePart(baseG, { color: '#9c9589', pos: [cx, podiumH + colR * 0.45, colZ], rng }));
      baseG.dispose();
    }

    // Shaft
    const shaftH = colH * intactRatio - (isDist ? 0 : colR * 1.6);
    const shaftG = new THREE.CylinderGeometry(colR * 0.86, colR, Math.max(1.2, shaftH), isDist ? 6 : 8);
    parts.push(
      bakePart(shaftG, {
        color: makeStonePalette(rng),
        pos: [cx, podiumH + (isDist ? 0 : colR * 0.9) + shaftH * 0.5, colZ],
        rot: isBroken ? [rng.range(-0.08, 0.08), 0, rng.range(-0.08, 0.08)] : [0, 0, 0],
        jitter: isDist ? 0 : 0.06,
        jitterSeed: seed + 10 + i,
        rng,
      })
    );
    shaftG.dispose();

    // Capital (if intact)
    if (!isBroken && !isDist) {
      const capG = new THREE.CylinderGeometry(colR * 1.35, colR * 0.88, colR * 0.95, 8);
      parts.push(
        bakePart(capG, {
          color: '#b5aea0',
          pos: [cx, podiumH + colH - colR * 0.48, colZ],
          rng,
        })
      );
      capG.dispose();
    }

    // Fallen drum on the ground for broken columns
    if (isBroken && !isDist) {
      const fallenG = new THREE.CylinderGeometry(colR * 0.9, colR * 0.95, colH * 0.25, 8);
      parts.push(
        bakePart(fallenG, {
          color: makeStonePalette(rng),
          pos: [cx + rng.range(-1.5, 1.5), colR * 0.85, colZ + depth * 0.35 + rng.range(0, 2.5)],
          rot: [Math.PI * 0.5 + rng.range(-0.15, 0.15), rng.range(0, Math.PI), rng.range(-0.15, 0.15)],
          jitter: 0.06,
          jitterSeed: seed + 40 + i,
          rng,
        })
      );
      fallenG.dispose();
    }
  }

  // Entablature
  const entabY = podiumH + colH + entabH * 0.5;
  const entabG = new THREE.BoxGeometry(width * 0.96, entabH, depth * 0.72);
  parts.push(
    bakePart(entabG, {
      color: '#aba496',
      pos: [0, entabY, depth * 0.08],
      jitter: isDist ? 0 : 0.14,
      jitterSeed: seed + 77,
      rng,
    })
  );
  entabG.dispose();

  // Broken triangular pediment (built from stepped/tapered blocks so one side can be collapsed)
  const pedBaseY = podiumH + colH + entabH;
  const pedSlices = isDist ? 3 : 7;
  const sliceW = (width * 0.94) / pedSlices;
  const damageSide = rng.chance(0.5) ? 1 : -1;

  for (let s = 0; s < pedSlices; s++) {
    const t = (s + 0.5) / pedSlices;
    const distFromCenter = Math.abs(t - 0.5) * 2;
    let sliceH = Math.max(0.6, pedH * (1 - distFromCenter));
    const sideSign = t < 0.5 ? -1 : 1;
    if (sideSign === damageSide && distFromCenter > 1 - pedimentDamage * 1.1) {
      if (rng.chance(0.55)) continue;
      sliceH *= rng.range(0.35, 0.65);
    }
    const sx = (t - 0.5) * width * 0.94;
    const pg = new THREE.BoxGeometry(sliceW * 1.04, sliceH, depth * 0.66);
    parts.push(
      bakePart(pg, {
        color: makeStonePalette(rng),
        pos: [sx, pedBaseY + sliceH * 0.5, depth * 0.08],
        jitter: isDist ? 0 : 0.15,
        jitterSeed: seed + 90 + s,
        rng,
      })
    );
    pg.dispose();
  }

  // Rubble blocks at base
  if (!isDist) {
    for (let r = 0; r < 6; r++) {
      const rw = rng.range(0.9, 2.2);
      const rh = rng.range(0.6, 1.4);
      const rd = rng.range(0.8, 1.9);
      const rg = new THREE.BoxGeometry(rw, rh, rd);
      parts.push(
        bakePart(rg, {
          color: makeStonePalette(rng),
          pos: [rng.range(-width * 0.45, width * 0.45), rh * 0.45, depth * 0.55 + rng.range(0.5, 3.5)],
          rot: [rng.range(-0.25, 0.25), rng.range(0, Math.PI), rng.range(-0.25, 0.25)],
          jitter: 0.08,
          jitterSeed: seed + 120 + r,
          rng,
        })
      );
      rg.dispose();
    }
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 5. COLOSSAL ARCH (Monumental Ancient - monumental_arch)
// ---------------------------------------------------------------------------
export function buildColossalArchGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const width = params.width ?? 24;
  const height = params.height ?? 34;
  const depth = params.depth ?? 6.5;
  const courses = isDist ? 3 : Math.max(4, Math.min(10, Math.round(params.blockCourses ?? 7)));
  const rubbleCount = isDist ? 0 : Math.max(0, Math.min(14, Math.round(params.rubbleCount ?? 8)));

  const parts = [];
  const pierW = width * 0.24;
  const pierH = height * 0.62;
  const span = width - pierW * 2;
  const archR = span * 0.5 + pierW * 0.35;
  const courseH = pierH / courses;

  // Two piers built from weathered block courses
  for (const side of [-1, 1]) {
    const px = side * (width * 0.5 - pierW * 0.5);
    // Stepped base plinth
    const plinth = new THREE.BoxGeometry(pierW * 1.24, courseH * 0.9, depth * 1.22);
    parts.push(bakePart(plinth, { color: '#8f887c', pos: [px, courseH * 0.45, 0], rng }));
    plinth.dispose();

    for (let c = 0; c < courses; c++) {
      const cy = courseH * (c + 0.5);
      const cw = pierW * rng.range(0.92, 1.06);
      const cd = depth * rng.range(0.92, 1.06);
      const blk = new THREE.BoxGeometry(cw, courseH * 0.96, cd);
      parts.push(
        bakePart(blk, {
          color: makeStonePalette(rng),
          pos: [px + rng.range(-0.18, 0.18), cy, rng.range(-0.15, 0.15)],
          rot: [0, rng.range(-0.03, 0.03), 0],
          jitter: isDist ? 0 : 0.12,
          jitterSeed: seed * 19 + c * 7 + (side > 0 ? 100 : 0),
          rng,
        })
      );
      blk.dispose();
    }
  }

  // Voussoir arch blocks + cracked keystone
  const voussoirs = isDist ? 5 : 9;
  const archCenterY = pierH;
  for (let v = 0; v < voussoirs; v++) {
    const t = (v + 0.5) / voussoirs;
    const angle = Math.PI * (1 - t); // PI -> 0
    const isKeystone = v === Math.floor(voussoirs / 2);
    const vx = Math.cos(angle) * (span * 0.5 + pierW * 0.28);
    const vy = archCenterY + Math.sin(angle) * (height * 0.28);
    const vw = (archR * Math.PI) / voussoirs * (isKeystone ? 1.15 : 0.96);
    const vh = isKeystone ? height * 0.15 : height * 0.12;
    const vd = isKeystone ? depth * 1.12 : depth * 0.98;

    const vg = new THREE.BoxGeometry(vw, vh, vd);
    parts.push(
      bakePart(vg, {
        color: isKeystone ? '#c2b9aa' : makeStonePalette(rng),
        pos: [vx, vy + (isKeystone ? -0.45 : 0), 0],
        rot: [0, 0, angle - Math.PI * 0.5 + (isKeystone ? 0.06 : 0)],
        jitter: isDist ? 0 : 0.1,
        jitterSeed: seed * 37 + v,
        rng,
      })
    );
    vg.dispose();
  }

  // Broken upper lintel / parapet
  if (!isDist) {
    const topY = archCenterY + height * 0.34;
    for (const side of [-1, 1]) {
      const lw = width * rng.range(0.32, 0.44);
      const lh = height * 0.08;
      const lg = new THREE.BoxGeometry(lw, lh, depth * 0.92);
      parts.push(
        bakePart(lg, {
          color: makeStonePalette(rng),
          pos: [side * (width * 0.5 - lw * 0.5), topY, 0],
          jitter: 0.14,
          jitterSeed: seed + (side > 0 ? 201 : 202),
          rng,
        })
      );
      lg.dispose();
    }
  }

  // Rubble at the base
  for (let r = 0; r < rubbleCount; r++) {
    const side = r % 2 === 0 ? -1 : 1;
    const px = side * (width * 0.5 - pierW * 0.5) + rng.range(-pierW * 0.9, pierW * 0.9);
    const pz = rng.range(-depth * 0.9, depth * 0.9);
    const rw = rng.range(1.1, 2.8);
    const rh = rng.range(0.8, 2.1);
    const rd = rng.range(1.0, 2.4);
    const rg = new THREE.BoxGeometry(rw, rh, rd);
    parts.push(
      bakePart(rg, {
        color: makeStonePalette(rng),
        pos: [px, rh * 0.45, pz],
        rot: [rng.range(-0.3, 0.3), rng.range(0, Math.PI), rng.range(-0.3, 0.3)],
        jitter: 0.1,
        jitterSeed: seed * 61 + r,
        rng,
      })
    );
    rg.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 6. CARVED STATUE (Monumental Ancient - Mega Statues.jpg silhouette)
// ---------------------------------------------------------------------------
export function buildCarvedStatueGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const height = params.height ?? 36;
  const shoulderWidth = params.shoulderWidth ?? 13.5;
  const headTiltDeg = params.headTiltDeg ?? 10;
  const hunch = params.hunch ?? 0.35;

  const parts = [];
  const plinthH = height * 0.12;
  const bodyH = height * 0.68;

  // Monolithic stepped plinth with human-scale altar/steps at front
  const plinthG = new THREE.CylinderGeometry(shoulderWidth * 0.56, shoulderWidth * 0.68, plinthH, 6);
  parts.push(
    bakePart(plinthG, {
      color: '#3a302b',
      pos: [0, plinthH * 0.5, 0],
      jitter: isDist ? 0 : 0.2,
      jitterSeed: seed + 1,
      rng,
    })
  );
  plinthG.dispose();

  if (!isDist) {
    for (let s = 0; s < 4; s++) {
      const sg = new THREE.BoxGeometry(4.2 - s * 0.5, 0.65, 1.4);
      parts.push(
        bakePart(sg, {
          color: '#52453d',
          pos: [0, 0.32 + s * 0.65, shoulderWidth * 0.62 - s * 0.45],
          rng,
        })
      );
      sg.dispose();
    }
  }

  // Towering robed body (tapered monolith)
  const robeG = new THREE.CylinderGeometry(shoulderWidth * 0.48, shoulderWidth * 0.6, bodyH, isDist ? 6 : 8);
  parts.push(
    bakePart(robeG, {
      color: '#4c3c33',
      pos: [0, plinthH + bodyH * 0.5, 0],
      scale: [1, 1, 0.72],
      jitter: isDist ? 0 : 0.28,
      jitterSeed: seed + 7,
      rng,
    })
  );
  robeG.dispose();

  // Hunched massive shoulders
  const shoulderY = plinthH + bodyH * 0.92;
  const shG = new THREE.CylinderGeometry(shoulderWidth * 0.38, shoulderWidth * 0.52, height * 0.14, 6);
  parts.push(
    bakePart(shG, {
      color: '#59463b',
      pos: [0, shoulderY, hunch * 1.2],
      rot: [hunch * 0.3, 0, 0],
      scale: [1, 1, 0.68],
      jitter: isDist ? 0 : 0.22,
      jitterSeed: seed + 15,
      rng,
    })
  );
  shG.dispose();

  // Clasped forearms / hands at chest
  if (!isDist) {
    for (const side of [-1, 1]) {
      const armG = new THREE.BoxGeometry(shoulderWidth * 0.18, height * 0.18, shoulderWidth * 0.22);
      parts.push(
        bakePart(armG, {
          color: '#634f43',
          pos: [side * shoulderWidth * 0.16, shoulderY - height * 0.11, shoulderWidth * 0.32],
          rot: [-0.35, side * 0.25, side * 0.38],
          jitter: 0.12,
          jitterSeed: seed + 25 + side,
          rng,
        })
      );
      armG.dispose();
    }
  }

  // Deep Hood + Recessed Gaunt Skull Face
  const headY = shoulderY + height * 0.11;
  const tiltRad = ((headTiltDeg * Math.PI) / 180) * (rng.chance(0.5) ? 1 : -1);
  const hoodG = new THREE.ConeGeometry(shoulderWidth * 0.27, height * 0.2, 6);
  parts.push(
    bakePart(hoodG, {
      color: '#3f312a',
      pos: [0, headY, hunch * 1.8],
      rot: [0.22 + hunch * 0.2, 0, tiltRad],
      scale: [0.95, 1, 1.15],
      jitter: isDist ? 0 : 0.16,
      jitterSeed: seed + 33,
      rng,
    })
  );
  hoodG.dispose();

  // Dark hood recess + skull/brow plane
  const recessG = new THREE.BoxGeometry(shoulderWidth * 0.22, height * 0.09, shoulderWidth * 0.16);
  parts.push(
    bakePart(recessG, {
      color: '#141113',
      pos: [0, headY - height * 0.02, hunch * 1.8 + shoulderWidth * 0.16],
      rot: [0.18, 0, tiltRad],
      colorVar: 0,
      faceVar: 0,
      rng,
    })
  );
  recessG.dispose();

  if (!isDist) {
    const faceG = new THREE.OctahedronGeometry(shoulderWidth * 0.11, 0);
    parts.push(
      bakePart(faceG, {
        color: '#7a6456',
        pos: [0, headY - height * 0.015, hunch * 1.8 + shoulderWidth * 0.21],
        rot: [0.18, 0, tiltRad],
        scale: [0.85, 1.15, 0.7],
        rng,
      })
    );
    faceG.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 7. SANDBAG WALL (Trench War - sandbags)
// ---------------------------------------------------------------------------
function makeSingleBagGeom(w, h, d, sag) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    // Pinch ends slightly and add center sag
    const nx = Math.abs(x) / (w * 0.5);
    const pinch = 1 - nx * 0.22;
    const sagDrop = (1 - nx) * sag * (y > 0 ? -0.15 : 0);
    p.setXYZ(i, x, y * pinch + sagDrop, z * pinch);
  }
  return g;
}

export function buildSandbagWallGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const rows = isDist ? 2 : Math.max(2, Math.min(5, Math.round(params.rows ?? 3)));
  const bagsPerRow = isDist ? 2 : Math.max(2, Math.min(7, Math.round(params.bagsPerRow ?? 4)));
  const bagWidth = params.bagWidth ?? 0.78;
  const bagHeight = params.bagHeight ?? 0.28;
  const bagDepth = params.bagDepth ?? 0.48;
  const sag = params.sag ?? 0.14;
  const variation = params.variation ?? 0.08;

  const parts = [];
  if (isDist) {
    for (let r = 0; r < rows; r++) {
      const rw = (bagsPerRow - r * 0.35) * bagWidth * 0.92;
      const g = new THREE.BoxGeometry(rw, bagHeight, bagDepth * (1 - r * 0.08));
      parts.push(
        bakePart(g, {
          color: makeSandbagPalette(rng),
          pos: [0, bagHeight * (r + 0.5), 0],
          rng,
        })
      );
      g.dispose();
    }
    return mergeBakedParts(parts);
  }

  for (let r = 0; r < rows; r++) {
    const count = Math.max(1, bagsPerRow - Math.floor(r * 0.5));
    const stagger = (r % 2) * bagWidth * 0.46;
    const rowSpan = (count - 1) * bagWidth * 0.95;
    for (let b = 0; b < count; b++) {
      const bx = -rowSpan * 0.5 + b * bagWidth * 0.95 + (r % 2 === 1 ? (b % 2 === 0 ? 0.05 : -0.05) : 0) + stagger * 0.08;
      const by = bagHeight * (r + 0.48) * 0.94;
      const bz = rng.range(-variation, variation) * 0.5;
      const bw = bagWidth * rng.range(0.92, 1.08);
      const bh = bagHeight * rng.range(0.9, 1.1);
      const bd = bagDepth * rng.range(0.9, 1.08);

      const g = makeSingleBagGeom(bw, bh, bd, sag);
      parts.push(
        bakePart(g, {
          color: makeSandbagPalette(rng),
          pos: [bx, by, bz],
          rot: [rng.range(-variation, variation), rng.range(-variation * 1.5, variation * 1.5), rng.range(-variation * 0.8, variation * 0.8)],
          rng,
        })
      );
      g.dispose();
    }
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 8. BARBED WIRE RUN (Trench War - barbed_wire)
// ---------------------------------------------------------------------------
export function buildBarbedWireGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const postCount = isDist ? 3 : Math.max(2, Math.min(6, Math.round(params.postCount ?? 3)));
  const strandCount = isDist ? 2 : Math.max(2, Math.min(5, Math.round(params.strandCount ?? 4)));
  const length = params.length ?? 3.4;
  const height = params.height ?? 1.25;
  const sag = params.sag ?? 0.16;
  const breakChance = params.breakChance ?? 0.25;

  const parts = [];
  const posts = [];

  for (let i = 0; i < postCount; i++) {
    const t = postCount === 1 ? 0.5 : i / (postCount - 1);
    const px = (t - 0.5) * length;
    const pz = rng.range(-0.14, 0.14);
    const leanX = rng.range(-0.18, 0.18);
    const leanZ = rng.range(-0.18, 0.18);
    posts.push({ px, pz });

    // Crossed X-frame knife-rest post
    for (const s of [-1, 1]) {
      const stake = new THREE.BoxGeometry(0.08, height * 1.15, 0.08);
      parts.push(
        bakePart(stake, {
          color: rng.pick(['#543c2a', '#463122', '#614530']),
          pos: [px, height * 0.5, pz],
          rot: [s * 0.42 + leanX, 0, leanZ],
          rng,
        })
      );
      stake.dispose();
    }
  }

  // Strands between posts
  for (let p = 0; p < posts.length - 1; p++) {
    const a = posts[p];
    const b = posts[p + 1];
    const segLen = Math.hypot(b.px - a.px, b.pz - a.pz);
    const yaw = Math.atan2(a.pz - b.pz, b.px - a.px);

    for (let s = 0; s < strandCount; s++) {
      const sy = height * (0.25 + (s / Math.max(1, strandCount - 1)) * 0.65);
      const szOff = (s % 2 === 0 ? 1 : -1) * 0.16;
      const isBroken = !isDist && rng.chance(breakChance);

      if (isBroken) {
        // Dangling broken end from post A
        const halfG = new THREE.BoxGeometry(segLen * 0.42, 0.035, 0.035);
        parts.push(
          bakePart(halfG, {
            color: '#6b3e28',
            pos: [a.px + segLen * 0.16, sy - 0.18, a.pz + szOff],
            rot: [0, yaw, -0.75],
            rng,
          })
        );
        halfG.dispose();
        continue;
      }

      const subSegs = isDist ? 1 : 2;
      for (let k = 0; k < subSegs; k++) {
        const u0 = k / subSegs;
        const u1 = (k + 1) / subSegs;
        const um = (u0 + u1) * 0.5;
        const sagY = Math.sin(um * Math.PI) * sag;
        const slope = Math.cos(um * Math.PI) * sag * (Math.PI / segLen);
        const pieceG = new THREE.BoxGeometry(segLen / subSegs + 0.02, 0.035, 0.035);
        parts.push(
          bakePart(pieceG, {
            color: rng.pick(['#6b3e28', '#7d482d', '#543525']),
            pos: [a.px + (b.px - a.px) * um, sy - sagY, a.pz + (b.pz - a.pz) * um + szOff],
            rot: [0, yaw, -slope],
            rng,
          })
        );
        pieceG.dispose();
      }
      // Barb tick at center of span
      if (!isDist) {
        const barb = new THREE.TetrahedronGeometry(0.06, 0);
        parts.push(
          bakePart(barb, {
            color: '#8c5230',
            pos: [(a.px + b.px) * 0.5, sy - sag, (a.pz + b.pz) * 0.5 + szOff],
            rng,
          })
        );
        barb.dispose();
      }
    }
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 9. MACHINE GUN NEST (Trench War - mg_nest)
// ---------------------------------------------------------------------------
export function buildMgNestGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const radius = params.radius ?? 1.55;
  const wallRows = isDist ? 2 : Math.max(2, Math.min(4, Math.round(params.wallRows ?? 3)));
  const casingCount = isDist ? 0 : Math.max(0, Math.min(20, Math.round(params.casingCount ?? 12)));
  const barrelYawDeg = params.barrelYawDeg ?? 0;

  const parts = [];
  const bagH = 0.25;

  // Horseshoe sandbag ring (open at back -Z)
  if (isDist) {
    const berm = new THREE.CylinderGeometry(radius * 1.15, radius * 1.25, bagH * wallRows, 7, 1, false, -Math.PI * 0.65, Math.PI * 1.3);
    berm.translate(0, bagH * wallRows * 0.5, 0);
    parts.push(bakePart(berm, { color: '#998762', rng }));
    berm.dispose();
  } else {
    for (let r = 0; r < wallRows; r++) {
      const arcBags = 7 - r;
      for (let i = 0; i < arcBags; i++) {
        const t = arcBags === 1 ? 0.5 : i / (arcBags - 1);
        const angle = -Math.PI * 0.62 + t * Math.PI * 1.24; // centered around +Z (0)
        const bx = Math.sin(angle) * radius;
        const bz = Math.cos(angle) * radius;
        const bagG = makeSingleBagGeom(0.88, bagH, 0.46, 0.1);
        parts.push(
          bakePart(bagG, {
            color: makeSandbagPalette(rng),
            pos: [bx, bagH * (r + 0.5) * 0.94, bz],
            rot: [rng.range(-0.06, 0.06), angle + Math.PI * 0.5 + rng.range(-0.08, 0.08), rng.range(-0.05, 0.05)],
            rng,
          })
        );
        bagG.dispose();
      }
    }
  }

  // Heavy MG on a Tripod (pointing toward +Z)
  const gunYaw = (barrelYawDeg * Math.PI) / 180 + rng.range(-0.18, 0.18);
  const gunZ = 0.25;
  const pivotY = 0.92;

  // 3 Tripod legs
  const legAngles = [0, 2.25, -2.25];
  for (const la of legAngles) {
    const a = gunYaw + la;
    const legG = new THREE.CylinderGeometry(0.035, 0.045, 1.05, 5);
    parts.push(
      bakePart(legG, {
        color: '#2b2e33',
        pos: [Math.sin(a) * 0.34, pivotY * 0.48, gunZ + Math.cos(a) * 0.34],
        rot: [Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55],
        rng,
      })
    );
    legG.dispose();
  }

  // Receiver + Water-cooled Barrel Jacket
  const recG = new THREE.BoxGeometry(0.2, 0.22, 0.62);
  parts.push(
    bakePart(recG, {
      color: '#26292e',
      pos: [0, pivotY + 0.08, gunZ],
      rot: [0, gunYaw, 0],
      rng,
    })
  );
  recG.dispose();

  const jacketG = new THREE.CylinderGeometry(0.085, 0.095, 0.95, 7);
  parts.push(
    bakePart(jacketG, {
      color: '#343840',
      pos: [Math.sin(gunYaw) * 0.68, pivotY + 0.1, gunZ + Math.cos(gunYaw) * 0.68],
      rot: [Math.PI * 0.5, gunYaw, 0],
      rng,
    })
  );
  jacketG.dispose();

  // Brass ammo box + wooden crate
  if (!isDist) {
    const ammoG = new THREE.BoxGeometry(0.28, 0.22, 0.18);
    parts.push(
      bakePart(ammoG, {
        color: '#8c6b2d',
        pos: [0.24, pivotY + 0.04, gunZ],
        rot: [0, gunYaw, 0],
        rng,
      })
    );
    ammoG.dispose();

    const crateG = new THREE.BoxGeometry(0.55, 0.36, 0.38);
    parts.push(
      bakePart(crateG, {
        color: '#5c432d',
        pos: [-0.72, 0.18, -0.35],
        rot: [0, 0.42, 0],
        rng,
      })
    );
    crateG.dispose();
  }

  // Piled brass shell casings
  for (let c = 0; c < casingCount; c++) {
    const cx = rng.range(-0.65, 0.75);
    const cz = rng.range(-0.85, 0.15);
    const cy = rng.chance(0.35) ? 0.06 : 0.03;
    const casG = new THREE.CylinderGeometry(0.025, 0.028, 0.14, 5);
    parts.push(
      bakePart(casG, {
        color: rng.pick(['#b5903f', '#9c7830', '#c49d47']),
        pos: [cx, cy, cz],
        rot: [Math.PI * 0.5 + rng.range(-0.2, 0.2), rng.range(0, Math.PI * 2), 0],
        rng,
      })
    );
    casG.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 10. GRAVE CROSS (Trench War - grave_cross)
// ---------------------------------------------------------------------------
export function buildGraveCrossGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const height = params.height ?? 1.55;
  const tiltDeg = params.tiltDeg ?? 12;
  const style = Math.round(params.style ?? 1); // 0=simple, 1=orthodox/double-bar

  const parts = [];
  const tiltRad = (tiltDeg * Math.PI) / 180;
  const rx = rng.range(-tiltRad, tiltRad);
  const rz = rng.range(-tiltRad, tiltRad);
  const col = rng.pick(['#523d2d', '#443326', '#614a37', '#5c5852']);

  // Main post
  const post = new THREE.BoxGeometry(0.11, height, 0.09);
  parts.push(bakePart(post, { color: col, pos: [0, height * 0.48, 0], rot: [rx, 0, rz], rng }));
  post.dispose();

  // Crossbar
  const barW = height * 0.56;
  const bar = new THREE.BoxGeometry(barW, 0.09, 0.08);
  parts.push(bakePart(bar, { color: col, pos: [0, height * 0.72, 0.01], rot: [rx, 0, rz + rng.range(-0.08, 0.08)], rng }));
  bar.dispose();

  if (!isDist && style >= 1) {
    // Lower slanted footrest bar (Orthodox style from Grave Sites.jpg)
    const foot = new THREE.BoxGeometry(barW * 0.72, 0.075, 0.07);
    parts.push(bakePart(foot, { color: col, pos: [0, height * 0.36, 0.01], rot: [rx, 0, rz + 0.36], rng }));
    foot.dispose();
  }

  // Small earth/ash mound at base
  if (!isDist) {
    const mound = new THREE.CylinderGeometry(0.28, 0.42, 0.16, 5);
    parts.push(bakePart(mound, { color: '#332c27', pos: [0, 0.07, 0], scale: [1, 1, 1.6], rng }));
    mound.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 11. RUIN STAIRS (Ancient / Industrial - ruin_stairs)
// ---------------------------------------------------------------------------
export function buildRuinStairsGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const stepCount = isDist ? 5 : Math.max(4, Math.min(18, Math.round(params.stepCount ?? 12)));
  const width = params.width ?? 1.8;
  const height = params.height ?? 5.5;
  const length = params.length ?? 6.2;
  const hasRail = !isDist && (params.hasRail ?? 1) >= 0.5;

  const parts = [];
  const stepH = height / stepCount;
  const stepD = length / stepCount;

  // Stringer / underside spine
  const diag = Math.hypot(height, length);
  const pitch = Math.atan2(height, length);
  const spine = new THREE.BoxGeometry(width * 0.92, 0.24, diag);
  parts.push(
    bakePart(spine, {
      color: '#524c46',
      pos: [0, height * 0.5 - 0.12, 0],
      rot: [pitch, 0, 0],
      rng,
    })
  );
  spine.dispose();

  for (let i = 0; i < stepCount; i++) {
    const t = (i + 0.5) / stepCount;
    const sy = t * height;
    const sz = (0.5 - t) * length;
    const sg = new THREE.BoxGeometry(width * rng.range(0.96, 1.04), stepH * 0.65, stepD * 1.15);
    parts.push(
      bakePart(sg, {
        color: rng.pick(['#8a8378', '#787268', '#999186']),
        pos: [rng.range(-0.03, 0.03), sy, sz],
        rot: [rng.range(-0.03, 0.03), 0, rng.range(-0.03, 0.03)],
        jitter: isDist ? 0 : 0.03,
        jitterSeed: seed * 19 + i,
        rng,
      })
    );
    sg.dispose();
  }

  // Broken industrial handrails (Stairs Leading somewhere.jpg)
  if (hasRail) {
    for (const side of [-1, 1]) {
      const rx = side * (width * 0.46);
      const postCount = 4;
      for (let p = 0; p < postCount; p++) {
        const t = p / (postCount - 1);
        const py = t * height + 0.48;
        const pz = (0.5 - t) * length;
        const pg = new THREE.BoxGeometry(0.06, 0.96, 0.06);
        parts.push(bakePart(pg, { color: '#5e3a28', pos: [rx, py, pz], rot: [0, 0, rng.range(-0.06, 0.06)], rng }));
        pg.dispose();
      }
      const railG = new THREE.BoxGeometry(0.05, 0.05, diag * 0.92);
      parts.push(
        bakePart(railG, {
          color: '#6b422d',
          pos: [rx, height * 0.5 + 0.94, 0],
          rot: [pitch, 0, 0],
          rng,
        })
      );
      railG.dispose();
    }
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// 12. BURNED TREE (Foliage - Hanging Tree.jpg silhouette)
// ---------------------------------------------------------------------------
export function buildBurnedTreeGeometry(params = {}, seed = 1, { lod = 'full' } = {}) {
  const rng = createPropRng(seed);
  const isDist = lod === 'distant';
  const height = params.height ?? 7.5;
  const trunkRadius = params.trunkRadius ?? 0.42;
  const branchCount = isDist ? 3 : Math.max(3, Math.min(9, Math.round(params.branchCount ?? 6)));

  const parts = [];
  // Gnarled root flare
  if (!isDist) {
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const rg = new THREE.ConeGeometry(trunkRadius * 0.55, trunkRadius * 2.6, 5);
      parts.push(
        bakePart(rg, {
          color: '#382c24',
          pos: [Math.cos(a) * trunkRadius * 0.9, trunkRadius * 0.5, Math.sin(a) * trunkRadius * 0.9],
          rot: [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9],
          rng,
        })
      );
      rg.dispose();
    }
  }

  // Tapered main trunk
  const trunk = new THREE.CylinderGeometry(trunkRadius * 0.25, trunkRadius, height * 0.72, isDist ? 5 : 6);
  parts.push(
    bakePart(trunk, {
      color: '#3c3028',
      pos: [0, height * 0.36, 0],
      rot: [rng.range(-0.06, 0.06), 0, rng.range(-0.06, 0.06)],
      jitter: isDist ? 0 : 0.06,
      jitterSeed: seed + 5,
      rng,
    })
  );
  trunk.dispose();

  // Bare twisted branches
  for (let b = 0; b < branchCount; b++) {
    const a = (b / branchCount) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const by = height * rng.range(0.48, 0.74);
    const blen = height * rng.range(0.28, 0.45);
    const br = new THREE.ConeGeometry(trunkRadius * 0.24, blen, 4);
    br.translate(0, blen * 0.5, 0);
    parts.push(
      bakePart(br, {
        color: rng.pick(['#332821', '#45372d']),
        pos: [Math.cos(a) * trunkRadius * 0.25, by, Math.sin(a) * trunkRadius * 0.25],
        rot: [Math.sin(a) * rng.range(0.65, 1.15), a, -Math.cos(a) * rng.range(0.65, 1.15)],
        rng,
      })
    );
    br.dispose();
  }

  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// GENERATOR REGISTRY
// ---------------------------------------------------------------------------
export const PROP_GENERATORS = {
  shard_spire: buildShardSpireGeometry,
  basalt_column_group: buildBasaltColumnGroupGeometry,
  ridge_crown_strip: buildRidgeCrownStripGeometry,
  monumental_temple_front: buildTempleFrontGeometry,
  monumental_arch: buildColossalArchGeometry,
  carved_statue: buildCarvedStatueGeometry,
  sandbags: buildSandbagWallGeometry,
  barbed_wire: buildBarbedWireGeometry,
  mg_nest: buildMgNestGeometry,
  grave_cross: buildGraveCrossGeometry,
  ruin_stairs: buildRuinStairsGeometry,
  burned_tree: buildBurnedTreeGeometry,
};

export function buildParametricPropObject(entry, { seed = 1, lod = 'full', paramOverrides = null } = {}) {
  const gen = PROP_GENERATORS[entry.id];
  if (!gen) return null;
  const params = {};
  if (entry.params) {
    for (const [k, def] of Object.entries(entry.params)) {
      params[k] = paramOverrides?.[k] !== undefined ? paramOverrides[k] : def.value;
    }
  }
  const geom = gen(params, seed, { lod });
  const mat = makeStandardMaterial();
  const mesh = new THREE.Mesh(geom, mat);
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}
