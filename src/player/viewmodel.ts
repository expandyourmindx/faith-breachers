import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AtmospherePresetId } from '../world/types';
import { PlayerMovementState } from '../ui/controls';

export interface ViewmodelConfig {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  fov: number;
  visible: boolean;
}

export const DEFAULT_VIEWMODEL_CONFIG: ViewmodelConfig = {
  offsetX: 0.0,
  offsetY: -0.26,
  offsetZ: -0.14,
  rotX: 0.05,
  rotY: Math.PI,
  rotZ: 0.0,
  scale: 0.01,
  fov: 62,
  visible: true,
};

type ActionType = 'none' | 'fire' | 'reload' | 'melee';

const ATMOSPHERE_LIGHTING: Record<
  AtmospherePresetId,
  { keyColor: number; keyIntensity: number; fillColor: number; fillIntensity: number; rimColor: number; rimIntensity: number }
> = {
  overcast: { keyColor: 0xdbe2ea, keyIntensity: 2.1, fillColor: 0x6f7a85, fillIntensity: 1.0, rimColor: 0x9aa8b8, rimIntensity: 0.9 },
  crimson: { keyColor: 0xf0d2c2, keyIntensity: 2.2, fillColor: 0x6d3b38, fillIntensity: 1.05, rimColor: 0xe0523c, rimIntensity: 1.35 },
  beacon: { keyColor: 0xf2dfc8, keyIntensity: 2.25, fillColor: 0x4c5870, fillIntensity: 0.95, rimColor: 0xc97b53, rimIntensity: 1.15 },
};

/**
 * Dedicated first-person arms viewmodel rendered in its own depth-cleared pass
 * so arms and attached weapons never clip through terrain or world geometry.
 *
 * Loads `/models/fp_arms.glb` (49-bone Sketchfab rig) and drives procedural
 * breathing, figure-8 walk bob, look sway, dash/slide banking, landing thud,
 * and triggerable fire / reload / melee-bash animations.
 */
export class ViewmodelSystem {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly root = new THREE.Group();
  public readonly config: ViewmodelConfig = { ...DEFAULT_VIEWMODEL_CONFIG };

  /** Weapon attachment sockets (populated once fp_arms.glb finishes loading). */
  public rightHandSocket: THREE.Object3D | null = null;
  public leftHandSocket: THREE.Object3D | null = null;
  public loaded = false;

  private readonly modelAnchor = new THREE.Group();
  private readonly animPivot = new THREE.Group();
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly restQuats = new Map<string, THREE.Quaternion>();

  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  // Animation state
  private elapsed = 0;
  private walkPhase = 0;
  private walkWeight = 0;
  private swayX = 0;
  private swayY = 0;
  private rollCurrent = 0;
  private crouchBlend = 0;
  private landDip = 0;
  private landVel = 0;
  private wasGrounded = true;
  private prevVertSpeed = 0;
  private prevYaw = 0;
  private prevPitch = 0;
  private hasPrevLook = false;

  // Action animation state
  private action: ActionType = 'none';
  private actionTimer = 0;
  private actionDuration = 0;

  // Reusable scratch math objects
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(aspect: number, atmosphere: AtmospherePresetId = 'crimson') {
    this.camera = new THREE.PerspectiveCamera(this.config.fov, aspect, 0.02, 6.0);

    // 3-point lighting rig synced to the world atmosphere
    this.hemiLight = new THREE.HemisphereLight(0xc8b8b0, 0x2b2426, 1.0);
    this.keyLight = new THREE.DirectionalLight(0xf0d2c2, 2.2);
    this.keyLight.position.set(1.4, 2.4, 1.6);
    this.rimLight = new THREE.DirectionalLight(0xe0523c, 1.35);
    this.rimLight.position.set(-1.6, 0.8, -1.8);

    this.scene.add(this.hemiLight, this.keyLight, this.rimLight);
    this.applyAtmosphere(atmosphere);

    this.root.add(this.animPivot);
    this.animPivot.add(this.modelAnchor);
    this.scene.add(this.root);

    this.applyConfig();
    this.loadArms();
  }

  private loadArms(): void {
    const loader = new GLTFLoader();
    loader.load(
      '/models/fp_arms.glb',
      (gltf) => {
        const model = gltf.scene;
        model.traverse((obj) => {
          // Disable frustum culling so skinned arms never pop out at close range
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.frustumCulled = false;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && mat.isMeshStandardMaterial) {
              mat.roughness = Math.min(0.85, mat.roughness ?? 0.65);
              mat.metalness = mat.metalness ?? 0.15;
              mat.needsUpdate = true;
            }
          }
          if (obj.name) {
            this.bones.set(obj.name, obj);
            this.restQuats.set(obj.name, obj.quaternion.clone());
          }
        });

        this.modelAnchor.add(model);

        // Expose clean weapon mount sockets on both palms
        const rPalm = this.bones.get('R_palm_039') ?? this.bones.get('R_wrist_026');
        const lPalm = this.bones.get('L_palm_015') ?? this.bones.get('L_wrist_03');
        if (rPalm) {
          this.rightHandSocket = new THREE.Object3D();
          this.rightHandSocket.name = 'weapon_socket_right';
          rPalm.add(this.rightHandSocket);
        }
        if (lPalm) {
          this.leftHandSocket = new THREE.Object3D();
          this.leftHandSocket.name = 'weapon_socket_left';
          lPalm.add(this.leftHandSocket);
        }

        this.loaded = true;
        this.applyCombatRestPose();
      },
      undefined,
      (err) => {
        console.error('[ViewmodelSystem] Failed to load /models/fp_arms.glb:', err);
      }
    );
  }

  /** Subtle bone curl on fingers so rest pose reads like a ready combat stance rather than flat T-pose hands. */
  private applyCombatRestPose(): void {
    this.rotateBoneAdditive('L_arm_01', 0.12, 0.08, 0.08);
    this.rotateBoneAdditive('R_arm_024', 0.12, -0.08, -0.08);

    // Slight natural finger curl ready to grip weapons
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const prefixes =
        side === 'L'
          ? ['L_point1_08', 'L_point2_09', 'L_point3_010', 'L_middle1_012', 'L_middle2_013', 'L_middle3_00', 'L_ring1_016', 'L_ring2_017', 'L_ring3_018', 'L_pink1_020', 'L_pink2_021', 'L_pink3_022']
          : ['R_point1_031', 'R_point2_032', 'R_point3_033', 'R_middle1_035', 'R_middle2_036', 'R_middle3_037', 'R_ring1_040', 'R_ring2_041', 'R_ring3_042', 'R_pink1_044', 'R_pink2_045', 'R_pink3_046'];
      for (const name of prefixes) {
        this.rotateBoneAdditive(name, 0.28, 0, s * 0.04);
      }
    }
  }

  private rotateBoneAdditive(name: string, rx: number, ry: number, rz: number): void {
    const bone = this.bones.get(name);
    const rest = this.restQuats.get(name);
    if (!bone || !rest) return;
    this.tmpEuler.set(rx, ry, rz, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    bone.quaternion.copy(rest).multiply(this.tmpQuat);
  }

  public applyAtmosphere(preset: AtmospherePresetId): void {
    const l = ATMOSPHERE_LIGHTING[preset];
    this.keyLight.color.setHex(l.keyColor);
    this.keyLight.intensity = l.keyIntensity;
    this.hemiLight.color.setHex(l.keyColor);
    this.hemiLight.groundColor.setHex(l.fillColor);
    this.hemiLight.intensity = l.fillIntensity;
    this.rimLight.color.setHex(l.rimColor);
    this.rimLight.intensity = l.rimIntensity;
  }

  public applyConfig(): void {
    this.root.visible = this.config.visible;
    this.modelAnchor.position.set(this.config.offsetX, this.config.offsetY, this.config.offsetZ);
    this.modelAnchor.rotation.set(this.config.rotX, this.config.rotY, this.config.rotZ, 'YXZ');
    this.modelAnchor.scale.setScalar(this.config.scale);
    if (Math.abs(this.camera.fov - this.config.fov) > 0.01) {
      this.camera.fov = this.config.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public playFire(): void {
    this.action = 'fire';
    this.actionTimer = 0;
    this.actionDuration = 0.22;
  }

  public playReload(): void {
    this.action = 'reload';
    this.actionTimer = 0;
    this.actionDuration = 1.05;
  }

  public playMelee(): void {
    this.action = 'melee';
    this.actionTimer = 0;
    this.actionDuration = 0.42;
  }

  public update(dt: number, movement: PlayerMovementState, worldCamera: THREE.PerspectiveCamera): void {
    this.elapsed += dt;
    this.root.visible = this.config.visible;
    if (!this.config.visible) return;

    // --- 1. Look Sway (weapon/arm inertia) ---
    const yaw = worldCamera.rotation.y;
    const pitch = worldCamera.rotation.x;
    if (!this.hasPrevLook) {
      this.prevYaw = yaw;
      this.prevPitch = pitch;
      this.hasPrevLook = true;
    }
    let dyaw = yaw - this.prevYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const dpitch = pitch - this.prevPitch;
    this.prevYaw = yaw;
    this.prevPitch = pitch;

    const targetSwayX = THREE.MathUtils.clamp(-dyaw * 0.28, -0.032, 0.032);
    const targetSwayY = THREE.MathUtils.clamp(-dpitch * 0.22, -0.024, 0.024);
    this.swayX += (targetSwayX - this.swayX) * Math.min(1, dt * 12);
    this.swayY += (targetSwayY - this.swayY) * Math.min(1, dt * 12);

    // --- 2. Idle Breathing + Subtle Heavy Figure-8 Walk Bob ---
    const isMoving = movement.grounded && movement.speed > 1.2 && !movement.isSliding;
    this.walkWeight += ((isMoving ? 1 : 0) - this.walkWeight) * Math.min(1, dt * 9);
    const speedRatio = Math.min(1.5, movement.speed / 13.5);
    if (isMoving) {
      this.walkPhase += dt * (6.4 * speedRatio);
    }

    const breatheY = Math.sin(this.elapsed * 1.8) * 0.0028;
    const breatheX = Math.cos(this.elapsed * 0.9) * 0.0012;
    const bobX = Math.sin(this.walkPhase * 0.5) * 0.007 * this.walkWeight;
    const bobY = Math.abs(Math.sin(this.walkPhase)) * -0.008 * this.walkWeight;
    const bobPitch = Math.sin(this.walkPhase) * 0.008 * this.walkWeight;
    const bobRoll = Math.cos(this.walkPhase * 0.5) * 0.006 * this.walkWeight;

    // --- 3. Jump / Fall / Landing Thud ---
    if (!this.wasGrounded && movement.grounded && this.prevVertSpeed < -3.0) {
      const impact = Math.min(1, Math.abs(this.prevVertSpeed) / 22);
      this.landVel -= 0.42 + impact * 0.72;
    }
    this.wasGrounded = movement.grounded;
    this.prevVertSpeed = movement.verticalSpeed;

    const airLagY = movement.grounded ? 0 : THREE.MathUtils.clamp(-movement.verticalSpeed * 0.0032, -0.045, 0.045);
    this.landVel += (-this.landDip * 170 - this.landVel * 16) * dt;
    this.landDip += this.landVel * dt;

    // --- 4. Crouch / Slide / Dash Banking ---
    const targetCrouch = movement.isSliding ? 1.0 : movement.isCrouching ? 0.55 : 0;
    this.crouchBlend += (targetCrouch - this.crouchBlend) * Math.min(1, dt * 11);

    const targetRoll = (movement.isSliding ? 0.14 : 0) + (movement.isDashing ? -0.06 : 0) + bobRoll + this.swayX * 0.45;
    this.rollCurrent += (targetRoll - this.rollCurrent) * Math.min(1, dt * 12);

    const dashKickZ = movement.isDashing ? -0.055 : 0;

    // --- 5. Action Animations (Fire / Reload / Melee Bash) ---
    let actX = 0;
    let actY = 0;
    let actZ = 0;
    let actPitch = 0;
    let actYaw = 0;
    let actRoll = 0;

    if (this.action !== 'none') {
      this.actionTimer += dt;
      const t = Math.min(1, this.actionTimer / this.actionDuration);

      if (this.action === 'fire') {
        const kick = Math.sin(t * Math.PI);
        const sharp = Math.pow(1 - t, 2.2);
        actZ = 0.075 * sharp;
        actY = 0.018 * kick;
        actPitch = 0.13 * sharp;
      } else if (this.action === 'reload') {
        const env = Math.sin(t * Math.PI);
        const twist = Math.sin(t * Math.PI * 2);
        actY = -0.11 * env;
        actX = -0.04 * env;
        actPitch = -0.26 * env;
        actRoll = 0.28 * env + twist * 0.08;
        actYaw = -0.16 * env;
      } else if (this.action === 'melee') {
        if (t < 0.28) {
          // Punchy windup pull-back
          const w = t / 0.28;
          actX = 0.09 * w;
          actZ = 0.08 * w;
          actY = -0.03 * w;
          actYaw = -0.35 * w;
          actRoll = -0.2 * w;
        } else {
          // Explosive forward shove & return
          const p = (t - 0.28) / 0.72;
          const thrust = Math.sin(Math.pow(p, 0.45) * Math.PI);
          actX = 0.09 * (1 - p) - 0.14 * thrust;
          actZ = 0.08 * (1 - p) - 0.22 * thrust;
          actPitch = 0.12 * thrust;
          actYaw = 0.48 * thrust;
          actRoll = 0.25 * thrust;
        }
      }

      if (t >= 1) {
        this.action = 'none';
      }
    }

    // Apply combined transform to the animation pivot
    this.animPivot.position.set(
      this.swayX + breatheX + bobX + actX,
      this.swayY + breatheY + bobY + airLagY + this.landDip * 0.35 - this.crouchBlend * 0.055 + actY,
      dashKickZ + actZ
    );
    this.animPivot.rotation.set(
      bobPitch + this.landDip * 0.45 + actPitch + this.swayY * 0.35,
      actYaw,
      this.rollCurrent + actRoll,
      'YXZ'
    );
  }
}
