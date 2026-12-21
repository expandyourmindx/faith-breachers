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
      color: new THREE.Color('#5a4a42'),
      map: assets.textures.barkAlbedo,
      normalMap: assets.textures.barkNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: assets.textures.barkRoughness,
      roughness: 0.96,
    });
    const figureMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#525046'), // Weathered olive-grey greatcoat fabric
      roughness: 0.92,
    });
    const coatDarkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3b3933'), // Darker cape/overcoat mantle
      roughness: 0.94,
    });
    const clothMaskMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#a69e92'), // Pale sackcloth wrapped mask (Officer ref)
      roughness: 0.95,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#211d1c'), // Boots, gloves, web belts, gas-mask rubber
      roughness: 0.72,
      metalness: 0.14,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8c7344'), // Gas-mask lens rings & hose fittings
      roughness: 0.45,
      metalness: 0.68,
    });
    const eyeHoleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#090707'),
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

    // 2. Colossal ~32m ancient gnarled dead tree (with overlapping joints so zero seams appear)
    const treeGroup = new THREE.Group();
    const s1 = this.addLimb(treeGroup, barkMat, new THREE.Vector3(0, -1.0, 0), new THREE.Vector3(0.06, 1.0, 0.02), 9.0, 2.9, 1.98, 9);
    const s2 = this.addLimb(treeGroup, barkMat, s1.clone().add(new THREE.Vector3(0, -0.9, 0)), new THREE.Vector3(-0.08, 1.0, -0.04), 8.2, 2.02, 1.38, 9);
    const s3 = this.addLimb(treeGroup, barkMat, s2.clone().add(new THREE.Vector3(0, -0.8, 0)), new THREE.Vector3(0.05, 1.0, 0.06), 6.8, 1.42, 0.85, 8);

    // Heavy sprawling root buttresses tucked deeper into the flared trunk base
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      this.addLimb(
        treeGroup,
        barkMat,
        new THREE.Vector3(Math.cos(a) * 0.85, 4.4, Math.sin(a) * 0.85),
        new THREE.Vector3(Math.cos(a) * 0.82, -0.72, Math.sin(a) * 0.82),
        7.8 + (i % 2) * 1.4,
        1.15,
        0.38,
        7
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

      const body = this.buildSoldierFigure(
        i % 3,
        false,
        figureMat,
        coatDarkMat,
        clothMaskMat,
        leatherMat,
        brassMat,
        eyeHoleMat
      );
      body.scale.setScalar(1.62);
      body.position.set(0, -b.ropeLen - 0.12, 0);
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

      // Slumped clothed soldier figure impaled near the top of the pike (~1.58x larger)
      const impaled = this.buildSoldierFigure(
        (i + 1) % 3,
        true,
        figureMat,
        coatDarkMat,
        clothMaskMat,
        leatherMat,
        brassMat,
        eyeHoleMat
      );
      impaled.scale.setScalar(1.58);
      impaled.position.set(0, pH - 1.55 - h2 * 0.5, 0.12);
      impaled.rotation.set(0.38 + h1 * 0.22, h2 * Math.PI * 2, (h1 - 0.5) * 0.35);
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

  /**
   * Articulated, clothed Faith Breachers soldier figure with 3 distinct uniform/mask variants:
   *  - 0: Slit-Visor Trench Raider (flared helmet, poncho cape, web rig, breathing hose)
   *  - 1: Cloth-Masked Officer (peaked cap, pale wrapped mask w/ eye holes, shoulder-draped greatcoat)
   *  - 2: Hooded Gas-Mask Trooper (cowl hood, brass dual-lens gas mask & curved hose, rubberized coat)
   */
  private buildSoldierFigure(
    variant: number,
    slumped: boolean,
    coatMat: THREE.Material,
    capeMat: THREE.Material,
    clothMaskMat: THREE.Material,
    leatherMat: THREE.Material,
    brassMat: THREE.Material,
    eyeHoleMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();

    // --- Torso: broad shoulders tapering to belted waist ---
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.21, 0.62, 8), coatMat);
    chest.scale.set(1.18, 1.0, 0.72);
    chest.position.y = -0.58;
    g.add(chest);

    const shoulderPad = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.34), capeMat);
    shoulderPad.position.set(0, -0.32, 0);
    g.add(shoulderPad);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.11, 8), leatherMat);
    belt.scale.set(1.12, 1.0, 0.78);
    belt.position.y = -0.88;
    g.add(belt);

    // Greatcoat skirt / coat tails draping naturally over upper legs
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 0.72, 8, 1, false), variant === 1 ? capeMat : coatMat);
    skirt.scale.set(1.12, 1.0, 0.8);
    skirt.position.set(0, -1.24, slumped ? -0.04 : 0);
    g.add(skirt);

    // --- Variant-specific Headgear, Mask & Overcoat Details ---
    const headPivot = new THREE.Group();
    headPivot.position.set(0, -0.18, slumped ? 0.12 : 0.08);
    headPivot.rotation.set(slumped ? 0.55 : 0.36, 0, slumped ? 0.22 : 0.12);

    const headCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 8, 8),
      variant === 1 ? clothMaskMat : leatherMat
    );
    headCore.scale.set(0.92, 1.12, 0.95);
    headCore.position.y = 0.06;
    headPivot.add(headCore);

    if (variant === 0) {
      // Variant 0: Slit-Visor Trench Raider (Brodie/trench helmet + visor + shoulder poncho + chest rig)
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), leatherMat);
      dome.position.y = 0.11;
      headPivot.add(dome);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.32, 0.04, 10), leatherMat);
      brim.position.y = 0.12;
      headPivot.add(brim);

      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.08), eyeHoleMat);
      visor.position.set(0, 0.06, 0.15);
      headPivot.add(visor);

      // Draped shoulder cape behind torso
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.18, 0.14), capeMat);
      cape.position.set(0, -0.84, -0.2);
      cape.rotation.x = slumped ? 0.24 : 0.08;
      g.add(cape);

      // Chest web pouch rig
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.14), leatherMat);
      pouch.position.set(0, -0.56, 0.19);
      g.add(pouch);

      // Short gas-mask breathing hose curving into chest
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 5, 10, Math.PI), leatherMat);
      hose.position.set(0, -0.28, 0.2);
      hose.rotation.x = 0.35;
      g.add(hose);
    } else if (variant === 1) {
      // Variant 1: Cloth-Masked Officer (peaked cap, pale cloth mask with 2 dark eye holes, draped greatcoat)
      const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.17, 0.12, 8), coatMat);
      capCrown.position.set(0, 0.22, -0.02);
      headPivot.add(capCrown);
      const capPeak = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.16), leatherMat);
      capPeak.position.set(0, 0.17, 0.16);
      capPeak.rotation.x = 0.18;
      headPivot.add(capPeak);

      // Haunting dark button/hole eyes on the pale wrapped cloth mask
      for (const sx of [-0.055, 0.055]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), eyeHoleMat);
        eye.position.set(sx, 0.08, 0.16);
        headPivot.add(eye);
      }

      // Long draped officer greatcoat hanging off shoulders
      const drapeL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.38, 0.38), capeMat);
      drapeL.position.set(-0.34, -0.98, -0.04);
      drapeL.rotation.z = 0.1;
      g.add(drapeL);
      const drapeR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.38, 0.38), capeMat);
      drapeR.position.set(0.34, -0.98, -0.04);
      drapeR.rotation.z = -0.1;
      g.add(drapeR);

      // Diagonal leather cross-belt
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.68, 0.36), leatherMat);
      strap.position.set(0, -0.58, 0.02);
      strap.rotation.z = -0.52;
      g.add(strap);
    } else {
      // Variant 2: Hooded Gas-Mask Trooper (cowl hood, brass dual-lens mask, curved hose across chest)
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.36, 7), coatMat);
      hood.position.set(0, 0.18, -0.05);
      hood.rotation.x = -0.22;
      headPivot.add(hood);

      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.16, 6), leatherMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, -0.02, 0.18);
      headPivot.add(snout);

      // Dual brass-rimmed gas-mask lenses
      for (const sx of [-0.068, 0.068]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.012, 5, 8), brassMat);
        ring.position.set(sx, 0.07, 0.165);
        headPivot.add(ring);
      }

      // Corrugated hose curving diagonally across chest
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, -0.28, 0.24),
        new THREE.Vector3(0.18, -0.56, 0.3),
        new THREE.Vector3(0.22, -0.84, 0.18)
      );
      const hoseGeo = new THREE.TubeGeometry(curve, 8, 0.03, 5, false);
      g.add(new THREE.Mesh(hoseGeo, leatherMat));
    }

    g.add(headPivot);

    // --- Articulated Arms (upper arm + bent forearm + gloved hand) ---
    for (const side of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.36, -0.34, 0);
      armPivot.rotation.set(
        slumped ? -0.45 + (side > 0 ? 0.18 : 0) : 0.12,
        0,
        slumped ? side * 0.32 : side * 0.11
      );

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.072, 0.42, 6), coatMat);
      upper.position.y = -0.21;
      armPivot.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.4, 0);
      elbow.rotation.x = slumped ? -0.38 : -0.18;
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.058, 0.4, 6), coatMat);
      lower.position.y = -0.18;
      elbow.add(lower);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 6, 5), leatherMat);
      hand.position.y = -0.4;
      elbow.add(hand);

      armPivot.add(elbow);
      g.add(armPivot);
    }

    // --- Articulated Legs (upper leg + slight knee bend + heavy dark trench boots) ---
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.15, -1.06, 0);
      hip.rotation.set(
        slumped ? (side > 0 ? 0.28 : -0.12) : (side > 0 ? 0.08 : -0.05),
        0,
        side * (slumped ? 0.12 : 0.04)
      );

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.48, 6), coatMat);
      thigh.position.y = -0.24;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.46, 0);
      knee.rotation.x = slumped ? (side > 0 ? 0.42 : 0.22) : (side > 0 ? 0.2 : 0.1);

      const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.075, 0.48, 6), leatherMat);
      bootShaft.position.y = -0.24;
      knee.add(bootShaft);

      const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.26), leatherMat);
      bootFoot.position.set(0, -0.46, 0.07);
      knee.add(bootFoot);

      hip.add(knee);
      g.add(hip);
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
