import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { hash2D, smoothstep } from '../noise';
import { ObeliskPathLayout, Vec2 } from '../obeliskPath';
import { MegaStatuesPOI } from './megaStatues';
import { SharedPropAssets } from '../props';
import { GAS_START_RADIUS, WorldParams } from '../types';

interface AnimatedDish {
  gimbal: THREE.Group;
  baseYaw: number;
  sweepAmp: number;
  sweepSpeed: number;
  phase: number;
  beaconMat: THREE.MeshBasicMaterial;
}

export class RadarArrayPOI {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2; // Unit vector from center -> main road
  public readonly yaw: number;
  public readonly compoundRadius = 40;
  public groundY: number;

  private animatedDishes: AnimatedDish[] = [];

  constructor(
    layout: ObeliskPathLayout,
    megaStatues: MegaStatuesPOI | null,
    baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number },
    params: WorldParams,
    seed: number
  ) {
    let bestCenter: Vec2 = { x: -165, z: 120 };
    let bestScore = -Infinity;
    let bestLink: Vec2 = { x: 0, z: 0 };

    // Strict separation: >150m from Mega Statues, >100m from Obelisk, >85m from Spawn, clear of sightline
    for (let i = 0; i < 64; i++) {
      const ang = (i / 64) * Math.PI * 2 + (seed % 23) * 0.11;
      const r = 135 + hash2D(i * 17, 13, seed + 951) * 95;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      if (Math.hypot(x, z) > GAS_START_RADIUS - 52) continue;

      const dObs = Math.hypot(x - layout.obeliskPos.x, z - layout.obeliskPos.z);
      if (dObs < 102) continue;

      const dSpawn = Math.hypot(x - layout.spawnPos.x, z - layout.spawnPos.z);
      if (dSpawn < 85) continue;

      if (layout.isInSpawnSightline(x, z)) continue;

      if (megaStatues) {
        const dMega = Math.hypot(x - megaStatues.center.x, z - megaStatues.center.z);
        if (dMega < 155) continue;
      }

      const pInfo = layout.getPathInfo(x, z);
      if (pInfo.dist < 46 || pInfo.dist > 155) continue;

      const s = baseSample(x, z, params);
      if (s.riverFactor > 0.15) continue;

      const dMegaBonus = megaStatues
        ? Math.min(180, Math.hypot(x - megaStatues.center.x, z - megaStatues.center.z)) * 0.35
        : 0;
      const score = 100 - Math.abs(pInfo.dist - 88) + dMegaBonus + s.height * 0.4;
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

    const sCenter = baseSample(this.center.x, this.center.z, params);
    this.groundY = Math.max(sCenter.height, params.waterLevel + 1.2);
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.compoundRadius + margin;
  }

  /** Returns 0..1 weight for the short worn spur trail linking the main road to the Radar Array */
  public getSpurPathFactor(x: number, z: number): number {
    const vx = this.center.x - this.roadLink.x;
    const vz = this.center.z - this.roadLink.z;
    const len = Math.hypot(vx, vz) || 1;
    const ux = vx / len;
    const uz = vz / len;
    const px = x - this.roadLink.x;
    const pz = z - this.roadLink.z;
    const proj = px * ux + pz * uz;
    if (proj < -2 || proj > len - 18) return 0;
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

    this.animatedDishes = [];

    const steelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#272426'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.28,
      roughness: 0.72,
      metalness: 0.55,
      flatShading: true,
    });
    const dishMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#352e2e'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.22,
      roughness: 0.78,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4d4642'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.3,
      roughness: 0.92,
      metalness: 0.06,
      flatShading: true,
    });
    const baseGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff2e1f'),
      transparent: true,
      opacity: 0.78,
    });

    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * Math.cos(this.yaw) + lz * Math.sin(this.yaw),
      z: this.center.z - lx * Math.sin(this.yaw) + lz * Math.cos(this.yaw),
    });

    // 3 colossal radar dishes arranged in a dramatic staggered crescent (matching Radar Dish.jpg)
    const dishConfigs = [
      { lx: 0, lz: 4, scale: 1.0, baseYaw: 0.12, tilt: -0.68, phase: 0.0 },
      { lx: -25, lz: -11, scale: 0.78, baseYaw: -0.45, tilt: -0.58, phase: 2.1 },
      { lx: 25, lz: -13, scale: 0.72, baseYaw: 0.52, tilt: -0.74, phase: 4.2 },
    ];

    for (const cfg of dishConfigs) {
      const dish = this.buildSingleDish(cfg, steelMat, dishMat, concreteMat, baseGlowMat);
      dish.group.position.set(cfg.lx, 0, cfg.lz);
      root.add(dish.group);
      this.animatedDishes.push(dish.anim);

      const w = toWorld(cfg.lx, cfg.lz);
      collisions?.addCircle(w.x, w.z, 6.2 * cfg.scale, this.groundY + 26 * cfg.scale);
    }

    // Low weathered concrete control bunker beside the central hero dish
    const bunker = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.4, 7.2), concreteMat);
    bunker.position.set(-10.5, 1.3, 18.5);
    root.add(bunker);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.65, 8.0), steelMat);
    roof.position.set(-10.5, 3.65, 18.5);
    root.add(roof);
    const bunkerDoor = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.5, 0.3), steelMat);
    bunkerDoor.position.set(-10.5, 1.15, 22.1);
    root.add(bunkerDoor);

    const bw = toWorld(-10.5, 18.5);
    collisions?.addBox(bw.x, bw.z, 10.5, 7.2, this.yaw, this.groundY + 4.2);

    // Subtle ground cable-tray conduit linking the bunker to the main dish
    const conduit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 16.5), steelMat);
    conduit.position.set(-5.2, 0.2, 11.2);
    conduit.rotation.y = -0.58;
    root.add(conduit);

    return root;
  }

  private buildSingleDish(
    cfg: { scale: number; baseYaw: number; tilt: number; phase: number },
    steelMat: THREE.Material,
    dishMat: THREE.Material,
    concreteMat: THREE.Material,
    baseGlowMat: THREE.Material
  ): { group: THREE.Group; anim: AnimatedDish } {
    const s = cfg.scale;
    const g = new THREE.Group();

    // Heavy concrete footing extending -4m underground so legs never float
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.2, 5.2, 8), concreteMat);
    pad.position.y = -1.6;
    g.add(pad);

    // Faint dim red under-glow ring matching Radar Dish.jpg (no sky beam!)
    const glowRing = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 0.32, 12), baseGlowMat);
    glowRing.position.y = 0.85;
    g.add(glowRing);

    const glowLight = new THREE.PointLight(new THREE.Color('#ff2b1c'), 2.8 * s, 26 * s, 1.6);
    glowLight.position.set(0, 1.5, 0);
    g.add(glowLight);

    // Splayed steel A-frame truss legs anchoring pedestal to footing
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 11.5, 0.95), steelMat);
      leg.position.set(Math.cos(a) * 3.9, 5.2, Math.sin(a) * 3.9);
      leg.lookAt(0, 12.5, 0);
      leg.rotateX(Math.PI / 2);
      g.add(leg);
    }

    // Angled industrial access stair ramp climbing the base
    const stair = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 12.0), steelMat);
    stair.position.set(3.8, 5.0, 2.5);
    stair.rotation.x = 0.82;
    stair.rotation.y = 0.35;
    g.add(stair);

    // Central cylindrical pedestal tower
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.3, 18.0, 10), steelMat);
    tower.position.y = 10.5;
    g.add(tower);

    // Cantilevered circular service catwalk balconies around pedestal
    for (const cy of [10.5, 14.8]) {
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 0.25, 12), steelMat);
      deck.position.y = cy;
      g.add(deck);
      const rail = new THREE.Mesh(new THREE.TorusGeometry(4.35, 0.08, 6, 16), steelMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.y = cy + 0.95;
      g.add(rail);
    }

    // Rotating azimuth gimbal yoke (slow tracking sweep)
    const gimbal = new THREE.Group();
    gimbal.position.y = 20.0;
    gimbal.rotation.y = cfg.baseYaw;

    for (const side of [-3.4, 3.4]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.3, 7.2, 2.8), steelMat);
      arm.position.set(side, 2.8, 0);
      arm.rotation.z = side < 0 ? -0.18 : 0.18;
      gimbal.add(arm);
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 8.2, 8), steelMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.y = 5.4;
    gimbal.add(axle);

    // Tilted parabolic radar dish assembly
    const dishPivot = new THREE.Group();
    dishPivot.position.set(0, 5.4, 0);
    dishPivot.rotation.x = cfg.tilt;

    // Parabolic bowl profile via LatheGeometry (radius = 17.5m -> 35m wide!)
    const profile: THREE.Vector2[] = [];
    const dishRadius = 17.5;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const r = t * dishRadius;
      const y = t * t * 6.8;
      profile.push(new THREE.Vector2(r, y));
    }
    const bowlGeo = new THREE.LatheGeometry(profile, 24);
    const bowl = new THREE.Mesh(bowlGeo, dishMat);
    bowl.position.y = 1.6;
    dishPivot.add(bowl);

    // Concentric open lattice rim rings echoing Radar Dish.jpg
    for (const rt of [0.86, 1.0]) {
      const rr = dishRadius * rt;
      const ry = rt * rt * 6.8 + 1.65;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.24, 6, 28), steelMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      dishPivot.add(ring);
    }

    // Radial structural backing ribs
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.45, dishRadius * 1.02), steelMat);
      rib.position.set(Math.cos(a) * dishRadius * 0.48, 3.3, Math.sin(a) * dishRadius * 0.48);
      rib.rotation.y = -a + Math.PI / 2;
      rib.rotation.x = -0.34;
      dishPivot.add(rib);
    }

    // Central feed-horn spire rising from center of dish
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 17.5, 6), steelMat);
    spire.position.y = 10.2;
    dishPivot.add(spire);

    // 3 angled quadrupod/tripod struts bracing the feed-horn tip from the rim
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const start = new THREE.Vector3(Math.cos(a) * (dishRadius * 0.85), 6.2, Math.sin(a) * (dishRadius * 0.85));
      const end = new THREE.Vector3(0, 14.8, 0);
      const len = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, len, 5), steelMat);
      strut.position.copy(mid);
      strut.lookAt(end);
      strut.rotateX(Math.PI / 2);
      dishPivot.add(strut);
    }

    // Tiny slow-blinking red aviation warning light on spire tip
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3b24') });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 6), beaconMat);
    beacon.position.y = 19.0;
    dishPivot.add(beacon);

    gimbal.add(dishPivot);
    g.add(gimbal);
    g.scale.setScalar(s);

    return {
      group: g,
      anim: {
        gimbal,
        baseYaw: cfg.baseYaw,
        sweepAmp: 0.11,
        sweepSpeed: 0.12 + (cfg.phase * 0.01),
        phase: cfg.phase,
        beaconMat,
      },
    };
  }

  public update(elapsed: number): void {
    for (const d of this.animatedDishes) {
      d.gimbal.rotation.y = d.baseYaw + Math.sin(elapsed * d.sweepSpeed + d.phase) * d.sweepAmp;
      const blink = Math.sin(elapsed * 2.1 + d.phase) > 0.45 ? 1.0 : 0.12;
      d.beaconMat.color.setRGB(blink, blink * 0.18, blink * 0.1);
    }
  }
}
