import * as THREE from 'three';
import { createColumnMaterial, createRingMaterial, createRingMesh, drapeRing } from './objectiveShaders';
import { patchMaterialWithSharedFog } from './sharedFog';

const CRATE_W = 3.4;
const CRATE_D = 1.5;
const CRATE_H = 1.0;
const LID_OPEN = -1.95;
const FLOAT_HEIGHT = 2.15;
const IDLE_COLOR = '#e6ddd0';
const IDLE_BEACON = 0.4;
const OPEN_BEACON = 0.55;

let sharedMats: { wood: THREE.MeshStandardMaterial; iron: THREE.MeshStandardMaterial } | null = null;

function crateMaterials(): NonNullable<typeof sharedMats> {
  if (sharedMats) return sharedMats;
  const wood = new THREE.MeshStandardMaterial({ color: '#6b5a40', emissive: '#2a1f12', roughness: 0.9, flatShading: true });
  const iron = new THREE.MeshStandardMaterial({ color: '#2d2c2e', roughness: 0.55, metalness: 0.6, flatShading: true });
  patchMaterialWithSharedFog(wood);
  patchMaterialWithSharedFog(iron);
  sharedMats = { wood, iron };
  return sharedMats;
}

/** One weapon crate with its capture ring and light beacon. */
export class PoiCrate {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(); // ground level
  /** Where an opened crate's weapon hovers, in world space. */
  public readonly weaponPos = new THREE.Vector3();
  public static readonly COLLIDER_RADIUS = 1.5;
  public static readonly COLLIDER_HEIGHT = 1.4;

  private readonly lid = new THREE.Group();
  private readonly ringMat = createRingMaterial(IDLE_COLOR, 9);
  private readonly beaconMat = createColumnMaterial(IDLE_COLOR, IDLE_BEACON, { bottomFade: 0, topFade: 1.6, edgePow: 1.4 });
  private readonly glowMat = createColumnMaterial(IDLE_COLOR, 0, { bottomFade: 0, topFade: 1.5, edgePow: 0 });
  private readonly ring: THREE.Mesh;
  private open = false;
  /** Emptied for good: lid shut, lights out. */
  private spent = false;

  constructor() {
    this.group.name = 'PoiCrate';
    const { wood, iron } = crateMaterials();
    const box = (parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      // No castShadow: three.js shares one depth material and picks its program by draw order, so an
      // untextured caster drawn first compiles a shader mid-run. Its shadow is barely visible anyway.
      m.receiveShadow = true;
      parent.add(m);
    };
    const t = 0.12;
    box(this.group, wood, CRATE_W, t, CRATE_D, 0, t / 2, 0);
    for (const s of [-1, 1]) {
      box(this.group, wood, CRATE_W, CRATE_H, t, 0, CRATE_H / 2, (s * (CRATE_D - t)) / 2);
      box(this.group, wood, t, CRATE_H, CRATE_D - t * 2, (s * (CRATE_W - t)) / 2, CRATE_H / 2, 0);
      box(this.group, iron, 0.16, CRATE_H + 0.04, CRATE_D + 0.08, s * 1.05, CRATE_H / 2, 0);
    }
    this.lid.position.set(0, CRATE_H, -CRATE_D / 2);
    box(this.lid, wood, CRATE_W + 0.06, 0.16, CRATE_D + 0.06, 0, 0.08, CRATE_D / 2);
    for (const s of [-1, 1]) box(this.lid, iron, 0.18, 0.2, CRATE_D + 0.12, s * 1.05, 0.08, CRATE_D / 2);
    this.group.add(this.lid);

    this.ring = createRingMesh(this.ringMat);
    this.ring.position.y = 0.2;
    this.group.add(this.ring);

    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 90, 14, 1, true), this.beaconMat);
    beacon.position.y = 45;
    beacon.renderOrder = 21;
    beacon.frustumCulled = false;
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.1, 2.6, 24, 1, true), this.glowMat);
    glow.scale.z = 0.5;
    glow.position.y = CRATE_H + 1.1;
    glow.renderOrder = 21;
    this.group.add(beacon, glow);
  }

  public place(
    x: number, y: number, z: number, yaw: number, ringRadius: number, heightAt: (x: number, z: number) => number
  ): void {
    this.position.set(x, y, z);
    this.weaponPos.set(x, y + FLOAT_HEIGHT, z);
    this.group.position.copy(this.position);
    this.group.rotation.y = yaw;
    drapeRing(this.ring, x, y, z, yaw, ringRadius, heightAt);
  }

  /** Lights the ring up for a moment: that kill counted. */
  public flashRing(): void {
    this.ringMat.uniforms.uIntensity.value = 2.6;
  }

  public spend(): void {
    this.open = false;
    this.spent = true;
  }

  public close(): void {
    this.open = false;
    this.spent = false;
    this.lid.rotation.x = 0;
    this.setColor(IDLE_COLOR);
    this.beaconMat.uniforms.uOpacity.value = IDLE_BEACON;
    this.glowMat.uniforms.uOpacity.value = 0;
  }

  public openWith(color: string): void {
    this.open = true;
    this.setColor(color);
  }

  public setColor(color: string): void {
    for (const m of [this.ringMat, this.beaconMat, this.glowMat]) (m.uniforms.uColor.value as THREE.Color).set(color);
  }

  public update(dt: number, elapsed: number, ringRadius: number, progress: number, inside: boolean): void {
    const ease = Math.min(1, dt * 4);
    const r = this.ringMat.uniforms;
    r.uRadius.value = ringRadius;
    r.uProgress.value = progress;
    r.uTime.value = elapsed;
    r.uIntensity.value += ((this.open || this.spent ? 0 : inside ? 1.2 : 0.55) - r.uIntensity.value) * ease;
    const b = this.beaconMat.uniforms;
    b.uTime.value = elapsed;
    b.uOpacity.value += ((this.spent ? 0 : this.open ? OPEN_BEACON : IDLE_BEACON) - b.uOpacity.value) * ease;
    const g = this.glowMat.uniforms;
    g.uTime.value = elapsed;
    g.uOpacity.value += ((this.open ? 0.5 : 0) - g.uOpacity.value) * ease;
    this.lid.rotation.x += ((this.open ? LID_OPEN : 0) - this.lid.rotation.x) * ease;
  }
}
