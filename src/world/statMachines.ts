import * as THREE from 'three';
import { MachineDef, MACHINES } from '../game/slots';
import { disposeMeshes } from './chunkManager';
import type { CollisionWorld } from './collision';
import { PoiKit, PoiMaterials } from './pois/poiKit';
import type { SharedPropAssets } from './props';
import { applySharedFogToGroup } from './sharedFog';
import { buildMachineCabinet, MachinePaint, MachineSpot, StatMachine } from './statMachine';

/** Six POIs. */
const AT_POIS = 6;

const AT = new THREE.Vector3();
const SIZE = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const TURN = new THREE.Quaternion();
const MATRIX = new THREE.Matrix4();

/** A machine that runs, and the way its front faces. */
export interface MachineFront {
  readonly x: number;
  readonly z: number;
  readonly frontX: number;
  readonly frontZ: number;
}

/** Every stat machine on the map: the one in the Roadside Graves, which always runs, and one at each POI, which its capture turns on. */
export class StatMachines {
  /** Those that run. The same list for good, so the horde can keep it. */
  public readonly live: MachineFront[] = [];
  public readonly graves: StatMachine;
  private readonly atPois: StatMachine[] = [];
  private readonly all: StatMachine[];
  private readonly paint = new MachinePaint();
  /** The parts that never move, once per surface, with an instance for each machine. */
  private cabinets: THREE.Group | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.graves = new StatMachine(scene, this.paint);
    for (let i = 0; i < AT_POIS; i++) this.atPois.push(new StatMachine(scene, this.paint));
    this.all = [this.graves, ...this.atPois];
    this.all.forEach((m, i) => (m.onMove = () => this.placeCabinet(i)));
  }

  /** Call once the font is there. */
  public draw(): Promise<void> {
    return this.paint.draw();
  }

  /** A new map: call before `placeAtPoi`. */
  public clear(graves: MachineSpot | null, collisions: CollisionWorld): void {
    for (const m of this.atPois) m.place(null, m.def, collisions);
    this.graves.place(graves, MACHINES[0], collisions);
    this.reset();
  }

  public placeAtPoi(i: number, at: MachineSpot | null, def: MachineDef, collisions: CollisionWorld): StatMachine | null {
    this.atPois[i].place(at, def, collisions);
    return at ? this.atPois[i] : null;
  }

  /** All cabinets in three draw calls. Call once the machines are placed. */
  public buildCabinets(assets: SharedPropAssets): void {
    if (this.cabinets) {
      this.scene.remove(this.cabinets);
      disposeMeshes(this.cabinets);
    }
    const kit = new PoiKit();
    buildMachineCabinet(kit);
    const one = kit.build(new PoiMaterials(assets));
    this.cabinets = new THREE.Group();
    this.cabinets.name = 'MachineCabinets';
    for (const part of one.children as THREE.Mesh[]) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, this.all.length);
      mesh.castShadow = part.castShadow;
      mesh.receiveShadow = part.receiveShadow;
      // They stand all over the map
      mesh.frustumCulled = false;
      this.cabinets.add(mesh);
    }
    applySharedFogToGroup(this.cabinets);
    this.scene.add(this.cabinets);
    for (let i = 0; i < this.all.length; i++) this.placeCabinet(i);
  }

  private placeCabinet(i: number): void {
    const m = this.all[i];
    if (!this.cabinets) return;
    AT.copy(m.position).add(m.offset);
    TURN.setFromAxisAngle(UP, m.group.rotation.y);
    MATRIX.compose(AT, TURN, SIZE.setScalar(m.active && !m.hidden ? 1 : 0));
    for (const mesh of this.cabinets.children as THREE.InstancedMesh[]) {
      mesh.setMatrixAt(i, MATRIX);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** A new run on the same map. */
  public reset(): void {
    for (const m of this.all) m.reset(m === this.graves);
    this.listLive();
  }

  public switchOn(m: StatMachine): void {
    if (m.on) return;
    m.on = true;
    m.celebrate('large');
    this.listLive();
  }

  private listLive(): void {
    this.live.length = 0;
    for (const m of this.all) {
      if (!m.active || !m.on) continue;
      const yaw = m.group.rotation.y;
      this.live.push({ x: m.position.x, z: m.position.z, frontX: Math.sin(yaw), frontZ: Math.cos(yaw) });
    }
  }

  /** The closest one that runs, or null. `pays`: only those it says yes to. */
  public closest(eye: THREE.Vector3, pays?: (def: MachineDef) => boolean): StatMachine | null {
    let best: StatMachine | null = null;
    let bestD = Infinity;
    for (const m of this.all) {
      if (!m.active || !m.on || !m.landed) continue;
      const d = Math.hypot(m.position.x - eye.x, m.position.z - eye.z);
      if (d < bestD && (!pays || pays(m.def))) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  /** `ready`: the player can pay for a pull. */
  public shine(dt: number, ready: boolean, eye: THREE.Vector3): void {
    for (const m of this.all) m.shine(dt, ready, eye);
  }
}
