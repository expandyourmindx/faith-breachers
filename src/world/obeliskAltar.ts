import * as THREE from 'three';
import { createColumnMaterial, createRingMaterial, createRingMesh, drapeRing } from './objectiveShaders';
import { SharedPropAssets } from './props';
import { patchMaterialWithSharedFog } from './sharedFog';

/** Distance from the Obelisk center to the altar: on the open side of the bastion, clear of the plinth. */
const ALTAR_OFFSET = 27;
/** The bastion apron's top face sits this far above the plateau. */
const APRON_TOP = 0.35;
const APRON_RADIUS = 5.5;
const RELIC_HEIGHT = 3.7;
const BOLT_HEIGHT = 280;
const BOLT_DURATION = 1.1;
const BOLT_POINTS = 26;
const BOLT_COUNT = 4; // main + 3 forks

/** Stone/brass altar, capture ring, relic pickup, and the lightning strike that delivers it. */
export class ObeliskAltar {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(); // ground level at the altar
  public readonly outward = new THREE.Vector2(0, 1); // from the Obelisk toward the altar
  public static readonly COLLIDER_RADIUS = 1.7;
  public static readonly COLLIDER_HEIGHT = 2.6;

  private readonly ring: THREE.Mesh;
  private readonly ringMat = createRingMaterial('#ff8a45', 13);
  private readonly curtainMat = createColumnMaterial('#ff7a35', 0, { bottomFade: 0, topFade: 2.2, edgePow: 0 });
  private readonly curtain: THREE.Mesh;
  private readonly relic = new THREE.Group();
  private readonly relicHalos: THREE.Mesh[] = [];
  private readonly boltMat: THREE.MeshBasicMaterial;
  private readonly bolt: THREE.Mesh;
  private readonly boltPos: Float32Array;
  private boltTimer = 0;
  private relicAge = 0;

  constructor(assets: SharedPropAssets) {
    this.group.name = 'ObeliskAltar';
    const stone = assets.stoneMat;
    const brass = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#b98a3c'),
      emissive: new THREE.Color('#6b4412'),
      roughness: 0.42,
      metalness: 0.55,
      flatShading: true,
    });
    patchMaterialWithSharedFog(brass);

    // --- Pedestal ---
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, rotY = Math.PI / 8): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = APRON_TOP + y;
      m.rotation.y = rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    };
    add(new THREE.CylinderGeometry(2.1, 2.3, 0.35, 8), stone, 0.175);
    add(new THREE.CylinderGeometry(1.7, 1.8, 0.3, 8), stone, 0.5);
    add(new THREE.CylinderGeometry(1.42, 1.42, 0.12, 8), brass, 0.71);
    add(new THREE.CylinderGeometry(0.8, 1.2, 1.15, 8), stone, 1.34);
    add(new THREE.CylinderGeometry(1.0, 0.9, 0.12, 8), brass, 1.97);
    add(new THREE.CylinderGeometry(1.55, 1.05, 0.38, 8), stone, 2.22);
    add(new THREE.TorusGeometry(1.22, 0.07, 4, 8).rotateX(Math.PI / 2), brass, 2.43);

    // --- Capture ring ---
    this.ring = createRingMesh(this.ringMat);
    this.ring.position.y = 0.2;
    this.group.add(this.ring);
    this.curtain = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.4, 160, 1, true), this.curtainMat);
    this.curtain.frustumCulled = false;
    this.curtain.renderOrder = 21;
    this.group.add(this.curtain);

    // --- Relic ---
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.65, 0.85) })
    );
    core.scale.y = 1.55;
    this.relic.add(core);
    for (let i = 0; i < 2; i++) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.78 + i * 0.14, 0.045, 5, 20), brass);
      hoop.rotation.set(i * 1.1 + 0.3, i * 0.8, 0);
      this.relic.add(hoop);
      this.relicHalos.push(hoop);
    }
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(1.7, 20, 14),
      createColumnMaterial('#ffb866', 0.5, { bottomFade: 0, topFade: 0, edgePow: 3 })
    );
    this.relic.add(halo);
    this.relic.visible = false;
    this.group.add(this.relic);

    // --- Lightning: crossed ribbons, geometry allocated once and rewritten per strike ---
    this.boltPos = new Float32Array(BOLT_COUNT * BOLT_POINTS * 4 * 3);
    const index: number[] = [];
    for (let b = 0; b < BOLT_COUNT; b++) {
      for (let i = 0; i < BOLT_POINTS - 1; i++) {
        const v = (b * BOLT_POINTS + i) * 4;
        for (const o of [0, 2]) index.push(v + o, v + o + 1, v + o + 4, v + o + 1, v + o + 5, v + o + 4);
      }
    }
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3));
    boltGeo.setIndex(index);
    this.boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.6, 2.9, 3.4),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.bolt = new THREE.Mesh(boltGeo, this.boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.renderOrder = 26;
    this.bolt.visible = false;
    this.group.add(this.bolt);
  }

  /** Seat the altar on the open side of the bastion at the foot of the Obelisk. */
  public place(obeliskX: number, obeliskZ: number, outX: number, outZ: number, ringRadius: number, getY: (x: number, z: number) => number): void {
    const l = Math.hypot(outX, outZ) || 1;
    this.outward.set(outX / l, outZ / l);
    const x = obeliskX + this.outward.x * ALTAR_OFFSET;
    const z = obeliskZ + this.outward.y * ALTAR_OFFSET;
    this.position.set(x, getY(x, z), z);
    this.group.position.copy(this.position);
    const y = this.position.y;
    // Under the altar's own apron the ring would be hidden, so it never dips below that
    drapeRing(this.ring, x, y, z, 0, ringRadius, (px, pz) =>
      Math.max(getY(px, pz), Math.hypot(px - x, pz - z) < APRON_RADIUS ? y + APRON_TOP : -Infinity)
    );
    const curtain = this.curtain.geometry.attributes.position;
    for (let i = 0; i < curtain.count; i++) {
      const top = i < curtain.count / 2;
      curtain.setY(i, getY(x + curtain.getX(i) * ringRadius, z + curtain.getZ(i) * ringRadius) - y + (top ? 2.4 : 0));
    }
    curtain.needsUpdate = true;
  }

  /** Lights the ring up for a moment: that kill counted. */
  public flashRing(): void {
    this.ringMat.uniforms.uIntensity.value = 3;
  }

  public setRelicVisible(on: boolean): void {
    this.relic.visible = on;
    this.relicAge = 0;
  }

  public strikeLightning(): void {
    this.boltTimer = BOLT_DURATION;
    this.bolt.visible = true;
    const top = BOLT_HEIGHT;
    const base = APRON_TOP + 2.4;
    this.writeBolt(0, 0, base, 0, (Math.random() - 0.5) * 60, top, (Math.random() - 0.5) * 60, 0.75, 7);
    for (let b = 1; b < BOLT_COUNT; b++) {
      // Forks peel off a point on the main bolt and die out in the air
      const i = Math.floor(BOLT_POINTS * (0.2 + b * 0.17)) * 12;
      const a = Math.random() * Math.PI * 2;
      const len = 22 + Math.random() * 24;
      const sx = this.boltPos[i];
      const sy = this.boltPos[i + 1];
      const sz = this.boltPos[i + 2];
      this.writeBolt(b, sx + Math.cos(a) * len, sy - len * 0.7, sz + Math.sin(a) * len, sx, sy, sz, 0.28, 3);
    }
    this.bolt.geometry.attributes.position.needsUpdate = true;
  }

  private writeBolt(
    slot: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, jitter: number
  ): void {
    for (let i = 0; i < BOLT_POINTS; i++) {
      const t = i / (BOLT_POINTS - 1);
      const j = jitter * Math.min(1, t * 6) * Math.min(1, (1 - t) * 6);
      const x = x0 + (x1 - x0) * t + (Math.random() - 0.5) * 2 * j;
      const y = y0 + (y1 - y0) * t;
      const z = z0 + (z1 - z0) * t + (Math.random() - 0.5) * 2 * j;
      const w = width * (0.6 + Math.random() * 0.7);
      let o = (slot * BOLT_POINTS + i) * 12;
      this.boltPos[o++] = x - w; this.boltPos[o++] = y; this.boltPos[o++] = z;
      this.boltPos[o++] = x + w; this.boltPos[o++] = y; this.boltPos[o++] = z;
      this.boltPos[o++] = x; this.boltPos[o++] = y; this.boltPos[o++] = z - w;
      this.boltPos[o++] = x; this.boltPos[o++] = y; this.boltPos[o] = z + w;
    }
  }

  /** 0..1 brightness of the active strike (one hard flash, one softer afterflash). */
  public get flash(): number {
    if (this.boltTimer <= 0) return 0;
    const t = 1 - this.boltTimer / BOLT_DURATION;
    const first = Math.exp(-t * 9);
    const second = t > 0.32 ? 0.55 * Math.exp(-(t - 0.32) * 8) : 0;
    return Math.max(first, second) * Math.min(1, (1 - t) * 5);
  }

  public clearEffects(): void {
    this.boltTimer = 0;
    this.bolt.visible = false;
    this.relic.visible = false;
  }

  public update(dt: number, elapsed: number, radius: number, progress: number, ringIntensity: number, holdout: boolean): void {
    const u = this.ringMat.uniforms;
    u.uRadius.value = radius;
    u.uProgress.value = progress;
    u.uIntensity.value += (ringIntensity - u.uIntensity.value) * Math.min(1, dt * 6);
    u.uTime.value = elapsed;
    this.curtain.scale.set(radius, 1, radius);
    const c = this.curtainMat.uniforms;
    c.uTime.value = elapsed;
    c.uOpacity.value += ((holdout ? 0.42 : 0.1 * ringIntensity) - c.uOpacity.value) * Math.min(1, dt * 4);

    if (this.relic.visible) {
      this.relicAge += dt;
      this.relic.position.y = APRON_TOP + RELIC_HEIGHT + Math.sin(elapsed * 1.7) * 0.14;
      this.relic.rotation.y = elapsed * 1.3;
      this.relic.scale.setScalar(Math.min(1, this.relicAge * 2.5 + 0.01));
      this.relicHalos[0].rotation.x = elapsed * 0.9;
      this.relicHalos[1].rotation.z = elapsed * -1.2;
    }
    if (this.boltTimer > 0) {
      this.boltTimer = Math.max(0, this.boltTimer - dt);
      this.boltMat.opacity = this.flash;
      if (this.boltTimer <= 0) this.bolt.visible = false;
    }
  }
}
