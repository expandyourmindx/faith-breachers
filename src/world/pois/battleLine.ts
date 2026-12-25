import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { deadFigure, POSES } from './deadFigures';
import { PoiSlot } from './poiAllocator';
import { PoiKit, PoiMaterials, Random, sandbag, seeded, SmokeColumn, Surface, V } from './poiKit';

interface FlickerLight {
  light: THREE.PointLight;
  base: number;
  phase: number;
}

/** Stands for black holes: muzzles, slits and hatches. Never drawn itself. */
const DARK = new THREE.MeshBasicMaterial();

/** Earth thrown up behind a trench wall: steep towards the trench, running out lumpy on its other side. */
function earthBank(side: number, w: number, h: number, length: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, length, 4, 4, Math.max(2, Math.round(length / 1.1)));
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const out = Math.max(0, (x * side) / w + 0.5);
    const up = y / h + 0.5;
    const lump = Math.sin(z * 1.9 + x * 2.3) * 0.12 + Math.sin(z * 0.83 + y * 1.7 + 2) * 0.16;
    pos.setX(i, x + side * out * (0.75 - up * 1.25 + lump));
    pos.setY(i, y + up * (lump * 0.6 - out * 0.22));
  }
  g.computeVertexNormals();
  return g;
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
  public readonly clearRadius = 64;
  public groundY: number;

  private flickers: FlickerLight[] = [];
  private smoke: SmokeColumn | null = null;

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

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;

    this.flickers = [];
    this.smoke = null;
    // Everything still is collected here, then baked into a few meshes
    const parts = new THREE.Group();

    const ironMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#666260'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: assets.textures.metalRoughness,
      roughness: 0.85,
      metalness: 0.62,
    });
    const rustArmorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8c6d5c'),
      map: assets.textures.metalAlbedo,
      normalMap: assets.textures.metalNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: assets.textures.metalRoughness,
      roughness: 0.9,
      metalness: 0.45,
    });
    const sandbagMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9c8a72'),
      map: assets.textures.mudAlbedo,
      normalMap: assets.textures.mudNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: assets.textures.mudRoughness,
      roughness: 0.96,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7a6252'),
      map: assets.textures.barkAlbedo,
      normalMap: assets.textures.barkNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: assets.textures.barkRoughness,
      roughness: 0.92,
    });
    const mudMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#5c4b3f'),
      map: assets.textures.mudAlbedo,
      normalMap: assets.textures.mudNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: assets.textures.mudRoughness,
      roughness: 0.9,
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
    this.buildTrenchLine(parts, timberMat, sandbagMat, mudMat, toWorld, collisions);

    // --- 2. REAR ECHELON: 3 Detailed Open-Spoked Heavy WWI Siege Howitzers ---
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9c8244'),
      roughness: 0.48,
      metalness: 0.72,
    });
    const gunConfigs = [
      { lx: -24, lz: -23, yaw: 0.08, roll: 0, pitch: 0.46 },
      { lx: 0, lz: -26, yaw: -0.04, roll: 0.14, pitch: 0.28 }, // Canted/knocked into mud
      { lx: 25, lz: -22, yaw: -0.1, roll: -0.04, pitch: 0.52 },
    ];
    for (const gc of gunConfigs) {
      const gun = this.buildHowitzer(ironMat, rustArmorMat, timberMat, sandbagMat, brassMat);
      gun.scale.setScalar(1.22);
      gun.rotation.set(0, gc.yaw, gc.roll);
      gun.position.set(gc.lx, 0, gc.lz);
      const barrelPivot = gun.getObjectByName('barrelPivot');
      if (barrelPivot) barrelPivot.rotation.x = -gc.pitch;

      gun.updateMatrixWorld(true);
      const gBox = new THREE.Box3().setFromObject(gun);
      gun.position.y -= gBox.min.y + 0.06;
      parts.add(gun);

      const w = toWorld(gc.lx, gc.lz);
      collisions?.addCircle(w.x, w.z, 4.2, this.groundY + 5.2);
    }

    // --- 2b. HERO SKYLINE ANCHOR: Colossal Schwerer Gustav Railway Gun behind the battery ---
    const gustav = this.buildGustavGun(ironMat, rustArmorMat, timberMat, mudMat);
    gustav.position.set(0, 0, -45);
    parts.add(gustav);
    const gw = toWorld(0, -45);
    collisions?.addBox(gw.x, gw.z, 12.0, 42.0, this.yaw, this.groundY + 14.0);

    // --- 3. FORWARD ECHELON: Breached Razor-Wire Entanglement Line ---
    this.buildRazorWireBelt(parts, timberMat, wireMat);

    // --- 4. FORWARD ECHELON: 3 Larger, Properly Grounded Mark IV/V Lozenge Heavy Tanks ---
    const tankScale = 1.48; // Imposing ~12m long × 6.8m wide × 4.1m tall heavy siege armor

    const tankConfigs = [
      { lx: -24, lz: 24, yaw: 0.26, pitch: 0.14, roll: -0.06, burning: false }, // Stalled forward
      { lx: 2, lz: 34, yaw: -0.18, pitch: -0.05, roll: 0.14, burning: true },   // Knocked out, smoldering
      { lx: 28, lz: 21, yaw: -0.09, pitch: 0.04, roll: -0.04, burning: false }, // Halted past wire
    ];
    for (let i = 0; i < tankConfigs.length; i++) {
      const tc = tankConfigs[i];
      const tank = this.buildMarkTank(rustArmorMat, ironMat, tc.burning ? emberMat : null);
      tank.scale.setScalar(tankScale);
      tank.rotation.set(tc.pitch, tc.yaw, tc.roll);
      tank.position.set(tc.lx, 0, tc.lz);

      // Compute exact post-rotation bottom so lowest track cleat sits flush on groundY (never buried!)
      tank.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(tank);
      tank.position.y -= box.min.y + 0.12;
      parts.add(tank);

      if (tc.burning) {
        const hatchWorld = new THREE.Vector3(0, 2.55, 0.2);
        tank.localToWorld(hatchWorld);
        const light = new THREE.PointLight(new THREE.Color('#ff5e1f'), 4.8, 36, 1.35);
        light.position.set(hatchWorld.x, hatchWorld.y + 0.8, hatchWorld.z);
        root.add(light);
        this.flickers.push({ light, base: 4.8, phase: i * 1.7 + 0.5 });

        this.smoke = new SmokeColumn([hatchWorld.clone()], 18, 26, 1.1);
        root.add(this.smoke.mesh);
      }

      const tw = toWorld(tc.lx, tc.lz);
      collisions?.addBox(tw.x, tw.z, 6.2, 12.2, this.yaw + tc.yaw, this.groundY + 4.4);
    }

    const kit = new PoiKit();
    kit.absorb(parts, new Map<THREE.Material, [Surface, string]>([
      [ironMat, ['metal', '#6f6966']],
      [rustArmorMat, ['metal', '#96786a']],
      [sandbagMat, ['concrete', '#8f8375']],
      [timberMat, ['wood', '#94806f']],
      [mudMat, ['mud', '#6e6058']],
      [brassMat, ['metal', '#a98f52']],
      [emberMat, ['glow', '#c4501c']],
      [DARK, ['cloth', '#0c0a09']],
    ]));
    this.dressTrench(kit, seeded(seed + 137));
    kit.build(new PoiMaterials(assets), root);
    return root;
  }

  /** What makes it a trench of men (`Trenches.jpg`, `Gas Coming In.jpg`): woven walls, bridges, stakes and the fallen. */
  private dressTrench(kit: PoiKit, random: Random): void {
    // Branches stacked against the timber
    for (const [x0, x1, z, s] of [[-39, -27, -2.5, 1], [-22, -10, 2.5, -1], [11, 22, 2.5, -1], [27, 38, -2.5, 1]]) {
      for (let row = 0; row < 7; row++) {
        const y = 0.35 + row * 0.24;
        const pts = Array.from({ length: 9 }, (_, i) => V(x0 + ((x1 - x0) * i) / 8, y + (random() - 0.5) * 0.09, z + s * (1.72 - (i % 2) * 0.12)));
        kit.tube('wood', '#8a7768', pts, pts.map(() => 0.075 + random() * 0.04), 5);
      }
    }
    // Planks laid across, high enough to run under
    for (const [x, z] of [[-32, -2.5], [-16, 2.5], [16, 2.5], [32, -2.5]]) {
      kit.at({ x, y: 2.62, z, ry: (random() - 0.5) * 0.3, rz: (random() - 0.5) * 0.04 }, () => {
        for (let i = 0; i < 6; i++) if (random() > 0.12) kit.box('wood', '#94806f', (i - 2.5) * 0.36, 0, 0, 0.32, 0.1, 6.4, { rx: (random() - 0.5) * 0.02 });
        for (const o of [-2, 2]) kit.box('wood', '#6f5f53', 0, -0.13, o, 2.4, 0.16, 0.2);
      });
    }
    // Knife rests: crossed stakes on a pole, wound with wire
    for (let i = 0; i < 15; i++) {
      const x = -41 + i * 5.9 + (random() - 0.5) * 2;
      const z = 17 + (random() - 0.5) * 3.5;
      if ([-24, 2, 28].some((t) => Math.abs(x - t) < 6)) continue;
      kit.at({ x, z, ry: (random() - 0.5) * 0.9, rz: (random() - 0.5) * 0.12 }, () => {
        kit.tube('wood', '#7d6b5e', [V(-2, 0.85, 0), V(2, 0.85, 0)], [0.07, 0.07], 5);
        for (const o of [-1.7, 0, 1.7]) {
          for (const s of [-1, 1]) kit.tube('wood', '#7d6b5e', [V(o, -0.1, s * 0.95), V(o + 0.1, 1.85, -s * 0.95)], [0.07, 0.035], 5);
        }
        const coil = Array.from({ length: 26 }, (_, k) => V(-2 + k * 0.16, 0.95 + Math.sin(k * 1.3) * 0.55, Math.cos(k * 1.3) * 0.55));
        kit.wire(coil);
      });
    }
    // Staked among the wire, and those who only made it halfway back
    for (const [x, z] of [[-34, 11.2], [-14, 13.8], [-11, 9], [12, 11.5], [17, 14], [37, 9.2]]) {
      kit.tube('wood', '#7d6b5e', [V(x, -0.3, z), V(x + 0.08, 1.4, z), V(x + 0.15, 2.7, z + 0.1)], [0.1, 0.08, 0.02], 6);
      kit.at({ x, y: 1.5, z, ry: random() * 6.28, rx: 0.5 + random() * 0.4, scale: 1.05 }, () => deadFigure(kit, POSES.impaled, random, random() < 0.5));
    }
    for (let i = 0; i < 12; i++) {
      kit.at({ x: (random() - 0.5) * 74, y: -0.22, z: 6.5 + random() * 30, ry: random() * 6.28, rz: (random() - 0.5) * 0.7, scale: 1.05 }, () => deadFigure(kit, POSES.crawling, random));
    }
    // Shells and boxes stacked behind the parapet
    for (let i = 0; i < 16; i++) kit.box('wood', '#8a7768', -36 + random() * 72, 0.3, -8 - random() * 8, 1.1, 0.6, 0.7, { ry: random() * 3 });
  }

  private buildTrenchLine(
    root: THREE.Group,
    timberMat: THREE.Material,
    sandbagMat: THREE.Material,
    mudMat: THREE.Material,
    toWorld: (lx: number, lz: number) => { x: number; z: number },
    collisions?: CollisionWorld
  ): void {
    // Single continuous connected zigzag polyline: 5 fire-bays linked by perpendicular traverses
    const corners: Array<{ x: number; z: number }> = [
      { x: -40, z: -2.5 },
      { x: -24, z: -2.5 }, // Bay 0 (16m)
      { x: -24, z: 2.5 },  // Traverse 0 (5m)
      { x: -8, z: 2.5 },   // Bay 1 (16m)
      { x: -8, z: -2.5 },  // Traverse 1 (5m)
      { x: 8, z: -2.5 },   // Bay 2 (16m, rear access entry)
      { x: 8, z: 2.5 },    // Traverse 2 (5m)
      { x: 24, z: 2.5 },   // Bay 3 (16m)
      { x: 24, z: -2.5 },  // Traverse 3 (5m)
      { x: 40, z: -2.5 },  // Bay 4 (16m)
    ];

    const halfW = 1.9; // 3.8m wide walkable interior corridor
    const wallH = 2.05;
    const plankGeo = new THREE.BoxGeometry(3.2, 0.12, 0.42);
    const postGeo = new THREE.BoxGeometry(0.18, 2.35, 0.18);
    const bagGeo = sandbag(1.28, 0.42, 0.72);

    // Corner junction floor squares so turns are completely continuous & gap-free
    for (const c of corners) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.6, 0.16, halfW * 2 + 0.6), mudMat);
      cap.position.set(c.x, 0.03, c.z);
      root.add(cap);
    }

    for (let i = 0; i < corners.length - 1; i++) {
      const a = corners[i];
      const b = corners[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const isHorizontal = Math.abs(dx) > Math.abs(dz);
      const segIdx = i;

      // Center & orientation of this segment
      const cx = (a.x + b.x) * 0.5;
      const cz = (a.z + b.z) * 0.5;
      const segYaw = Math.atan2(dx, dz);

      const segGroup = new THREE.Group();
      segGroup.position.set(cx, 0, cz);
      segGroup.rotation.y = segYaw;

      // Muddy base floor strip extending slightly past corners for tight miter overlap
      const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.4, 0.16, len + halfW * 2), mudMat);
      floor.position.y = 0.03;
      segGroup.add(floor);

      // Continuous duckboard plank walkway
      const plankStep = 0.62;
      for (let pz = -len * 0.5 + 0.3; pz <= len * 0.5 - 0.3; pz += plankStep) {
        const plank = new THREE.Mesh(plankGeo, timberMat);
        plank.position.set(0, 0.14, pz);
        segGroup.add(plank);
      }

      // Flanking timber revetment walls, brace posts, fire-step, berms & double-stacked sandbags
      // In local segGroup space, +Z points from a -> b; for horizontal bays (+X), left (+X local) is -Z (rear) and right (-X local) is +Z (Obelisk front)
      for (const side of [-1, 1]) {
        const wallLen = len + halfW * 2 + 0.3;
        const isFrontSide = isHorizontal ? side < 0 : false;
        const isRearCenterBay = segIdx === 4 && side > 0; // Leave rear gap in center bay (Bay 2) so player walks right in

        // Trim wall ends slightly at inner corners so they don't block the perpendicular passage
        const trimStart = i > 0 ? halfW : -0.2;
        const trimEnd = i < corners.length - 2 ? halfW : -0.2;
        // On outer corners, extend wall cleanly past to seal the turn
        let localStart = -len * 0.5;
        let localEnd = len * 0.5;
        if (isHorizontal) {
          // Even index = horizontal bay
          const prevTurnZ = i > 0 ? corners[i].z - corners[i - 1].z : 0;
          const nextTurnZ = i < corners.length - 2 ? corners[i + 2].z - corners[i + 1].z : 0;
          // side = -1 faces +Z world; side = +1 faces -Z world
          const sideSignZ = side < 0 ? 1 : -1;
          localStart += prevTurnZ * sideSignZ > 0 ? halfW : -halfW;
          localEnd += nextTurnZ * sideSignZ < 0 ? -halfW : halfW;
        } else {
          // Traverse segment: connect cleanly between the inner corners of adjacent bays
          localStart -= trimStart * 0.0;
          localEnd += trimEnd * 0.0;
        }

        const actualLen = isRearCenterBay ? 0 : Math.max(2.0, isHorizontal ? localEnd - localStart : wallLen - halfW * 2);
        const actualCenterZ = isHorizontal ? (localStart + localEnd) * 0.5 : 0;

        if (!isRearCenterBay) {
          // Slanted timber revetment retaining wall
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.32, wallH, actualLen), timberMat);
          wall.position.set(side * (halfW + 0.14), wallH * 0.48, actualCenterZ);
          wall.rotation.z = -side * 0.12;
          segGroup.add(wall);

          // Earthwork sloped outer berm backing the wall
          const berm = new THREE.Mesh(earthBank(side, 2.3, wallH * 0.86, actualLen + 0.8), mudMat);
          berm.position.set(side * (halfW + 1.35), wallH * 0.36, actualCenterZ);
          segGroup.add(berm);

          // Vertical timber brace posts every ~3m
          const postSpacing = 3.0;
          for (let pz = actualCenterZ - actualLen * 0.46; pz <= actualCenterZ + actualLen * 0.46; pz += postSpacing) {
            const post = new THREE.Mesh(postGeo, timberMat);
            post.position.set(side * (halfW - 0.02), wallH * 0.52, pz);
            segGroup.add(post);
          }

          // Low wooden fire-step bench + double-stacked staggered sandbags on the Obelisk-facing wall
          if (isFrontSide) {
            const fireStep = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, actualLen - 0.4), timberMat);
            fireStep.position.set(side * (halfW - 0.42), 0.28, actualCenterZ);
            segGroup.add(fireStep);

            for (let row = 0; row < 3; row++) {
              const rowOffset = row * 0.58;
              for (let bz = actualCenterZ - actualLen * 0.48 + rowOffset; bz <= actualCenterZ + actualLen * 0.48; bz += 1.22) {
                const bag = new THREE.Mesh(bagGeo, sandbagMat);
                bag.position.set(
                  side * (halfW + 0.42 + row * 0.06),
                  wallH + 0.08 + row * 0.32,
                  bz
                );
                bag.rotation.y = Math.PI / 2 + Math.sin(bz * 2.7 + row) * 0.06;
                segGroup.add(bag);
              }
            }
          }

          // Register solid collider matching the wall segment
          const wxLocal = side * (halfW + 0.9);
          const wzLocal = actualCenterZ;
          const localWorldX = cx + wxLocal * Math.cos(segYaw) + wzLocal * Math.sin(segYaw);
          const localWorldZ = cz - wxLocal * Math.sin(segYaw) + wzLocal * Math.cos(segYaw);
          const cw = toWorld(localWorldX, localWorldZ);
          collisions?.addBox(cw.x, cw.z, 1.8, actualLen, this.yaw + segYaw, this.groundY + wallH + 0.3);
        }
      }

      // Recessed timber dugout doorway tucked into the rear wall of Bay 1 (segIdx === 2)
      if (segIdx === 2) {
        const dugout = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.45, 4.4), timberMat);
        dugout.position.set(halfW + 1.45, 1.15, 0);
        segGroup.add(dugout);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.1, 2.0), mudMat);
        frame.position.set(halfW + 0.28, 1.0, 0);
        segGroup.add(frame);
      }

      root.add(segGroup);
    }
  }

  /** Detailed British Mark IV/V style rhomboid lozenge heavy tank (nose points +Z) */
  private buildMarkTank(
    armorMat: THREE.Material,
    ironMat: THREE.Material,
    emberMat: THREE.Material | null
  ): THREE.Group {
    const g = new THREE.Group();
    const darkMat = DARK;

    // Extruded rhomboid lozenge track frame profile
    const shape = new THREE.Shape();
    shape.moveTo(-4.0, 0.42);
    shape.lineTo(-2.75, 2.42);
    shape.lineTo(2.45, 2.52);
    shape.lineTo(4.15, 1.15);
    shape.lineTo(3.25, 0.0);
    shape.lineTo(-3.15, 0.0);
    shape.closePath();

    const trackGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.05, bevelEnabled: false });
    trackGeo.translate(0, 0, -0.525);
    trackGeo.rotateY(-Math.PI / 2);

    const cleatGeo = new THREE.BoxGeometry(1.12, 0.14, 0.24);
    for (const side of [-1.52, 1.52]) {
      const track = new THREE.Mesh(trackGeo, ironMat);
      track.position.x = side;
      g.add(track);

      // Raised steel track cleat grousers along top & angled climbing nose
      for (let z = -2.4; z <= 2.3; z += 0.52) {
        const cleat = new THREE.Mesh(cleatGeo, armorMat);
        cleat.position.set(side, 2.52, z);
        g.add(cleat);
      }
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        const cleat = new THREE.Mesh(cleatGeo, armorMat);
        cleat.position.set(side, 2.35 - t * 1.15, 2.65 + t * 1.42);
        cleat.rotation.x = 0.68;
        g.add(cleat);
      }
    }

    // Armored inner body shell between the tracks
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.9, 5.5), armorMat);
    hull.position.set(0, 1.28, -0.1);
    g.add(hull);

    // Rear angled louver grille plate
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.9, 0.2), ironMat);
    grille.position.set(0, 1.5, -2.9);
    grille.rotation.x = 0.22;
    g.add(grille);

    // Upper commander observation cab with dark vision slits
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 2.25), armorMat);
    cab.position.set(0, 2.48, 0.85);
    g.add(cab);

    const slitFront = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 0.1), darkMat);
    slitFront.position.set(0, 2.56, 1.98);
    g.add(slitFront);

    // Unditching beam & roof exhaust manifold rails
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 2.9, 6), ironMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(0, 2.56, -1.25);
    g.add(exhaust);

    for (const rx of [-0.92, 0.92]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 4.4), ironMat);
      rail.position.set(rx, 2.45, -0.35);
      g.add(rail);
    }

    // Heavy front towing shackles
    for (const tx of [-0.8, 0.8]) {
      const tow = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.05, 5, 8), ironMat);
      tow.position.set(tx, 0.95, 2.75);
      g.add(tow);
    }

    // Recessed dark hatch (glows warmly from within on the knocked-out tank)
    const hatchFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.18, 1.05), ironMat);
    hatchFrame.position.set(0, 2.28, -0.65);
    g.add(hatchFrame);
    const hatchInside = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 0.12, 0.78),
      emberMat ?? darkMat
    );
    hatchInside.position.set(0, 2.34, -0.65);
    g.add(hatchInside);

    // Armored side sponsons with stepped gun shields & protruding 6-pounder barrels
    for (const side of [-1, 1]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.25, 2.15), armorMat);
      sponson.position.set(side * 2.2, 1.35, 0.15);
      g.add(sponson);

      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.4), ironMat);
      shield.position.set(side * 2.38, 1.38, 1.2);
      g.add(shield);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.13, 1.95, 8), ironMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 2.35, 1.38, 1.95);
      g.add(barrel);

      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 6), darkMat);
      bore.rotation.x = Math.PI / 2;
      bore.position.set(side * 2.35, 1.38, 2.94);
      g.add(bore);
    }

    return g;
  }

  /** Heavy WWI siege howitzer (open-spoked cleated wheels, gun shield, stepped barrel + recuperator) */
  private buildHowitzer(
    ironMat: THREE.Material,
    armorMat: THREE.Material,
    timberMat: THREE.Material,
    sandbagMat: THREE.Material,
    brassMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const darkMat = DARK;

    // Double-stacked curved rear sandbag firing arc
    for (let row = 0; row < 2; row++) {
      for (let i = -3; i <= 3; i++) {
        const a = (i / 3) * 0.92;
        const bag = new THREE.Mesh(sandbag(1.46, 0.44, 0.8), sandbagMat);
        bag.position.set(Math.sin(a) * 4.55, 0.2 + row * 0.34, -Math.cos(a) * 2.5 - 1.35);
        bag.rotation.y = a + row * 0.04;
        g.add(bag);
      }
    }

    // Two massive OPEN-SPOKED steel pedrail wheels (matching ww1 artillery piece.jpg)
    const wheelRadius = 1.52;
    const wheelWidth = 0.66;
    const rimGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 20, 1, true);
    rimGeo.rotateZ(Math.PI / 2);
    const rimMat = (ironMat as THREE.MeshStandardMaterial).clone();
    rimMat.side = THREE.DoubleSide;
    const innerRingGeo = new THREE.TorusGeometry(wheelRadius - 0.06, 0.08, 6, 20);
    innerRingGeo.rotateY(Math.PI / 2);
    const cleatGeo = new THREE.BoxGeometry(wheelWidth + 0.08, 0.09, 0.22);
    const spokeGeo = new THREE.BoxGeometry(0.11, wheelRadius * 1.92, 0.14);
    const hubGeo = new THREE.CylinderGeometry(0.28, 0.28, wheelWidth + 0.24, 10);
    hubGeo.rotateZ(Math.PI / 2);

    for (const side of [-1.52, 1.52]) {
      const wg = new THREE.Group();
      wg.position.set(side, wheelRadius, 0);

      wg.add(new THREE.Mesh(rimGeo, rimMat));
      for (const rx of [-wheelWidth * 0.44, wheelWidth * 0.44]) {
        const ring = new THREE.Mesh(innerRingGeo, armorMat);
        ring.position.x = rx;
        wg.add(ring);
      }
      wg.add(new THREE.Mesh(hubGeo, armorMat));

      // 5 through-diameter spokes = 10 radial steel spokes
      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(spokeGeo, ironMat);
        spoke.rotation.x = (s / 5) * Math.PI;
        wg.add(spoke);
      }

      // Pedrail wooden/steel tread cleats wrapped around the outer rim
      for (let c = 0; c < 14; c++) {
        const ca = (c / 14) * Math.PI * 2;
        const cleat = new THREE.Mesh(cleatGeo, timberMat);
        cleat.position.set(0, Math.cos(ca) * (wheelRadius + 0.02), Math.sin(ca) * (wheelRadius + 0.02));
        cleat.rotation.x = ca;
        wg.add(cleat);
      }
      g.add(wg);
    }

    // Heavy steel axle beam & gunner crew platform
    const axle = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.48, 0.58), ironMat);
    axle.position.set(0, wheelRadius, 0);
    g.add(axle);

    const platform = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 1.45), armorMat);
    platform.position.set(0, 1.05, -0.45);
    g.add(platform);

    // Box recoil trail carriage with rear ground spade anchor
    const trail = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.46, 4.5), armorMat);
    trail.position.set(0, 0.85, -2.1);
    trail.rotation.x = 0.28;
    g.add(trail);

    const spade = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 0.24), ironMat);
    spade.position.set(0, 0.34, -4.15);
    spade.rotation.x = -0.35;
    g.add(spade);

    // Angled armored gun shield flanking the breech
    for (const side of [-0.95, 0.95]) {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.65, 0.16), armorMat);
      shield.position.set(side, 1.75, 0.48);
      shield.rotation.x = -0.22;
      g.add(shield);
    }

    // Elevation handwheel on left cheek
    const handwheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 6, 12), brassMat);
    handwheel.rotation.y = Math.PI / 2;
    handwheel.position.set(-0.92, 1.85, -0.55);
    g.add(handwheel);

    // Elevated thick tapered howitzer barrel + stepped breech ring + upper recuperator cylinder
    const pivot = new THREE.Group();
    pivot.name = 'barrelPivot';
    pivot.position.set(0, 1.98, 0.0);

    const cradle = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.82, 2.35), armorMat);
    pivot.add(cradle);

    const breechRing = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.85, 12), armorMat);
    breechRing.rotation.x = Math.PI / 2;
    breechRing.position.set(0, 0.18, -0.9);
    pivot.add(breechRing);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 5.4, 14), ironMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.18, 1.95);
    pivot.add(barrel);

    // Muzzle reinforcement band & dark hollow bore
    const muzzleBand = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.37, 0.42, 14), armorMat);
    muzzleBand.rotation.x = Math.PI / 2;
    muzzleBand.position.set(0, 0.18, 4.48);
    pivot.add(muzzleBand);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10), darkMat);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, 0.18, 4.66);
    pivot.add(bore);

    // Paired upper hydraulic recuperator cylinder
    const recuperator = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 3.85, 10), ironMat);
    recuperator.rotation.x = Math.PI / 2;
    recuperator.position.set(0, 0.82, 1.25);
    pivot.add(recuperator);

    const recCap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 10), armorMat);
    recCap.rotation.x = Math.PI / 2;
    recCap.position.set(0, 0.82, 3.18);
    pivot.add(recCap);

    g.add(pivot);

    // Stacked wooden ammo crate & upright brass artillery shells beside the gun
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 0.9), timberMat);
    crate.position.set(2.55, 0.36, -0.95);
    crate.rotation.y = 0.28;
    g.add(crate);

    for (let s = 0; s < 3; s++) {
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.82, 8), brassMat);
      shell.position.set(2.2 + s * 0.36, 0.41, -1.75 + (s % 2) * 0.12);
      g.add(shell);
    }

    return g;
  }

  /**
   * Colossal Schwerer Gustav 80cm railway siege gun towering over the Battle Line skyline.
   * Barrel aims dramatically at ~46° straight toward the Obelisk (+Z).
   */
  private buildGustavGun(
    ironMat: THREE.Material,
    armorMat: THREE.Material,
    timberMat: THREE.Material,
    mudMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const darkMat = DARK;

    // Gravel ballast bed + twin parallel steel railway tracks (70m long)
    const ballast = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.45, 72), mudMat);
    ballast.position.y = 0.08;
    g.add(ballast);

    const sleeperGeo = new THREE.BoxGeometry(12.2, 0.22, 0.42);
    for (let z = -34; z <= 34; z += 1.9) {
      const sleeper = new THREE.Mesh(sleeperGeo, timberMat);
      sleeper.position.set(0, 0.34, z);
      g.add(sleeper);
    }

    const railGeo = new THREE.BoxGeometry(0.28, 0.3, 71);
    for (const rx of [-4.6, -2.8, 2.8, 4.6]) {
      const rail = new THREE.Mesh(railGeo, ironMat);
      rail.position.set(rx, 0.56, 0);
      g.add(rail);
    }

    // 4 massive articulated bogie wheel trucks along both track flanks
    const wheelGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.38, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const side of [-3.7, 3.7]) {
      const truckFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.35, 39.0), ironMat);
      truckFrame.position.set(side, 1.55, 0);
      g.add(truckFrame);

      for (let z = -17.5; z <= 17.5; z += 2.2) {
        for (const ox of [-0.9, 0.9]) {
          const wheel = new THREE.Mesh(wheelGeo, armorMat);
          wheel.position.set(side + ox, 1.2, z);
          g.add(wheel);
        }
      }
    }

    // Colossal lower steel girder carriage bridge with ribbed vertical flange buttresses
    const mainBridge = new THREE.Mesh(new THREE.BoxGeometry(10.6, 4.8, 36.0), armorMat);
    mainBridge.position.set(0, 4.5, -1.0);
    g.add(mainBridge);

    // Tapered sloped armored nose & rear carapace decks (matching Gustav gun.jpg)
    const frontSlope = new THREE.Mesh(new THREE.BoxGeometry(10.2, 2.2, 11.5), ironMat);
    frontSlope.position.set(0, 6.2, 11.5);
    frontSlope.rotation.x = 0.28;
    g.add(frontSlope);

    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(11.4, 2.4, 16.0), ironMat);
    rearDeck.position.set(0, 8.2, -13.0);
    g.add(rearDeck);

    // Ribbed vertical side buttresses along both carriage flanks
    const ribGeo = new THREE.BoxGeometry(0.55, 4.2, 0.45);
    for (const side of [-5.45, 5.45]) {
      for (let z = -17.0; z <= 15.0; z += 2.2) {
        const rib = new THREE.Mesh(ribGeo, ironMat);
        rib.position.set(side, 4.4, z);
        g.add(rib);
      }
    }

    // Cantilevered upper service catwalk railings flanking the gun mount
    for (const side of [-5.85, 5.85]) {
      const catwalk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 32.0), ironMat);
      catwalk.position.set(side, 6.95, -2.0);
      g.add(catwalk);

      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 32.0), armorMat);
      topRail.position.set(side + (side < 0 ? -0.45 : 0.45), 8.25, -2.0);
      g.add(topRail);

      for (let z = -17.0; z <= 13.0; z += 5.0) {
        const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.12), ironMat);
        stanchion.position.set(side + (side < 0 ? -0.45 : 0.45), 7.6, z);
        g.add(stanchion);
      }
    }

    // Twin rear ammo-hoist gantry towers (distinctive silhouette from Gustav Gun 2.jpg)
    for (const side of [-4.2, 4.2]) {
      const legA = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.8, 0.5), ironMat);
      legA.position.set(side, 13.6, -19.2);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.8, 0.5), ironMat);
      legB.position.set(side, 13.6, -16.8);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.65, 3.2), armorMat);
      beam.position.set(side, 18.0, -18.0);
      g.add(legA, legB, beam);
    }

    // Twin massive trunnion cradle cheeks supporting the 80cm barrel
    for (const side of [-2.4, 2.4]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.2, 8.5), ironMat);
      cheek.position.set(side, 10.2, 0.5);
      g.add(cheek);
    }

    // Elevated colossal 80cm cannon barrel assembly angled dramatically toward the Obelisk (~46°)
    const barrelPivot = new THREE.Group();
    barrelPivot.position.set(0, 11.4, -0.5);
    barrelPivot.rotation.x = -0.8; // ~46° elevation into the crimson sky

    // Massive breech housing block
    const breech = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 8.5), armorMat);
    breech.position.set(0, 0, -2.5);
    barrelPivot.add(breech);

    // Stepped colossal barrel sections (~38m long total!)
    const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.72, 12.0, 16), armorMat);
    seg1.rotation.x = Math.PI / 2;
    seg1.position.set(0, 0, 7.2);
    barrelPivot.add(seg1);

    const band1 = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 1.1, 16), ironMat);
    band1.rotation.x = Math.PI / 2;
    band1.position.set(0, 0, 13.2);
    barrelPivot.add(band1);

    const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.38, 13.0, 16), ironMat);
    seg2.rotation.x = Math.PI / 2;
    seg2.position.set(0, 0, 19.6);
    barrelPivot.add(seg2);

    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.24, 0.9, 16), armorMat);
    band2.rotation.x = Math.PI / 2;
    band2.position.set(0, 0, 26.2);
    barrelPivot.add(band2);

    const seg3 = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.12, 13.5, 16), armorMat);
    seg3.rotation.x = Math.PI / 2;
    seg3.position.set(0, 0, 32.8);
    barrelPivot.add(seg3);

    // Dark hollow 80cm muzzle bore
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.35, 12), darkMat);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, 0, 39.5);
    barrelPivot.add(bore);

    // Heavy twin hydraulic recoil recuperators flanking the barrel breech
    for (const side of [-1.45, 1.45]) {
      const rec = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 10.5, 10), ironMat);
      rec.rotation.x = Math.PI / 2;
      rec.position.set(side, 1.55, 5.2);
      barrelPivot.add(rec);
    }

    g.add(barrelPivot);
    return g;
  }

  /** Multi-row leaning screw-picket fence tangled with coiled concertina razor wire, breached at tank lanes */
  private buildRazorWireBelt(
    root: THREE.Group,
    timberMat: THREE.Material,
    wireMat: THREE.Material
  ): void {
    const coilMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2c2826'),
      roughness: 0.62,
      metalness: 0.65,
    });
    const picketGeo = new THREE.CylinderGeometry(0.05, 0.08, 1.0, 5);
    const coilGeo = new THREE.TorusGeometry(0.58, 0.024, 4, 12);
    const zRows = [8.8, 11.4, 14.1];
    const tankXs = [-24, 2, 28];

    for (let rIdx = 0; rIdx < zRows.length; rIdx++) {
      const rowZ = zRows[rIdx];
      const tops: THREE.Vector3[] = [];
      const mids: THREE.Vector3[] = [];
      let prevBreached = true;

      for (let x = -40; x <= 40; x += 3.6) {
        // Leave tank-breached gaps aligned directly with the 3 stalled Mark IV/V tanks
        const nearTankDist = Math.min(...tankXs.map((tx) => Math.abs(x - tx)));
        if (nearTankDist < 3.8) {
          // Add a flattened crushed picket on the edge of the breach for storytelling
          if (!prevBreached) {
            const crushed = new THREE.Mesh(picketGeo, timberMat);
            crushed.scale.set(1, 1.65, 1);
            crushed.position.set(x, 0.35, rowZ);
            crushed.rotation.set(0.85, 0.4, 0.55);
            root.add(crushed);
          }
          tops.length = 0;
          mids.length = 0;
          prevBreached = true;
          continue;
        }
        prevBreached = false;

        const pz = rowZ + Math.sin(x * 0.28 + rIdx) * 0.85;
        const pH = 1.75 + Math.abs(Math.sin(x * 0.73 + rIdx * 2.1)) * 0.75;
        const picket = new THREE.Mesh(picketGeo, timberMat);
        picket.scale.set(1, pH, 1);
        picket.position.set(x, pH * 0.46, pz);
        picket.rotation.set(Math.sin(x * 1.1 + rIdx) * 0.16, 0, Math.cos(x * 0.9 - rIdx) * 0.2);
        root.add(picket);

        // Coiled concertina razor-wire loops wrapped along the fence base & mid-height
        if (rIdx < 2) {
          for (let c = 0; c < 2; c++) {
            const coil = new THREE.Mesh(coilGeo, coilMat);
            coil.position.set(
              x + (c - 0.5) * 1.05,
              0.56 + (c % 2) * 0.22,
              pz + (Math.sin(x + c) * 0.24)
            );
            coil.rotation.set(
              Math.sin(x * 0.5 + c) * 0.35,
              c * 0.65 + rIdx * 0.4,
              Math.cos(x * 0.8 + c) * 0.25
            );
            root.add(coil);
          }
        }

        const top = new THREE.Vector3(x, pH * 0.86, pz);
        const mid = new THREE.Vector3(x, pH * 0.5, pz);
        if (tops.length > 0) {
          const prevT = tops[tops.length - 1];
          const prevM = mids[mids.length - 1];
          const midT = prevT.clone().lerp(top, 0.5);
          midT.y -= 0.24;
          const midM = prevM.clone().lerp(mid, 0.5);
          midM.y -= 0.18;

          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(prevT, midT, top).getPoints(6)), wireMat));
          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(prevM, midM, mid).getPoints(6)), wireMat));
          // Crossed X-strands between consecutive posts
          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([prevT, mid]), wireMat));
          root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([prevM, top]), wireMat));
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

    this.smoke?.update(elapsed);
  }
}
