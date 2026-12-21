import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { BattleLinePOI } from './battleLine';
import { SharedPropAssets } from '../props';
import { GAS_START_RADIUS, WorldParams } from '../types';

export interface RailSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
}

/**
 * POI #7: Abandoned Train Depot & Derelict Armored Railcars,
 * physically linked by a continuous twin steel railway line + overhead catenary gantries
 * straight into the rear of the Schwerer Gustav railway gun (`Train Depot.jpg`).
 */
export class TrainDepotPOI {
  public readonly center: Vec2;
  public readonly gustavLink: Vec2;
  public readonly forward: Vec2; // Unit vector along depot track pointing toward the Gustav Gun
  public readonly yaw: number;
  public readonly clearRadius = 46;
  public groundY: number;
  public readonly railSamples: RailSample[] = [];

  private lanternLight: THREE.PointLight | null = null;

  constructor(
    battleLine: BattleLinePOI,
    baseSample: (x: number, z: number, params: WorldParams) => { height: number; riverFactor: number },
    params: WorldParams
  ) {
    // Rear tip of the Gustav Gun's twin tracks (local z = -45 - 36 = -81)
    const rearDist = 81;
    this.gustavLink = {
      x: battleLine.center.x - battleLine.obeliskDir.x * rearDist,
      z: battleLine.center.z - battleLine.obeliskDir.z * rearDist,
    };

    const baseAngle = Math.atan2(-battleLine.obeliskDir.x, -battleLine.obeliskDir.z);
    const maxSafeR = GAS_START_RADIUS - 54;

    // Try straight behind the Gustav Gun first; if close to the gas perimeter, curve inward cleanly
    const angleOffsets = [0, 0.55, -0.55, 1.05, -1.05, 1.45, -1.45, Math.PI * 0.65, -Math.PI * 0.65];
    const distOptions = [148, 128, 112, 96];

    let chosenCenter: Vec2 | null = null;
    for (const d of distOptions) {
      for (const aOff of angleOffsets) {
        const ang = baseAngle + aOff;
        const cx = this.gustavLink.x + Math.sin(ang) * d;
        const cz = this.gustavLink.z + Math.cos(ang) * d;
        if (Math.hypot(cx, cz) > maxSafeR) continue;
        const s = baseSample(cx, cz, params);
        if (s.riverFactor > 0.2) continue;
        chosenCenter = { x: cx, z: cz };
        break;
      }
      if (chosenCenter) break;
    }

    if (!chosenCenter) {
      // Safe inward fallback toward map center if Gustav sits very close to perimeter
      const toCenterAng = Math.atan2(-this.gustavLink.x, -this.gustavLink.z);
      chosenCenter = {
        x: this.gustavLink.x + Math.sin(toCenterAng) * 120,
        z: this.gustavLink.z + Math.cos(toCenterAng) * 120,
      };
    }

    this.center = chosenCenter;
    const dx = this.gustavLink.x - this.center.x;
    const dz = this.gustavLink.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);

    const sCenter = baseSample(this.center.x, this.center.z, params);
    this.groundY = Math.max(sCenter.height, params.waterLevel + 1.2);

    // Build smooth Catmull-Rom railway connecting Depot -> Gustav Gun rear track
    const midPt = new THREE.Vector3(
      (this.center.x + this.gustavLink.x) * 0.5 + this.forward.z * 14,
      0,
      (this.center.z + this.gustavLink.z) * 0.5 - this.forward.x * 14
    );
    const startAlign = new THREE.Vector3(
      this.center.x + this.forward.x * 26,
      0,
      this.center.z + this.forward.z * 26
    );
    const endAlign = new THREE.Vector3(
      this.gustavLink.x - battleLine.obeliskDir.x * 14,
      0,
      this.gustavLink.z - battleLine.obeliskDir.z * 14
    );

    const curve = new THREE.CatmullRomCurve3([
      startAlign,
      midPt,
      endAlign,
      new THREE.Vector3(this.gustavLink.x, 0, this.gustavLink.z),
    ]);
    const pts = curve.getSpacedPoints(48);
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      this.railSamples.push({
        x: pts[i].x,
        z: pts[i].z,
        dirX: tx / tl,
        dirZ: tz / tl,
      });
    }
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.clearRadius + margin;
  }

  /** Returns 0..1 weight along the connecting railway corridor so trees/spikes stay off the track */
  public getTrackFactor(x: number, z: number): number {
    let bestDistSq = Infinity;
    for (let i = 0; i < this.railSamples.length; i += 2) {
      const rs = this.railSamples[i];
      const dx = x - rs.x;
      const dz = z - rs.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) bestDistSq = dSq;
    }
    const dist = Math.sqrt(bestDistSq);
    if (dist > 11.5) return 0;
    return 1.0 - smoothstep(6.0, 11.5, dist);
  }

  public buildGroup(
    assets: SharedPropAssets,
    sampleHeight: (x: number, z: number) => number,
    waterLevel: number,
    collisions?: CollisionWorld
  ): THREE.Group {
    const worldRoot = new THREE.Group();

    const steelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2c2827'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.25,
      roughness: 0.72,
      metalness: 0.56,
      flatShading: true,
    });
    const rustMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8c624f'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: assets.textures.metalRoughness,
      roughness: 0.88,
      metalness: 0.42,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#857a72'),
      map: assets.textures.concreteAlbedo,
      normalMap: assets.textures.concreteNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: assets.textures.concreteRoughness,
      roughness: 0.92,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#756050'),
      map: assets.textures.barkAlbedo,
      normalMap: assets.textures.barkNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: assets.textures.barkRoughness,
      roughness: 0.94,
    });
    const ballastMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#594a3f'),
      map: assets.textures.mudAlbedo,
      normalMap: assets.textures.mudNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: assets.textures.mudRoughness,
      roughness: 0.95,
    });
    const windowGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff8e38'),
    });
    const wireMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#1a1817'),
      transparent: true,
      opacity: 0.8,
    });

    // --- 1. CONTINUOUS RAILWAY LINE + CATENARY GANTRY POLES LINKING DEPOT TO GUSTAV GUN ---
    this.buildConnectingRailway(worldRoot, steelMat, timberMat, ballastMat, wireMat, sampleHeight, waterLevel);

    // --- 2. DEPOT COMPOUND (Platform, Signal Control Tower, Freight Shed, Locomotive & Boxcars) ---
    const depot = new THREE.Group();
    depot.position.set(this.center.x, this.groundY, this.center.z);
    depot.rotation.y = this.yaw;

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * cosY + lz * sinY,
      z: this.center.z - lx * sinY + lz * cosY,
    });

    // Depot yard ballast & twin heavy tracks running through the station (+Z points to Gustav)
    const yardBed = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.5, 58.0), ballastMat);
    yardBed.position.y = 0.08;
    depot.add(yardBed);

    const sleeperGeo = new THREE.BoxGeometry(12.2, 0.2, 0.42);
    for (let z = -27; z <= 27; z += 2.1) {
      const s = new THREE.Mesh(sleeperGeo, timberMat);
      s.position.set(0, 0.34, z);
      depot.add(s);
    }
    const railGeo = new THREE.BoxGeometry(0.28, 0.3, 56.0);
    for (const rx of [-4.6, -2.8, 2.8, 4.6]) {
      const rail = new THREE.Mesh(railGeo, steelMat);
      rail.position.set(rx, 0.56, 0);
      depot.add(rail);
    }

    // Crumbling concrete loading platform along the right (+X) side
    const platform = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.5, 42.0), concreteMat);
    platform.position.set(11.6, 0.55, 0);
    depot.add(platform);
    const pw = toWorld(11.6, 0);
    collisions?.addBox(pw.x, pw.z, 9.5, 42.0, this.yaw, this.groundY + 1.4);

    // Ruined freight shed canopy & steel girders on the loading platform
    for (let z = -16; z <= 16; z += 8.0) {
      for (const sx of [8.2, 14.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 0.45), steelMat);
        post.position.set(sx, 4.1, z);
        depot.add(post);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.4, 0.4), steelMat);
      truss.position.set(11.5, 7.1, z);
      depot.add(truss);
    }
    const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.32, 26.0), rustMat);
    shedRoof.position.set(11.5, 7.35, -4.0);
    shedRoof.rotation.z = -0.06;
    depot.add(shedRoof);

    // Tall signal control tower breaking the skyline (matching Train Depot.jpg!)
    const towerX = -12.5;
    const towerZ = -8.0;
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(6.2, 11.2, 6.2), concreteMat);
    towerBase.position.set(towerX, 5.2, towerZ);
    depot.add(towerBase);

    const towerCab = new THREE.Mesh(new THREE.BoxGeometry(7.4, 3.8, 7.4), concreteMat);
    towerCab.position.set(towerX, 12.2, towerZ);
    depot.add(towerCab);

    const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.55, 8.4), steelMat);
    towerRoof.position.set(towerX, 14.3, towerZ);
    depot.add(towerRoof);

    // Lit amber observation windows ringing the control tower cab
    const winStripA = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.45, 7.55), windowGlowMat);
    winStripA.position.set(towerX, 12.5, towerZ);
    depot.add(winStripA);
    const winStripB = new THREE.Mesh(new THREE.BoxGeometry(7.55, 1.45, 6.6), windowGlowMat);
    winStripB.position.set(towerX, 12.5, towerZ);
    depot.add(winStripB);

    const lantern = new THREE.PointLight(new THREE.Color('#ff8e38'), 4.8, 42, 1.3);
    lantern.position.set(towerX + 3.8, 12.5, towerZ);
    depot.add(lantern);
    this.lanternLight = lantern;

    const tw = toWorld(towerX, towerZ);
    collisions?.addBox(tw.x, tw.z, 6.8, 6.8, this.yaw, this.groundY + 14.8);

    // --- 3. Derelict Armored Steam Locomotive + 2 Rusted Boxcars ---
    const loco = this.buildArmoredLocomotive(steelMat, rustMat, windowGlowMat);
    loco.position.set(0, 0.7, 12.0);
    depot.add(loco);
    const lw = toWorld(0, 12.0);
    collisions?.addBox(lw.x, lw.z, 4.4, 13.5, this.yaw, this.groundY + 5.6);

    for (let c = 0; c < 2; c++) {
      const bz = -3.5 - c * 13.5;
      const car = this.buildBoxcar(rustMat, steelMat);
      car.position.set(0, 0.7, bz);
      if (c === 1) car.rotation.z = 0.08; // Slightly derailed rear car
      depot.add(car);
      const bw = toWorld(0, bz);
      collisions?.addBox(bw.x, bw.z, 4.0, 11.2, this.yaw, this.groundY + 4.8);
    }

    worldRoot.add(depot);
    return worldRoot;
  }

  private buildConnectingRailway(
    root: THREE.Group,
    steelMat: THREE.Material,
    timberMat: THREE.Material,
    ballastMat: THREE.Material,
    wireMat: THREE.LineBasicMaterial,
    sampleHeight: (x: number, z: number) => number,
    waterLevel: number
  ): void {
    const pts = this.railSamples;
    const wireTipsL: THREE.Vector3[] = [];
    const wireTipsR: THREE.Vector3[] = [];

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const ha = Math.max(sampleHeight(a.x, a.z), waterLevel + 0.55);
      const hb = Math.max(sampleHeight(b.x, b.z), waterLevel + 0.55);
      const my = (ha + hb) * 0.5;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz) + 0.25;
      const yaw = Math.atan2(dx, dz);
      const pitch = Math.atan2(hb - ha, segLen);

      const seg = new THREE.Group();
      seg.position.set(mx, my, mz);
      seg.rotation.y = yaw;

      const sloped = new THREE.Group();
      sloped.rotation.x = -pitch;

      const bed = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.55, segLen), ballastMat);
      bed.position.y = -0.15;
      sloped.add(bed);

      const sleeper = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.2, 0.42), timberMat);
      sleeper.position.y = 0.2;
      sloped.add(sleeper);

      for (const rx of [-4.6, -2.8, 2.8, 4.6]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, segLen), steelMat);
        rail.position.set(rx, 0.38, 0);
        sloped.add(rail);
      }

      seg.add(sloped);
      root.add(seg);

      // Overhead catenary gantry poles every ~6th segment (~22m) echoing Train Depot.jpg
      if (i % 6 === 0) {
        const gantry = new THREE.Group();
        gantry.position.set(a.x, ha, a.z);
        gantry.rotation.y = yaw;

        for (const side of [-6.8, 6.8]) {
          const pole = new THREE.Mesh(new THREE.BoxGeometry(0.38, 10.5, 0.38), steelMat);
          pole.position.set(side, 5.2, 0);
          gantry.add(pole);
        }
        const cross = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.36, 0.36), steelMat);
        cross.position.set(0, 9.8, 0);
        gantry.add(cross);

        root.add(gantry);
        gantry.updateMatrixWorld(true);
        wireTipsL.push(new THREE.Vector3(-3.7, 9.6, 0).applyMatrix4(gantry.matrixWorld));
        wireTipsR.push(new THREE.Vector3(3.7, 9.6, 0).applyMatrix4(gantry.matrixWorld));
      }
    }

    // Sagging overhead catenary wires running from Depot straight to Gustav Gun
    const addSag = (p0: THREE.Vector3, p1: THREE.Vector3): void => {
      const mid = p0.clone().lerp(p1, 0.5);
      mid.y -= Math.min(2.2, p0.distanceTo(p1) * 0.055);
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
      root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(8)), wireMat));
    };
    for (let i = 0; i < wireTipsL.length - 1; i++) {
      addSag(wireTipsL[i], wireTipsL[i + 1]);
      addSag(wireTipsR[i], wireTipsR[i + 1]);
    }
  }

  private buildArmoredLocomotive(
    steelMat: THREE.Material,
    rustMat: THREE.Material,
    glowMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();

    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.1, 13.0), steelMat);
    frame.position.y = 1.05;
    g.add(frame);

    // Armored boiler cylinder facing +Z (toward Gustav Gun)
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.48, 8.2, 14), rustMat);
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 2.75, 1.9);
    g.add(boiler);

    // Smokestack
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.36, 1.8, 8), steelMat);
    stack.position.set(0, 4.6, 4.8);
    g.add(stack);

    // Armored engineer cab
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4.1, 3.2, 4.2), rustMat);
    cab.position.set(0, 3.15, -3.9);
    g.add(cab);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.32, 4.8), steelMat);
    roof.position.set(0, 4.85, -3.9);
    g.add(roof);

    // Dim warm amber headlamp
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.25, 8), glowMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 3.35, 6.08);
    g.add(lamp);

    // Heavy front cowcatcher plow
    const plow = new THREE.Mesh(new THREE.ConeGeometry(2.0, 1.6, 4), steelMat);
    plow.rotation.y = Math.PI / 4;
    plow.rotation.x = Math.PI * 0.45;
    plow.position.set(0, 0.65, 6.8);
    g.add(plow);

    // Steel driving wheels
    const wGeo = new THREE.CylinderGeometry(0.82, 0.82, 0.34, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const side of [-1.95, 1.95]) {
      for (const wz of [-4.2, -1.8, 0.8, 3.4]) {
        const w = new THREE.Mesh(wGeo, steelMat);
        w.position.set(side, 0.82, wz);
        g.add(w);
      }
    }

    return g;
  }

  private buildBoxcar(rustMat: THREE.Material, steelMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.6, 10.6), steelMat);
    chassis.position.y = 0.9;
    g.add(chassis);

    const body = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.1, 10.4), rustMat);
    body.position.y = 2.7;
    g.add(body);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.35, 10.8), steelMat);
    roof.position.y = 4.35;
    g.add(roof);

    const wGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.3, 10);
    wGeo.rotateZ(Math.PI / 2);
    for (const side of [-1.8, 1.8]) {
      for (const wz of [-3.6, 3.6]) {
        const w = new THREE.Mesh(wGeo, steelMat);
        w.position.set(side, 0.55, wz);
        g.add(w);
      }
    }

    return g;
  }

  public update(elapsed: number): void {
    if (this.lanternLight) {
      this.lanternLight.intensity = 4.8 * (0.84 + Math.sin(elapsed * 3.1) * 0.14);
    }
  }
}
