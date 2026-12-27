import * as THREE from 'three';
import { audioBus, SurfaceType } from '../audio/events';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { PLAYABLE_RADIUS, TerrainSample, WorldParams } from '../world/types';

/**
 * Tunable movement parameters designed to be scaled by roguelike run upgrades.
 * Baseline values aim for a powerful, weighty, punchy feel (Doom Eternal-inspired)
 * with plenty of headroom for speed, dash, jump, and slam power scaling.
 */
export interface PlayerMovementStats {
  baseSpeed: number;
  groundAccel: number;
  groundFriction: number;
  airAccel: number;
  airDrag: number;
  gravity: number;
  jumpVelocity: number;
  maxAirJumps: number;
  coyoteTime: number;
  jumpBufferTime: number;
  eyeHeight: number;
  crouchHeight: number;
  crouchSpeedMultiplier: number;
  slideBoost: number;
  slideDuration: number;
  slideCooldown: number;
  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  maxDashCharges: number;
  slamSpeed: number;
  maxSlopeAngleDeg: number;
  slopeSlideSpeed: number;
  stepIntervalBase: number;
  fovBase: number;
  fovSpeedBoost: number;
  fovDashBoost: number;
  // Sprint & Stamina
  sprintSpeedMult: number;
  staminaCapacity: number;
  staminaDrainRate: number;
  staminaRefillRate: number;
  staminaRefillDelay: number;
  staminaExhaustedThreshold: number;
  gunRaiseTime: number;
  fovSprintBoost: number;
  sprintBobAmp: number;
}

export const DEFAULT_PLAYER_STATS: PlayerMovementStats = {
  baseSpeed: 13.5,
  groundAccel: 115,
  groundFriction: 11.5,
  airAccel: 18,
  airDrag: 2.4,
  gravity: 38,
  jumpVelocity: 12.2,
  maxAirJumps: 1,
  coyoteTime: 0.14,
  jumpBufferTime: 0.14,
  eyeHeight: 2.15,
  crouchHeight: 1.25,
  crouchSpeedMultiplier: 0.62,
  slideBoost: 24,
  slideDuration: 0.62,
  slideCooldown: 0.5,
  dashSpeed: 40,
  dashDuration: 0.17,
  dashCooldown: 1.35,
  maxDashCharges: 2,
  slamSpeed: 44,
  maxSlopeAngleDeg: 52,
  slopeSlideSpeed: 13,
  stepIntervalBase: 0.36,
  fovBase: 72,
  fovSpeedBoost: 7,
  fovDashBoost: 14,
  sprintSpeedMult: 1.4,
  staminaCapacity: 100,
  staminaDrainRate: 28,
  staminaRefillRate: 22,
  staminaRefillDelay: 0.65,
  staminaExhaustedThreshold: 0.3,
  gunRaiseTime: 0.15,
  fovSprintBoost: 6,
  sprintBobAmp: 0.024,
};

export interface PlayerMovementState {
  grounded: boolean;
  speed: number;
  verticalSpeed: number;
  dashCharges: number;
  maxDashCharges: number;
  dashRechargeProgress: number;
  airJumpsLeft: number;
  isDashing: boolean;
  isSliding: boolean;
  /** Counts up with every slide, so slides chained without a pause can be told apart. */
  slides: number;
  /** Ground under the feet, bridges included. */
  groundY: number;
  isCrouching: boolean;
  isSlamming: boolean;
  isSprinting: boolean;
  stamina: number;
  maxStamina: number;
  staminaExhausted: boolean;
  gunRaiseTime: number;
}

const SLIDE_MIN_SPEED = 8.0;
const PLAYER_RADIUS = 0.7;
/** How far ahead to look for ground too steep to climb. Longer than a trench lip, shorter than a lane. */
const WALL_PROBE = 1.1;
/** Meters the eye stays below the roof of a cave. */
const HEAD_ROOM = 0.5;
/** Downhill ground up to this steep never throws the player into the air. */
const STICK_SLOPE = 1.6;

export class ExplorerControls {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  /** Keys that act on the player. Empty while disabled. */
  private keys = new Set<string>();
  /** Keys physically held, also while disabled, so a card screen does not make the player let go of W. */
  private readonly held = new Set<string>();
  private yaw = 0;
  private pitch = -0.08;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Scalable movement stats (mutate or replace during roguelike runs)
  public stats: PlayerMovementStats = { ...DEFAULT_PLAYER_STATS };
  /** Upgrade bonuses for the current run. Kept apart from `stats`, which the F1 panel saves to disk. */
  public speedMult = 1;
  public bonusDashes = 0;
  /** Seraph's Feather: extra jumps in the air, and the fastest fall while holding Space (0 for no glide). */
  public bonusAirJumps = 0;
  public glideFall = 0;
  public recoilStrength = 1.0;
  public recoilRecovery = 16.0;
  private recoilPitch = 0;
  private recoilYaw = 0;

  // Dynamic physics state
  private velocity = new THREE.Vector3();
  private grounded = false;
  /** Ground height under the feet last step, before the camera's smoothing. */
  private lastGround = 0;
  /** Standing on rock too steep to hold: sliding down, no jumping back up. */
  private onSteep = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private airJumpsLeft = DEFAULT_PLAYER_STATS.maxAirJumps;

  // Dash state
  private dashCharges = DEFAULT_PLAYER_STATS.maxDashCharges;
  private dashRechargeTimer = 0;
  private dashTimer = 0;
  private dashDir = new THREE.Vector3();

  // Sprint & Stamina state (separate from dash charges)
  private sprintArmed = false;
  private isSprinting = false;
  private stamina = DEFAULT_PLAYER_STATS.staminaCapacity;
  private staminaRefillDelayTimer = 0;
  private staminaExhausted = false;
  private staminaLowEmitted = false;

  // Crouch / slide / slam state
  private currentEyeHeight = DEFAULT_PLAYER_STATS.eyeHeight;
  private isSliding = false;
  private slides = 0;
  private isCrouching = false;
  private slideTimer = 0;
  private slideCooldownTimer = 0;
  private slideDir = new THREE.Vector3();
  private slideStartPending = false;
  private isSlamming = false;
  /** Highest point since leaving the ground. */
  private peakY = 0;
  private launchSpeed = 0;
  /** Hit the ground in a slam, `drop` meters below the top of the fall. */
  public onSlam?: (drop: number) => void;

  // Camera juice (head-bob, strafe roll, landing punch, micro-shake, FOV)
  private bobPhase = 0;
  private bobWeight = 0;
  private stepTimer = 0;
  private currentRoll = 0;
  private landOffset = 0;
  private landVel = 0;
  private shakeIntensity = 0;
  private currentFov = DEFAULT_PLAYER_STATS.fovBase;
  private portalFovKick = 0;
  private lastCamOffsetY = 0;
  private lastFlyMode = false;
  public floorOverride: ((x: number, z: number) => number | null) | null = null;

  // Reusable scratch vectors to avoid per-frame allocations
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();
  private readonly flyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly moveVec = new THREE.Vector2();
  private readonly yawEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  public isPointerLocked = false;
  /** When false (menus, end screen) all keyboard and mouse look input is ignored. */
  public enabled = false;
  /** Player look-speed multiplier from Settings. */
  public sensitivity = 1;
  /** Player FOV from Settings; replaces `stats.fovBase` as the resting FOV when set. */
  private userFov: number | null = null;
  public onLockChange?: (locked: boolean) => void;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.camera.rotation.order = 'YXZ';
    this.currentFov = this.stats.fovBase;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  /** Resolves to false if the browser refused (e.g. Chrome's cooldown right after ESC). */
  public async requestPointerLock(): Promise<boolean> {
    try {
      await this.domElement.requestPointerLock();
      return true;
    } catch {
      return false;
    }
  }

  private get maxDashes(): number {
    return this.stats.maxDashCharges + this.bonusDashes;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    this.keys.clear();
    // Whatever is still held goes on, but not as a new press: no dash, jump or slide of its own
    if (on) for (const code of this.held) this.keys.add(code);
    this.isDragging = false;
  }

  /** Applies immediately, so the Settings slider previews even while the game is paused. */
  public setBaseFov(fov: number): void {
    this.userFov = fov;
    this.currentFov = fov;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Clears momentum, camera juice, and meters. Call before teleporting or starting a run. */
  public resetMotion(): void {
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.onSteep = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.airJumpsLeft = this.stats.maxAirJumps + this.bonusAirJumps;
    this.dashCharges = this.maxDashes;
    this.dashRechargeTimer = 0;
    this.dashTimer = 0;
    this.isSprinting = false;
    this.stamina = this.stats.staminaCapacity;
    this.staminaExhausted = false;
    this.staminaRefillDelayTimer = 0;
    this.isSliding = false;
    this.isCrouching = false;
    this.isSlamming = false;
    this.slideStartPending = false;
    this.currentEyeHeight = this.stats.eyeHeight;
    this.bobWeight = 0;
    this.currentRoll = 0;
    this.camera.rotation.z = 0;
    this.landOffset = 0;
    this.landVel = 0;
    this.shakeIntensity = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.lastCamOffsetY = 0;
  }

  public resetStats(): void {
    this.stats = { ...DEFAULT_PLAYER_STATS };
    this.dashCharges = this.maxDashes;
    this.airJumpsLeft = this.stats.maxAirJumps;
    this.dashRechargeTimer = 0;
    this.stamina = this.stats.staminaCapacity;
    this.staminaExhausted = false;
    this.staminaRefillDelayTimer = 0;
    this.sprintArmed = false;
    this.isSprinting = false;
  }

  /** Cancels active sprint (e.g. when firing or aiming). */
  public cancelSprint(): void {
    this.sprintArmed = false;
    if (this.isSprinting) {
      this.isSprinting = false;
      this.staminaRefillDelayTimer = this.stats.staminaRefillDelay;
      audioBus.emit('player:sprint_stop', {
        position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
        stamina: this.stamina,
        reason: 'action',
      });
    }
  }

  public getState(): PlayerMovementState {
    return {
      grounded: this.grounded,
      speed: Math.hypot(this.velocity.x, this.velocity.z),
      verticalSpeed: this.velocity.y,
      dashCharges: this.dashCharges,
      maxDashCharges: this.maxDashes,
      dashRechargeProgress:
        this.dashCharges < this.maxDashes
          ? 1 - Math.max(0, this.dashRechargeTimer) / this.stats.dashCooldown
          : 1,
      airJumpsLeft: this.airJumpsLeft,
      isDashing: this.dashTimer > 0,
      isSliding: this.isSliding,
      slides: this.slides,
      groundY: this.lastGround,
      isCrouching: this.isCrouching,
      isSlamming: this.isSlamming,
      isSprinting: this.isSprinting,
      stamina: this.stamina,
      maxStamina: this.stats.staminaCapacity,
      staminaExhausted: this.staminaExhausted,
      gunRaiseTime: this.stats.gunRaiseTime,
    };
  }

  public lookAt(tx: number, ty: number, tz: number): void {
    const dx = tx - this.camera.position.x;
    const dy = ty - this.camera.position.y;
    const dz = tz - this.camera.position.z;
    const horiz = Math.hypot(dx, dz) || 1;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, Math.atan2(dy, horiz)));
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  private onPointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    this.onLockChange?.(this.isPointerLocked);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.held.clear();
    this.sprintArmed = false;
    this.isDragging = false;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    this.held.add(e.code);
    if (!this.enabled) {
      if (!e.repeat && (e.code === 'ShiftLeft' || e.code === 'ShiftRight')) this.sprintArmed = true;
      return;
    }
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
    }
    const isFresh = !this.keys.has(e.code);
    this.keys.add(e.code);

    if (!isFresh || this.lastFlyMode) return;

    if (e.code === 'Space') {
      this.jumpBufferTimer = this.stats.jumpBufferTime;
    }

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.sprintArmed = true;
      this.tryDash();
    }

    if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyC') {
      this.trySlideOrSlam();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.held.delete(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.sprintArmed = false;
      if (this.isSprinting) {
        this.isSprinting = false;
        this.staminaRefillDelayTimer = this.stats.staminaRefillDelay;
        audioBus.emit('player:sprint_stop', {
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
          stamina: this.stamina,
          reason: 'release',
        });
      }
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || !this.enabled) return;
    this.isDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseUp = (): void => {
    this.isDragging = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    let dx = 0;
    let dy = 0;
    if (this.isPointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.isDragging) {
      dx = e.clientX - this.lastMouseX;
      dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else {
      return;
    }

    const sensitivity = 0.0022 * this.sensitivity;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, this.pitch - dy * sensitivity));
  };

  private computeWishDirection(includePitch: boolean): THREE.Vector3 {
    const euler = includePitch ? this.flyEuler.set(this.pitch, this.yaw, 0, 'YXZ') : this.yawEuler.set(0, this.yaw, 0, 'YXZ');
    this.forwardVec.set(0, 0, -1).applyEuler(euler);
    this.rightVec.set(1, 0, 0).applyEuler(this.yawEuler.set(0, this.yaw, 0, 'YXZ'));

    this.wishDir.set(0, 0, 0);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.wishDir.add(this.forwardVec);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.wishDir.sub(this.forwardVec);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.wishDir.add(this.rightVec);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.wishDir.sub(this.rightVec);

    if (this.wishDir.lengthSq() > 0) this.wishDir.normalize();
    return this.wishDir;
  }

  /** Gives one dash back. False if none was missing. */
  public refundDash(): boolean {
    const missing = this.dashCharges < this.maxDashes;
    this.dashCharges = Math.min(this.maxDashes, this.dashCharges + 1);
    if (this.dashCharges === this.maxDashes) this.dashRechargeTimer = 0;
    return missing;
  }

  /** Dashes at once, for free. */
  public freeDash(): void {
    this.dashTimer = 0;
    this.dashCharges++;
    this.tryDash();
  }

  /** From `onSlam`: straight back up, `height` meters. */
  public launch(height: number): void {
    this.launchSpeed = Math.sqrt(2 * this.stats.gravity * Math.max(0, height));
  }

  private tryDash(): void {
    if (this.dashCharges <= 0 || this.dashTimer > 0) return;

    const dir = this.computeWishDirection(false);
    if (dir.lengthSq() < 0.01) {
      this.dashDir.set(0, 0, -1).applyEuler(this.yawEuler.set(0, this.yaw, 0, 'YXZ'));
    } else {
      this.dashDir.copy(dir);
    }

    this.dashCharges--;
    this.dashTimer = this.stats.dashDuration;
    this.isSliding = false;
    this.isSlamming = false;
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);

    // Cancel downward fall slightly so dashes feel crisp & aerial
    if (this.velocity.y < 0) this.velocity.y = 0;

    if (this.dashRechargeTimer <= 0) {
      this.dashRechargeTimer = this.stats.dashCooldown;
    }

    audioBus.emit('player:dash', {
      chargesLeft: this.dashCharges,
      direction: { x: this.dashDir.x, y: 0, z: this.dashDir.z },
      position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
    });
  }

  private trySlideOrSlam(): void {
    if (!this.grounded) {
      if (!this.isSlamming) {
        this.isSlamming = true;
        this.dashTimer = 0;
        this.velocity.y = -this.stats.slamSpeed;
      }
      return;
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed >= SLIDE_MIN_SPEED && this.slideCooldownTimer <= 0 && !this.isSliding) {
      this.isSliding = true;
      this.slides++;
      this.slideTimer = this.stats.slideDuration;
      this.slideCooldownTimer = this.stats.slideCooldown;
      const dir = this.computeWishDirection(false);
      if (dir.lengthSq() > 0.01) {
        this.slideDir.copy(dir);
      } else {
        this.slideDir.set(this.velocity.x, 0, this.velocity.z).normalize();
      }
      const boost = Math.max(horizSpeed, this.stats.slideBoost);
      this.velocity.x = this.slideDir.x * boost;
      this.velocity.z = this.slideDir.z * boost;
      this.slideStartPending = true;
    }
  }

  private detectSurface(bridgeY: number | null, terrainY: number, sample: TerrainSample, waterLevel: number): SurfaceType {
    if (bridgeY !== null && bridgeY >= terrainY - 0.15) return 'bridge';
    if (terrainY < waterLevel - 0.05) return 'water';
    if (sample.pathFactor > 0.45) return 'path';
    if (sample.trenchFactor > 0.4) return 'trenches';
    return sample.biomes.dominant;
  }

  /** Ground the feet rest on. */
  private groundAt(x: number, z: number, sampler: WorldSampler, params: WorldParams): number {
    const overrideY = this.floorOverride ? this.floorOverride(x, z) : null;
    if (overrideY !== null) return overrideY;
    const bridgeY = sampler.layout?.getBridgeDeckHeight(x, z) ?? null;
    const terrainY = sampler.groundHeight(x, z, params);
    return Math.max(params.waterLevel - 0.5, bridgeY !== null ? Math.max(terrainY, bridgeY) : terrainY);
  }

  private surfaceAt(x: number, z: number, sampler: WorldSampler, params: WorldParams): SurfaceType {
    const bridgeY = sampler.layout?.getBridgeDeckHeight(x, z) ?? null;
    const sample = sampler.sample(x, z, params);
    return this.detectSurface(bridgeY, sampler.groundHeight(x, z, params), sample, params.waterLevel);
  }

  /**
   * Trims a horizontal step that runs into ground too steep to climb, so the player glides along rock
   * faces instead of sticking to them. `feetY` is where the feet are, which matters in the air.
   */
  private slideAlongWalls(
    step: THREE.Vector2, x: number, z: number, feetY: number, sampler: WorldSampler, params: WorldParams
  ): void {
    const maxRise = Math.tan((this.stats.maxSlopeAngleDeg * Math.PI) / 180) * WALL_PROBE;
    for (let pass = 0; pass < 2; pass++) {
      const len = step.length();
      if (len < 1e-5) return;
      const reach = Math.max(WALL_PROBE, len);
      const px = x + (step.x / len) * reach;
      const pz = z + (step.y / len) * reach;
      if (this.groundAt(px, pz, sampler, params) - feetY <= maxRise * (reach / WALL_PROBE)) return;
      if (pass === 1) break;
      const e = WALL_PROBE;
      let nx = this.groundAt(px + e, pz, sampler, params) - this.groundAt(px - e, pz, sampler, params);
      let nz = this.groundAt(px, pz + e, sampler, params) - this.groundAt(px, pz - e, sampler, params);
      const nLen = Math.hypot(nx, nz);
      if (nLen < 1e-4) break;
      nx /= nLen;
      nz /= nLen;
      const into = step.x * nx + step.y * nz;
      if (into <= 0) return;
      // A nudge away from the face keeps the next step clear of it
      step.x -= nx * into * 1.08;
      step.y -= nz * into * 1.08;
      const vInto = this.velocity.x * nx + this.velocity.z * nz;
      if (vInto > 0) {
        this.velocity.x -= nx * vInto;
        this.velocity.z -= nz * vInto;
      }
    }
    step.set(0, 0);
  }

  public update(
    dt: number,
    sampler: WorldSampler,
    params: WorldParams,
    collisions?: CollisionWorld,
    extraCollisions?: CollisionWorld | null
  ): void {
    this.lastFlyMode = params.flyMode;

    // Remove previous frame's visual camera offset so physics height never drifts
    if (this.lastCamOffsetY !== 0) {
      this.camera.position.y -= this.lastCamOffsetY;
      this.lastCamOffsetY = 0;
    }

    // --- FLY MODE (debug / world inspection) ---
    if (params.flyMode) {
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;
      this.camera.rotation.z = 0;

      const flySpeed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 48 : 16) * dt;
      const dir = this.computeWishDirection(true);
      this.camera.position.addScaledVector(dir, flySpeed);

      if (this.keys.has('Space') || this.keys.has('KeyE')) this.camera.position.y += flySpeed * 0.85;
      if (this.keys.has('KeyC') || this.keys.has('KeyQ')) this.camera.position.y -= flySpeed * 0.85;

      const floorY = this.groundAt(this.camera.position.x, this.camera.position.z, sampler, params);
      if (this.camera.position.y < floorY + 1.5) {
        this.camera.position.y = floorY + 1.5;
      }

      collisions?.resolve(this.camera.position, PLAYER_RADIUS);
      this.clampToWorldBoundary();
      this.velocity.set(0, 0, 0);
      this.isSliding = false;
      this.isSlamming = false;
      this.dashTimer = 0;
      return;
    }

    // --- GROUNDED COMBAT CONTROLLER (Doom Eternal-inspired) ---
    const s = this.stats;

    // Timers
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= dt;
    if (this.coyoteTimer > 0) this.coyoteTimer -= dt;
    if (this.slideCooldownTimer > 0) this.slideCooldownTimer -= dt;

    if (this.dashCharges < this.maxDashes) {
      this.dashRechargeTimer -= dt;
      if (this.dashRechargeTimer <= 0) {
        this.dashCharges++;
        this.dashRechargeTimer = this.dashCharges < this.maxDashes ? s.dashCooldown : 0;
      }
    }

    const crouchHeld = this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyC');
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const wish = this.computeWishDirection(false);

    if (this.stamina > s.staminaCapacity) this.stamina = s.staminaCapacity;

    const wantsSprint = this.sprintArmed && shiftHeld && !crouchHeld && !this.isSliding && this.dashTimer <= 0 && wish.lengthSq() > 0.01;
    if (wantsSprint && !this.staminaExhausted && this.stamina > 0) {
      if (!this.isSprinting) {
        this.isSprinting = true;
        this.staminaLowEmitted = false;
        audioBus.emit('player:sprint_start', {
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
          stamina: this.stamina,
        });
      }
      this.stamina = Math.max(0, this.stamina - s.staminaDrainRate * dt);
      this.staminaRefillDelayTimer = s.staminaRefillDelay;

      if (!this.staminaLowEmitted && this.stamina <= s.staminaCapacity * 0.25 && this.stamina > 0) {
        this.staminaLowEmitted = true;
        audioBus.emit('player:stamina_low', { stamina: this.stamina, maxStamina: s.staminaCapacity });
      }
      if (this.stamina <= 0) {
        this.isSprinting = false;
        this.staminaExhausted = true;
        this.staminaRefillDelayTimer = s.staminaRefillDelay;
        audioBus.emit('player:sprint_stop', {
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
          stamina: 0,
          reason: 'exhausted',
        });
        audioBus.emit('player:stamina_exhausted', {
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
        });
      }
    } else {
      if (this.isSprinting) {
        this.isSprinting = false;
        this.staminaRefillDelayTimer = s.staminaRefillDelay;
        audioBus.emit('player:sprint_stop', {
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
          stamina: this.stamina,
          reason: 'release',
        });
      }
      if (this.stamina < s.staminaCapacity) {
        if (this.staminaRefillDelayTimer > 0) {
          this.staminaRefillDelayTimer -= dt;
        } else {
          this.stamina = Math.min(s.staminaCapacity, this.stamina + s.staminaRefillRate * dt);
          if (this.staminaExhausted && this.stamina >= s.staminaCapacity * s.staminaExhaustedThreshold) {
            this.staminaExhausted = false;
            this.staminaLowEmitted = false;
            audioBus.emit('player:stamina_recovered', { stamina: this.stamina, maxStamina: s.staminaCapacity });
          }
        }
      }
    }

    // Handle active dash vs normal movement
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.velocity.x = this.dashDir.x * s.dashSpeed;
      this.velocity.z = this.dashDir.z * s.dashSpeed;
      if (this.dashTimer <= 0) {
        // Carry brisk momentum out of the dash so chaining feels lethal
        const carry = s.baseSpeed * 1.35;
        this.velocity.x = this.dashDir.x * carry;
        this.velocity.z = this.dashDir.z * carry;
      }
    } else if (this.isSliding) {
      this.slideTimer -= dt;
      const slideDecel = 14;
      const curSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const nextSpeed = Math.max(s.baseSpeed * 0.7, curSpeed - slideDecel * dt);
      this.velocity.x = this.slideDir.x * nextSpeed;
      this.velocity.z = this.slideDir.z * nextSpeed;

      // Small lateral steering during slide
      const strafeSteer = wish.dot(this.rightVec);
      this.velocity.addScaledVector(this.rightVec, strafeSteer * 12 * dt);

      if (this.slideTimer <= 0 || !crouchHeld) {
        this.isSliding = false;
        audioBus.emit('player:slide', {
          active: false,
          surface: this.surfaceAt(this.camera.position.x, this.camera.position.z, sampler, params),
          position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
        });
      }
    } else {
      this.isCrouching = this.grounded && crouchHeld;
      const moveMult = this.isCrouching ? s.crouchSpeedMultiplier : this.isSprinting ? s.sprintSpeedMult : 1.0;
      const targetSpeed = s.baseSpeed * moveMult * this.speedMult;

      if (this.grounded) {
        // Crisp ground friction
        const curSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        if (curSpeed > 0.001) {
          const drop = curSpeed * s.groundFriction * dt;
          const scale = Math.max(0, curSpeed - drop) / curSpeed;
          this.velocity.x *= scale;
          this.velocity.z *= scale;
        }
        // Punchy acceleration toward wish direction (compensated for friction so player always reaches full targetSpeed!)
        if (wish.lengthSq() > 0) {
          const effAccel = Math.max(s.groundAccel, targetSpeed * s.groundFriction + 80);
          this.velocity.x += wish.x * effAccel * dt;
          this.velocity.z += wish.z * effAccel * dt;
          const newSpeed = Math.hypot(this.velocity.x, this.velocity.z);
          if (newSpeed > targetSpeed) {
            const overScale = Math.max(targetSpeed, newSpeed - s.groundFriction * 4.5 * dt) / newSpeed;
            this.velocity.x *= overScale;
            this.velocity.z *= overScale;
          }
        }
      } else {
        const curSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        const grip = (s.airAccel + s.airDrag * curSpeed) * dt;
        if (wish.lengthSq() > 0) {
          // Keep whatever speed the player left the ground with, up to a sprint, and steer it
          const top = s.baseSpeed * s.sprintSpeedMult * this.speedMult;
          const hold = Math.max(s.baseSpeed * 0.92 * this.speedMult, Math.min(curSpeed, top));
          const dvx = wish.x * hold - this.velocity.x;
          const dvz = wish.z * hold - this.velocity.z;
          const k = Math.min(1, grip / (Math.hypot(dvx, dvz) || 1));
          this.velocity.x += dvx * k;
          this.velocity.z += dvz * k;
        } else {
          const drag = Math.max(0, 1 - s.airDrag * dt);
          this.velocity.x *= drag;
          this.velocity.z *= drag;
        }
      }
    }

    // Jump / Double Jump with coyote time & jump buffering
    if (this.jumpBufferTimer > 0) {
      if ((this.grounded && !this.onSteep) || this.coyoteTimer > 0) {
        this.executeJump(false);
      } else if (this.airJumpsLeft > 0) {
        this.airJumpsLeft--;
        this.executeJump(true);
      }
    }

    // Gravity
    if (!this.grounded && this.dashTimer <= 0) {
      this.velocity.y -= s.gravity * dt;
      if (this.glideFall > 0 && !this.isSlamming && this.keys.has('Space') && this.velocity.y < -this.glideFall) this.velocity.y = -this.glideFall;
    }

    const prevX = this.camera.position.x;
    const prevZ = this.camera.position.z;
    const step = this.moveVec.set(this.velocity.x * dt, this.velocity.z * dt);
    const standing = this.grounded && this.velocity.y <= 0.1;
    this.slideAlongWalls(step, prevX, prevZ, standing ? this.lastGround : this.camera.position.y - this.currentEyeHeight, sampler, params);
    this.camera.position.x += step.x;
    this.camera.position.z += step.y;

    // Smooth horizontal collision resolution
    collisions?.resolve(this.camera.position, PLAYER_RADIUS);
    extraCollisions?.resolve(this.camera.position, PLAYER_RADIUS);
    this.clampToWorldBoundary();

    // Vertical ground check & landing impact
    const targetEye = this.isSliding || this.isCrouching ? s.crouchHeight : s.eyeHeight;
    this.currentEyeHeight += (targetEye - this.currentEyeHeight) * Math.min(1, dt * 16);

    let ground = this.groundAt(this.camera.position.x, this.camera.position.z, sampler, params);
    const feetY = this.camera.position.y - this.currentEyeHeight + this.velocity.y * dt;

    if (this.slideStartPending) {
      this.slideStartPending = false;
      audioBus.emit('player:slide', {
        active: true,
        surface: this.surfaceAt(this.camera.position.x, this.camera.position.z, sampler, params),
        position: { x: this.camera.position.x, y: ground, z: this.camera.position.z },
      });
    }

    // Judge the drop by the real ground, never by the smoothed camera, which lags behind on slopes
    const wasGrounded = this.grounded;
    this.peakY = wasGrounded ? this.camera.position.y : Math.max(this.peakY, this.camera.position.y);
    const moved = Math.hypot(this.camera.position.x - prevX, this.camera.position.z - prevZ);
    const sticks = wasGrounded && this.velocity.y <= 0 && this.lastGround - ground <= moved * STICK_SLOPE + 0.08;
    if (sticks || feetY <= ground + 0.05) {
      const impactSpeed = -this.velocity.y;
      const drop = this.peakY - (ground + this.currentEyeHeight);
      if (!wasGrounded && impactSpeed > 3.0) {
        const wasSlam = this.isSlamming;
        this.landVel -= Math.min(18, impactSpeed * (wasSlam ? 0.85 : 0.48));
        const landShake = wasSlam ? 0.65 : Math.min(0.32, Math.max(0.08, (impactSpeed - 4) * 0.022));
        this.shakeIntensity = Math.max(this.shakeIntensity, landShake);
        audioBus.emit('player:land', {
          impactSpeed,
          surface: this.surfaceAt(this.camera.position.x, this.camera.position.z, sampler, params),
          slam: wasSlam,
          position: { x: this.camera.position.x, y: ground, z: this.camera.position.z },
        });
        if (wasSlam) this.onSlam?.(drop);
      }
      this.grounded = true;
      this.isSlamming = false;
      ground = this.slideOffSteepRock(ground, dt, sampler, params);
      if (!this.onSteep) {
        this.coyoteTimer = s.coyoteTime;
        this.airJumpsLeft = s.maxAirJumps + this.bonusAirJumps;
      }
      this.velocity.y = 0;
      const targetCamY = ground + this.currentEyeHeight;
      if (wasGrounded) {
        // Smooth out micro-bumps/facets in procedural terrain while hugging slopes tightly
        this.camera.position.y += (targetCamY - this.camera.position.y) * Math.min(1, dt * 16);
      } else {
        this.camera.position.y = targetCamY;
      }
      if (this.launchSpeed > 0) {
        this.velocity.y = this.launchSpeed;
        this.launchSpeed = 0;
        this.grounded = false;
        this.peakY = this.camera.position.y;
      }
    } else {
      this.grounded = false;
      this.onSteep = false;
      this.camera.position.y = feetY + this.currentEyeHeight;
      const roof = sampler.roofHeight(this.camera.position.x, this.camera.position.z, params) - HEAD_ROOM;
      if (this.camera.position.y > roof) {
        this.camera.position.y = Math.max(roof, ground + this.currentEyeHeight);
        this.velocity.y = Math.min(0, this.velocity.y);
      }
    }
    this.lastGround = ground;

    // Footsteps audio events & smooth subtle head-bob
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isWalking = this.grounded && horizSpeed > 1.8 && !this.isSliding;
    const targetBobWeight = isWalking ? 1 : 0;
    this.bobWeight += (targetBobWeight - this.bobWeight) * Math.min(1, dt * 8);

    if (isWalking) {
      const speedRatio = Math.min(1.6, horizSpeed / s.baseSpeed);
      this.bobPhase += dt * (6.8 * speedRatio);
      this.stepTimer -= dt * speedRatio;
      if (this.stepTimer <= 0) {
        this.stepTimer = s.stepIntervalBase * (this.isCrouching ? 1.35 : 1.0);
        audioBus.emit('player:step', {
          surface: this.surfaceAt(this.camera.position.x, this.camera.position.z, sampler, params),
          position: { x: this.camera.position.x, y: ground, z: this.camera.position.z },
          speed: horizSpeed,
        });
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.08);
    }

    // Landing camera spring dip (weighty Doom thud)
    const springK = 190;
    const damping = 18;
    this.landVel += (-this.landOffset * springK - this.landVel * damping) * dt;
    this.landOffset += this.landVel * dt;

    // Micro screen shake decay
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.6);
    const shakeX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 0.34 : 0;
    const shakeY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity * 0.34 : 0;

    // Strafe & dash camera roll (subtle tactile bank)
    const strafeInput =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const targetRoll = -strafeInput * (this.dashTimer > 0 ? 0.055 : 0.028) - (this.isSliding ? 0.025 : 0);
    this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 12);

    // Smooth, subtle head-bob offset (blended via bobWeight so starts/stops never pop)
    const bobAmp = (this.isSprinting ? s.sprintBobAmp : Math.min(0.036, (horizSpeed / s.baseSpeed) * 0.028)) * this.bobWeight;
    const bobY = Math.sin(this.bobPhase) * bobAmp;

    // Fast-recovering weapon kick offset (never fights mouse look)
    const kickDecay = Math.exp(-dt * this.recoilRecovery);
    this.recoilPitch *= kickDecay;
    this.recoilYaw *= kickDecay;

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + shakeX * 0.055 + this.recoilYaw;
    this.camera.rotation.x = this.pitch + this.landOffset * 0.032 + shakeY * 0.055 + this.recoilPitch;
    this.camera.rotation.z = this.currentRoll;
    const camOffsetY = this.landOffset * 0.42 + bobY + shakeY * 0.22;
    this.camera.position.y += camOffsetY;
    this.lastCamOffsetY = camOffsetY;

    // Dynamic FOV kick for speed, sprint, slide, dash, and dimensional portal shift
    if (this.portalFovKick > 0.001) {
      this.portalFovKick = Math.max(0, this.portalFovKick - dt * (this.portalFovKick * 9.5 + 1.5));
    }
    const speedFactor = Math.max(0, Math.min(1, (horizSpeed - s.baseSpeed * 0.4) / (s.baseSpeed * 1.1)));
    const sprintFov = this.isSprinting ? s.fovSprintBoost : 0;
    const targetFov =
      (this.userFov ?? s.fovBase) +
      speedFactor * s.fovSpeedBoost +
      sprintFov +
      (this.dashTimer > 0 ? s.fovDashBoost : 0) +
      this.portalFovKick;
    if (Math.abs(targetFov - this.currentFov) > 0.02) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 11);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public triggerFovKick(degrees = 5.5): void {
    this.portalFovKick = Math.max(this.portalFovKick, degrees);
  }

  public addShake(intensity: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  public kickCamera(basePitch = 0.022, baseYawJitter = 0.008): void {
    this.recoilPitch += basePitch * this.recoilStrength;
    this.recoilYaw += (Math.random() - 0.5) * 2.0 * baseYawJitter * this.recoilStrength;
  }

  /** Landing on a rock face slides the player back down it. Returns the ground height after the slide. */
  private slideOffSteepRock(ground: number, dt: number, sampler: WorldSampler, params: WorldParams): number {
    const { x, z } = this.camera.position;
    const e = WALL_PROBE;
    const gx = (this.groundAt(x + e, z, sampler, params) - this.groundAt(x - e, z, sampler, params)) / (2 * e);
    const gz = (this.groundAt(x, z + e, sampler, params) - this.groundAt(x, z - e, sampler, params)) / (2 * e);
    const slope = Math.hypot(gx, gz);
    this.onSteep = slope > Math.tan((this.stats.maxSlopeAngleDeg * Math.PI) / 180) && this.floorOverride?.(x, z) == null;
    // A bridge deck beside a drop is steep only by the numbers
    if (!this.onSteep || sampler.layout?.getBridgeDeckHeight(x, z) != null) {
      this.onSteep = false;
      return ground;
    }
    const slide = this.stats.slopeSlideSpeed * dt;
    this.camera.position.x -= (gx / slope) * slide;
    this.camera.position.z -= (gz / slope) * slide;
    return this.groundAt(this.camera.position.x, this.camera.position.z, sampler, params);
  }

  private executeJump(isAirJump: boolean): void {
    this.jumpBufferTimer = 0;
    this.coyoteTimer = 0;
    this.grounded = false;
    this.isSliding = false;
    this.isSlamming = false;
    this.velocity.y = this.stats.jumpVelocity * (isAirJump ? 0.96 : 1.0);
    this.landVel += isAirJump ? 2.2 : 1.4;

    audioBus.emit('player:jump', {
      airJump: isAirJump,
      position: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
    });
  }

  private clampToWorldBoundary(): void {
    const distSq = this.camera.position.x * this.camera.position.x + this.camera.position.z * this.camera.position.z;
    if (distSq > PLAYABLE_RADIUS * PLAYABLE_RADIUS) {
      const dist = Math.sqrt(distSq);
      const scale = PLAYABLE_RADIUS / dist;
      this.camera.position.x *= scale;
      this.camera.position.z *= scale;
    }
  }
}
