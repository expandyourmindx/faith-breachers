import * as THREE from 'three';
import { CollisionWorld } from './collision';
import { hashSeed, smoothstep } from './noise';
import { BEAM_WAKE } from './objectiveShaders';
import { SharedPropAssets } from './props';
import { GAS_START_RADIUS, WorldParams } from './types';

export interface Vec2 {
  x: number;
  z: number;
}

export interface PathSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  t: number;
  distAlong: number;
}

export interface BridgeSpan {
  start: Vec2;
  end: Vec2;
  dirX: number;
  dirZ: number;
  startY: number;
  endY: number;
  deckY: number;
  pitch: number;
  length: number;
  angle: number;
}

export interface PathInfo {
  t: number;
  dist: number;
  pathFactor: number;
}

export type BaseSamplerFn = (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number };

/** Shared by every map, so that a mood can set its strength. */
export const SKY_FLARE_MATERIAL = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#ff6a33'),
  transparent: true,
  opacity: 0.22,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
});

export class ObeliskPathLayout {
  public readonly obeliskPos: Vec2;
  public readonly spawnPos: Vec2;
  public readonly sightlineDir: Vec2;
  public readonly sightlineLen: number;
  public readonly pathWidth = 5.2;
  public readonly pathSamples: PathSample[] = [];
  public readonly totalLength: number;
  public readonly spiralStartT: number;
  public bridges: BridgeSpan[] = [];

  private gradedProfile: Float32Array | null = null;

  /** `anchors`: a place's own positions. Without them, high ground and a far dry spot are searched for. */
  constructor(baseSample: BaseSamplerFn, params: WorldParams, anchors: { obelisk: Vec2; spawn: Vec2; road: Vec2[] } | null = null) {
    // 1. Find highest natural point inside r = 165..340m for the Obelisk
    let bestObs: Vec2 = { x: 230, z: -155 };
    let bestH = -Infinity;
    for (let r = 165; r <= 340; r += 26) {
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const s = baseSample(x, z, params);
        if (s.riverFactor < 0.1 && s.height > bestH) {
          bestH = s.height;
          bestObs = { x, z };
        }
      }
    }
    if (anchors) bestObs = anchors.obelisk;
    this.obeliskPos = bestObs;

    // 2. Find a dry Player Spawn 290..540m away from the Obelisk inside r <= 355m
    const oppAngle = Math.atan2(-bestObs.z, -bestObs.x);
    let bestSpawn: Vec2 = {
      x: Math.cos(oppAngle) * 245,
      z: Math.sin(oppAngle) * 245,
    };
    let bestSpawnScore = -Infinity;

    for (let aOff = -1.1; aOff <= 1.1; aOff += 0.18) {
      const ang = oppAngle + aOff;
      for (let r = 185; r <= 355; r += 26) {
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const dToObs = Math.hypot(x - bestObs.x, z - bestObs.z);
        if (dToObs < 290 || dToObs > 540) continue;
        const s = baseSample(x, z, params);
        if (s.height > params.waterLevel + 0.5 && s.riverFactor < 0.1) {
          const score = dToObs - Math.abs(aOff) * 20;
          if (score > bestSpawnScore) {
            bestSpawnScore = score;
            bestSpawn = { x, z };
          }
        }
      }
    }
    this.spawnPos = anchors ? anchors.spawn : bestSpawn;

    const dx = this.obeliskPos.x - this.spawnPos.x;
    const dz = this.obeliskPos.z - this.spawnPos.z;
    const chordLen = Math.hypot(dx, dz) || 1;
    const chordDirX = dx / chordLen;
    const chordDirZ = dz / chordLen;
    this.sightlineDir = { x: chordDirX, z: chordDirZ };
    this.sightlineLen = chordLen;
    const perpX = -chordDirZ;
    const perpZ = chordDirX;

    // 3. Build a meandering S-curve Catmull-Rom spline with 3 alternating lateral control points
    const seed = hashSeed(params.seed || 'faith-breachers');
    const flip = seed % 2 === 0 ? 1 : -1;
    const maxSafeR = GAS_START_RADIUS - 22;

    const controlDefs = [
      { t: 0.28, amp: (26 + ((seed >> 3) % 20)) * flip },
      { t: 0.56, amp: (30 + ((seed >> 7) % 22)) * -flip },
    ];

    const ctrlPts: THREE.Vector3[] = [
      new THREE.Vector3(this.spawnPos.x, 0, this.spawnPos.z),
    ];

    // Stop the valley road at the foot of the Obelisk hill (radius = 90m)
    const hillFootR = 90;
    const valleyEndDist = Math.max(60, chordLen - hillFootR);
    for (const p of anchors?.road ?? []) ctrlPts.push(new THREE.Vector3(p.x, 0, p.z));
    for (const def of anchors ? [] : controlDefs) {
      const baseX = this.spawnPos.x + chordDirX * (valleyEndDist * def.t);
      const baseZ = this.spawnPos.z + chordDirZ * (valleyEndDist * def.t);

      // Bias away from extreme jagged peaks by comparing +amp vs -amp ground height
      const candA = { x: baseX + perpX * def.amp, z: baseZ + perpZ * def.amp };
      const candB = { x: baseX - perpX * def.amp, z: baseZ - perpZ * def.amp };
      const hA = baseSample(candA.x, candA.z, params).height;
      const hB = baseSample(candB.x, candB.z, params).height;
      const chosen = hA <= hB + 2.5 ? candA : candB;

      // Clamp safely inside the mustard gas boundary
      const r = Math.hypot(chosen.x, chosen.z);
      if (r > maxSafeR) {
        chosen.x *= maxSafeR / r;
        chosen.z *= maxSafeR / r;
      }
      ctrlPts.push(new THREE.Vector3(chosen.x, 0, chosen.z));
    }

    // --- 4. Append a sweeping ~180° spiral/switchback climb around the Obelisk hill ---
    const approachAngle = Math.atan2(this.spawnPos.z - this.obeliskPos.z, this.spawnPos.x - this.obeliskPos.x);
    const spiralDir = flip; // clockwise or counter-clockwise per seed
    const spiralSweep = Math.PI * 1.05; // ~190° graceful wrap around the hillside
    const spiralSteps = 5;
    for (let s = 0; s <= spiralSteps; s++) {
      const u = s / spiralSteps;
      const ang = approachAngle + spiralDir * spiralSweep * u;
      const rad = hillFootR * (1 - u) + 41.0 * u; // 90m foot -> 41m plateau rim
      let sx = this.obeliskPos.x + Math.cos(ang) * rad;
      let sz = this.obeliskPos.z + Math.sin(ang) * rad;
      // Keep spiral safely inside the mustard gas boundary
      const r = Math.hypot(sx, sz);
      if (r > maxSafeR) {
        sx *= maxSafeR / r;
        sz *= maxSafeR / r;
      }
      ctrlPts.push(new THREE.Vector3(sx, 0, sz));
    }

    const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal', 0.5);
    const sampleCount = 256;
    const rawPts = curve.getSpacedPoints(sampleCount - 1);
    this.totalLength = curve.getLength();

    // Locate where the path reaches the foot of the Obelisk hill (r <= hillFootR + 2m)
    let spiralStartIdx = Math.floor(sampleCount * 0.65);
    for (let i = 0; i < rawPts.length; i++) {
      const dObs = Math.hypot(rawPts[i].x - this.obeliskPos.x, rawPts[i].z - this.obeliskPos.z);
      if (dObs <= hillFootR + 2.0) {
        spiralStartIdx = i;
        break;
      }
    }
    this.spiralStartT = spiralStartIdx / (rawPts.length - 1);

    let accumDist = 0;
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      if (i > 0) {
        accumDist += Math.hypot(p.x - rawPts[i - 1].x, p.z - rawPts[i - 1].z);
      }
      const prev = rawPts[Math.max(0, i - 1)];
      const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      this.pathSamples.push({
        x: p.x,
        z: p.z,
        dirX: tx / tl,
        dirZ: tz / tl,
        t: i / (rawPts.length - 1),
        distAlong: accumDist,
      });
    }
  }

  public samplePathAt(t: number): PathSample {
    const idx = Math.max(
      0,
      Math.min(this.pathSamples.length - 1, Math.round(t * (this.pathSamples.length - 1)))
    );
    return this.pathSamples[idx];
  }

  public samplePathAtDist(dist: number): PathSample {
    const t = Math.max(0, Math.min(1, dist / (this.totalLength || 1)));
    return this.samplePathAt(t);
  }

  public getPathInfo(x: number, z: number): PathInfo {
    const pts = this.pathSamples;
    const n = pts.length;
    if (n === 0) return { t: 0, dist: Infinity, pathFactor: 0 };

    // Coarse search every 4th sample, then refine locally for speed & precision
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < n; i += 4) {
      const dx = x - pts[i].x;
      const dz = z - pts[i].z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    const start = Math.max(0, bestIdx - 4);
    const end = Math.min(n - 1, bestIdx + 4);
    for (let i = start; i <= end; i++) {
      const dx = x - pts[i].x;
      const dz = z - pts[i].z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    const dist = Math.sqrt(bestDistSq);
    const t = pts[bestIdx].t;
    const pathFactor = 1.0 - smoothstep(this.pathWidth * 0.45, this.pathWidth, dist);
    return { t, dist, pathFactor };
  }

  public getObeliskMoundBoost(x: number, z: number): number {
    const d = Math.hypot(x - this.obeliskPos.x, z - this.obeliskPos.z);
    if (d > 52) return 0;
    // Wide flat-topped elevated final-stand plateau (24m radius) tapering smoothly to 52m
    return (1.0 - smoothstep(24.0, 52.0, d)) * 13.5;
  }

  public getArenaFactor(x: number, z: number): number {
    const d = Math.hypot(x - this.obeliskPos.x, z - this.obeliskPos.z);
    if (d > 54) return 0;
    return 1.0 - smoothstep(38.0, 54.0, d);
  }

  /**
   * Returns true if (x, z) lies inside the unobstructed tapered sightline cone
   * running directly from the player spawn toward the Obelisk.
   */
  public isInSpawnSightline(x: number, z: number): boolean {
    const vx = x - this.spawnPos.x;
    const vz = z - this.spawnPos.z;
    const proj = vx * this.sightlineDir.x + vz * this.sightlineDir.z;
    if (proj < -6 || proj > this.sightlineLen + 10) return false;
    const t = Math.max(0, Math.min(1, proj / (this.sightlineLen || 1)));
    const perp = Math.abs(-vx * this.sightlineDir.z + vz * this.sightlineDir.x);
    const halfWidth = 8.5 + t * 11.5; // ±8.5m at spawn widening to ±20m at the Obelisk
    return perp < halfWidth;
  }

  /**
   * Natural ground-hugging 1D elevation profile:
   * - Along the valley floor (t < spiralStartT): follows 100% natural terrain height
   *   with only light local smoothing so there is NO raised highway embankment.
   * - Along the Obelisk hill spiral (t >= spiralStartT): climbs smoothly from the
   *   valley foot elevation up onto the elevated final-stand plateau.
   */
  public computeGradedProfile(
    sampleRaw: BaseSamplerFn,
    params: WorldParams,
    spawnY: number,
    obeliskY: number,
    minAboveWater: number
  ): void {
    const count = this.pathSamples.length;
    const raw = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const ps = this.pathSamples[i];
      const s = sampleRaw(ps.x, ps.z, params);
      // Pure natural ground height — no global sky-ramp blend!
      raw[i] = Math.max(s.height, params.waterLevel + minAboveWater);
    }

    // Light local smoothing (4 passes) removes tiny jagged bumps while hugging the valley floor
    const cur = new Float32Array(raw);
    const next = new Float32Array(raw);
    for (let pass = 0; pass < 4; pass++) {
      next[0] = spawnY;
      next[count - 1] = obeliskY;
      for (let i = 1; i < count - 1; i++) {
        next[i] = (cur[i - 1] + cur[i] * 2.0 + cur[i + 1]) * 0.25;
      }
      cur.set(next);
    }

    // Smoothly climb along the spiral switchback around the Obelisk hill
    const startIdx = Math.max(1, Math.min(count - 2, Math.floor(this.spiralStartT * (count - 1))));
    const footY = cur[startIdx];
    for (let i = startIdx; i < count; i++) {
      const u = (i - startIdx) / Math.max(1, count - 1 - startIdx);
      const smoothU = u * u * (3 - 2 * u);
      cur[i] = footY * (1 - smoothU) + obeliskY * smoothU;
    }

    this.gradedProfile = cur;
  }

  public getGradedHeight(t: number): number | null {
    if (!this.gradedProfile) return null;
    const count = this.gradedProfile.length;
    const f = Math.max(0, Math.min(1, t)) * (count - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(count - 1, i0 + 1);
    const frac = f - i0;
    return this.gradedProfile[i0] * (1 - frac) + this.gradedProfile[i1] * frac;
  }

  public computeBridges(
    sampleHeight: (x: number, z: number, params: WorldParams) => number,
    params: WorldParams
  ): void {
    this.bridges = [];
    const step = 1.5;
    const steps = Math.ceil(this.totalLength / step);
    const waterThreshold = params.waterLevel + 0.15;

    let inWater = false;
    let spanStartDist = 0;

    for (let i = 0; i <= steps; i++) {
      const dist = Math.min(i * step, this.totalLength);
      const ps = this.samplePathAtDist(dist);
      const h = sampleHeight(ps.x, ps.z, params);

      if (h < waterThreshold && !inWater) {
        inWater = true;
        spanStartDist = Math.max(0, dist - 4.0);
      } else if ((h >= waterThreshold || i === steps) && inWater) {
        inWater = false;
        const spanEndDist = Math.min(this.totalLength, dist + 4.0);
        const startPt = this.samplePathAtDist(spanStartDist);
        const endPt = this.samplePathAtDist(spanEndDist);
        const dx = endPt.x - startPt.x;
        const dz = endPt.z - startPt.z;
        const len = Math.hypot(dx, dz);
        if (len >= 3.0) {
          const dirX = dx / len;
          const dirZ = dz / len;
          // Anchor both ends directly to the actual graded pathway height on each bank
          const rawStartY = sampleHeight(startPt.x, startPt.z, params);
          const rawEndY = sampleHeight(endPt.x, endPt.z, params);
          const gradedStartY = this.getGradedHeight(startPt.t) ?? rawStartY;
          const gradedEndY = this.getGradedHeight(endPt.t) ?? rawEndY;
          const minClearY = params.waterLevel + 1.15;
          const startY = Math.max(rawStartY, gradedStartY, minClearY);
          const endY = Math.max(rawEndY, gradedEndY, minClearY);
          const deckY = (startY + endY) * 0.5;
          const pitch = Math.atan2(endY - startY, len);
          this.bridges.push({
            start: { x: startPt.x, z: startPt.z },
            end: { x: endPt.x, z: endPt.z },
            dirX,
            dirZ,
            startY,
            endY,
            deckY,
            pitch,
            length: len,
            angle: Math.atan2(dirX, dirZ),
          });
        }
      }
    }
  }

  public getBridgeDeckHeight(x: number, z: number): number | null {
    const halfWidth = 2.6;
    for (const b of this.bridges) {
      const cx = (b.start.x + b.end.x) * 0.5;
      const cz = (b.start.z + b.end.z) * 0.5;
      const dx = x - cx;
      const dz = z - cz;
      // Project onto this bridge's local curve tangent axes
      const along = dx * b.dirX + dz * b.dirZ;
      const perp = Math.abs(-dx * b.dirZ + dz * b.dirX);
      if (Math.abs(along) <= b.length * 0.5 + 1.2 && perp <= halfWidth) {
        const u = Math.max(0, Math.min(1, (along + b.length * 0.5) / (b.length || 1)));
        return b.startY * (1 - u) + b.endY * u;
      }
    }
    return null;
  }

  public buildMeshes(
    assets: SharedPropAssets,
    obeliskGroundY: number,
    waterLevel: number,
    collisions?: CollisionWorld
  ): THREE.Group {
    const group = new THREE.Group();

    // --- 1. COLOSSAL OBELISK (~195m tall, dominating the entire skyline & horizon!) ---
    const obGroup = new THREE.Group();
    obGroup.position.set(this.obeliskPos.x, obeliskGroundY, this.obeliskPos.z);
    // Face the obelisk entrance directly toward the incoming curve tangent
    const endSample = this.samplePathAt(1.0);
    const faceAngle = Math.atan2(-endSample.dirX, -endSample.dirZ);
    obGroup.rotation.y = faceAngle;

    // Monumental stepped plinth (wide solid stone base)
    const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(36, 6.2, 36), assets.stoneMat);
    plinth1.position.y = 2.0;
    obGroup.add(plinth1);

    // Solid collider for the Obelisk plinth & colossal shaft
    collisions?.addBox(this.obeliskPos.x, this.obeliskPos.z, 36.0, 36.0, faceAngle, obeliskGroundY + 200);

    const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(28, 7.0, 28), assets.stoneMat);
    plinth2.position.y = 8.4;
    obGroup.add(plinth2);

    // Colossal tapered shaft (164m tall, ~28m wide at base)
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(8.2, 15.2, 164, 4, 1),
      assets.stoneMat
    );
    shaft.rotation.y = Math.PI / 4;
    shaft.position.y = 92;
    obGroup.add(shaft);

    // Flush chiseled pyramidion apex matching exact shaft top radius (no overhang)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(8.2, 26, 4), assets.stoneMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 187;
    obGroup.add(cap);

    // Towering glowing crimson core slit facing the approach path
    const slit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 98, 1.0), assets.glowCoreMat);
    slit.position.set(0, 82, 10.6);
    obGroup.add(slit);

    // Monumental dark entrance portal at the base
    const portalGlow = new THREE.Mesh(new THREE.BoxGeometry(4.8, 10.2, 1.2), assets.glowCoreMat);
    portalGlow.position.set(0, 14.5, 13.8);
    obGroup.add(portalGlow);

    // --- FINAL-STAND HOLDOUT BASTION (wide open arena for training enemies + cover walls) ---
    // Wide circular stone dais / courtyard apron with deep foundation skirt anchored into the plateau
    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(36.0, 40.0, 10.0, 28),
      assets.stoneMat
    );
    apron.position.y = -4.65; // Top sits at +0.35m, skirt extends 9.65m underground
    obGroup.add(apron);

    // Broken parapet cover walls around the outer rim with wide open lanes for kiting
    // Skip index 0 (facing +Z, the approach path) so the grand entrance stays open
    const wallCount = 8;
    const wallRadius = 33.8;
    for (let i = 1; i < wallCount; i++) {
      const ang = (i / wallCount) * Math.PI * 2;
      const wx = Math.sin(ang) * wallRadius;
      const wz = Math.cos(ang) * wallRadius;

      const wall = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.6, 1.6), assets.stoneMat);
      wall.position.set(wx, 1.35, wz);
      wall.rotation.y = ang;
      obGroup.add(wall);

      // Register world-space collider for each bastion cover wall
      const wallWorldX = this.obeliskPos.x + wx * Math.cos(faceAngle) + wz * Math.sin(faceAngle);
      const wallWorldZ = this.obeliskPos.z - wx * Math.sin(faceAngle) + wz * Math.cos(faceAngle);
      collisions?.addBox(wallWorldX, wallWorldZ, 10.5, 1.6, faceAngle + ang, obeliskGroundY + 2.8);

      // Corner bastion pillar on each cover wall for silhouette & tight cover
      const px = wx + Math.cos(ang) * 5.0;
      const pz = wz - Math.sin(ang) * 5.0;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5.8, 2.6), assets.stoneMat);
      pillar.position.set(px, 2.9, pz);
      pillar.rotation.y = ang;
      obGroup.add(pillar);

      const pilWorldX = this.obeliskPos.x + px * Math.cos(faceAngle) + pz * Math.sin(faceAngle);
      const pilWorldZ = this.obeliskPos.z - px * Math.sin(faceAngle) + pz * Math.cos(faceAngle);
      collisions?.addBox(pilWorldX, pilWorldZ, 2.6, 2.6, faceAngle + ang, obeliskGroundY + 5.9);
    }

    // Flanking inner barricade columns framing the holdout position at the plinth
    for (const side of [-19.5, 19.5]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(3.4, 11.5, 3.4), assets.stoneMat);
      col.position.set(side, 5.7, 15.5);
      obGroup.add(col);

      const colWorldX = this.obeliskPos.x + side * Math.cos(faceAngle) + 15.5 * Math.sin(faceAngle);
      const colWorldZ = this.obeliskPos.z - side * Math.sin(faceAngle) + 15.5 * Math.cos(faceAngle);
      collisions?.addBox(colWorldX, colWorldZ, 3.4, 3.4, faceAngle, obeliskGroundY + 11.6);
    }

    // --- SOLE SKY-PIERCING PILLAR OF LIGHT (soft vertical-fade shader, no hard bottom rim) ---
    const beamVert = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `;
    const beamFrag = /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uWake;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // Softly fade in from the pyramidion tip and soften cylinder edges with Fresnel
        float botFade = smoothstep(0.0, 0.08, vUv.y);
        float topFade = 1.0 - smoothstep(0.85, 1.0, vUv.y);
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.6);
        float alpha = botFade * topFade * edge * uOpacity * uWake;
        gl_FragColor = vec4(uColor, alpha);
      }
    `;

    const beamCoreMat = new THREE.ShaderMaterial({
      vertexShader: beamVert,
      fragmentShader: beamFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color('#fff2cc') },
        uOpacity: { value: 0.95 },
        uWake: BEAM_WAKE,
      },
    });
    const beamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(2.0, 3.8, 720, 16, 1, true),
      beamCoreMat
    );
    beamCore.position.y = 548;
    obGroup.add(beamCore);

    const beamHaloMat = new THREE.ShaderMaterial({
      vertexShader: beamVert,
      fragmentShader: beamFrag,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color('#ff5e2b') },
        uOpacity: { value: 0.42 },
        uWake: BEAM_WAKE,
      },
    });
    const beamHalo = new THREE.Mesh(
      new THREE.CylinderGeometry(26.0, 8.2, 740, 20, 1, true),
      beamHaloMat
    );
    beamHalo.position.y = 556;
    obGroup.add(beamHalo);

    // Wide upper flare blooming into the storm clouds
    const skyFlare = new THREE.Mesh(new THREE.SphereGeometry(115, 16, 12), SKY_FLARE_MATERIAL);
    skyFlare.scale.set(1.3, 0.32, 1.3);
    skyFlare.position.y = 490;
    obGroup.add(skyFlare);

    // Local warm light illuminating the obelisk holdout arena
    const obLight = new THREE.PointLight(new THREE.Color('#ff6a33'), 5.5, 140, 1.25);
    obLight.position.set(0, 30, 18);
    obGroup.add(obLight);

    group.add(obGroup);

    // --- 2. BRIDGES SPANNING RIVERS ALONG THE PATH (anchored flush to both pathway banks) ---
    for (const b of this.bridges) {
      const bridgeGroup = new THREE.Group();
      const midX = (b.start.x + b.end.x) * 0.5;
      const midZ = (b.start.z + b.end.z) * 0.5;
      bridgeGroup.position.set(midX, b.deckY, midZ);
      bridgeGroup.rotation.y = b.angle;

      // Embed the deck slightly (+2.4m) into both banks for a seamless path-to-bridge transition
      const deckLen = Math.hypot(b.length, b.endY - b.startY) + 2.4;
      const roadGroup = new THREE.Group();
      roadGroup.rotation.x = -b.pitch;

      // Stone roadway deck
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(5.0, 0.55, deckLen),
        assets.stoneMat
      );
      deck.position.y = -0.26;
      roadGroup.add(deck);

      // Low weathered stone parapet walls + battered end pillars
      for (const side of [-2.32, 2.32]) {
        const parapet = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 1.05, deckLen),
          assets.stoneMat
        );
        parapet.position.set(side, 0.45, 0);
        roadGroup.add(parapet);

        // Coping stone cap along top of parapet
        const coping = new THREE.Mesh(
          new THREE.BoxGeometry(0.54, 0.2, deckLen + 0.4),
          assets.stoneMat
        );
        coping.position.set(side, 1.02, 0);
        roadGroup.add(coping);

        for (const zEnd of [-deckLen * 0.5, deckLen * 0.5]) {
          const pier = new THREE.Mesh(
            new THREE.BoxGeometry(0.75, 1.65, 0.75),
            assets.stoneMat
          );
          pier.position.set(side, 0.68, zEnd);
          roadGroup.add(pier);
        }

        // Solid parapet collider keeping player safely on the stone bridge roadway
        const paraWorldX = midX + side * Math.cos(b.angle);
        const paraWorldZ = midZ - side * Math.sin(b.angle);
        collisions?.addBox(paraWorldX, paraWorldZ, 0.5, deckLen - 1.2, b.angle, Math.max(b.startY, b.endY) + 1.4);
      }
      bridgeGroup.add(roadGroup);

      // Vertical stone-arch viaduct piers extending all the way down into the riverbed
      const archCount = Math.max(1, Math.round(b.length / 10));
      const archSpan = b.length / archCount;
      const bottomY = waterLevel - 4.0;
      const archDepth = 4.9;

      for (let a = 0; a < archCount; a++) {
        const zCenter = -b.length * 0.5 + (a + 0.5) * archSpan;
        const localDeckY = b.deckY + (zCenter / (b.length || 1)) * (b.endY - b.startY);
        const archHeight = Math.max(4.0, localDeckY - bottomY);
        const halfS = archSpan * 0.5;
        const shape = new THREE.Shape();
        shape.moveTo(-halfS, -archHeight);
        shape.lineTo(-halfS, -0.1);
        shape.lineTo(halfS, -0.1);
        shape.lineTo(halfS, -archHeight);
        // Cut clean semicircular/elliptical arch opening above water
        const rx = halfS * 0.78;
        const ry = Math.max(1.4, archHeight * 0.68);
        shape.lineTo(rx, -archHeight);
        shape.absellipse(0, -archHeight, rx, ry, 0, Math.PI, false, 0);
        shape.lineTo(-halfS, -archHeight);

        const archGeo = new THREE.ExtrudeGeometry(shape, {
          depth: archDepth,
          bevelEnabled: false,
          curveSegments: 14,
        });
        archGeo.translate(0, 0, -archDepth * 0.5);
        archGeo.rotateY(Math.PI / 2);
        const archMesh = new THREE.Mesh(archGeo, assets.stoneMat);
        archMesh.position.set(0, localDeckY - b.deckY - 0.05, zCenter);
        bridgeGroup.add(archMesh);
      }

      group.add(bridgeGroup);
    }

    return group;
  }
}
