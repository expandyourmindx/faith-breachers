import * as THREE from 'three';
import { FRONT } from './terrainConfig';
import { LAMP_DROP, LAMP_SIDE } from './trenchMesh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WorldSampler } from './biomes';
import { disposeMeshes } from './chunkManager';
import { CollisionWorld } from './collision';
import { hash2D } from './noise';
import { SharedPropAssets } from './props';
import { GAS_START_RADIUS, WorldParams } from './types';

interface Ember {
  x: number;
  y: number;
  z: number;
  phase: number;
  distSq: number;
  /** Times the light of a smoldering ember. */
  power: number;
}

/** Only the embers nearest the player are lit, always by the same few lights: their number must never change. */
const EMBER_LIGHTS = 3;
const EMBER_INTENSITY = 2.2;
const EMBER_REACH = 24;
const EMBER_COLOR = '#ff5e1f';
/** Lanterns and candles light more than embers do. */
const LAMP_POWER = 6;
const LAMP_REACH = 32;
const LAMP_COLOR = '#ffc890';
/** A light fades out over this many meters before it moves on to something nearer. */
const EMBER_FADE = 7;
/** Meters between two lanterns, and from the middle of the way to their posts. */
const LANTERN_GAP = 24;
const LANTERN_OFFSET = 3.8;
/** Spots tried for candles at the foot of rock. */
const SHRINE_TRIES = 2600;
const nearestFirst = (a: Ember, b: Ember): number => a.distSq - b.distSq;

interface BirdInstance {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  angle: number;
  speed: number;
  altOffset: number;
  flapPhase: number;
}

/**
 * Pass D: Structured, purposeful set dressing (zero random clutter).
 * - Telegraph pole line running neatly alongside the walkable path with sagging catenary wires
 * - Barbed-wire X-frames placed strictly along real trench lips
 * - Small clustered memorial grave sites tucked beside the road
 * - Sparse smoldering ember patches strictly inside Burned Forest shell craters
 * - Two small flocks of circling crows wheeling around the Obelisk and burned groves
 */
export class SetDressingSystem {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private readonly embers: Ember[] = [];
  private readonly emberLights: THREE.PointLight[] = [];
  private birds: BirdInstance[] = [];
  private birdMat: THREE.MeshBasicMaterial;
  private wireMat: THREE.LineBasicMaterial;
  private emberMat: THREE.MeshBasicMaterial;
  private crossMat: THREE.MeshStandardMaterial;
  private readonly waxMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#b9a584'), roughness: 0.95 });
  private readonly lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d98a3c') });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    for (let i = 0; i < EMBER_LIGHTS; i++) {
      const light = new THREE.PointLight(new THREE.Color(EMBER_COLOR), 0, EMBER_REACH, 1.6);
      this.emberLights.push(light);
      scene.add(light);
    }
    this.birdMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#0c0b0c'),
      side: THREE.DoubleSide,
    });
    this.wireMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#1a1817'),
      transparent: true,
      opacity: 0.78,
    });
    this.emberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff5e1f'),
    });
    this.crossMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3b322b'),
      roughness: 0.95,
    });
  }

  public rebuild(
    sampler: WorldSampler,
    assets: SharedPropAssets,
    params: WorldParams,
    collisions?: CollisionWorld
  ): void {
    this.clear();
    const group = new THREE.Group();
    const layout = sampler.layout;
    const seed = sampler.seedNum;

    if (layout) {
      if (sampler.place.lights) this.buildLights(group, sampler, assets, params, sampler.place.lights === 'candles');
      else this.buildTelegraphLine(group, sampler, assets, params, collisions);
      this.buildGraveClusters(group, sampler, params, seed);
      this.buildBirdFlocks(group, sampler, params);
    }

    if (sampler.graves) {
      const { x, y, z } = sampler.graves.lamp;
      this.addLamp(new THREE.Vector3(x, y, z), 0.4);
      // In front of the stat machine, so its bulbs light it and the ground
      const { machine, groundY } = sampler.graves;
      this.addLamp(new THREE.Vector3(machine.x + Math.sin(machine.yaw) * 1.7, groundY + 2.3, machine.z + Math.cos(machine.yaw) * 1.7), 0.7);
    }
    if (sampler.land?.beams) this.buildTrenchLamps(group, sampler, params);
    else this.buildTrenchWireFrames(group, sampler, assets, params, seed);
    this.buildBurnedForestEmbers(group, sampler, params, seed);

    this.group = group;
    this.scene.add(group);
  }

  public clear(): void {
    if (this.group) {
      this.scene.remove(this.group);
      disposeMeshes(this.group);
      this.group = null;
    }
    this.embers.length = 0;
    for (const light of this.emberLights) {
      light.color.set(EMBER_COLOR);
      light.distance = EMBER_REACH;
    }
    this.birds = [];
  }

  /** Coherent telegraph line running alongside the walkable path right up to the Obelisk plateau */
  private buildTelegraphLine(
    group: THREE.Group,
    sampler: WorldSampler,
    assets: SharedPropAssets,
    params: WorldParams,
    collisions?: CollisionWorld
  ): void {
    const layout = sampler.layout!;
    const totalLen = layout.totalLength;
    if (totalLen < 35) return;

    // Across open water the poles would stand right in front of the Obelisk, so they take the road's far side
    const ahead = layout.samplePathAtDist(60);
    const { sightlineDir: view, spawnPos } = layout;
    const roadSide = (ahead.z - spawnPos.z) * view.x - (ahead.x - spawnPos.x) * view.z;
    const sideOffset = sampler.place.flooded && roadSide < 0 ? -6.6 : 6.6;
    const spacing = 22;

    const leftTips: THREE.Vector3[] = [];
    const rightTips: THREE.Vector3[] = [];
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.6, 6);
    const armGeo = new THREE.BoxGeometry(2.6, 0.14, 0.14);

    // Run from 12m past spawn up to 34m before the obelisk center (edge of final-stand arena)
    for (let d = 12; d <= totalLen - 34; d += spacing) {
      const ps = layout.samplePathAtDist(d);
      const rightX = -ps.dirZ;
      const rightZ = ps.dirX;
      const px = ps.x + rightX * sideOffset;
      const pz = ps.z + rightZ * sideOffset;
      if (sampler.megaStatues?.isInside(px, pz)) continue;
      if (sampler.graves?.isInside(px, pz)) continue;
      const s = sampler.sample(px, pz, params);
      // Skip placing a pole directly in water — wires span cleanly over the creek
      const { flooded } = sampler.place;
      if (s.riverFactor > 0.25 || s.height < params.waterLevel + (flooded ? -1 : 0.25)) continue;

      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, s.height - 0.3, pz);
      const yaw = Math.atan2(ps.dirX, ps.dirZ);
      const leanSeed = hash2D(Math.floor(px), Math.floor(pz), sampler.seedNum + 811);
      // Soft ground lets them sag
      const lean = (leanSeed - 0.5) * (flooded ? 0.34 : 0.1);
      poleGroup.rotation.set(lean * 0.9, yaw, lean);

      const pole = new THREE.Mesh(poleGeo, assets.stakeMat);
      pole.position.y = 3.8;
      poleGroup.add(pole);
      collisions?.addCircle(px, pz, 0.28, s.height + 7.4);

      const arm = new THREE.Mesh(armGeo, assets.stakeMat);
      arm.position.y = 6.75;
      poleGroup.add(arm);

      group.add(poleGroup);
      poleGroup.updateMatrixWorld(true);

      const lTip = new THREE.Vector3(-1.1, 6.82, 0).applyMatrix4(poleGroup.matrixWorld);
      const rTip = new THREE.Vector3(1.1, 6.82, 0).applyMatrix4(poleGroup.matrixWorld);
      leftTips.push(lTip);
      rightTips.push(rTip);
    }

    // Connect consecutive poles with sagging catenary wires
    const addWireSpan = (a: THREE.Vector3, b: THREE.Vector3): void => {
      const spanLen = a.distanceTo(b);
      if (spanLen > spacing * 2.5) return; // avoid overly long broken gaps
      const sag = Math.min(2.1, spanLen * 0.045);
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= sag;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(10);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      group.add(new THREE.Line(geo, this.wireMat));
    };

    for (let i = 0; i < leftTips.length - 1; i++) {
      addWireSpan(leftTips[i], leftTips[i + 1]);
      addWireSpan(rightTips[i], rightTips[i + 1]);
    }
  }

  /** Lanterns or candles along the road and the trails to the POIs: in a maze, the way to anything is the lit one. */
  /** Oil lamps under the beams of `FrontLand`. */
  private buildTrenchLamps(group: THREE.Group, sampler: WorldSampler, params: WorldParams): void {
    const beams = sampler.land!.beams!;
    for (const light of this.emberLights) {
      light.color.set(LAMP_COLOR);
      light.distance = LAMP_REACH;
    }
    const lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.13, 0.3, 6), this.lampMat, beams.length);
    const m = new THREE.Matrix4();
    beams.forEach((b, i) => {
      const y = sampler.groundHeight(b.x, b.z, params) + FRONT.depth + 0.1 - LAMP_DROP;
      const [x, z] = [b.x + Math.sin(b.yaw) * LAMP_SIDE, b.z + Math.cos(b.yaw) * LAMP_SIDE];
      this.addLamp(new THREE.Vector3(x, y, z), (i * 0.37) % 1);
      lamps.setMatrixAt(i, m.makeTranslation(x, y, z));
    });
    group.add(lamps);
  }

  private buildLights(group: THREE.Group, sampler: WorldSampler, assets: SharedPropAssets, params: WorldParams, candles: boolean): void {
    const layout = sampler.layout!;
    const spots: Array<{ x: number; z: number; yaw: number }> = [];
    let side = 1;
    const line = (points: Array<{ x: number; z: number; dirX: number; dirZ: number }>): void => {
      for (const p of points) {
        side = -side;
        const x = p.x - p.dirZ * side * LANTERN_OFFSET;
        const z = p.z + p.dirX * side * LANTERN_OFFSET;
        if (sampler.walls && sampler.walls.distance(x, z) < 2) continue;
        if (sampler.graves?.isInside(x, z, 1) || sampler.pois.some((q) => q.isInside(x, z, 2)) || spots.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 100)) continue;
        // The arm reaches over the way
        spots.push({ x, z, yaw: Math.atan2(p.dirZ * side, -p.dirX * side) + Math.PI / 2 });
      }
    };
    const road = [];
    for (let d = 14; d <= layout.totalLength - 34; d += LANTERN_GAP) road.push(layout.samplePathAtDist(d));
    line(road);
    for (const p of sampler.pois) {
      if (!('roadLink' in p)) continue;
      const from = p.roadLink as { x: number; z: number };
      const [dx, dz] = [p.center.x - from.x, p.center.z - from.z];
      const len = Math.hypot(dx, dz) || 1;
      const trail = [];
      for (let d = 14; d < len; d += LANTERN_GAP) trail.push({ x: from.x + (dx / len) * d, z: from.z + (dz / len) * d, dirX: dx / len, dirZ: dz / len });
      line(trail);
    }

    for (const light of this.emberLights) {
      light.color.set(LAMP_COLOR);
      light.distance = LAMP_REACH;
    }
    if (candles) {
      this.buildCandles(group, sampler, params, spots);
      return;
    }
    const wood: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.07, 0.1, 4, 5).translate(0, 1.7, 0),
      new THREE.BoxGeometry(1.1, 0.08, 0.08).translate(0.45, 3.45, 0),
      new THREE.BoxGeometry(0.42, 0.06, 0.42).translate(0.85, 3.14, 0),
      new THREE.BoxGeometry(0.36, 0.06, 0.36).translate(0.85, 2.6, 0),
      new THREE.CylinderGeometry(0.012, 0.012, 0.3, 3).translate(0.85, 3.3, 0),
    ];
    const posts = new THREE.InstancedMesh(mergeGeometries(wood), assets.stoneMat, spots.length);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.46, 0.26).translate(0.85, 2.87, 0), this.lampMat, spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach((p, i) => {
      const h = hash2D(Math.floor(p.x), Math.floor(p.z), sampler.seedNum + 851);
      dummy.position.set(p.x, sampler.sample(p.x, p.z, params).height - 0.1, p.z);
      dummy.rotation.set((h - 0.5) * 0.16, p.yaw, (((h * 7) % 1) - 0.5) * 0.16);
      dummy.updateMatrix();
      this.addLamp(new THREE.Vector3(0.85, 2.9, 0).applyMatrix4(dummy.matrix), h);
      posts.setMatrixAt(i, dummy.matrix);
      lamps.setMatrixAt(i, dummy.matrix);
    });
    group.add(posts, lamps);
  }

  private addLamp(at: THREE.Vector3, h: number): void {
    this.embers.push({ x: at.x, y: at.y, z: at.z, phase: h * 7, distSq: 0, power: LAMP_POWER });
  }

  /** Candles in small crowds on the ground, along the ways and at the feet of columns. */
  private buildCandles(group: THREE.Group, sampler: WorldSampler, params: WorldParams, along: ReadonlyArray<{ x: number; z: number }>): void {
    const spots = along.map(({ x, z }) => ({ x, z }));
    const seed = sampler.seedNum;
    for (let k = 0; k < SHRINE_TRIES; k++) {
      const x = (hash2D(k, 3, seed + 861) * 2 - 1) * GAS_START_RADIUS;
      const z = (hash2D(k, 7, seed + 862) * 2 - 1) * GAS_START_RADIUS;
      const d = sampler.walls?.distance(x, z) ?? 60;
      if (Math.hypot(x, z) < GAS_START_RADIUS && d > 1.2 && d < 3.2) spots.push({ x, z });
    }
    const wax: THREE.BufferGeometry[] = [];
    const flames: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = 0.12 * Math.sqrt(i) + 0.05;
      const tall = 0.18 + hash2D(i, 1, 9) * 0.5;
      wax.push(new THREE.CylinderGeometry(0.045, 0.055, tall, 5).translate(Math.cos(a) * r * 1.8, tall / 2, Math.sin(a) * r * 1.8));
      flames.push(new THREE.ConeGeometry(0.03, 0.13, 4).translate(Math.cos(a) * r * 1.8, tall + 0.08, Math.sin(a) * r * 1.8));
    }
    const wet = spots.filter((p) => sampler.sample(p.x, p.z, params).height > params.waterLevel + 0.1);
    const sticks = new THREE.InstancedMesh(mergeGeometries(wax), this.waxMat, wet.length);
    const lit = new THREE.InstancedMesh(mergeGeometries(flames), this.lampMat, wet.length);
    const dummy = new THREE.Object3D();
    wet.forEach((p, i) => {
      dummy.position.set(p.x, sampler.sample(p.x, p.z, params).height - 0.04, p.z);
      dummy.rotation.set(0, hash2D(i, 5, seed) * 7, 0);
      dummy.scale.setScalar(0.7 + hash2D(i, 11, seed) * 0.6);
      dummy.updateMatrix();
      this.addLamp(new THREE.Vector3(0, 1.4, 0).applyMatrix4(dummy.matrix), hash2D(i, 13, seed));
      sticks.setMatrixAt(i, dummy.matrix);
      lit.setMatrixAt(i, dummy.matrix);
    });
    group.add(sticks, lit);
  }

  /** Wooden X-frame barbed-wire barriers placed strictly along actual trench lips */
  private buildTrenchWireFrames(
    group: THREE.Group,
    sampler: WorldSampler,
    assets: SharedPropAssets,
    params: WorldParams,
    seed: number
  ): void {
    const step = 18;
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    // Build reusable X-frame cheval-de-frise geometry
    const frameGeo = new THREE.BoxGeometry(0.11, 1.55, 0.11);
    const barGeo = new THREE.BoxGeometry(2.1, 0.08, 0.08);
    const xFrameGroup = new THREE.Group();
    const beamA = new THREE.Mesh(frameGeo, assets.stakeMat);
    beamA.rotation.x = 0.65;
    const beamB = new THREE.Mesh(frameGeo, assets.stakeMat);
    beamB.rotation.x = -0.65;
    const beamC = new THREE.Mesh(frameGeo, assets.stakeMat);
    beamC.position.x = 1.6;
    beamC.rotation.x = 0.65;
    const beamD = new THREE.Mesh(frameGeo, assets.stakeMat);
    beamD.position.x = 1.6;
    beamD.rotation.x = -0.65;
    const rail = new THREE.Mesh(barGeo, assets.stakeMat);
    rail.position.set(0.8, 0.05, 0);
    xFrameGroup.add(beamA, beamB, beamC, beamD, rail);

    for (let z = -GAS_START_RADIUS + 18; z <= GAS_START_RADIUS - 18; z += step) {
      for (let x = -GAS_START_RADIUS + 18; x <= GAS_START_RADIUS - 18; x += step) {
        if (Math.hypot(x, z) > GAS_START_RADIUS - 12) continue;
        const h = hash2D(x * 13, z * 29, seed + 821);
        if (h < 0.62) continue; // Keep sparse and intentional

        const s = sampler.sample(x, z, params);
        if (s.biomes.trenches < 0.35 || s.pathFactor > 0.05 || s.riverFactor > 0.15) continue;
        if (s.trenchFactor > 0.06) continue; // Do not place inside the trench floor itself

        // Check cardinal neighbors to ensure we sit right on the OUTER LIP of a real trench
        const sN = sampler.sample(x, z - 3.5, params);
        const sS = sampler.sample(x, z + 3.5, params);
        const sE = sampler.sample(x + 3.5, z, params);
        const sW = sampler.sample(x - 3.5, z, params);
        const gradX = sE.trenchFactor - sW.trenchFactor;
        const gradZ = sS.trenchFactor - sN.trenchFactor;
        const maxNeighbor = Math.max(sN.trenchFactor, sS.trenchFactor, sE.trenchFactor, sW.trenchFactor);
        if (maxNeighbor < 0.14) continue;

        if (sampler.layout) {
          const dObs = Math.hypot(x - sampler.layout.obeliskPos.x, z - sampler.layout.obeliskPos.z);
          if (dObs < 36) continue;
        }

        // Align parallel to the trench edge
        const angle = Math.atan2(gradX, gradZ);
        dummy.position.set(x, s.height + 0.42, z);
        dummy.rotation.set(0, angle, (h - 0.8) * 0.18);
        dummy.scale.setScalar(0.85 + (h - 0.62) * 0.5);
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());
      }
    }

    if (matrices.length === 0) return;
    // Render each placed cheval-de-frise using our lightweight wooden bars
    for (const m of matrices) {
      const clone = xFrameGroup.clone();
      clone.applyMatrix4(m);
      group.add(clone);
    }
  }

  /** Quiet clustered memorial grave pockets tucked beside the walkable road */
  private buildGraveClusters(
    group: THREE.Group,
    sampler: WorldSampler,
    params: WorldParams,
    seed: number
  ): void {
    const layout = sampler.layout!;
    if (layout.totalLength < 60) return;

    const postGeo = new THREE.BoxGeometry(0.11, 1.45, 0.08);
    const crossGeo = new THREE.BoxGeometry(0.75, 0.1, 0.08);

    // 2 small roadside grave pockets along the meandering approach
    const fractions = [0.28, 0.62];
    for (let fIdx = 0; fIdx < fractions.length; fIdx++) {
      const ps = layout.samplePathAt(fractions[fIdx]);
      const leftX = ps.dirZ;
      const leftZ = -ps.dirX;
      const cx = ps.x + leftX * (8.5 + fIdx * 2.5);
      const cz = ps.z + leftZ * (8.5 + fIdx * 2.5);
      if (sampler.graves?.isInside(cx, cz, 8)) continue;
      const cSample = sampler.sample(cx, cz, params);
      if (cSample.riverFactor > 0.2 || cSample.height < params.waterLevel + 0.3) continue;

      const count = 5 + fIdx;
      for (let i = 0; i < count; i++) {
        const rx = hash2D(i * 17 + fIdx, fIdx * 31, seed + 831) - 0.5;
        const rz = hash2D(i * 23 - fIdx, fIdx * 47, seed + 832) - 0.5;
        const gx = cx + rx * 6.5;
        const gz = cz + rz * 6.5;
        const s = sampler.sample(gx, gz, params);
        if (s.height < params.waterLevel + 0.2) continue;

        const grave = new THREE.Group();
        grave.position.set(gx, s.height - 0.1, gz);
        grave.rotation.set(rx * 0.28, Math.atan2(ps.dirX, ps.dirZ) + rx * 0.5, rz * 0.24);

        const post = new THREE.Mesh(postGeo, this.crossMat);
        post.position.y = 0.72;
        const bar = new THREE.Mesh(crossGeo, this.crossMat);
        bar.position.y = 1.05;
        grave.add(post, bar);
        group.add(grave);
      }
    }
  }

  /** Sparse smoldering ember beds strictly inside Burned Forest shell craters */
  private buildBurnedForestEmbers(
    group: THREE.Group,
    sampler: WorldSampler,
    params: WorldParams,
    seed: number
  ): void {
    const step = 40;
    let count = 0;
    const { embers: maxEmbers, embersInCraters } = sampler.place;

    for (let z = -GAS_START_RADIUS + 24; z <= GAS_START_RADIUS - 24 && count < maxEmbers; z += step) {
      for (let x = -GAS_START_RADIUS + 24; x <= GAS_START_RADIUS - 24 && count < maxEmbers; x += step) {
        const rx = hash2D(x * 7, z * 11, seed + 841);
        const wx = x + (rx - 0.5) * 14;
        const wz = z + (hash2D(x * 19, z * 5, seed + 842) - 0.5) * 14;
        const s = sampler.sample(wx, wz, params);
        if (s.biomes.burned > 0.45 && (embersInCraters ? s.craterFactor > 0.28 : rx > 0.55 && s.pathFactor < 0.05) && s.height > params.waterLevel + 0.25) {
          const emberGeo = new THREE.CircleGeometry(0.95 + rx * 0.85, 8);
          emberGeo.rotateX(-Math.PI / 2);
          const emberMesh = new THREE.Mesh(emberGeo, this.emberMat);
          emberMesh.position.set(wx, s.height + 0.14, wz);
          group.add(emberMesh);

          this.embers.push({ x: wx, y: s.height + 1.1, z: wz, phase: rx * Math.PI * 2, distSq: 0, power: 1 });
          count++;
        }
      }
    }
  }

  /** Two small tight flocks of dark crows wheeling around the Obelisk and a burned grove */
  private buildBirdFlocks(
    group: THREE.Group,
    sampler: WorldSampler,
    params: WorldParams
  ): void {
    const layout = sampler.layout!;
    const obsY = sampler.sample(layout.obeliskPos.x, layout.obeliskPos.z, params).height;

    const birdGeo = new THREE.BufferGeometry();
    // Simple swept V-wing silhouette
    const verts = new Float32Array([
      0, 0, 0.25, -0.65, 0.12, -0.18, 0, 0, -0.1,
      0, 0, 0.25, 0, 0, -0.1, 0.65, 0.12, -0.18,
    ]);
    birdGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

    const midX = (layout.spawnPos.x + layout.obeliskPos.x) * 0.45;
    const midZ = (layout.spawnPos.z + layout.obeliskPos.z) * 0.45;
    const flocks = [
      {
        center: new THREE.Vector3(layout.obeliskPos.x, obsY + 135, layout.obeliskPos.z),
        radius: 48,
        count: 14,
      },
      {
        center: new THREE.Vector3(midX, sampler.sample(midX, midZ, params).height + 31, midZ),
        radius: 22,
        count: 8,
      },
    ];

    for (const flock of flocks) {
      for (let i = 0; i < flock.count; i++) {
        const mesh = new THREE.Mesh(birdGeo, this.birdMat);
        mesh.scale.setScalar(1.1 + (i % 3) * 0.25);
        group.add(mesh);
        this.birds.push({
          mesh,
          center: flock.center,
          radius: flock.radius + (i % 5) * 3.5,
          angle: (i / flock.count) * Math.PI * 2,
          speed: 0.24 + (i % 4) * 0.04,
          altOffset: ((i % 5) - 2) * 2.8,
          flapPhase: i * 1.1,
        });
      }
    }
  }

  public update(dt: number, elapsed: number, camPos: THREE.Vector3): void {
    // Flicker the smoldering ember fires nearest the player gently
    for (const e of this.embers) e.distSq = (e.x - camPos.x) ** 2 + (e.z - camPos.z) ** 2;
    this.embers.sort(nearestFirst);
    const next = this.embers[this.emberLights.length];
    const nextDist = next ? Math.sqrt(next.distSq) : Infinity;
    for (let i = 0; i < this.emberLights.length; i++) {
      const light = this.emberLights[i];
      const e = this.embers[i];
      if (!e) {
        light.intensity = 0;
        continue;
      }
      light.position.set(e.x, e.y, e.z);
      light.intensity =
        e.power * EMBER_INTENSITY * Math.min(1, (nextDist - Math.sqrt(e.distSq)) / EMBER_FADE) * (0.78 + Math.sin(elapsed * 7.5 + e.phase) * 0.16 + Math.sin(elapsed * 13.2 + e.phase * 2) * 0.08);
    }

    // Circle crows steadily around the Obelisk & valley
    for (const b of this.birds) {
      b.angle += b.speed * dt;
      const x = b.center.x + Math.cos(b.angle) * b.radius;
      const z = b.center.z + Math.sin(b.angle) * b.radius;
      const y = b.center.y + b.altOffset + Math.sin(elapsed * 1.2 + b.flapPhase) * 1.2;
      b.mesh.position.set(x, y, z);

      const nx = b.center.x + Math.cos(b.angle + 0.08) * b.radius;
      const nz = b.center.z + Math.sin(b.angle + 0.08) * b.radius;
      b.mesh.lookAt(nx, y, nz);
      // Subtle wing flap bank
      b.mesh.rotateZ(Math.sin(elapsed * 6.5 + b.flapPhase) * 0.22);
    }
  }
}
