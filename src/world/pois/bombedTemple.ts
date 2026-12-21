import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { SharedPropAssets } from '../props';
import { PoiSlot } from './poiAllocator';

/**
 * POI #5: Enterable Bombed-Out Temple / Sanctum.
 * Inspired by `Bombed out temple.jpg` and `Inside Bombed Temple.jpg`:
 * - Stepped stone stylobate platform with front classical colonnade & fractured triangular pediment
 * - Walkable shadowed interior with double row of nave columns and curved vault arches
 * - Recessed stone altar at the far end lit by a dim crimson sanctum orb (no sky beam)
 */
export class BombedTemplePOI {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2; // Points out the grand entrance (+Z local) toward the main road
  public readonly yaw: number;
  public readonly clearRadius = 38;
  public groundY: number;

  private altarLight: THREE.PointLight | null = null;
  private orbMesh: THREE.Mesh | null = null;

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

  public buildGroup(assets: SharedPropAssets, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;

    const stoneDarkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#706058'),
      map: assets.textures.concreteAlbedo,
      normalMap: assets.textures.concreteNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: assets.textures.concreteRoughness,
      roughness: 0.94,
    });
    const columnMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#a6968a'),
      map: assets.textures.stoneAlbedo,
      normalMap: assets.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: assets.textures.stoneRoughness,
      roughness: 0.88,
      metalness: 0.04,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7d7068'),
      map: assets.textures.concreteAlbedo,
      normalMap: assets.textures.concreteNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: assets.textures.concreteRoughness,
      roughness: 0.9,
    });
    const orbMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff3022'),
    });

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
      x: this.center.x + lx * cosY + lz * sinY,
      z: this.center.z - lx * sinY + lz * cosY,
    });

    // 1. Stepped stone stylobate platform with deep underground skirt
    const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(31.0, 5.0, 42.0), stoneDarkMat);
    baseSkirt.position.set(0, -2.2, 0);
    root.add(baseSkirt);

    const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(28.0, 0.7, 39.0), floorMat);
    floorSlab.position.set(0, 0.55, 0);
    root.add(floorSlab);

    // Broad front approach steps leading onto the stylobate (+Z side)
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(16.0 - s * 1.2, 0.32, 1.4),
        floorMat
      );
      step.position.set(0, 0.16 + s * 0.28, 22.0 - s * 1.2);
      root.add(step);
    }

    // 2. Front classical colonnade (+Z = +17.5m) with wide open central doorway
    const frontXs = [-11.5, -7.2, 7.2, 11.5];
    const colH = 12.2;
    for (const fx of frontXs) {
      const col = this.buildClassicalColumn(colH, 1.05, columnMat, stoneDarkMat);
      col.position.set(fx, 0.9, 17.5);
      root.add(col);
      const w = toWorld(fx, 17.5);
      collisions?.addCircle(w.x, w.z, 1.2, this.groundY + colH + 1.0);
    }
    // Broken partial stub column flanking the right-center entrance
    const stubCol = this.buildClassicalColumn(7.4, 1.0, columnMat, stoneDarkMat);
    stubCol.position.set(3.6, 0.9, 17.5);
    root.add(stubCol);
    const stubW = toWorld(3.6, 17.5);
    collisions?.addCircle(stubW.x, stubW.z, 1.15, this.groundY + 8.5);

    // Front architrave & FRACTURED triangular pediment (left side intact, right corner blown open!)
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(27.0, 2.0, 2.8), stoneDarkMat);
    lintel.position.set(-0.6, colH + 1.7, 17.5);
    lintel.rotation.z = -0.015;
    root.add(lintel);

    const pedShape = new THREE.Shape();
    pedShape.moveTo(-13.8, 0);
    pedShape.lineTo(-0.5, 6.4);
    pedShape.lineTo(5.8, 3.6); // Bombed-out jagged break on right slope!
    pedShape.lineTo(3.2, 2.1);
    pedShape.lineTo(8.5, 0.8);
    pedShape.lineTo(10.8, 0);
    pedShape.closePath();

    const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 2.6, bevelEnabled: false });
    pedGeo.translate(0, 0, -1.3);
    const pediment = new THREE.Mesh(pedGeo, stoneDarkMat);
    pediment.position.set(0, colH + 2.6, 17.5);
    root.add(pediment);

    // 3. Partially collapsed outer side walls & intact shadowed rear sanctuary wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(26.5, colH + 2.8, 2.0), stoneDarkMat);
    backWall.position.set(0, (colH + 2.8) * 0.5 + 0.5, -17.5);
    root.add(backWall);
    const backW = toWorld(0, -17.5);
    collisions?.addBox(backW.x, backW.z, 26.5, 2.0, this.yaw, this.groundY + colH + 3.0);

    // Side walls with bombed breaches (walkable gaps on both sides!)
    const wallSegs = [
      { side: -1, z: -10.5, len: 14.0, h: 11.8 },
      { side: -1, z: 9.5, len: 12.0, h: 9.2 },
      { side: 1, z: -11.0, len: 13.0, h: 11.4 },
      { side: 1, z: 10.5, len: 9.5, h: 6.8 }, // Heavily bombed lower wall
    ];
    for (const seg of wallSegs) {
      const wx = seg.side * 12.5;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.7, seg.h, seg.len), stoneDarkMat);
      wall.position.set(wx, seg.h * 0.5 + 0.6, seg.z);
      root.add(wall);
      const ww = toWorld(wx, seg.z);
      collisions?.addBox(ww.x, ww.z, 1.7, seg.len, this.yaw, this.groundY + seg.h + 0.8);
    }

    // 4. Enterable Interior Nave: Double row of columns + overhead curved vault arches (Inside Bombed Temple.jpg)
    const naveZs = [-10.5, -3.5, 3.5, 10.5];
    const archGeo = new THREE.TorusGeometry(5.6, 0.58, 6, 16, Math.PI);
    for (const nz of naveZs) {
      for (const side of [-5.6, 5.6]) {
        const col = this.buildClassicalColumn(colH - 1.2, 0.82, columnMat, stoneDarkMat);
        col.position.set(side, 0.9, nz);
        root.add(col);
        const w = toWorld(side, nz);
        collisions?.addCircle(w.x, w.z, 0.98, this.groundY + colH);
      }
      // Leave the frontmost arch partially shattered/open to the sky
      if (nz < 10) {
        const arch = new THREE.Mesh(archGeo, stoneDarkMat);
        arch.position.set(0, colH - 0.5, nz);
        root.add(arch);
      }
    }

    // Partial intact rear roof slab above the sanctuary altar (front half blown open!)
    const rearRoof = new THREE.Mesh(new THREE.BoxGeometry(26.0, 1.4, 15.5), stoneDarkMat);
    rearRoof.position.set(0, colH + 2.2, -9.8);
    root.add(rearRoof);

    // 5. Interior Sanctuary Altar & Dim Glowing Crimson Orb (NO sky beam!)
    const dais = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.0, 5.2), floorMat);
    dais.position.set(0, 1.15, -13.2);
    root.add(dais);

    const altar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.85, 1.8), stoneDarkMat);
    altar.position.set(0, 2.5, -13.2);
    root.add(altar);
    const aw = toWorld(0, -13.2);
    collisions?.addBox(aw.x, aw.z, 3.4, 1.8, this.yaw, this.groundY + 3.6);

    const orb = new THREE.Mesh(new THREE.SphereGeometry(1.15, 14, 12), orbMat);
    orb.position.set(0, 4.9, -13.2);
    root.add(orb);
    this.orbMesh = orb;

    // Warm crimson sanctum light washing the interior columns & glowing outward through the front doorway
    const altarLight = new THREE.PointLight(new THREE.Color('#ff2e1f'), 6.5, 48, 1.2);
    altarLight.position.set(0, 5.6, -11.0);
    root.add(altarLight);
    this.altarLight = altarLight;

    // Scattered stone rubble mounds flanking the bombed right breach
    const rubbleGeo = new THREE.DodecahedronGeometry(1.3, 0);
    const rubbleOffsets: Array<[number, number, number]> = [
      [14.2, 0.8, 3.5],
      [15.8, 0.5, 0.5],
      [11.2, 0.9, 1.8],
      [8.5, 0.6, 15.5],
      [-14.5, 0.7, 2.0],
    ];
    for (const [rx, ry, rz] of rubbleOffsets) {
      const rock = new THREE.Mesh(rubbleGeo, stoneDarkMat);
      rock.position.set(rx, ry, rz);
      rock.scale.set(1.2, 0.75, 1.0);
      rock.rotation.set(rx, rz, rx * 0.5);
      root.add(rock);
    }

    return root;
  }

  private buildClassicalColumn(
    height: number,
    radius: number,
    colMat: THREE.Material,
    baseMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 2.5, 0.85, radius * 2.5),
      baseMat
    );
    plinth.position.y = 0.42;
    g.add(plinth);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.86, radius, height - 1.5, 12),
      colMat
    );
    shaft.position.y = height * 0.5;
    g.add(shaft);

    const capital = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 2.45, 0.78, radius * 2.45),
      baseMat
    );
    capital.position.y = height - 0.38;
    g.add(capital);

    return g;
  }

  public update(elapsed: number): void {
    const pulse = 0.85 + Math.sin(elapsed * 2.2) * 0.15;
    if (this.altarLight) {
      this.altarLight.intensity = 6.5 * pulse;
    }
    if (this.orbMesh) {
      this.orbMesh.position.y = 4.9 + Math.sin(elapsed * 1.4) * 0.18;
    }
  }
}
