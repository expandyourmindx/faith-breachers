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
  private readonly graves: StatMachine;
  private readonly atPois: StatMachine[] = [];
  private readonly all: StatMachine[];
  private readonly paint = new MachinePaint();
  private cabinets: THREE.Group | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.graves = new StatMachine(scene, this.paint);
    for (let i = 0; i < AT_POIS; i++) this.atPois.push(new StatMachine(scene, this.paint));
    this.all = [this.graves, ...this.atPois];
  }

  /** Call once the font is there. */
  public draw(): Promise<void> {
    return this.paint.draw();
  }

  /** A new map: call before `placeAtPoi`. The cabinet in the graves is part of them. */
  public clear(graves: MachineSpot | null, collisions: CollisionWorld): void {
    for (const m of this.atPois) m.place(null, m.def, collisions);
    this.graves.place(graves, MACHINES[0], collisions);
    this.reset();
  }

  public placeAtPoi(i: number, at: MachineSpot | null, def: MachineDef, collisions: CollisionWorld): StatMachine | null {
    this.atPois[i].place(at, def, collisions);
    return at ? this.atPois[i] : null;
  }

  /** The parts of those at POIs that never move, all in one: three draw calls. Call once they are placed. */
  public buildCabinets(assets: SharedPropAssets): void {
    if (this.cabinets) {
      this.scene.remove(this.cabinets);
      disposeMeshes(this.cabinets);
    }
    const kit = new PoiKit();
    for (const m of this.atPois) {
      if (!m.active) continue;
      const { x, y, z } = m.position;
      kit.at({ x, y, z, ry: m.group.rotation.y }, () => buildMachineCabinet(kit));
    }
    this.cabinets = kit.build(new PoiMaterials(assets));
    this.cabinets.name = 'MachineCabinets';
    applySharedFogToGroup(this.cabinets);
    this.scene.add(this.cabinets);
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
      if (!m.active || !m.on) continue;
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
