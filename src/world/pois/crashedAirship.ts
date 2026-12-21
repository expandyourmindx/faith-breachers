import * as THREE from 'three';
import { buildZeppelinGroup } from '../airships';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { PoiSlot } from './poiAllocator';

interface SmokePuff {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  phase: number;
  speed: number;
}

/**
 * POI #4: Crashed Zeppelin Airship sticking up at a dramatic angle from the ground.
 * Reuses the existing zeppelin model from `airships.ts`, adding a snapped nose section,
 * scorched impact trench, exposed rib debris, smoldering ember glow, and rising smoke.
 */
export class CrashedAirshipPOI {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2;
  public readonly yaw: number;
  public readonly clearRadius = 56;
  public groundY: number;

  private emberLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];
  private smokePuffs: SmokePuff[] = [];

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
    if (proj < -2 || proj > len - 28) return 0;
    const t = Math.max(0, Math.min(1, proj / len));
    const cx = this.roadLink.x + ux * (t * len);
    const cz = this.roadLink.z + uz * (t * len);
    const dist = Math.hypot(x - cx, z - cz);
    return 1.0 - smoothstep(2.4, 5.0, dist);
  }

  public buildGroup(assets: SharedPropAssets, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;

    this.emberLights = [];
    this.smokePuffs = [];

    const hullMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#665c58'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: assets.textures.metalRoughness,
      roughness: 0.88,
      metalness: 0.38,
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3d3838'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      roughness: 0.78,
      metalness: 0.58,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4e4442'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      roughness: 0.86,
      metalness: 0.35,
    });
    const dimLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff5e2b'),
    });
    const scorchMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#362c28'),
      map: assets.textures.mudAlbedo,
      normalMap: assets.textures.mudNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: assets.textures.mudRoughness,
      roughness: 0.96,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff551c'),
    });
    const smokeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#1a1615'),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * cosY + lz * sinY,
      z: this.center.z - lx * sinY + lz * cosY,
    });

    // 1. Dark scorched impact crater mound/skid scar right under the nose
    const crater = new THREE.Mesh(new THREE.CylinderGeometry(16, 21, 1.4, 16), scorchMat);
    crater.scale.set(1.0, 1.0, 1.55);
    crater.position.set(0, -0.3, -2);
    root.add(crater);

    // 2. Main broken zeppelin hull buried nose-down, tail & cruciform fins soaring ~44m into the sky!
    const { group: ship } = buildZeppelinGroup(hullMat, ribMat, finMat, dimLightMat);
    ship.scale.setScalar(11.4);
    ship.rotation.set(0.56, 0.14, -0.18); // ~32° dramatic nose-down angle
    ship.position.set(0, 12.5, 4.0);
    root.add(ship);

    // Solid collider along the grounded forward fuselage section
    const hw = toWorld(0, -6);
    collisions?.addBox(hw.x, hw.z, 19.0, 40.0, this.yaw + 0.14, this.groundY + 22);

    // 3. Torn exposed rib rings & girder wreckage lying along the skid line
    const bentRibGeo = new THREE.TorusGeometry(6.8, 0.35, 6, 16, Math.PI * 1.15);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(bentRibGeo, ribMat);
      rib.position.set((i % 2 === 0 ? -1 : 1) * (8 + i * 2.5), 0.8, -14 - i * 5.2);
      rib.rotation.set(0.5 + i * 0.25, i * 0.9, 0.35 - i * 0.15);
      root.add(rib);
    }

    // Detached snapped bow/nose cone resting off to the side
    const noseGeo = new THREE.SphereGeometry(7.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
    noseGeo.scale(1.0, 1.6, 1.0);
    const nose = new THREE.Mesh(noseGeo, hullMat);
    nose.position.set(-14.5, 1.5, -18.5);
    nose.rotation.set(1.22, -0.65, 0.35);
    root.add(nose);

    const nw = toWorld(-14.5, -18.5);
    collisions?.addCircle(nw.x, nw.z, 7.2, this.groundY + 9.0);

    // 4. Smoldering wreck fires + drifting dark smoke column
    const fireSpots = [
      new THREE.Vector3(-2.5, 2.2, -10.0),
      new THREE.Vector3(3.5, 5.5, -1.5),
    ];
    const smokeGeo = new THREE.SphereGeometry(1, 8, 6);

    for (let i = 0; i < fireSpots.length; i++) {
      const fp = fireSpots[i];
      const ember = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.4, 0.35, 8), emberMat);
      ember.position.set(fp.x, fp.y * 0.35, fp.z);
      root.add(ember);

      const light = new THREE.PointLight(new THREE.Color('#ff5e1f'), 4.8, 46, 1.35);
      light.position.set(fp.x, fp.y + 1.8, fp.z);
      root.add(light);
      this.emberLights.push({ light, base: 4.8, phase: i * 2.1 });

      for (let p = 0; p < 5; p++) {
        const puff = new THREE.Mesh(smokeGeo, smokeMat.clone());
        puff.position.copy(fp);
        root.add(puff);
        this.smokePuffs.push({
          mesh: puff,
          origin: fp.clone(),
          phase: (p + i * 0.5) / 5,
          speed: 0.16 + i * 0.03,
        });
      }
    }

    return root;
  }

  public update(elapsed: number): void {
    for (const e of this.emberLights) {
      e.light.intensity =
        e.base * (0.76 + Math.sin(elapsed * 7.2 + e.phase) * 0.18 + Math.sin(elapsed * 13.8) * 0.08);
    }

    for (const sp of this.smokePuffs) {
      const t = (sp.phase + elapsed * sp.speed) % 1.0;
      sp.mesh.position.set(
        sp.origin.x + Math.sin(elapsed * 0.65 + sp.phase * 6.0) * 2.6 + t * 8.0,
        sp.origin.y + t * 26.0,
        sp.origin.z + Math.cos(elapsed * 0.55 + sp.phase * 5.0) * 1.8
      );
      sp.mesh.scale.setScalar(1.8 + t * 6.5);
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.4;
    }
  }
}
