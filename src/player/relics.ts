import * as THREE from 'three';
import { audioBus } from '../audio/events';
import { HostSystem } from '../enemies/hostSystem';
import { RINGS_PER_WHEEL, ThroneAngelSystem } from '../enemies/throneAngel';
import { GameplayConfig } from '../game/gameConfig';
import { RelicId, RelicSet } from '../game/relics';
import { WorldSampler } from '../world/biomes';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';

/** Radians it leans back from facing the player: flat enough to look like it cuts, open enough to read as a ring. */
const HALO_LEAN = 1.0;
const HALO_SPIN = 18;

/** Where the halo is in its flight. */
type HaloState = 'held' | 'out' | 'back';

/**
 * What the relics a player carries do in a run. One per player. Those that only change movement, healing, guns,
 * crates or pickup range are applied by `main.ts`.
 */
export class PlayerRelics {
  /** Relics in effect this run: the carried one, or any mix from the dev panel. Edited directly. */
  public readonly active: RelicSet;
  /** Kills made by a relic. */
  public onKills?: (count: number, relic: RelicId) => void;
  /** Camera shake, 0-1. */
  public onImpact?: (strength: number) => void;
  /** Wheel of the Ophanim: seconds until the rings fall. */
  public ophanimLeft = 0;
  /** Last Trumpet: 0-1, ready at 1. */
  public trumpetCharge = 1;
  /** Pocket Testament: seconds until it stops a touch again. */
  public testamentWait = 0;
  /** Gas Mask Filter: seconds it still lasts in the gas. */
  public filterLeft = 0;
  /** Trench Rosary: spent for this run. */
  public rosaryUsed = false;
  /** Nothing hurts while this runs: the Rosary has just saved the player. */
  public graceLeft = 0;
  /** The Severed Halo's model. Always in the scene, so its shader is warmed up with the rest. */
  public readonly haloMesh: THREE.Mesh;

  private angle = 0;
  private tickWait = 0;
  private tickKills = 0;
  private halo: HaloState = 'held';
  private haloWait = 0;
  private haloTick = 0;
  private haloTravel = 0;
  private haloSpin = 0;
  private readonly haloDir = new THREE.Vector3();
  private readonly hitRing = (x: number, z: number): void => {
    this.tickKills += this.hosts.hitArea(x, z, this.cfg.ophanimHitRadius, this.cfg.ophanimDamage);
  };

  constructor(
    private readonly cfg: GameplayConfig,
    active: RelicSet,
    private readonly hosts: HostSystem,
    private readonly wheels: ThroneAngelSystem,
    scene: THREE.Scene,
    /** Which player this is, for the rings that spin around them. */
    private readonly owner = 0
  ) {
    this.active = active;
    const mat = new THREE.MeshStandardMaterial({ color: '#b08a4a', roughness: 0.42, metalness: 0.85 });
    patchMaterialWithSharedFog(mat);
    this.haloMesh = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 8, 40), mat);
    this.haloMesh.visible = false;
    scene.add(this.haloMesh);
  }

  public reset(): void {
    this.ophanimLeft = 0;
    this.angle = 0;
    this.tickWait = 0;
    this.trumpetCharge = 1;
    this.testamentWait = 0;
    this.filterLeft = this.cfg.filterSec;
    this.rosaryUsed = false;
    this.graceLeft = 0;
    this.halo = 'held';
    this.haloWait = 0;
    this.haloMesh.visible = false;
  }

  /** Whether the halo can be thrown right now. */
  public get haloReady(): boolean {
    return this.halo === 'held' && this.haloWait <= 0;
  }

  /** [G]: uses every active relic that has a move. `dir` is where the player looks. True if anything happened. */
  public use(eye: THREE.Vector3, dir: THREE.Vector3, sampler: WorldSampler, params: WorldParams): boolean {
    const { cfg } = this;
    let used = false;
    if (this.active.severedHalo && this.haloReady) {
      this.halo = 'out';
      this.haloTravel = 0;
      this.haloTick = 0;
      this.haloDir.copy(dir).normalize();
      this.haloMesh.position.copy(eye).addScaledVector(this.haloDir, 1);
      this.haloMesh.visible = true;
      audioBus.emit('relic:halo', { position: eye });
      used = true;
    }
    if (this.active.lastTrumpet && this.trumpetCharge >= 1) {
      this.trumpetCharge = 0;
      audioBus.emit('power:hammerfall', { position: eye, radius: cfg.trumpetRadius });
      const kills = this.hosts.hitArea(eye.x, eye.z, cfg.trumpetRadius, cfg.trumpetDamage)
        + this.wheels.hitArea(eye.x, eye.z, cfg.trumpetRadius, cfg.trumpetDamage, sampler, params);
      if (this.hosts.knockDown(eye.x, eye.z, cfg.trumpetRadius * cfg.trumpetShock, cfg.trumpetPush, cfg.trumpetDown) > 0) {
        audioBus.emit('enemy:knockdown', { position: eye });
      }
      if (kills > 0) this.onKills?.(kills, 'lastTrumpet');
      this.onImpact?.(1);
      used = true;
    }
    return used;
  }

  /** Pocket Testament: a Host touches the player at `at`. True if that does nothing. */
  public blockTouch(at: THREE.Vector3): boolean {
    if (!this.active.pocketTestament || this.testamentWait > 0) return false;
    const { cfg } = this;
    this.testamentWait = cfg.testamentCooldown;
    this.hosts.knockDown(at.x, at.z, cfg.testamentRadius, cfg.testamentPush, cfg.testamentDown);
    audioBus.emit('enemy:knockdown', { position: at });
    this.onImpact?.(0.4);
    return true;
  }

  /** Gas Mask Filter: what the gas does this frame, `exposure` seconds in. Call every frame, in the gas or not. */
  public filterGas(damage: number, exposure: number): number {
    if (!this.active.gasMaskFilter) return damage;
    this.filterLeft = Math.max(0, this.cfg.filterSec - exposure);
    return this.filterLeft > 0 ? damage * this.cfg.filterMult : damage;
  }

  /** Trench Rosary: a blow would kill. True if the player lives on, once per run. */
  public cheatDeath(): boolean {
    if (!this.active.trenchRosary || this.rosaryUsed) return false;
    this.rosaryUsed = true;
    this.graceLeft = this.cfg.rosaryGrace;
    audioBus.emit('power:gain', { id: 'trenchRosary' });
    this.onImpact?.(1);
    return true;
  }

  /** A wheel died. */
  public wheelKilled(): void {
    if (this.active.lastTrumpet) this.trumpetCharge = Math.min(1, this.trumpetCharge + this.cfg.trumpetPerWheel);
  }

  /** `feet` is where the player stands, `eye` the camera. Call before the wheels move, so the rings follow this frame. */
  public update(dt: number, feet: THREE.Vector3, eye: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    this.testamentWait = Math.max(0, this.testamentWait - dt);
    this.graceLeft = Math.max(0, this.graceLeft - dt);
    if (this.active.ophanim) this.updateOphanim(dt, feet, sampler, params);
    else if (this.ophanimLeft > 0) {
      // Taken away mid-run in Dev Mode
      this.ophanimLeft = 0;
      this.wheels.releaseRings(this.owner, sampler, params);
    }
    this.updateHalo(dt, eye);
  }

  private updateHalo(dt: number, eye: THREE.Vector3): void {
    const { cfg } = this;
    if (this.halo === 'held') {
      this.haloWait -= dt;
      return;
    }
    const mesh = this.haloMesh;
    const step = cfg.haloSpeed * dt;
    if (this.halo === 'out') {
      mesh.position.addScaledVector(this.haloDir, step);
      this.haloTravel += step;
      if (this.haloTravel >= cfg.haloRange) this.halo = 'back';
    } else {
      // Homes in on the player, wherever they went
      this.haloDir.subVectors(eye, mesh.position);
      const d = this.haloDir.length();
      if (d <= step + 1) {
        this.halo = 'held';
        this.haloWait = cfg.haloCooldown;
        mesh.visible = false;
        return;
      }
      mesh.position.addScaledVector(this.haloDir, step / d);
    }
    mesh.scale.setScalar(cfg.haloSize);
    this.haloSpin = (this.haloSpin + dt * HALO_SPIN) % (Math.PI * 2);
    mesh.lookAt(eye);
    mesh.rotateX(HALO_LEAN);
    mesh.rotateZ(this.haloSpin);
    this.haloTick -= dt;
    if (this.haloTick <= 0) {
      this.haloTick = cfg.haloTick;
      const kills = this.hosts.hitArea(mesh.position.x, mesh.position.z, cfg.haloRadius, cfg.haloDamage);
      if (kills > 0) this.onKills?.(kills, 'severedHalo');
    }
  }

  private updateOphanim(dt: number, feet: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    const { cfg, wheels, owner } = this;
    const spinning = wheels.orbitCount(owner);
    const picked = wheels.claimRings(owner, feet.x, feet.z, cfg.ophanimPickup, cfg.ophanimMaxRings - spinning);
    if (picked > 0) {
      this.ophanimLeft = Math.min(cfg.ophanimMaxTime, this.ophanimLeft + (picked / RINGS_PER_WHEEL) * cfg.ophanimTime);
      audioBus.emit('power:refill', {});
    }
    if (this.ophanimLeft <= 0) return;

    this.angle = (this.angle + cfg.ophanimSpin * dt) % (Math.PI * 2);
    wheels.setOrbit(owner, feet.x, feet.y + cfg.ophanimHeight, feet.z, cfg.ophanimOrbit, this.angle, cfg.ophanimSize);
    this.tickWait -= dt;
    if (this.tickWait <= 0) {
      this.tickWait = cfg.ophanimTick;
      this.tickKills = 0;
      wheels.forEachOrbiting(owner, this.hitRing);
      if (this.tickKills > 0) this.onKills?.(this.tickKills, 'ophanim');
    }

    this.ophanimLeft -= dt;
    if (this.ophanimLeft <= 0) {
      this.ophanimLeft = 0;
      wheels.releaseRings(owner, sampler, params);
    }
  }
}
