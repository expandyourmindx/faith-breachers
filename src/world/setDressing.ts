import * as THREE from 'three';
import { WorldSampler } from './biomes';
import { CollisionWorld } from './collision';
import { hash2D } from './noise';
import { SharedPropAssets } from './props';
import { GAS_START_RADIUS, WorldParams } from './types';

interface EmberLight {
  light: THREE.PointLight;
  baseIntensity: number;
  phase: number;
}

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
  private embers: EmberLight[] = [];
  private birds: BirdInstance[] = [];
  private birdMat: THREE.MeshBasicMaterial;
  private wireMat: THREE.LineBasicMaterial;
  private emberMat: THREE.MeshBasicMaterial;
  private crossMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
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
      this.buildSpawnFrame(group, sampler, assets, params, seed, collisions);
      this.buildTelegraphLine(group, sampler, assets, params, collisions);
      this.buildGraveClusters(group, sampler, params, seed);
      this.buildBirdFlocks(group, sampler, params);
    }

    this.buildTrenchWireFrames(group, sampler, assets, params, seed);
    this.buildBurnedForestEmbers(group, sampler, params, seed);

    this.group = group;
    this.scene.add(group);
  }

  public clear(): void {
    if (this.group) {
      this.scene.remove(this.group);
      this.group = null;
    }
    this.embers = [];
    this.birds = [];
  }

  /**
   * Authored Spawn Framing Vignette — rotates deterministically per seed across 3 silhouettes:
   *  0: Broken Stone Gate (twin brutalist monolith pillars + fractured lintel stubs)
   *  1: Trench / Bunker Exit (timber-and-stone parapet shoulders + duckboard threshold)
   *  2: Flanking Hero Trees (oversized gnarled skeletal dead trees framing the Obelisk)
   */
  private buildSpawnFrame(
    group: THREE.Group,
    sampler: WorldSampler,
    assets: SharedPropAssets,
    params: WorldParams,
    seed: number,
    collisions?: CollisionWorld
  ): void {
    const layout = sampler.layout!;
    const fx = layout.sightlineDir.x;
    const fz = layout.sightlineDir.z;
    const rx = -fz;
    const rz = fx;
    const yaw = Math.atan2(fx, fz);

    const frameGroup = new THREE.Group();
    const spY = sampler.sample(layout.spawnPos.x, layout.spawnPos.z, params).height;
    frameGroup.position.set(layout.spawnPos.x, spY, layout.spawnPos.z);
    frameGroup.rotation.y = yaw;

    // Shared stone/timber landing apron underfoot at spawn
    const apron = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.4, 6.2), assets.stoneMat);
    apron.position.set(0, -0.55, 0.8);
    frameGroup.add(apron);

    // Subtle dim warm ember brazier tucked off the right edge of the frame
    const brazierBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.9, 6), assets.stoneMat);
    brazierBase.position.set(4.1, 0.45, 4.6);
    frameGroup.add(brazierBase);
    const brazierCore = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), this.emberMat);
    brazierCore.position.set(4.1, 1.0, 4.6);
    frameGroup.add(brazierCore);
    const brazierLight = new THREE.PointLight(new THREE.Color('#ff6e2b'), 1.8, 18, 1.5);
    brazierLight.position.set(4.1, 1.5, 4.6);
    frameGroup.add(brazierLight);
    this.embers.push({ light: brazierLight, baseIntensity: 1.8, phase: 0.7 });

    const variant = Math.abs(seed) % 3;

    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: layout.spawnPos.x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
      z: layout.spawnPos.z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
    });

    const brW = toWorld(4.1, 4.6);
    collisions?.addCircle(brW.x, brW.z, 0.6, spY + 1.4);

    if (variant === 0) {
      // --- Variant 0: Broken Stone Gate ---
      for (const side of [-1, 1]) {
        const h = side < 0 ? 11.2 : 9.4;
        const pGroup = new THREE.Group();
        pGroup.position.set(side * 6.8, -1.2, 11.5);
        pGroup.rotation.z = side * 0.055;

        const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.0, 2.8), assets.stoneMat);
        base.position.y = 0.8;
        pGroup.add(base);

        const shaft = new THREE.Mesh(new THREE.BoxGeometry(2.1, h, 2.1), assets.stoneMat);
        shaft.position.y = h * 0.5 + 1.0;
        pGroup.add(shaft);

        const stubLen = side < 0 ? 3.2 : 2.5;
        const stub = new THREE.Mesh(new THREE.BoxGeometry(stubLen, 1.35, 2.2), assets.stoneMat);
        stub.position.set(-side * (stubLen * 0.5 - 0.5), h + 0.9, 0);
        stub.rotation.z = -side * 0.08;
        pGroup.add(stub);

        frameGroup.add(pGroup);

        const pw = toWorld(side * 6.8, 11.5);
        collisions?.addBox(pw.x, pw.z, 2.8, 2.8, yaw, spY + h + 1.5);
      }
    } else if (variant === 1) {
      // --- Variant 1: Trench / Bunker Exit ---
      for (let i = 0; i < 6; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.85), assets.stakeMat);
        plank.position.set(0, 0.12, 3.2 + i * 1.15);
        frameGroup.add(plank);
      }

      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.6, 5.2), assets.stoneMat);
        wall.position.set(side * 6.4, 1.0, 8.8);
        wall.rotation.y = side * 0.18;
        frameGroup.add(wall);

        const ww = toWorld(side * 6.4, 8.8);
        collisions?.addBox(ww.x, ww.z, 4.2, 5.2, yaw + side * 0.18, spY + 3.0);

        const postA = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.8, 0.32), assets.stakeMat);
        postA.position.set(side * 4.5, 2.1, 6.4);
        frameGroup.add(postA);

        const postB = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.4, 0.32), assets.stakeMat);
        postB.position.set(side * 4.8, 2.4, 10.6);
        frameGroup.add(postB);

        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 5.2), assets.stakeMat);
        beam.position.set(side * 4.65, 4.7, 8.5);
        beam.rotation.x = 0.06;
        frameGroup.add(beam);
      }
    } else {
      // --- Variant 2: Flanking Hero Dead Trees ---
      for (const side of [-1, 1]) {
        const treeX = layout.spawnPos.x + fx * 12.5 + rx * (side * 8.2);
        const treeZ = layout.spawnPos.z + fz * 12.5 + rz * (side * 8.2);
        const groundY = sampler.sample(treeX, treeZ, params).height;

        const heroTree = new THREE.Mesh(assets.deadTreeGeo, assets.deadTreeMat);
        heroTree.position.set(treeX, groundY - 0.35, treeZ);
        const sc = side < 0 ? 1.85 : 1.65;
        heroTree.scale.set(sc * 0.95, sc, sc * 0.95);
        heroTree.rotation.set(0.06, yaw + side * 1.15, side * 0.16);
        group.add(heroTree);
        collisions?.addCircle(treeX, treeZ, 0.72, groundY + 14);
      }

      // Low flanking weathered cairn stones anchoring the threshold
      for (const side of [-1, 1]) {
        const cairn = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.4), assets.stoneMat);
        cairn.position.set(side * 5.6, 0.5, 8.2);
        cairn.rotation.y = side * 0.35;
        frameGroup.add(cairn);
        const cw = toWorld(side * 5.6, 8.2);
        collisions?.addBox(cw.x, cw.z, 1.6, 1.4, yaw + side * 0.35, spY + 1.4);
      }
    }

    group.add(frameGroup);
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

    const sideOffset = 6.6;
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
      const s = sampler.sample(px, pz, params);
      // Skip placing a pole directly in water — wires span cleanly over the creek
      if (s.riverFactor > 0.25 || s.height < params.waterLevel + 0.25) continue;

      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, s.height - 0.3, pz);
      const yaw = Math.atan2(ps.dirX, ps.dirZ);
      const leanSeed = hash2D(Math.floor(px), Math.floor(pz), sampler.seedNum + 811);
      poleGroup.rotation.set((leanSeed - 0.5) * 0.09, yaw, (leanSeed - 0.5) * 0.1);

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
    const maxEmbers = 8;

    for (let z = -GAS_START_RADIUS + 24; z <= GAS_START_RADIUS - 24 && count < maxEmbers; z += step) {
      for (let x = -GAS_START_RADIUS + 24; x <= GAS_START_RADIUS - 24 && count < maxEmbers; x += step) {
        const rx = hash2D(x * 7, z * 11, seed + 841);
        const wx = x + (rx - 0.5) * 14;
        const wz = z + (hash2D(x * 19, z * 5, seed + 842) - 0.5) * 14;
        const s = sampler.sample(wx, wz, params);
        if (s.biomes.burned > 0.45 && s.craterFactor > 0.28 && s.height > params.waterLevel + 0.25) {
          const emberGeo = new THREE.CircleGeometry(0.95 + rx * 0.85, 8);
          emberGeo.rotateX(-Math.PI / 2);
          const emberMesh = new THREE.Mesh(emberGeo, this.emberMat);
          emberMesh.position.set(wx, s.height + 0.14, wz);
          group.add(emberMesh);

          const light = new THREE.PointLight(new THREE.Color('#ff5e1f'), 2.2, 24, 1.6);
          light.position.set(wx, s.height + 1.1, wz);
          group.add(light);
          this.embers.push({ light, baseIntensity: 2.2, phase: rx * Math.PI * 2 });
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

    const flocks = [
      {
        center: new THREE.Vector3(layout.obeliskPos.x, obsY + 135, layout.obeliskPos.z),
        radius: 48,
        count: 14,
      },
      {
        center: new THREE.Vector3(
          (layout.spawnPos.x + layout.obeliskPos.x) * 0.45,
          34,
          (layout.spawnPos.z + layout.obeliskPos.z) * 0.45
        ),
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

  public update(dt: number, elapsed: number): void {
    // Flicker smoldering ember fires gently
    for (const e of this.embers) {
      e.light.intensity =
        e.baseIntensity * (0.78 + Math.sin(elapsed * 7.5 + e.phase) * 0.16 + Math.sin(elapsed * 13.2 + e.phase * 2) * 0.08);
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
