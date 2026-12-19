import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { hash2D, smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { PoiSlot } from './poiAllocator';

interface SwayingFigure {
  pivot: THREE.Group;
  phase: number;
  amp: number;
}

/**
 * POI #6: The Hanging Tree & Impaled Field.
 * Inspired by `Hanging Tree.jpg` and `Men Impailed By Spikes.jpg`:
 * - Colossal ~32m gnarled dead tree crowning a dark blood-stained hollow
 * - 7 hanging figures gently swaying on ropes from the high boughs
 * - 14 tall leaning impaling pikes encircling the site with silhouetted slumped figures
 * - Two hollow gothic abbey ruin gable walls framing the tree in the mist
 */
export class HangingTreePOI {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2;
  public readonly yaw: number;
  public readonly clearRadius = 38;
  public groundY: number;

  private swaying: SwayingFigure[] = [];
  private lanternLight: THREE.PointLight | null = null;

  constructor(slot: PoiSlot) {
    this.center = slot.center;
    this.roadLink = slot.roadLink;
    this.groundY = slot.groundY;

    const dx = this.roadLink.x - this.center.x;
    const dz = this.roadLink.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.clearRadius + margin;
  }

  public getSpurPathFactor(x: number, z: number): number {
    const vx = this.center.x - this.roadLink.x;
    const vz = this.center.z - this.roadLink.z;
    const len = Math.hypot(vx, vz) || 1;
    const ux = vx / len;
    const uz = vz / len;
    const px = x - this.roadLink.x;
    const pz = z - this.roadLink.z;
    const proj = px * ux + pz * uz;
    if (proj < -2 || proj > len - 22) return 0;
    const t = Math.max(0, Math.min(1, proj / len));
    const cx = this.roadLink.x + ux * (t * len);
    const cz = this.roadLink.z + uz * (t * len);
    const dist = Math.hypot(x - cx, z - cz);
    return 1.0 - smoothstep(2.4, 5.0, dist);
  }

  private addLimb(
    parent: THREE.Group,
    mat: THREE.Material,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    rBot: number,
    rTop: number,
    segs = 6
  ): THREE.Vector3 {
    const nDir = dir.clone().normalize();
    const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs);
    geo.translate(0, len * 0.5, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nDir);
    geo.applyQuaternion(quat);
    geo.translate(origin.x, origin.y, origin.z);
    parent.add(new THREE.Mesh(geo, mat));
    return origin.clone().addScaledVector(nDir, len);
  }

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    this.swaying = [];

    const barkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#241f1e'),
      bumpMap: assets.textures.barkBump,
      bumpScale: 0.28,
      roughness: 0.96,
    });
    const figureMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1c1818'),
      roughness: 0.95,
    });
    const ropeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#574a3c'),
    });
    const bloodPoolMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4a0e0c'),
      roughness: 0.22,
      metalness: 0.45,
      transparent: true,
      opacity: 0.88,
    });
    const ruinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3a3533'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.34,
      roughness: 0.92,
      flatShading: true,
    });
    const pikeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2c2420'),
      bumpMap: assets.textures.barkBump,
      bumpScale: 0.14,
      roughness: 0.92,
    });

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * cosY + lz * sinY,
      z: this.center.z - lx * sinY + lz * cosY,
    });

    // 1. Dark blood-stained hollow pool under the roots (echoing Hanging Tree.jpg)
    const pool = new THREE.Mesh(new THREE.CircleGeometry(10.5, 20), bloodPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.08;
    root.add(pool);

    // 2. Colossal ~32m ancient gnarled dead tree
    const treeGroup = new THREE.Group();
    const s1 = this.addLimb(treeGroup, barkMat, new THREE.Vector3(0, -0.8, 0), new THREE.Vector3(0.06, 1.0, 0.02), 8.5, 2.8, 1.9, 8);
    const s2 = this.addLimb(treeGroup, barkMat, s1, new THREE.Vector3(-0.08, 1.0, -0.04), 7.5, 1.9, 1.35, 8);
    const s3 = this.addLimb(treeGroup, barkMat, s2, new THREE.Vector3(0.05, 1.0, 0.06), 6.2, 1.35, 0.85, 7);

    // Heavy sprawling root buttresses anchored deep into the hollow
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      this.addLimb(
        treeGroup,
        barkMat,
        new THREE.Vector3(Math.cos(a) * 1.4, 3.2, Math.sin(a) * 1.4),
        new THREE.Vector3(Math.cos(a) * 0.9, -0.68, Math.sin(a) * 0.9),
        6.2 + (i % 2) * 1.6,
        0.95,
        0.35,
        6
      );
    }

    // Sweeping horizontal/upward boughs holding the swaying hanging figures
    const boughSpecs = [
      { o: s2.clone().add(new THREE.Vector3(0, -1.8, 0)), d: new THREE.Vector3(-1.0, 0.22, 0.25), len: 12.0, rB: 0.95, rT: 0.26, ropeT: 0.62, ropeLen: 5.8 },
      { o: s2.clone().add(new THREE.Vector3(0, -1.2, 0)), d: new THREE.Vector3(1.0, 0.26, -0.2), len: 12.8, rB: 0.98, rT: 0.28, ropeT: 0.56, ropeLen: 6.4 },
      { o: s2.clone().add(new THREE.Vector3(0, -0.4, 0)), d: new THREE.Vector3(-0.78, 0.48, -0.58), len: 11.2, rB: 0.82, rT: 0.22, ropeT: 0.66, ropeLen: 5.2 },
      { o: s2.clone().add(new THREE.Vector3(0, 0.2, 0)), d: new THREE.Vector3(0.75, 0.52, 0.62), len: 11.5, rB: 0.82, rT: 0.22, ropeT: 0.6, ropeLen: 6.0 },
      { o: s3.clone().add(new THREE.Vector3(0, -2.5, 0)), d: new THREE.Vector3(0.18, 0.42, 0.92), len: 10.5, rB: 0.72, rT: 0.2, ropeT: 0.72, ropeLen: 6.8 },
      { o: s3.clone().add(new THREE.Vector3(0, -1.4, 0)), d: new THREE.Vector3(-0.88, 0.58, 0.12), len: 10.0, rB: 0.68, rT: 0.18, ropeT: 0.78, ropeLen: 5.5 },
      { o: s3.clone().add(new THREE.Vector3(0, -0.8, 0)), d: new THREE.Vector3(0.62, 0.66, -0.55), len: 9.8, rB: 0.65, rT: 0.18, ropeT: 0.7, ropeLen: 6.2 },
    ];

    for (let i = 0; i < boughSpecs.length; i++) {
      const b = boughSpecs[i];
      const tip = this.addLimb(treeGroup, barkMat, b.o, b.d, b.len, b.rB, b.rT, 6);

      // Secondary reaching upper twigs for dramatic tangled crown
      const twigDirA = b.d.clone().normalize().add(new THREE.Vector3(0.25, 0.75, -0.2));
      const twigDirB = b.d.clone().normalize().add(new THREE.Vector3(-0.3, 0.62, 0.3));
      this.addLimb(treeGroup, barkMat, b.o.clone().lerp(tip, 0.55), twigDirA, 6.2, b.rT * 1.4, 0.08, 4);
      this.addLimb(treeGroup, barkMat, b.o.clone().lerp(tip, 0.8), twigDirB, 5.4, b.rT, 0.06, 4);

      // Hanging rope + gently swaying silhouette attached directly to this bough
      const anchor = b.o.clone().lerp(tip, b.ropeT);
      const pivot = new THREE.Group();
      pivot.position.copy(anchor);

      const ropeGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -b.ropeLen, 0),
      ]);
      pivot.add(new THREE.Line(ropeGeo, ropeMat));

      const body = this.buildSilhouetteBody(figureMat, false);
      body.position.set(0, -b.ropeLen - 0.15, 0);
      body.rotation.y = i * 1.1;
      pivot.add(body);

      treeGroup.add(pivot);
      this.swaying.push({ pivot, phase: i * 1.35, amp: 0.065 + (i % 3) * 0.025 });
    }

    // Upper central crown spire branches reaching ~32m high
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      this.addLimb(
        treeGroup,
        barkMat,
        s3,
        new THREE.Vector3(Math.cos(a) * 0.5, 0.92, Math.sin(a) * 0.5),
        8.8 + (i % 2) * 2.2,
        0.58,
        0.1,
        5
      );
    }

    root.add(treeGroup);
    collisions?.addCircle(this.center.x, this.center.z, 3.2, this.groundY + 12.0);

    // 3. Ring of 14 tall leaning impaling pikes with slumped silhouetted figures (Men Impailed By Spikes.jpg)
    const pikeGeo = new THREE.CylinderGeometry(0.055, 0.14, 1.0, 5);
    const pikeCount = 14;
    for (let i = 0; i < pikeCount; i++) {
      const h1 = hash2D(i * 19, 11, seed + 961);
      const h2 = hash2D(i * 23, 37, seed + 962);
      const ang = (i / pikeCount) * Math.PI * 2 + (h1 - 0.5) * 0.18;
      // Leave a narrow open gap facing the entrance (+Z) so the player walks right in
      if (Math.abs(Math.sin(ang)) < 0.25 && Math.cos(ang) > 0.85) continue;

      const rad = 16.5 + h2 * 10.5;
      const px = Math.sin(ang) * rad;
      const pz = Math.cos(ang) * rad;
      const pH = 6.2 + h1 * 3.4;

      const pGroup = new THREE.Group();
      pGroup.position.set(px, -0.3, pz);
      pGroup.rotation.set((h1 - 0.5) * 0.16, ang + h2 * 0.5, (h2 - 0.5) * 0.18);

      const pike = new THREE.Mesh(pikeGeo, pikeMat);
      pike.scale.set(1, pH, 1);
      pike.position.y = pH * 0.5;
      pGroup.add(pike);

      // Slumped figure impaled near the top of the pike
      const impaled = this.buildSilhouetteBody(figureMat, true);
      impaled.position.set(0, pH - 1.35 - h2 * 0.45, 0.08);
      impaled.rotation.set(0.32 + h1 * 0.25, h2 * Math.PI * 2, (h1 - 0.5) * 0.35);
      pGroup.add(impaled);

      root.add(pGroup);
    }

    // 4. Two flanking hollow gothic abbey ruin gable walls (echoing Hanging Tree.jpg)
    const gableConfigs = [
      { lx: -24.5, lz: -11.0, yaw: 0.42 },
      { lx: 25.0, lz: -9.5, yaw: -0.48 },
    ];
    for (const gc of gableConfigs) {
      const gable = this.buildGothicRuinWall(ruinMat);
      gable.position.set(gc.lx, -0.5, gc.lz);
      gable.rotation.y = gc.yaw;
      root.add(gable);
      const w = toWorld(gc.lx, gc.lz);
      collisions?.addBox(w.x, w.z, 13.5, 2.4, this.yaw + gc.yaw, this.groundY + 13.5);
    }

    // Subtle dim warm ground lantern lighting the dark roots from below (no sky beam!)
    const lantern = new THREE.PointLight(new THREE.Color('#b83824'), 4.2, 34, 1.4);
    lantern.position.set(3.5, 2.2, 6.5);
    root.add(lantern);
    this.lanternLight = lantern;

    return root;
  }

  /** Minimal weathered human silhouette for hanging/impaled storytelling */
  private buildSilhouetteBody(mat: THREE.Material, slumped: boolean): THREE.Group {
    const g = new THREE.Group();

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.92, 6), mat);
    torso.position.y = -0.58;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 6, 6), mat);
    head.position.set(0, slumped ? -0.1 : -0.02, slumped ? 0.16 : 0.08);
    g.add(head);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.78, 5), mat);
      arm.position.set(side * 0.28, slumped ? -0.62 : -0.68, slumped ? 0.1 : 0);
      arm.rotation.z = slumped ? side * 0.28 : side * 0.08;
      arm.rotation.x = slumped ? -0.3 : 0;
      g.add(arm);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.95, 5), mat);
      leg.position.set(side * 0.13, -1.42, 0);
      leg.rotation.z = side * 0.06;
      leg.rotation.x = slumped ? 0.2 : 0;
      g.add(leg);
    }

    return g;
  }

  private buildGothicRuinWall(mat: THREE.Material): THREE.Group {
    const shape = new THREE.Shape();
    shape.moveTo(-6.8, 0);
    shape.lineTo(-6.8, 9.5);
    shape.lineTo(-4.2, 11.2);
    shape.lineTo(-1.0, 14.5);
    shape.lineTo(1.8, 12.2);
    shape.lineTo(5.6, 8.2);
    shape.lineTo(6.8, 0);
    shape.closePath();

    // Tall gothic arched window cutouts
    for (const wx of [-3.1, 0.0, 3.1]) {
      const hole = new THREE.Path();
      const wh = wx === 0 ? 7.2 : 5.4;
      hole.moveTo(wx - 0.95, 1.8);
      hole.lineTo(wx - 0.95, 1.8 + wh);
      hole.absarc(wx, 1.8 + wh, 0.95, Math.PI, 0, true);
      hole.lineTo(wx + 0.95, 1.8);
      hole.closePath();
      shape.holes.push(hole);
    }

    const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
    geo.translate(0, 0, -0.8);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, mat));
    return g;
  }

  public update(elapsed: number): void {
    for (const s of this.swaying) {
      s.pivot.rotation.z = Math.sin(elapsed * 0.85 + s.phase) * s.amp;
      s.pivot.rotation.x = Math.cos(elapsed * 0.6 + s.phase) * s.amp * 0.55;
    }
    if (this.lanternLight) {
      this.lanternLight.intensity = 4.2 * (0.82 + Math.sin(elapsed * 4.5) * 0.14);
    }
  }
}
