import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { PoiSlot } from './poiAllocator';

interface FlickerLight {
  light: THREE.PointLight;
  base: number;
  phase: number;
}

/**
 * POI #3: Defeated WWI Battle Line facing the Obelisk.
 * Structured in 3 readable echelons oriented straight toward `obeliskPos`:
 *  - Rear (z = -24m): 3 heavy siege howitzers behind sandbag firing berms
 *  - Middle (z = 0m): ~84m timber-revetted duckboard trench with sandbag parapet & dugout
 *  - Forward (z = +11..+36m): breached razor-wire belt + 3 stalled/wrecked Mark IV/V lozenge tanks
 */
export class BattleLinePOI {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly obeliskDir: Vec2; // Unit vector facing straight toward the Obelisk (+Z in local space)
  public readonly yaw: number;
  public readonly clearRadius = 50;
  public groundY: number;

  private flickers: FlickerLight[] = [];

  constructor(slot: PoiSlot, obeliskPos: Vec2) {
    this.center = slot.center;
    this.roadLink = slot.roadLink;
    this.groundY = slot.groundY;

    const dx = obeliskPos.x - this.center.x;
    const dz = obeliskPos.z - this.center.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.obeliskDir = { x: dx / dl, z: dz / dl };
    this.yaw = Math.atan2(this.obeliskDir.x, this.obeliskDir.z);
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.clearRadius + margin;
  }

  /** Worn spur trail linking the rear of the battle line back to the main meandering road */
  public getSpurPathFactor(x: number, z: number): number {
    const vx = this.center.x - this.roadLink.x;
    const vz = this.center.z - this.roadLink.z;
    const len = Math.hypot(vx, vz) || 1;
    const ux = vx / len;
    const uz = vz / len;
    const px = x - this.roadLink.x;
    const pz = z - this.roadLink.z;
    const proj = px * ux + pz * uz;
    if (proj < -2 || proj > len - 32) return 0;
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

    this.flickers = [];

    const ironMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2b2928'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.25,
      roughness: 0.72,
      metalness: 0.52,
      flatShading: true,
    });
    const rustArmorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#42362e'),
      map: assets.textures.stoneAlbedo,
      bumpMap: assets.textures.stoneBump,
      bumpScale: 0.3,
      roughness: 0.82,
      metalness: 0.38,
      flatShading: true,
    });
    const sandbagMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6b5e4c'),
      bumpMap: assets.textures.terrainBump,
      bumpScale: 0.22,
      roughness: 0.96,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#42352a'),
      bumpMap: assets.textures.barkBump,
      bumpScale: 0.16,
      roughness: 0.94,
    });
    const mudMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#29221d'),
      bumpMap: assets.textures.terrainBump,
      bumpScale: 0.26,
      roughness: 0.88,
    });
    const wireMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#1d1a19'),
      transparent: true,
      opacity: 0.85,
    });
    const emberMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff5e1f'),
    });

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * cosY + lz * sinY,
      z: this.center.z - lx * sinY + lz * cosY,
    });

    // --- 1. MIDDLE ECHELON: Long Timber-Revetted Duckboard Trench Line (84m wide) ---
    this.buildTrenchLine(root, timberMat, sandbagMat, mudMat, toWorld, collisions);

    // --- 2. REAR ECHELON: 3 Heavy WWI Siege Howitzers ---
    const gunConfigs = [
      { lx: -24, lz: -23, yaw: 0.08, roll: 0, pitch: 0.42 },
      { lx: 0, lz: -26, yaw: -0.04, roll: 0.18, pitch: 0.26 }, // Canted/knocked into mud
      { lx: 25, lz: -22, yaw: -0.1, roll: -0.04, pitch: 0.48 },
    ];
    for (const gc of gunConfigs) {
      const gun = this.buildHowitzer(ironMat, rustArmorMat, timberMat, sandbagMat);
      gun.position.set(gc.lx, 0, gc.lz);
      gun.rotation.set(0, gc.yaw, gc.roll);
      // Elevate barrel assembly
      const barrelPivot = gun.getObjectByName('barrelPivot');
      if (barrelPivot) barrelPivot.rotation.x = -gc.pitch;
      root.add(gun);

      const w = toWorld(gc.lx, gc.lz);
      collisions?.addCircle(w.x, w.z, 3.6, this.groundY + 4.2);
    }

    // --- 3. FORWARD ECHELON: Breached Razor-Wire Entanglement Line ---
    this.buildRazorWireBelt(root, timberMat, wireMat);

    // --- 4. FORWARD ECHELON: 3 Stalled & Defeated Mark IV/V Lozenge Heavy Tanks ---
    const tankConfigs = [
      { lx: -22, lz: 23, yaw: 0.24, pitch: 0.22, roll: -0.09, burning: false }, // Nose-down stalled
      { lx: 2, lz: 33, yaw: -0.18, pitch: -0.06, roll: 0.2, burning: true },    // Knocked out, smoldering
      { lx: 26, lz: 19, yaw: -0.08, pitch: 0.04, roll: -0.05, burning: false }, // Halted past wire
    ];
    for (let i = 0; i < tankConfigs.length; i++) {
      const tc = tankConfigs[i];
      const tank = this.buildMarkTank(rustArmorMat, ironMat);
      tank.position.set(tc.lx, tc.pitch > 0.1 ? -0.35 : 0.0, tc.lz);
      tank.rotation.set(tc.pitch, tc.yaw, tc.roll);
      root.add(tank);

      if (tc.burning) {
        const ember = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), emberMat);
        ember.position.set(tc.lx + 0.5, 2.35, tc.lz - 0.6);
        root.add(ember);
        const light = new THREE.PointLight(new THREE.Color('#ff6224'), 4.2, 34, 1.4);
        light.position.set(tc.lx + 0.5, 3.6, tc.lz - 0.6);
        root.add(light);
        this.flickers.push({ light, base: 4.2, phase: i * 1.7 + 0.5 });
      }

      const tw = toWorld(tc.lx, tc.lz);
      collisions?.addBox(tw.x, tw.z, 4.2, 8.6, this.yaw + tc.yaw, this.groundY + 3.4);
    }

    return root;
  }

  private buildTrenchLine(
    root: THREE.Group,
    timberMat: THREE.Material,
    sandbagMat: THREE.Material,
    mudMat: THREE.Material,
    toWorld: (lx: number, lz: number) => { x: number; z: number },
    collisions?: CollisionWorld
  ): void {
    // 5 connected fire-bays spanning ~82m wide across the battlefield
    const bays = [
      { x: -32, z: -2.0, w: 18 },
      { x: -16, z: 1.5, w: 17 },
      { x: 0, z: -1.5, w: 17 },
      { x: 16, z: 1.5, w: 17 },
      { x: 32, z: -2.0, w: 18 },
    ];

    const plankGeo = new THREE.BoxGeometry(2.6, 0.14, 0.42);

    for (let bIdx = 0; bIdx < bays.length; bIdx++) {
      const bay = bays[bIdx];

      // Muddy duckboard floor strip
      const floor = new THREE.Mesh(new THREE.BoxGeometry(bay.w, 0.18, 3.2), mudMat);
      floor.position.set(bay.x, 0.04, bay.z);
      root.add(floor);

      for (let px = -bay.w * 0.5 + 0.7; px <= bay.w * 0.5 - 0.7; px += 0.65) {
        const plank = new THREE.Mesh(plankGeo, timberMat);
        plank.position.set(bay.x + px, 0.16, bay.z);
        plank.rotation.y = Math.PI / 2;
        root.add(plank);
      }

      // Front (Obelisk-facing) & rear slanted timber revetment walls + earthwork berms
      for (const side of [-1, 1]) {
        const wz = bay.z + side * 2.15;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(bay.w + 0.6, 1.95, 0.35), timberMat);
        wall.position.set(bay.x, 0.95, wz);
        wall.rotation.x = side * 0.16;
        root.add(wall);

        const berm = new THREE.Mesh(new THREE.BoxGeometry(bay.w + 1.2, 1.6, 2.2), mudMat);
        berm.position.set(bay.x, 0.72, wz + side * 1.15);
        root.add(berm);

        // Timber vertical brace posts along wall
        const postCount = 5;
        for (let p = 0; p < postCount; p++) {
          const tx = bay.x - bay.w * 0.45 + (p / (postCount - 1)) * (bay.w * 0.9);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.3, 0.18), timberMat);
          post.position.set(tx, 1.05, wz - side * 0.15);
          root.add(post);
        }

        // Sandbag parapet crest along the Obelisk-facing (+Z) front wall
        if (side > 0) {
          for (let sx = -bay.w * 0.46; sx <= bay.w * 0.46; sx += 1.55) {
            const bag = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.42, 0.72), sandbagMat);
            bag.position.set(bay.x + sx, 1.92, wz + 0.18);
            bag.rotation.y = (Math.sin(sx * 3.1) * 0.08);
            root.add(bag);
          }
        }

        // Leave central access gap on rear wall so you can walk straight in from the spur road
        if (!(side < 0 && bIdx === 2)) {
          const cw = toWorld(bay.x, wz + side * 0.9);
          collisions?.addBox(cw.x, cw.z, bay.w, 1.8, this.yaw, this.groundY + 2.2);
        }
      }

      // Recessed timber dugout doorway tucked into the center-left bay rear wall
      if (bIdx === 1) {
        const dugout = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 2.2), timberMat);
        dugout.position.set(bay.x, 1.1, bay.z - 2.9);
        root.add(dugout);
      }
    }
  }

  /** British Mark IV/V style rhomboid lozenge heavy tank */
  private buildMarkTank(armorMat: THREE.Material, ironMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();

    // Extruded rhomboid lozenge hull profile (pointing along +Z toward the Obelisk)
    const shape = new THREE.Shape();
    shape.moveTo(-3.9, 0.35);
    shape.lineTo(-2.7, 2.35);
    shape.lineTo(2.4, 2.45);
    shape.lineTo(4.1, 1.05);
    shape.lineTo(3.3, 0.0);
    shape.lineTo(-3.1, 0.0);
    shape.closePath();

    // Tracked left & right outer rhomboid hulls
    const trackGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.95, bevelEnabled: false });
    trackGeo.translate(0, 0, -0.475);
    trackGeo.rotateY(-Math.PI / 2);

    for (const side of [-1.42, 1.42]) {
      const track = new THREE.Mesh(trackGeo, ironMat);
      track.position.x = side;
      g.add(track);
    }

    // Armored inner body shell between the tracks
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.85, 5.4), armorMat);
    hull.position.set(0, 1.25, -0.1);
    g.add(hull);

    // Upper observation cab / forward turret hood
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.72, 2.2), armorMat);
    cab.position.set(0, 2.42, 0.85);
    g.add(cab);

    // Rear exhaust pipe & muffler
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.8, 6), ironMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(0, 2.45, -1.25);
    g.add(exhaust);

    // Side armored sponsons with short protruding cannon barrels
    for (const side of [-1, 1]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 1.9), armorMat);
      sponson.position.set(side * 2.15, 1.32, 0.1);
      g.add(sponson);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 1.65, 6), ironMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 2.25, 1.35, 1.3);
      g.add(barrel);
    }

    return g;
  }

  /** Heavy WWI siege howitzer (wide cleated steel wheels, thick elevated barrel + recuperator) */
  private buildHowitzer(
    ironMat: THREE.Material,
    armorMat: THREE.Material,
    timberMat: THREE.Material,
    sandbagMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();

    // Curved rear sandbag firing arc
    for (let i = -3; i <= 3; i++) {
      const a = (i / 3) * 0.9;
      const bag = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.75, 0.8), sandbagMat);
      bag.position.set(Math.sin(a) * 4.4, 0.36, -Math.cos(a) * 2.4 - 1.2);
      bag.rotation.y = a;
      g.add(bag);
    }

    // Two massive wide steel artillery wheels (matching ww1 artillery piece.jpg)
    const wheelGeo = new THREE.CylinderGeometry(1.45, 1.45, 0.62, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const side of [-1.45, 1.45]) {
      const wheel = new THREE.Mesh(wheelGeo, ironMat);
      wheel.position.set(side, 1.45, 0);
      g.add(wheel);
    }

    // Heavy steel carriage & rear trail spade
    const axle = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.55, 0.7), ironMat);
    axle.position.set(0, 1.45, 0);
    g.add(axle);

    const trail = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 4.4), armorMat);
    trail.position.set(0, 0.85, -2.1);
    trail.rotation.x = 0.28;
    g.add(trail);

    // Elevated thick howitzer barrel + upper recuperator cylinder
    const pivot = new THREE.Group();
    pivot.name = 'barrelPivot';
    pivot.position.set(0, 1.9, 0.0);

    const cradle = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.75, 2.2), armorMat);
    pivot.add(cradle);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 5.2, 10), ironMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.15, 1.85);
    pivot.add(barrel);

    const recuperator = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.6, 8), ironMat);
    recuperator.rotation.x = Math.PI / 2;
    recuperator.position.set(0, 0.68, 1.15);
    pivot.add(recuperator);

    g.add(pivot);

    // Wooden shell crate stacked beside the gun
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.85), timberMat);
    crate.position.set(2.5, 0.36, -0.8);
    crate.rotation.y = 0.32;
    g.add(crate);

    return g;
  }

  /** Multi-row leaning picket fence strung with sagging razor wire, breached where tanks pushed through */
  private buildRazorWireBelt(
    root: THREE.Group,
    timberMat: THREE.Material,
    wireMat: THREE.Material
  ): void {
    const picketGeo = new THREE.CylinderGeometry(0.055, 0.075, 1.9, 4);
    const zRows = [9.5, 12.8];

    for (const rowZ of zRows) {
      const tops: THREE.Vector3[] = [];
      const mids: THREE.Vector3[] = [];

      for (let x = -38; x <= 38; x += 4.2) {
        // Leave tank-breached gaps around x = -22, x = +2, and x = +26
        if (Math.abs(x + 22) < 3.6 || Math.abs(x - 2) < 3.6 || Math.abs(x - 26) < 3.6) {
          tops.length = 0;
          mids.length = 0;
          continue;
        }

        const pz = rowZ + Math.sin(x * 0.25) * 0.8;
        const picket = new THREE.Mesh(picketGeo, timberMat);
        picket.position.set(x, 0.82, pz);
        picket.rotation.set(Math.sin(x * 1.1) * 0.16, 0, Math.cos(x * 0.9) * 0.2);
        root.add(picket);

        const top = new THREE.Vector3(x, 1.55, pz);
        const mid = new THREE.Vector3(x, 0.92, pz);
        if (tops.length > 0) {
          const prevT = tops[tops.length - 1];
          const prevM = mids[mids.length - 1];
          const midT = prevT.clone().lerp(top, 0.5);
          midT.y -= 0.26;
          const midM = prevM.clone().lerp(mid, 0.5);
          midM.y -= 0.2;

          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(prevT, midT, top).getPoints(6)), wireMat));
          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(prevM, midM, mid).getPoints(6)), wireMat));
          // Crossed diagonal barbed strand
          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([prevT, mid]), wireMat));
        }
        tops.push(top);
        mids.push(mid);
      }
    }
  }

  public update(elapsed: number): void {
    for (const f of this.flickers) {
      f.light.intensity =
        f.base * (0.76 + Math.sin(elapsed * 7.8 + f.phase) * 0.18 + Math.sin(elapsed * 14.5) * 0.08);
    }
  }
}
