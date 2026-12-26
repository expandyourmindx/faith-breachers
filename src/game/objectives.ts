import * as THREE from 'three';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { ExitBreach, findExitBreachSpot } from '../world/exitBreach';
import { BEAM_WAKE, createColumnMaterial } from '../world/objectiveShaders';
import { ObeliskAltar } from '../world/obeliskAltar';
import { SharedPropAssets } from '../world/props';
import { Souls } from '../world/souls';
import { WorldParams } from '../world/types';
import { GameplayConfig } from './gameConfig';
import { RunState } from './runState';

const RELIC_LIGHT = new THREE.Color('#ffb15c');
const FLASH_LIGHT = new THREE.Color('#dfeaff');
const BREACH_LIGHT = new THREE.Color('#57d6ff');
/** The light that wakes the Obelisk: where it hits above the ground (lower under a roof), its width, its fade (s). */
const RAY_TOP = 195;
const RAY_TOP_ROOFED = 60;
const RAY_RADIUS = 0.9;
const RAY_FADE = 2.5;
const RAY_OPACITY = 0.7;
/** The beam flares to this as it wakes, then settles at 1. */
const WAKE_FLARE = 1.8;
/** The burning doorway of the Obelisk that souls fly into: meters up, and out from its middle. They come in from this far in front. */
const DOOR_UP = 14.5;
const DOOR_OUT = 14.5;
const DOOR_AHEAD = 12;
/** What one soul adds to the glow of the doorway, and how fast that is gone again (per second). */
const SOUL_FLARE = 0.8;
const SOUL_FLARE_FADE = 5;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Objective loop: a captured POI wakes the Obelisk -> altar -> holdout -> lightning -> relic -> random exit breach, sealed at first -> extraction.
 * Owns capture/extract progress and drives RunState; visuals live in ObeliskAltar / ExitBreach.
 */
export class ObjectiveSystem {
  public readonly altar: ObeliskAltar;
  public readonly breach = new ExitBreach();
  /** Contextual [E] prompt for the HUD, or null. */
  public prompt: string | null = null;
  /** Meters to the current objective (0 when there is none). */
  public targetDistance = 0;
  /** True while the player stands in the zone that is charging. */
  public inZone = false;
  public onLightning?: () => void;
  /** The light from the captured POI has reached the Obelisk. */
  public onWake?: () => void;

  /** A soul leaves a body, and one goes into the Obelisk, which is this full, 0 to 1. */
  public onSoulRise?: (x: number, y: number, z: number) => void;
  public onSoulTaken?: (at: THREE.Vector3, fill: number) => void;

  private readonly souls: Souls;
  private soulsOut = 0;
  private readonly door = new THREE.Vector3();
  private readonly doorFrom = new THREE.Vector3();
  /** The doorway and the slit above it, and how they look with nothing in them. */
  private readonly core: THREE.MeshBasicMaterial;
  private readonly coreColor: THREE.Color;
  private flare = 0;

  private readonly run: RunState;
  private readonly cfg: GameplayConfig;
  /** One light for every objective effect. Idles at intensity 0 so the scene light count never changes. */
  private readonly light = new THREE.PointLight('#ffb15c', 0, 120, 1.3);
  private sampler!: WorldSampler;
  private params!: WorldParams;
  private collisions!: CollisionWorld;
  private relicTimer = 0;
  private exitOpen = false;
  /** Flies from the captured crate to the Obelisk. */
  private readonly ray = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0),
    createColumnMaterial('#ffd9a0', 0, { bottomFade: 0, topFade: 0, edgePow: 1.4 })
  );
  private rayLength = 0;
  /** Seconds since the light set out, or -1. */
  private rayAge = -1;
  private readonly rayDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, assets: SharedPropAssets, run: RunState, cfg: GameplayConfig) {
    this.run = run;
    this.cfg = cfg;
    this.altar = new ObeliskAltar(assets);
    this.core = assets.glowCoreMat;
    this.coreColor = this.core.color.clone();
    this.souls = new Souls(scene);
    this.souls.onArrive = () => {
      this.soulsOut--;
      this.flare = 1;
      this.onSoulTaken?.(this.door, run.captureProgress);
    };
    this.ray.frustumCulled = false;
    this.ray.renderOrder = 21;
    this.ray.visible = false;
    scene.add(this.altar.group, this.breach.group, this.light, this.ray);
    run.on('obelisk:wake', (from) => this.sendRay(from));
    run.on('phase:change', ({ to }) => {
      this.prompt = null;
      this.inZone = false;
      if (to === 'menu' || to === 'reliquary') {
        this.altar.clearEffects();
        this.breach.group.visible = false;
        this.rayAge = -1;
        this.ray.visible = false;
        this.souls.clear();
        this.soulsOut = 0;
        this.flare = 0;
      }
      if (to === 'reliquary') BEAM_WAKE.value = run.obeliskAwake(cfg) ? 1 : cfg.obeliskSleepGlow;
    });
  }

  private groundY = (x: number, z: number): number =>
    Math.max(this.sampler.groundHeight(x, z, this.params), this.params.waterLevel);

  /** Call after every terrain rebuild: rebuilding clears `collisions`, so the altar must re-register. */
  public rebuild(sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld): void {
    this.sampler = sampler;
    this.params = params;
    this.collisions = collisions;
    const layout = sampler.layout;
    if (!layout) return;
    // The bastion leaves its entrance side open, which faces back along the end of the path
    const end = layout.samplePathAt(1);
    this.altar.place(layout.obeliskPos.x, layout.obeliskPos.z, -end.dirX, -end.dirZ, this.cfg.captureRing, this.groundY);
    const ob = layout.obeliskPos;
    const out = this.altar.outward;
    // The Obelisk stands on the plain ground, water or not
    this.door.set(ob.x + out.x * DOOR_OUT, sampler.groundHeight(ob.x, ob.z, params) + DOOR_UP, ob.z + out.y * DOOR_OUT);
    this.doorFrom.set(out.x * DOOR_AHEAD, 0, out.y * DOOR_AHEAD);
    const p = this.altar.position;
    collisions.addCircle(p.x, p.z, ObeliskAltar.COLLIDER_RADIUS, p.y + ObeliskAltar.COLLIDER_HEIGHT);
    if (this.run.phase === 'extract') this.spawnBreach();
  }

  private sendRay(from: { x: number; y: number; z: number }): void {
    const ob = this.sampler.layout?.obeliskPos;
    if (!ob) return;
    const top = this.sampler.land?.roof ? RAY_TOP_ROOFED : RAY_TOP;
    this.ray.position.set(from.x, from.y + 1, from.z);
    this.rayDir.set(ob.x, this.groundY(ob.x, ob.z) + top, ob.z).sub(this.ray.position);
    this.rayLength = this.rayDir.length();
    this.ray.quaternion.setFromUnitVectors(UP, this.rayDir.normalize());
    this.rayAge = 0;
  }

  private updateWake(dt: number, elapsed: number): void {
    const { run, cfg, ray } = this;
    if (run.isLive) {
      const coming = this.rayAge >= 0 && this.rayAge < cfg.wakeRaySec;
      // The fuller, the brighter, until the relic is taken out
      const fill = run.phase === 'holdout' || run.phase === 'relic_dropped' ? run.captureProgress : 0;
      this.flare *= Math.exp(-SOUL_FLARE_FADE * dt);
      const heat = cfg.obeliskFillGlow * fill;
      this.core.color.copy(this.coreColor).multiplyScalar(1 + heat + this.flare * SOUL_FLARE * (0.3 + heat));
      const glow = run.obeliskAwake(cfg) && !coming ? 1 + heat * (0.5 + 0.3 * this.flare) : cfg.obeliskSleepGlow;
      BEAM_WAKE.value += (glow - BEAM_WAKE.value) * Math.min(1, dt * 1.5);
    }
    if (this.rayAge < 0) return;
    const before = this.rayAge;
    this.rayAge += dt;
    if (before < cfg.wakeRaySec && this.rayAge >= cfg.wakeRaySec) {
      BEAM_WAKE.value = WAKE_FLARE;
      this.onWake?.();
    }
    const fade = Math.max(0, this.rayAge - cfg.wakeRaySec) / RAY_FADE;
    ray.visible = fade < 1;
    if (!ray.visible) this.rayAge = -1;
    ray.scale.set(RAY_RADIUS, this.rayLength * Math.min(1, Math.max(0.01, this.rayAge / cfg.wakeRaySec)), RAY_RADIUS);
    const u = (ray.material as THREE.ShaderMaterial).uniforms;
    u.uTime.value = elapsed;
    u.uOpacity.value = RAY_OPACITY * Math.max(0, 1 - fade);
  }

  /** The Obelisk is awake, and the light that woke it has arrived. */
  public get awake(): boolean {
    return this.run.obeliskAwake(this.cfg) && !(this.rayAge >= 0 && this.rayAge < this.cfg.wakeRaySec);
  }

  /** A kill while standing in the ring charges the capture. The soul flies in, and the last one brings the relic. */
  public addKill(x: number, y: number, z: number): void {
    const { run, cfg } = this;
    if (run.phase !== 'holdout' || !this.inZone || run.captureProgress >= 1) return;
    run.captureProgress = Math.min(1, run.captureProgress + 1 / cfg.captureKills);
    this.altar.flashRing();
    if (!this.souls.send(x, y, z, this.door, 0, this.doorFrom)) return;
    this.soulsOut++;
    this.onSoulRise?.(x, y, z);
  }

  /** Handles the interact key. Returns true if it was used here. */
  public interact(playerPos: THREE.Vector3): boolean {
    const d = this.distTo(this.altar.position, playerPos);
    if (this.run.phase === 'explore' && d <= this.cfg.altarInteractRadius) {
      return this.run.lightAltar(this.cfg);
    }
    if (this.run.phase === 'relic_dropped' && this.relicTimer <= 0 && d <= this.cfg.relicInteractRadius) {
      this.pickUpRelic();
      return true;
    }
    return false;
  }

  public pickUpRelic(): void {
    this.exitOpen = false;
    if (!this.run.takeRelic(this.cfg)) return;
    this.altar.setRelicVisible(false);
    this.spawnBreach();
  }

  /** Places (or re-rolls) the exit breach and resets the extraction channel. */
  public spawnBreach(): void {
    const spot = findExitBreachSpot(this.sampler, this.params, this.collisions, this.cfg);
    const a = this.altar.position;
    this.breach.spawn(spot.x, spot.z, a.x, a.z, this.groundY);
    this.run.extractProgress = 0;
    const p = this.breach.position;
    this.run.emit('breach:spawn', { x: p.x, y: p.y, z: p.z });
  }

  private distTo(target: THREE.Vector3, p: THREE.Vector3): number {
    return Math.hypot(p.x - target.x, p.z - target.z);
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    const { run, cfg, altar } = this;
    this.prompt = null;
    this.inZone = false;
    this.targetDistance = 0;
    const altarDist = this.distTo(altar.position, playerPos);
    this.souls.update(dt, cfg.soulRiseSec, cfg.soulFlySec);

    switch (run.phase) {
      case 'explore':
        this.targetDistance = altarDist;
        if (altarDist <= cfg.altarInteractRadius && run.obeliskAwake(cfg)) this.prompt = 'Charge the Relic';
        break;
      case 'holdout': {
        this.targetDistance = altarDist;
        this.inZone = altarDist <= cfg.captureRing;
        if (this.inZone) run.captureProgress = Math.min(1, run.captureProgress + dt / cfg.captureIdleSec);
        if (run.captureProgress >= 1 && this.soulsOut <= 0 && run.transition('relic_dropped')) {
          this.relicTimer = cfg.relicPickupDelay;
          altar.strikeLightning();
          altar.setRelicVisible(true);
          this.onLightning?.();
        }
        break;
      }
      case 'relic_dropped':
        this.targetDistance = altarDist;
        this.relicTimer = Math.max(0, this.relicTimer - dt);
        if (this.relicTimer <= 0) {
          if (altarDist <= cfg.relicPickupRadius) this.pickUpRelic();
          else if (altarDist <= cfg.relicInteractRadius) this.prompt = 'Take the Relic';
        }
        break;
      case 'extract': {
        const d = this.distTo(this.breach.position, playerPos);
        this.targetDistance = d;
        if (!this.exitOpen && run.exitOpensIn <= 0) {
          this.exitOpen = true;
          const { x, y, z } = this.breach.position;
          run.emit('breach:open', { x, y, z });
        }
        this.inZone = this.exitOpen && d <= cfg.exitBreachRadius;
        const rate = this.inZone ? 1 : -cfg.extractionDecayMultiplier;
        run.extractProgress = Math.max(
          0,
          Math.min(1, run.extractProgress + (dt * rate) / cfg.extractionChannelDuration)
        );
        if (run.extractProgress >= 1) run.transition('victory');
        break;
      }
    }

    const holdout = run.phase === 'holdout';
    const spent = run.phase === 'extract' || run.phase === 'victory';
    const asleep = run.phase === 'explore' && !run.obeliskAwake(cfg);
    altar.update(dt, elapsed, cfg.captureRing, run.captureProgress, spent || asleep ? 0.15 : holdout ? 1.25 : 0.8, holdout);
    this.updateWake(dt, elapsed);
    this.breach.update(elapsed, cfg.exitBreachRadius, run.extractProgress, this.exitOpen);
    this.updateLight(elapsed);
  }

  private updateLight(elapsed: number): void {
    const flash = this.altar.flash;
    const a = this.altar.position;
    if (flash > 0.02) {
      this.light.color.copy(FLASH_LIGHT);
      this.light.position.set(a.x, a.y + 22, a.z);
      this.light.intensity = flash * 900;
    } else if (this.run.phase === 'relic_dropped') {
      this.light.color.copy(RELIC_LIGHT);
      this.light.position.set(a.x, a.y + 5, a.z);
      this.light.intensity = 26 + Math.sin(elapsed * 3) * 4;
    } else if (this.run.phase === 'extract') {
      const b = this.breach.position;
      this.light.color.copy(BREACH_LIGHT);
      this.light.position.set(b.x, b.y + 5, b.z);
      this.light.intensity = this.exitOpen ? 34 : 8;
    } else {
      this.light.intensity = 0;
    }
  }
}
