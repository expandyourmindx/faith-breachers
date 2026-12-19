import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { hash2D, smoothstep } from '../noise';
import { ObeliskPathLayout, Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { GAS_START_RADIUS, WorldParams } from '../types';

export interface MegaStatuesBird {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  zOff: number;
  yBase: number;
  speed: number;
  flapPhase: number;
}

export class MegaStatuesPOI {
  public readonly center: Vec2;
  public readonly entrance: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2; // Unit vector from center -> entrance (out the mouth)
  public readonly yaw: number;
  public readonly length = 64;
  public readonly corridorHalfWidth = 9.0; // 18m wide canyon floor between the robes
  public groundY: number;

  public birds: MegaStatuesBird[] = [];
  public emberLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];

  constructor(
    layout: ObeliskPathLayout,
    baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number },
    params: WorldParams,
    seed: number
  ) {
    // Search for a dramatic single POI spot inside the playable zone,
    // well clear of the Obelisk arena, player spawn, and direct spawn->Obelisk sightline.
    let bestCenter: Vec2 = { x: -85, z: -85 };
    let bestScore = -Infinity;
    let bestLink: Vec2 = { x: 0, z: 0 };

    for (let i = 0; i < 48; i++) {
      const ang = (i / 48) * Math.PI * 2 + (seed % 17) * 0.08;
      const r = 135 + (hash2D(i * 11, 7, seed + 901) * 90);
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      if (Math.hypot(x, z) > GAS_START_RADIUS - 50) continue;

      const dObs = Math.hypot(x - layout.obeliskPos.x, z - layout.obeliskPos.z);
      if (dObs < 95) continue;

      const dSpawn = Math.hypot(x - layout.spawnPos.x, z - layout.spawnPos.z);
      if (dSpawn < 80) continue;

      if (layout.isInSpawnSightline(x, z)) continue;

      const pInfo = layout.getPathInfo(x, z);
      if (pInfo.dist < 48 || pInfo.dist > 145) continue;

      const s = baseSample(x, z, params);
      if (s.riverFactor > 0.15) continue;

      // Prefer solid dry land at an ideal scenic distance off the main road (~70–95m)
      const score = 100 - Math.abs(pInfo.dist - 82) + s.height * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestCenter = { x, z };
        const ps = layout.samplePathAt(pInfo.t);
        bestLink = { x: ps.x, z: ps.z };
      }
    }

    this.center = bestCenter;
    this.roadLink = bestLink;

    const dx = this.roadLink.x - this.center.x;
    const dz = this.roadLink.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);

    this.entrance = {
      x: this.center.x + this.forward.x * (this.length * 0.5),
      z: this.center.z + this.forward.z * (this.length * 0.5),
    };

    const sCenter = baseSample(this.center.x, this.center.z, params);
    this.groundY = Math.max(sCenter.height, params.waterLevel + 1.2);
  }

  /** Returns true if (x, z) is inside the Mega Statues canyon/plaza footprint */
  public isInside(x: number, z: number, margin = 0): boolean {
    const dx = x - this.center.x;
    const dz = z - this.center.z;
    const along = dx * this.forward.x + dz * this.forward.z;
    const perp = Math.abs(-dx * this.forward.z + dz * this.forward.x);
    return Math.abs(along) <= this.length * 0.5 + 8 + margin && perp <= this.corridorHalfWidth + 16 + margin;
  }

  /** Returns 0..1 weight for the short worn spur trail linking the main road to the canyon mouth */
  public getSpurPathFactor(x: number, z: number): number {
    const vx = this.entrance.x - this.roadLink.x;
    const vz = this.entrance.z - this.roadLink.z;
    const len = Math.hypot(vx, vz) || 1;
    const ux = vx / len;
    const uz = vz / len;
    const px = x - this.roadLink.x;
    const pz = z - this.roadLink.z;
    const proj = px * ux + pz * uz;
    if (proj < -2 || proj > len + 6) return 0;
    const t = Math.max(0, Math.min(1, proj / len));
    const cx = this.roadLink.x + ux * (t * len);
    const cz = this.roadLink.z + uz * (t * len);
    const dist = Math.hypot(x - cx, z - cz);
    return 1.0 - smoothstep(2.4, 5.2, dist);
  }

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;

    // Materials tailored to Mega Statues.jpg (dark ochre-umber robes, pale weathered skulls, deep shadow hollows)
    const robeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3d322c'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.42,
      roughness: 0.94,
      metalness: 0.04,
      flatShading: true,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2d2420'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.5,
      roughness: 0.96,
      flatShading: true,
    });
    const skullMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7a6c60'),
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.25,
      roughness: 0.88,
      metalness: 0.05,
    });
    const hollowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#090606'),
    });
    const causewayMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8c7f72'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.22,
      roughness: 0.86,
      metalness: 0.06,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff6e2b'),
    });

    // 1. Bright weathered stone processional causeway floor running through the canyon
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(this.corridorHalfWidth * 2 + 4, 2.4, this.length + 12),
      causewayMat
    );
    floor.position.set(0, -1.05, 0);
    root.add(floor);

    // 2. Massive slanted backing canyon walls behind the two rows of statues
    for (const side of [-1, 1]) {
      const backWall = new THREE.Mesh(
        new THREE.BoxGeometry(9.0, 56, this.length + 4),
        wallMat
      );
      backWall.position.set(side * (this.corridorHalfWidth + 8.2), 20, 0);
      backWall.rotation.z = side * 0.08;
      root.add(backWall);

      // Subtle rising upper crest silhouette echoing the diagonal wall line in Mega Statues.jpg
      const crest = new THREE.Mesh(
        new THREE.BoxGeometry(6.5, 10, this.length + 2),
        wallMat
      );
      crest.position.set(side * (this.corridorHalfWidth + 9.2), 43, -2);
      crest.rotation.x = 0.14;
      root.add(crest);

      // Solid canyon wall collider encompassing both the robed giants and backing monolith
      const localX = side * (this.corridorHalfWidth + 6.2);
      const wx = this.center.x + localX * Math.cos(this.yaw);
      const wz = this.center.z - localX * Math.sin(this.yaw);
      collisions?.addBox(wx, wz, 13.0, this.length + 4, this.yaw, this.groundY + 56);
    }

    // 3. Two facing rows of 6 colossal hooded robed skull-giants (12 total)
    const countPerSide = 6;
    const spacing = this.length / countPerSide;

    for (const side of [-1, 1]) {
      for (let i = 0; i < countPerSide; i++) {
        const z = -this.length * 0.5 + (i + 0.5) * spacing;
        const h1 = hash2D(i * 13 + (side > 0 ? 5 : 0), side * 7, seed + 921);
        const h2 = hash2D(i * 29, side * 19 + 3, seed + 922);

        // Stagger height dramatically from rear (~49m) to mouth (~41m)
        const stature = 40 + (1 - i / (countPerSide - 1)) * 8.5 + (h1 - 0.5) * 4.5;
        const fig = this.buildColossalFigure(
          stature,
          h1,
          h2,
          robeMat,
          skullMat,
          hollowMat,
          i % 3 === 1, // Jagged stone crown on select giants
          i % 2 === 0  // Clasped praying hands on alternating giants
        );
        fig.position.set(side * (this.corridorHalfWidth + 3.4), -3.5, z);
        // Face inward across the canyon floor
        fig.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        root.add(fig);
      }
    }

    // 4. Dim warm braziers framing the canyon mouth (depth cue, no sky beam!)
    for (const side of [-1, 1]) {
      const bx = side * (this.corridorHalfWidth - 1.2);
      const bz = this.length * 0.5 + 1.5;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, 2.2, 6), wallMat);
      base.position.set(bx, 1.0, bz);
      root.add(base);

      const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), emberMat);
      core.position.set(bx, 2.3, bz);
      root.add(core);

      const light = new THREE.PointLight(new THREE.Color('#ff7233'), 3.2, 34, 1.4);
      light.position.set(bx, 3.4, bz);
      root.add(light);
      this.emberLights.push({ light, base: 3.2, phase: side * 1.4 });

      const bWorldX = this.center.x + bx * Math.cos(this.yaw) + bz * Math.sin(this.yaw);
      const bWorldZ = this.center.z - bx * Math.sin(this.yaw) + bz * Math.cos(this.yaw);
      collisions?.addCircle(bWorldX, bWorldZ, 0.9, this.groundY + 2.6);
    }

    // 5. Overhead flock of dark crows circling between the hooded giants
    const birdGeo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      0, 0, 0.28, -0.75, 0.14, -0.2, 0, 0, -0.1,
      0, 0, 0.28, 0, 0, -0.1, 0.75, 0.14, -0.2,
    ]);
    birdGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const birdMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#090809'), side: THREE.DoubleSide });

    this.birds = [];
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(birdGeo, birdMat);
      mesh.scale.setScalar(1.0 + (i % 3) * 0.22);
      root.add(mesh);
      this.birds.push({
        mesh,
        angle: (i / 16) * Math.PI * 2,
        radius: 6 + (i % 5) * 2.2,
        zOff: ((i % 6) - 2.5) * 9.0,
        yBase: 46 + (i % 4) * 3.8,
        speed: 0.35 + (i % 3) * 0.08,
        flapPhase: i * 0.9,
      });
    }

    return root;
  }

  private buildColossalFigure(
    height: number,
    h1: number,
    h2: number,
    robeMat: THREE.Material,
    skullMat: THREE.Material,
    hollowMat: THREE.Material,
    hasCrown: boolean,
    prayingHands: boolean
  ): THREE.Group {
    const g = new THREE.Group();

    // Monolithic draped robe body (slightly tapered upward, broad shoulders)
    const bodyH = height * 0.84;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 6.2, bodyH, 7, 1),
      robeMat
    );
    body.scale.set(1.25, 1.0, 0.85);
    body.position.y = bodyH * 0.5;
    g.add(body);

    // Sculpted draped vertical mantle fold down the chest
    const fold = new THREE.Mesh(
      new THREE.CylinderGeometry(1.8, 3.2, bodyH * 0.92, 5, 1),
      robeMat
    );
    fold.position.set((h1 - 0.5) * 1.4, bodyH * 0.45, 3.2);
    g.add(fold);

    // Broad hunched stone shoulders
    const shoulders = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 5.2, 6.8),
      robeMat
    );
    shoulders.position.set(0, bodyH - 1.2, 0.4);
    g.add(shoulders);

    // Clasped praying hands pressed against the upper chest
    if (prayingHands) {
      const handL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.4, 1.6), skullMat);
      handL.position.set(-0.65, bodyH - 2.6, 4.3);
      handL.rotation.set(-0.22, 0.15, -0.18);
      g.add(handL);

      const handR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.4, 1.6), skullMat);
      handR.position.set(0.65, bodyH - 2.6, 4.3);
      handR.rotation.set(-0.22, -0.15, 0.18);
      g.add(handR);
    }

    // Hooded head group (with subtle tilt & forward gaze looking down at the tiny player)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, bodyH + 2.6, 1.3);
    headGroup.rotation.set(0.18 + (h2 - 0.5) * 0.14, (h1 - 0.5) * 0.18, (h2 - 0.5) * 0.08);

    // Deep hooded cowl
    const cowl = new THREE.Mesh(new THREE.ConeGeometry(3.5, 8.2, 6), robeMat);
    cowl.scale.set(1.05, 1.0, 1.25);
    cowl.position.set(0, 1.6, -0.4);
    cowl.rotation.x = -0.2;
    headGroup.add(cowl);

    // Dark recessed interior shadow under the hood
    const hoodShadow = new THREE.Mesh(new THREE.SphereGeometry(2.35, 8, 8), hollowMat);
    hoodShadow.position.set(0, 0.3, 0.85);
    headGroup.add(hoodShadow);

    // Pale weathered skull face peeking out from the darkness
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 8), skullMat);
    cranium.scale.set(0.95, 1.12, 0.9);
    cranium.position.set(0, 0.65, 1.55);
    headGroup.add(cranium);

    const jaw = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.4, 1.4), skullMat);
    jaw.position.set(0, -1.0, 1.75);
    headGroup.add(jaw);

    // Dark sunken eye sockets
    for (const sx of [-0.62, 0.62]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.46, 6, 6), hollowMat);
      socket.position.set(sx, 0.55, 2.95);
      headGroup.add(socket);
    }

    // Subtle dark nasal cavity
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 3), hollowMat);
    nose.position.set(0, -0.05, 3.05);
    headGroup.add(nose);

    // Jagged stone crown on select figures
    if (hasCrown) {
      for (let s = 0; s < 5; s++) {
        const ca = ((s / 4) - 0.5) * Math.PI * 0.9;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.6, 4), skullMat);
        spike.position.set(Math.sin(ca) * 1.9, 3.1, Math.cos(ca) * 1.2 + 0.8);
        spike.rotation.z = -Math.sin(ca) * 0.25;
        headGroup.add(spike);
      }
    }

    g.add(headGroup);
    return g;
  }

  public update(dt: number, elapsed: number): void {
    for (const e of this.emberLights) {
      e.light.intensity = e.base * (0.8 + Math.sin(elapsed * 6.8 + e.phase) * 0.2);
    }

    for (const b of this.birds) {
      b.angle += b.speed * dt;
      const x = Math.cos(b.angle) * b.radius;
      const z = b.zOff + Math.sin(b.angle) * (b.radius * 0.7);
      const y = b.yBase + Math.sin(elapsed * 1.3 + b.flapPhase) * 1.4;
      b.mesh.position.set(x, y, z);

      const nx = Math.cos(b.angle + 0.1) * b.radius;
      const nz = b.zOff + Math.sin(b.angle + 0.1) * (b.radius * 0.7);
      b.mesh.lookAt(nx, y, nz);
      b.mesh.rotateZ(Math.sin(elapsed * 7.2 + b.flapPhase) * 0.22);
    }
  }
}
