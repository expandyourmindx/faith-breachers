import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { audioBus } from '../audio/events';
import { AtmosphereConfig } from '../world/atmosphereConfig';
import { AtmospherePresetId } from '../world/types';
import { PlayerMovementState } from '../ui/controls';
import savedRig from './savedRig.json';

export type PoseSlotId = 'idle' | 'fire_peak' | 'reload_mid' | 'melee_peak';

export interface PoseKeyframe {
  weaponFit: WeaponFitConfig;
  bones: Record<string, [number, number, number]>;
}

export interface WeaponProfile {
  model: string;
  targetLength: number;
  muzzle: [number, number, number];
  weaponFit: WeaponFitConfig;
  bones: Record<string, [number, number, number]>;
  /** Turns the raw model so its barrel points along -Z. */
  modelYaw?: number;
  poses?: Partial<Record<PoseSlotId, PoseKeyframe>>;
}

export interface SavedRigData {
  activeWeapon: string;
  viewmodel: Omit<ViewmodelConfig, 'visible'>;
  weapons: Record<string, WeaponProfile>;
}

const initialActiveId = savedRig.activeWeapon || 'mannlicher_m1896';
const initialWeaponProfiles = (savedRig.weapons ?? {}) as unknown as Record<string, WeaponProfile>;
const initialProfile: WeaponProfile = initialWeaponProfiles[initialActiveId] ?? {
  model: `/models/${initialActiveId}.glb`,
  targetLength: 24,
  muzzle: [0, 12, 0],
  weaponFit: {
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    scale: 1,
    rArmPitch: 0,
    rArmYaw: 0,
    rArmRoll: 0,
    rElbowPitch: 0,
    rGripCurl: 0.5,
    lArmDrop: 0.5,
  },
  bones: {},
};

export interface ViewmodelConfig {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  fov: number;
  idleSway: number;
  walkBob: number;
  lookSway: number;
  visible: boolean;
}

export interface WeaponFitConfig {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  rArmPitch: number;
  rArmYaw: number;
  rArmRoll: number;
  rElbowPitch: number;
  rGripCurl: number;
  lArmDrop: number;
}

export const DEFAULT_VIEWMODEL_CONFIG: ViewmodelConfig = {
  ...savedRig.viewmodel,
  visible: true,
};

/**
 * Heavy one-handed trench pistol stance defaults loaded from `savedRig.json`
 * (updated automatically when you hit Save in Rig Studio `F3`).
 */
export const DEFAULT_WEAPON_FIT: WeaponFitConfig = {
  ...initialProfile.weaponFit,
};

/** A loaded weapon and the parts its fire and reload animations move. */
interface WeaponModel {
  group: THREE.Group;
  shutter: { obj: THREE.Object3D; restY: number } | null;
  trigger: { obj: THREE.Object3D; restRotX: number } | null;
  magazine: Array<{ obj: THREE.Object3D; rest: THREE.Vector3; travel: THREE.Vector3 }>;
}

const MP18_MAGAZINE_PARTS = new Set([
  'magazynek_long_low', 'slimak_low', 'przodslimak_low', 'tylslimak_low', 'eltyl_low', 'pat_low', 'patel_low', 'st_low',
]);

type ActionType = 'none' | 'fire' | 'reload' | 'melee';

const RIGHT_GRIP_FINGERS = [
  'R_middle1_035', 'R_middle2_036', 'R_middle3_037',
  'R_ring1_040', 'R_ring2_041', 'R_ring3_042',
  'R_pink1_044', 'R_pink2_045', 'R_pink3_046',
];
const RIGHT_TRIGGER_FINGER = ['R_point1_031', 'R_point2_032', 'R_point3_033'];
const RIGHT_THUMB = ['R_thumb1_027', 'R_thumb2_028', 'R_thumb3_029'];

/**
 * Dedicated first-person arms + weapon viewmodel rendered in its own
 * depth-cleared pass so arms and weapons never clip through terrain or walls.
 *
 * - Arms: `/models/fp_arms.glb` (49-bone rig)
 * - Weapon: `/models/mannlicher_m1896.glb` mounted inside `rightHandSocket`
 *   with animated bolt (`Shutter_low`), trigger (`Trigger_low`),
 *   magazine (`Magazine_low`), and muzzle flash.
 */
export class ViewmodelSystem {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly root = new THREE.Group();
  public readonly config: ViewmodelConfig = { ...DEFAULT_VIEWMODEL_CONFIG };
  public readonly weaponFit: WeaponFitConfig = { ...DEFAULT_WEAPON_FIT };

  public rightHandSocket: THREE.Object3D | null = null;
  public leftHandSocket: THREE.Object3D | null = null;
  public loaded = false;
  public weaponLoaded = false;
  public studioMode = false;
  public slowMo = false;
  public activeWeaponId = initialActiveId;

  public readonly modelAnchor = new THREE.Group();
  private readonly animPivot = new THREE.Group();
  public readonly weaponAnchor = new THREE.Group();
  public readonly muzzleAnchor = new THREE.Group();
  public readonly muzzleMarker: THREE.Group;
  private activeModel: WeaponModel | null = null;
  private readonly weaponModels = new Map<string, WeaponModel>();
  private readonly weaponLoads = new Map<string, Promise<WeaponModel>>();
  private readonly loader = new GLTFLoader();
  private readonly weaponProfiles: Record<string, WeaponProfile> = structuredClone(initialWeaponProfiles);
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly restQuats = new Map<string, THREE.Quaternion>();
  private readonly savedBoneDeltas = new Map<string, [number, number, number]>(
    Object.entries(initialProfile.bones ?? {})
  );

  // Muzzle flash
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private muzzleFlashTimer = 0;
  private sprintBlend = 0;
  private fireKick = 1;

  // World-synced lighting (old fixed key/rim rig removed; muzzle flash preserved)
  private ambientLight: THREE.AmbientLight;
  private hemiLight: THREE.HemisphereLight;
  private beaconLight: THREE.DirectionalLight;
  private sunLight: THREE.DirectionalLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private beaconBaseIntensity = 2.85;
  private sunBaseIntensity = 0.0;
  private gunBeaconMult = 1.0;
  private gunFillMult = 1.0;
  private gunReflectionMult = 1.0;
  private sunWorldDir = new THREE.Vector3(0.55, 0.26, -0.78).normalize();
  private beaconOcclusionFactor = 1.0;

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
  private lastReloadNotified = false;

  // Reusable scratch math objects
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuatA = new THREE.Quaternion();
  private readonly tmpQuatB = new THREE.Quaternion();
  private readonly tmpInvCamQuat = new THREE.Quaternion();
  private readonly tmpEnvQuat = new THREE.Quaternion();
  private readonly tmpDir = new THREE.Vector3();

  constructor(aspect: number, _atmosphere: AtmospherePresetId = 'crimson') {
    this.camera = new THREE.PerspectiveCamera(this.config.fov, aspect, 0.01, 10.0);

    // Low ambient/hemi fill — the rotated PMREM environment map provides the primary fill
    this.ambientLight = new THREE.AmbientLight(0x1c1a26, 0.05);
    this.hemiLight = new THREE.HemisphereLight(0x3d1a1c, 0x0a090d, 0.08);
    this.beaconLight = new THREE.DirectionalLight(0xff9652, 2.85);
    this.beaconLight.position.set(0, 1.5, -5.0);
    this.sunLight = new THREE.DirectionalLight(0xff9a76, 0.0);
    this.sunLight.position.set(2.5, 1.5, -3.5);

    this.scene.add(this.ambientLight, this.hemiLight, this.beaconLight, this.sunLight);

    // Muzzle anchor (draggable in Rig Studio via `Muzzle Tip` / hotkey M)
    this.muzzleAnchor.position.set(
      initialProfile.muzzle[0],
      initialProfile.muzzle[1],
      initialProfile.muzzle[2]
    );

    const flashGeo = new THREE.SphereGeometry(1.4, 8, 6);
    flashGeo.scale(0.85, 2.0, 0.85);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffc86b,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.visible = false;

    this.muzzleLight = new THREE.PointLight(0xffa448, 0, 3.5);

    // Visible orange wireframe marker shown only in Rig Studio Orbit pane
    this.muzzleMarker = new THREE.Group();
    const mSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff9a2e, wireframe: true, depthTest: false, transparent: true, opacity: 0.9 })
    );
    const mAxes = new THREE.AxesHelper(3.0);
    this.muzzleMarker.add(mSphere, mAxes);
    this.muzzleMarker.visible = false;

    this.muzzleAnchor.add(this.muzzleFlashMesh, this.muzzleLight, this.muzzleMarker);
    this.weaponAnchor.add(this.muzzleAnchor);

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
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.frustumCulled = false;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && mat.isMeshStandardMaterial) {
              mat.roughness = Math.min(0.85, mat.roughness ?? 0.65);
              mat.metalness = mat.metalness ?? 0.15;
              mat.side = THREE.DoubleSide;
              mat.needsUpdate = true;
            }
          }
          if (obj.name) {
            this.bones.set(obj.name, obj);
            this.restQuats.set(obj.name, obj.quaternion.clone());
          }
        });

        this.modelAnchor.add(model);

        const rPalm = this.bones.get('R_palm_039') ?? this.bones.get('R_wrist_026');
        const lPalm = this.bones.get('L_palm_015') ?? this.bones.get('L_wrist_03');
        if (rPalm) {
          this.rightHandSocket = new THREE.Object3D();
          this.rightHandSocket.name = 'weapon_socket_right';
          this.rightHandSocket.add(this.weaponAnchor);
          rPalm.add(this.rightHandSocket);
        }
        if (lPalm) {
          this.leftHandSocket = new THREE.Object3D();
          this.leftHandSocket.name = 'weapon_socket_left';
          lPalm.add(this.leftHandSocket);
        }

        this.loaded = true;
        this.applyPose();
        this.loadWeapon(this.activeWeaponId, initialProfile.model, false);
      },
      undefined,
      (err) => {
        console.error('[ViewmodelSystem] Failed to load /models/fp_arms.glb:', err);
      }
    );
  }

  public getWeaponIds(): string[] {
    return Object.keys(this.weaponProfiles);
  }

  public switchWeapon(weaponId: string, modelPath?: string): void {
    // Save current weapon edits into in-memory profile before switching
    this.saveActiveIntoProfiles();

    const nextPath = modelPath ?? this.weaponProfiles[weaponId]?.model ?? `/models/${weaponId}.glb`;
    if (!this.weaponProfiles[weaponId]) {
      this.weaponProfiles[weaponId] = {
        model: nextPath,
        targetLength: 24,
        muzzle: [0, 12, 0],
        weaponFit: {
          offsetX: 0,
          offsetY: 0,
          offsetZ: 0,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          scale: 1,
          rArmPitch: 0,
          rArmYaw: 0,
          rArmRoll: 0,
          rElbowPitch: 0,
          rGripCurl: 0.5,
          lArmDrop: 0.5,
        },
        bones: {},
      };
    }

    this.activeWeaponId = weaponId;
    const profile = this.weaponProfiles[weaponId];

    // Load profile's saved fit, muzzle, and bones
    Object.assign(this.weaponFit, profile.weaponFit);
    this.muzzleAnchor.position.set(profile.muzzle[0], profile.muzzle[1], profile.muzzle[2]);
    this.savedBoneDeltas.clear();
    for (const [name, bone] of this.bones.entries()) {
      const rest = this.restQuats.get(name);
      if (!rest) continue;
      const d = profile.bones[name];
      if (d) {
        this.savedBoneDeltas.set(name, [...d] as [number, number, number]);
        this.tmpEuler.set(d[0], d[1], d[2], 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        bone.quaternion.copy(rest).multiply(this.tmpQuat);
      } else {
        bone.quaternion.copy(rest);
      }
    }

    this.loadWeapon(weaponId, nextPath, !this.weaponProfiles[weaponId].muzzle);
  }

  /** Loads weapon models ahead of time, so equipping one mid-run is instant. */
  public async preloadWeapons(ids: readonly string[]): Promise<void> {
    await Promise.all(ids.map((id) => this.loadModel(id, this.weaponProfiles[id]?.model ?? `/models/${id}.glb`)));
  }

  /** The loaded, normalized model for `id` (barrel along -Z, up +Y), or null. Clone it before use elsewhere. */
  public getWeaponModel(id: string): THREE.Group | null {
    return this.weaponModels.get(id)?.group ?? null;
  }

  /** Equips a weapon with a quick raise from the lowered pose. Its model should be preloaded. */
  public equip(weaponId: string): void {
    if (weaponId !== this.activeWeaponId) this.switchWeapon(weaponId);
    this.action = 'none';
    this.sprintBlend = 1;
  }

  private loadModel(weaponId: string, modelPath: string): Promise<WeaponModel> {
    let pending = this.weaponLoads.get(weaponId);
    if (!pending) {
      pending = this.loader.loadAsync(modelPath).then((gltf) => {
        const model = this.prepareModel(weaponId, gltf.scene);
        this.weaponModels.set(weaponId, model);
        // Stays attached but hidden, so the warm-up frame uploads it with everything else
        model.group.visible = false;
        this.weaponAnchor.add(model.group);
        return model;
      });
      pending.catch(() => this.weaponLoads.delete(weaponId));
      this.weaponLoads.set(weaponId, pending);
    }
    return pending;
  }

  private prepareModel(weaponId: string, gun: THREE.Group): WeaponModel {
    const profile = this.weaponProfiles[weaponId];
    const model: WeaponModel = { group: new THREE.Group(), shutter: null, trigger: null, magazine: [] };
    gun.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.frustumCulled = false;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.isMeshStandardMaterial) {
          mat.roughness = Math.min(0.75, mat.roughness ?? 0.45);
          mat.metalness = Math.max(0.45, mat.metalness ?? 0.55);
          mat.needsUpdate = true;
        }
      }
      if (obj.name === 'Shutter_low') model.shutter = { obj, restY: obj.position.y };
      else if (obj.name === 'Trigger_low') model.trigger = { obj, restRotX: obj.rotation.x };
      else if (obj.name === 'Magazine_low') {
        // Travel per unit of magazine drop, in the part's own space
        model.magazine.push({ obj, rest: obj.position.clone(), travel: new THREE.Vector3(0, -0.2, -1) });
      }
    });
    // Some models point their barrel along another axis; the profile turns them to face -Z
    gun.rotation.y = profile?.modelYaw ?? 0;

    // Auto-normalize any Sketchfab/FBX weapon scale so weaponFit.scale = 1.0
    // always corresponds to a consistent target length in fp_arms hand space.
    const normGroup = model.group;
    normGroup.add(gun);
    normGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(normGroup);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
    gun.position.sub(center);
    normGroup.scale.setScalar((profile?.targetLength ?? 24.0) / maxDim);
    normGroup.updateMatrixWorld(true);

    // The MP-18's side-mounted drum is many small meshes that slide out together to the gun's left
    gun.traverse((obj) => {
      if (!MP18_MAGAZINE_PARTS.has(obj.name) || !obj.parent) return;
      const toLocal = obj.parent.matrixWorld.clone().invert();
      const travel = new THREE.Vector3(-1, -0.45, 0).applyMatrix4(toLocal).sub(new THREE.Vector3().applyMatrix4(toLocal));
      model.magazine.push({ obj, rest: obj.position.clone(), travel });
    });
    return model;
  }

  private loadWeapon(weaponId: string, modelPath: string, autoPlaceMuzzle: boolean): void {
    this.weaponLoaded = false;
    if (this.activeModel) this.activeModel.group.visible = false;
    this.activeModel = null;

    const show = (model: WeaponModel): void => {
      if (this.activeWeaponId !== weaponId) return; // switched again while this one was loading
      const profile = this.weaponProfiles[weaponId];
      if (autoPlaceMuzzle) {
        const box = new THREE.Box3().setFromObject(model.group);
        this.muzzleAnchor.position.set(0, box.max.y * 0.98, (box.max.z + box.min.z) * 0.25);
      } else if (profile?.muzzle) {
        this.muzzleAnchor.position.set(profile.muzzle[0], profile.muzzle[1], profile.muzzle[2]);
      }
      this.activeModel = model;
      model.group.visible = true;
      this.weaponLoaded = true;
      this.applyWeaponFit();
    };

    const ready = this.weaponModels.get(weaponId);
    if (ready) {
      show(ready);
      return;
    }
    this.loadModel(weaponId, modelPath).then(show, (err) => {
      console.error(`[ViewmodelSystem] Failed to load ${modelPath}:`, err);
    });
  }

  public getBone(name: string): THREE.Object3D | undefined {
    return this.bones.get(name);
  }

  public getRestQuat(name: string): THREE.Quaternion | undefined {
    return this.restQuats.get(name);
  }

  /** Capture all bones whose rotation differs from rest as `[rx, ry, rz]` Euler deltas (radians). */
  public captureAllBoneDeltas(): Record<string, [number, number, number]> {
    const out: Record<string, [number, number, number]> = {};
    for (const [name, bone] of this.bones.entries()) {
      const rest = this.restQuats.get(name);
      if (!rest) continue;
      const dq = rest.clone().invert().multiply(bone.quaternion);
      const e = new THREE.Euler().setFromQuaternion(dq, 'YXZ');
      if (Math.abs(e.x) + Math.abs(e.y) + Math.abs(e.z) > 0.002) {
        out[name] = [Number(e.x.toFixed(4)), Number(e.y.toFixed(4)), Number(e.z.toFixed(4))];
      }
    }
    return out;
  }

  /** Capture live bone deltas into `savedBoneDeltas` so exiting Rig Studio preserves every joint. */
  public commitLiveBones(): void {
    this.savedBoneDeltas.clear();
    const all = this.captureAllBoneDeltas();
    for (const [name, delta] of Object.entries(all)) {
      this.savedBoneDeltas.set(name, delta);
    }
  }

  public getPoseSlots(weaponId = this.activeWeaponId): PoseSlotId[] {
    const p = this.weaponProfiles[weaponId]?.poses;
    if (!p) return [];
    return Object.keys(p) as PoseSlotId[];
  }

  public hasPose(slot: PoseSlotId, weaponId = this.activeWeaponId): boolean {
    return Boolean(this.weaponProfiles[weaponId]?.poses?.[slot]);
  }

  /** Capture the current gun transform + ALL modified bones into a named keyframe pose slot. */
  public keyPose(slot: PoseSlotId): void {
    this.syncWeaponFitFromRig();
    this.commitLiveBones();
    const profile = this.weaponProfiles[this.activeWeaponId];
    if (!profile) return;
    if (!profile.poses) profile.poses = {};
    const wfCopy = Object.fromEntries(
      Object.entries(this.weaponFit).map(([k, v]) => [k, Number((v as number).toFixed(4))])
    ) as unknown as WeaponFitConfig;
    const bonesCopy = this.captureAllBoneDeltas();
    profile.poses[slot] = { weaponFit: wfCopy, bones: bonesCopy };

    // Keep base profile synced when keying `idle`
    if (slot === 'idle') {
      profile.weaponFit = structuredClone(wfCopy);
      profile.bones = structuredClone(bonesCopy);
    }
  }

  /** Load a named pose slot onto the live rig for editing in Rig Studio. */
  public loadPose(slot: PoseSlotId): boolean {
    const profile = this.weaponProfiles[this.activeWeaponId];
    if (!profile) return false;
    const pose = profile.poses?.[slot];
    const source: PoseKeyframe = pose ?? profile.poses?.idle ?? { weaponFit: profile.weaponFit, bones: profile.bones };

    Object.assign(this.weaponFit, source.weaponFit);
    this.weaponAnchor.position.set(this.weaponFit.offsetX, this.weaponFit.offsetY, this.weaponFit.offsetZ);
    this.weaponAnchor.rotation.set(this.weaponFit.rotX, this.weaponFit.rotY, this.weaponFit.rotZ, 'YXZ');
    this.weaponAnchor.scale.setScalar(this.weaponFit.scale);

    this.savedBoneDeltas.clear();
    for (const [name, bone] of this.bones.entries()) {
      const rest = this.restQuats.get(name);
      if (!rest) continue;
      const d = source.bones[name];
      if (d) {
        this.savedBoneDeltas.set(name, [...d] as [number, number, number]);
        this.tmpEuler.set(d[0], d[1], d[2], 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        bone.quaternion.copy(rest).multiply(this.tmpQuat);
      } else {
        bone.quaternion.copy(rest);
      }
    }
    return Boolean(pose);
  }

  /** Blend smoothly between the `idle` base pose and a keyed action peak pose (`blend`: 0..1). */
  private applyBlendedKeyframe(slot: PoseSlotId, blend: number): boolean {
    const profile = this.weaponProfiles[this.activeWeaponId];
    const target = profile?.poses?.[slot];
    if (!target) return false;
    const base: PoseKeyframe = profile?.poses?.idle ?? { weaponFit: profile.weaponFit, bones: profile.bones };

    const wfA = base.weaponFit;
    const wfB = target.weaponFit;
    this.weaponAnchor.position.set(
      THREE.MathUtils.lerp(wfA.offsetX, wfB.offsetX, blend),
      THREE.MathUtils.lerp(wfA.offsetY, wfB.offsetY, blend),
      THREE.MathUtils.lerp(wfA.offsetZ, wfB.offsetZ, blend)
    );
    this.weaponAnchor.scale.setScalar(THREE.MathUtils.lerp(wfA.scale, wfB.scale, blend));
    this.tmpEuler.set(wfA.rotX, wfA.rotY, wfA.rotZ, 'YXZ');
    this.tmpQuatA.setFromEuler(this.tmpEuler);
    this.tmpEuler.set(wfB.rotX, wfB.rotY, wfB.rotZ, 'YXZ');
    this.tmpQuatB.setFromEuler(this.tmpEuler);
    this.weaponAnchor.quaternion.slerpQuaternions(this.tmpQuatA, this.tmpQuatB, blend);

    // Slerp every bone present in either base or target pose
    const boneNames = new Set<string>([...Object.keys(base.bones), ...Object.keys(target.bones)]);
    for (const name of boneNames) {
      const bone = this.bones.get(name);
      const rest = this.restQuats.get(name);
      if (!bone || !rest) continue;
      const dA = base.bones[name];
      const dB = target.bones[name];
      if (dA) {
        this.tmpEuler.set(dA[0], dA[1], dA[2], 'YXZ');
        this.tmpQuatA.copy(rest).multiply(this.tmpQuat.setFromEuler(this.tmpEuler));
      } else {
        this.tmpQuatA.copy(rest);
      }
      if (dB) {
        this.tmpEuler.set(dB[0], dB[1], dB[2], 'YXZ');
        this.tmpQuatB.copy(rest).multiply(this.tmpQuat.setFromEuler(this.tmpEuler));
      } else {
        this.tmpQuatB.copy(rest);
      }
      bone.quaternion.slerpQuaternions(this.tmpQuatA, this.tmpQuatB, blend);
    }
    return true;
  }

  private saveActiveIntoProfiles(): void {
    // Outside Rig Studio the live rig may be halfway through a reload, so only the studio reads it back
    if (this.studioMode) {
      this.syncWeaponFitFromRig();
      this.commitLiveBones();
    }
    const w = this.weaponFit;
    const prev = this.weaponProfiles[this.activeWeaponId];
    this.weaponProfiles[this.activeWeaponId] = {
      ...prev,
      model: prev?.model ?? `/models/${this.activeWeaponId}.glb`,
      targetLength: prev?.targetLength ?? 24,
      muzzle: [
        Number(this.muzzleAnchor.position.x.toFixed(3)),
        Number(this.muzzleAnchor.position.y.toFixed(3)),
        Number(this.muzzleAnchor.position.z.toFixed(3)),
      ],
      weaponFit: Object.fromEntries(
        Object.entries(w).map(([k, v]) => [k, Number((v as number).toFixed(4))])
      ) as unknown as WeaponFitConfig,
      bones: this.studioMode ? this.captureAllBoneDeltas() : Object.fromEntries(this.savedBoneDeltas),
      ...(prev?.poses ? { poses: structuredClone(prev.poses) } : {}),
    };
  }

  /** Export the complete multi-weapon rig state (arms framing + ALL weapon profiles). */
  public exportFullRig(): SavedRigData {
    this.saveActiveIntoProfiles();
    const c = this.config;
    return {
      activeWeapon: this.activeWeaponId,
      viewmodel: {
        offsetX: Number(c.offsetX.toFixed(4)),
        offsetY: Number(c.offsetY.toFixed(4)),
        offsetZ: Number(c.offsetZ.toFixed(4)),
        rotX: Number(c.rotX.toFixed(4)),
        rotY: Number(c.rotY.toFixed(4)),
        rotZ: Number(c.rotZ.toFixed(4)),
        scale: Number(c.scale.toFixed(4)),
        fov: Number(c.fov.toFixed(1)),
        idleSway: Number(c.idleSway.toFixed(3)),
        walkBob: Number(c.walkBob.toFixed(3)),
        lookSway: Number(c.lookSway.toFixed(3)),
      },
      weapons: structuredClone(this.weaponProfiles),
    };
  }

  /**
   * Read the live modelAnchor, weaponAnchor transform, and bone rotations back into
   * `config` / `weaponFit` after dragging gizmos in Rig Studio (`F3`).
   */
  public syncWeaponFitFromRig(): WeaponFitConfig {
    // Sync Arms Root framing from modelAnchor
    this.config.offsetX = this.modelAnchor.position.x;
    this.config.offsetY = this.modelAnchor.position.y;
    this.config.offsetZ = this.modelAnchor.position.z;
    const mEuler = new THREE.Euler().setFromQuaternion(this.modelAnchor.quaternion, 'YXZ');
    this.config.rotX = mEuler.x;
    this.config.rotY = mEuler.y;
    this.config.rotZ = mEuler.z;
    this.config.scale = this.modelAnchor.scale.x;

    const wf = this.weaponFit;
    wf.offsetX = this.weaponAnchor.position.x;
    wf.offsetY = this.weaponAnchor.position.y;
    wf.offsetZ = this.weaponAnchor.position.z;
    const wEuler = new THREE.Euler().setFromQuaternion(this.weaponAnchor.quaternion, 'YXZ');
    wf.rotX = wEuler.x;
    wf.rotY = wEuler.y;
    wf.rotZ = wEuler.z;
    wf.scale = this.weaponAnchor.scale.x;

    const readDeltaEuler = (name: string): THREE.Euler | null => {
      const bone = this.bones.get(name);
      const rest = this.restQuats.get(name);
      if (!bone || !rest) return null;
      const dq = rest.clone().invert().multiply(bone.quaternion);
      return new THREE.Euler().setFromQuaternion(dq, 'YXZ');
    };

    const rArm = readDeltaEuler('R_arm_024');
    if (rArm) {
      wf.rArmPitch = rArm.x;
      wf.rArmYaw = rArm.y;
      wf.rArmRoll = rArm.z;
    }
    const rElbow = readDeltaEuler('R_elbow_025');
    if (rElbow) {
      wf.rElbowPitch = rElbow.x;
    }
    const lArm = readDeltaEuler('L_arm_01');
    if (lArm) {
      wf.lArmDrop = lArm.x;
    }
    return { ...wf };
  }

  public rotateBoneAdditive(name: string, rx: number, ry: number, rz: number): void {
    const bone = this.bones.get(name);
    const rest = this.restQuats.get(name);
    if (!bone || !rest) return;
    this.tmpEuler.set(rx, ry, rz, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    bone.quaternion.copy(rest).multiply(this.tmpQuat);
  }

  /** Reset a single bone back to its authored rest quaternion (or clear from saved deltas). */
  public resetBone(name: string): void {
    const bone = this.bones.get(name);
    const rest = this.restQuats.get(name);
    if (bone && rest) {
      bone.quaternion.copy(rest);
    }
    this.savedBoneDeltas.delete(name);
  }

  /** Restore a full snapshot of arms framing + active weapon transform/muzzle + all bones (Undo/Redo). */
  public applyRigSnapshot(data: SavedRigData): void {
    Object.assign(this.config, data.viewmodel);
    this.applyConfig();

    const profile = data.weapons[this.activeWeaponId];
    if (!profile) return;

    Object.assign(this.weaponFit, profile.weaponFit);
    this.weaponAnchor.position.set(this.weaponFit.offsetX, this.weaponFit.offsetY, this.weaponFit.offsetZ);
    this.weaponAnchor.rotation.set(this.weaponFit.rotX, this.weaponFit.rotY, this.weaponFit.rotZ, 'YXZ');
    this.weaponAnchor.scale.setScalar(this.weaponFit.scale);
    this.muzzleAnchor.position.set(profile.muzzle[0], profile.muzzle[1], profile.muzzle[2]);

    this.savedBoneDeltas.clear();
    for (const [name, bone] of this.bones.entries()) {
      const rest = this.restQuats.get(name);
      if (!rest) continue;
      const d = profile.bones[name];
      if (d) {
        this.savedBoneDeltas.set(name, [...d] as [number, number, number]);
        this.tmpEuler.set(d[0], d[1], d[2], 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        bone.quaternion.copy(rest).multiply(this.tmpQuat);
      } else {
        bone.quaternion.copy(rest);
      }
    }
  }

  /** Apply heavy one-handed trench pistol stance & grip curl to the skeleton bones. */
  public applyPose(leftReloadLift = 0, meleeSwing = 0): void {
    if (!this.loaded) return;
    const wf = this.weaponFit;

    // 1. Start from exact authored rest pose for all saved/controlled bones
    for (const [name, delta] of this.savedBoneDeltas.entries()) {
      this.rotateBoneAdditive(name, delta[0], delta[1], delta[2]);
    }

    // 2. If a bone is NOT explicitly posed in savedBoneDeltas, apply fallback defaults
    if (!this.savedBoneDeltas.has('R_arm_024')) {
      this.rotateBoneAdditive('R_arm_024', wf.rArmPitch, wf.rArmYaw, wf.rArmRoll);
    }
    if (!this.savedBoneDeltas.has('R_elbow_025')) {
      this.rotateBoneAdditive('R_elbow_025', wf.rElbowPitch, 0, 0);
    }

    // Layer transient melee swing cleanly on top of whatever R_arm / R_elbow pose is saved
    if (Math.abs(meleeSwing) > 0.001) {
      const rArm = this.bones.get('R_arm_024');
      if (rArm) {
        this.tmpEuler.set(meleeSwing * -0.55, meleeSwing * 0.45, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        rArm.quaternion.multiply(this.tmpQuat);
      }
      const rElbow = this.bones.get('R_elbow_025');
      if (rElbow) {
        this.tmpEuler.set(meleeSwing * -0.25, 0, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        rElbow.quaternion.multiply(this.tmpQuat);
      }
    }

    // Right hand fingers: only apply blanket rGripCurl to fingers not explicitly saved in Rig Studio
    const curl = wf.rGripCurl;
    for (const name of RIGHT_GRIP_FINGERS) {
      if (!this.savedBoneDeltas.has(name)) this.rotateBoneAdditive(name, curl, 0, -0.04);
    }
    for (const name of RIGHT_TRIGGER_FINGER) {
      if (!this.savedBoneDeltas.has(name)) this.rotateBoneAdditive(name, curl * 0.45, 0, 0);
    }
    for (const name of RIGHT_THUMB) {
      if (!this.savedBoneDeltas.has(name)) this.rotateBoneAdditive(name, curl * 0.42, 0.12, 0.15);
    }

    // Left arm: fallback drop when not explicitly saved, plus transient reload lift
    if (!this.savedBoneDeltas.has('L_arm_01')) {
      const lPitch = wf.lArmDrop * (1 - leftReloadLift) - leftReloadLift * 0.35;
      this.rotateBoneAdditive('L_arm_01', lPitch, leftReloadLift * -0.28, leftReloadLift * -0.15);
    } else if (leftReloadLift > 0.001) {
      const lArm = this.bones.get('L_arm_01');
      if (lArm) {
        this.tmpEuler.set(-leftReloadLift * 0.55, leftReloadLift * -0.28, leftReloadLift * -0.15, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        lArm.quaternion.multiply(this.tmpQuat);
      }
    }
    if (!this.savedBoneDeltas.has('L_elbow_02')) {
      this.rotateBoneAdditive('L_elbow_02', leftReloadLift * -0.45, 0, 0);
    } else if (leftReloadLift > 0.001) {
      const lElbow = this.bones.get('L_elbow_02');
      if (lElbow) {
        this.tmpEuler.set(leftReloadLift * -0.45, 0, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        lElbow.quaternion.multiply(this.tmpQuat);
      }
    }
  }

  public applyWeaponFit(): void {
    const wf = this.weaponFit;
    this.weaponAnchor.position.set(wf.offsetX, wf.offsetY, wf.offsetZ);
    this.weaponAnchor.rotation.set(wf.rotX, wf.rotY, wf.rotZ, 'YXZ');
    this.weaponAnchor.scale.setScalar(wf.scale);
    this.applyPose();
  }

  public applyAtmosphere(_preset: AtmospherePresetId): void {
    // World lighting is driven live by `applyAtmosphereConfig` + `updateWorldLighting`.
  }

  public applyAtmosphereConfig(cfg: AtmosphereConfig): void {
    this.gunBeaconMult = cfg.gunBeaconMult;
    this.gunFillMult = cfg.gunFillMult;
    this.gunReflectionMult = cfg.gunReflectionMult;

    // Keep ambient & hemi low so fill is not double-counted with the PMREM environment map
    this.ambientLight.color.set(cfg.ambientColor);
    this.ambientLight.intensity = cfg.ambientIntensity * 0.25 * this.gunFillMult;
    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity * 0.25 * this.gunFillMult;

    this.beaconLight.color.set(cfg.beaconLightColor);
    this.beaconBaseIntensity = cfg.beaconLightIntensity;

    this.sunLight.color.set(cfg.sunLightColor);
    this.sunBaseIntensity = cfg.sunEnabled ? cfg.sunLightIntensity : 0.0;

    this.scene.environmentIntensity = this.gunReflectionMult;
  }

  public setEnvironmentMap(rt: THREE.WebGLRenderTarget): void {
    const old = this.envRenderTarget;
    this.envRenderTarget = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = this.gunReflectionMult;
    if (old && old !== rt) {
      old.dispose();
    }
  }

  /**
   * Aligns the environment map and world directional lights (beacon + optional sun)
   * into the viewmodel's camera space every frame, factoring in distance falloff and
   * smooth ~0.2s occlusion fading when behind terrain or large props.
   */
  public updateWorldLighting(
    dt: number,
    worldCamera: THREE.Camera,
    beamTarget: THREE.Vector3,
    isOccluded: boolean
  ): void {
    // Smooth linear ~0.2s occlusion fade
    const targetOcc = isOccluded ? 0.0 : 1.0;
    const step = dt / 0.2;
    if (this.beaconOcclusionFactor < targetOcc) {
      this.beaconOcclusionFactor = Math.min(targetOcc, this.beaconOcclusionFactor + step);
    } else if (this.beaconOcclusionFactor > targetOcc) {
      this.beaconOcclusionFactor = Math.max(targetOcc, this.beaconOcclusionFactor - step);
    }

    // Rotate env map + world light directions into viewmodel camera space
    // Accounts for any rotation on `this.camera` as well as `worldCamera`.
    this.tmpInvCamQuat.copy(worldCamera.quaternion).invert();
    this.tmpEnvQuat.copy(this.camera.quaternion).multiply(this.tmpInvCamQuat);
    this.scene.environmentRotation.setFromQuaternion(this.tmpEnvQuat);

    // Beacon direction from current player position to the beam point above the Obelisk tip
    this.tmpDir.copy(beamTarget).sub(worldCamera.position);
    const dist = this.tmpDir.length();
    if (dist > 0.001) {
      this.tmpDir.divideScalar(dist);
    } else {
      this.tmpDir.set(0, 1, 0);
    }
    this.tmpDir.applyQuaternion(this.tmpEnvQuat);
    this.beaconLight.position.copy(this.tmpDir).multiplyScalar(5.0);

    // Inverse-distance falloff with a floor (never vanishes far away) and cap up close
    const distScale = THREE.MathUtils.clamp(180.0 / Math.max(dist, 55.0), 0.35, 1.45);
    this.beaconLight.intensity =
      this.beaconBaseIntensity * distScale * this.beaconOcclusionFactor * this.gunBeaconMult;

    // Optional sun direction transformed into viewmodel space
    this.tmpDir.copy(this.sunWorldDir).applyQuaternion(this.tmpEnvQuat);
    this.sunLight.position.copy(this.tmpDir).multiplyScalar(5.0);
    this.sunLight.intensity = this.sunBaseIntensity * this.gunBeaconMult;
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

  public setPrecompileVisible(enable: boolean): void {
    if (this.muzzleFlashTimer <= 0) {
      this.muzzleFlashMesh.visible = enable;
    }
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** `interval`: seconds between shots, so fast guns finish the kick in time. `kick` scales it. */
  public playFire(worldCamera?: THREE.PerspectiveCamera, interval = 0.22, kick = 1): void {
    this.action = 'fire';
    this.actionTimer = 0;
    this.actionDuration = Math.min(0.22, interval);
    this.fireKick = kick;
    this.muzzleFlashTimer = 0.055;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.y = Math.random() * Math.PI * 2;
    this.muzzleLight.intensity = 6.5;

    if (worldCamera) {
      worldCamera.getWorldDirection(this.tmpDir);
      audioBus.emit('player:fire', {
        weapon: this.activeWeaponId,
        position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
        direction: { x: this.tmpDir.x, y: this.tmpDir.y, z: this.tmpDir.z },
      });
    }
  }

  public playReload(worldCamera?: THREE.PerspectiveCamera, duration = 1.15): void {
    this.action = 'reload';
    this.actionTimer = 0;
    this.actionDuration = duration;
    this.lastReloadNotified = false;
    if (worldCamera) {
      audioBus.emit('player:reload', {
        weapon: this.activeWeaponId,
        phase: 'start',
        position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
      });
    }
  }

  public playMelee(worldCamera?: THREE.PerspectiveCamera): void {
    this.action = 'melee';
    this.actionTimer = 0;
    this.actionDuration = 0.42;
    if (worldCamera) {
      audioBus.emit('player:melee', {
        position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
      });
    }
  }

  public update(dt: number, movement: PlayerMovementState, worldCamera: THREE.PerspectiveCamera): void {
    const effDt = this.slowMo ? dt * 0.25 : dt;
    this.elapsed += effDt;
    this.root.visible = this.config.visible;
    if (!this.config.visible) return;

    // --- 0. Muzzle Flash Decay (runs in both normal and Rig Studio modes!) ---
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= effDt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      } else {
        const k = this.muzzleFlashTimer / 0.055;
        this.muzzleLight.intensity = 6.5 * k;
      }
    }

    // In Rig Studio mode (F3), freeze idle/bob/sway so gizmos have full direct control,
    // while still letting you preview Fire / Reload / Melee animations cleanly!
    if (this.studioMode && this.action === 'none') {
      this.animPivot.position.set(0, 0, 0);
      this.animPivot.rotation.set(0, 0, 0);
      return;
    }

    dt = effDt;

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

    const targetSwayX = THREE.MathUtils.clamp(-dyaw * 0.28, -0.032, 0.032) * this.config.lookSway;
    const targetSwayY = THREE.MathUtils.clamp(-dpitch * 0.22, -0.024, 0.024) * this.config.lookSway;
    this.swayX += (targetSwayX - this.swayX) * Math.min(1, dt * 12);
    this.swayY += (targetSwayY - this.swayY) * Math.min(1, dt * 12);

    // --- 2. Idle Breathing + Subtle Heavy Figure-8 Walk Bob ---
    const isMoving = movement.grounded && movement.speed > 1.2 && !movement.isSliding;
    this.walkWeight += ((isMoving ? 1 : 0) - this.walkWeight) * Math.min(1, dt * 9);
    const speedRatio = Math.min(1.5, movement.speed / 13.5);
    if (isMoving) {
      this.walkPhase += dt * (6.4 * speedRatio);
    }

    const idleAmt = this.config.idleSway;
    const bobAmt = this.config.walkBob;
    const breatheY = Math.sin(this.elapsed * 1.6) * 0.004 * idleAmt;
    const breatheX = Math.cos(this.elapsed * 0.8) * 0.0018 * idleAmt;
    const bobX = Math.sin(this.walkPhase * 0.5) * 0.012 * this.walkWeight * bobAmt;
    const bobY = Math.abs(Math.sin(this.walkPhase)) * -0.014 * this.walkWeight * bobAmt;
    const bobPitch = Math.sin(this.walkPhase) * 0.014 * this.walkWeight * bobAmt;
    const bobRoll = Math.cos(this.walkPhase * 0.5) * 0.01 * this.walkWeight * bobAmt;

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
    let shutterKick = 0;
    let triggerPull = 0;
    let magDrop = 0;
    let leftReloadLift = 0;
    let meleeSwing = 0;

    let usedKeyframe = false;
    if (this.action !== 'none') {
      this.actionTimer += dt;
      const t = Math.min(1, this.actionTimer / this.actionDuration);

      if (this.action === 'fire') {
        const kick = Math.sin(t * Math.PI);
        const sharp = Math.pow(1 - t, 2.2);
        shutterKick = sharp * 5.2;
        triggerPull = kick * 0.35;
        if (this.applyBlendedKeyframe('fire_peak', sharp)) {
          usedKeyframe = true;
        } else {
          actZ = 0.068 * sharp * this.fireKick;
          actY = 0.02 * kick * this.fireKick;
          actPitch = 0.16 * sharp * this.fireKick;
        }
      } else if (this.action === 'reload') {
        const env = Math.sin(t * Math.PI);
        if (t > 0.15 && t < 0.65) {
          const mt = (t - 0.15) / 0.5;
          magDrop = Math.sin(mt * Math.PI) * 14.0;
        }
        if (t > 0.68 && t < 0.95) {
          const rt = (t - 0.68) / 0.27;
          shutterKick = Math.sin(rt * Math.PI) * 6.0;
        }
        if (this.applyBlendedKeyframe('reload_mid', env)) {
          usedKeyframe = true;
        } else {
          const twist = Math.sin(t * Math.PI * 2);
          actY = -0.075 * env;
          actX = -0.03 * env;
          actPitch = -0.22 * env;
          actRoll = 0.24 * env + twist * 0.06;
          actYaw = -0.14 * env;
          leftReloadLift = env;
        }
        if (t >= 0.98 && !this.lastReloadNotified) {
          this.lastReloadNotified = true;
          audioBus.emit('player:reload', {
            weapon: this.activeWeaponId,
            phase: 'end',
            position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
          });
        }
      } else if (this.action === 'melee') {
        const blend = t < 0.28 ? t / 0.28 : Math.sin(Math.pow((t - 0.28) / 0.72, 0.45) * Math.PI);
        if (this.applyBlendedKeyframe('melee_peak', t < 0.26 ? 0.2 * (t / 0.26) : blend)) {
          usedKeyframe = true;
        } else if (t < 0.26) {
          const w = t / 0.26;
          actX = 0.08 * w;
          actZ = 0.065 * w;
          actY = -0.025 * w;
          actYaw = -0.28 * w;
          actRoll = -0.18 * w;
          meleeSwing = -0.4 * w;
        } else {
          const p = (t - 0.26) / 0.74;
          const thrust = Math.sin(Math.pow(p, 0.45) * Math.PI);
          actX = 0.08 * (1 - p) - 0.12 * thrust;
          actZ = 0.065 * (1 - p) - 0.2 * thrust;
          actPitch = 0.1 * thrust;
          actYaw = 0.42 * thrust;
          actRoll = 0.22 * thrust;
          meleeSwing = thrust;
        }
      }

      if (t >= 1) {
        this.action = 'none';
        if (usedKeyframe) this.loadPose('idle');
      }
    }

    // Apply animated bone pose + real weapon sub-mesh offsets
    if (this.loaded && !usedKeyframe) {
      this.applyPose(leftReloadLift, meleeSwing);
    }
    const model = this.activeModel;
    if (model) {
      if (model.shutter) model.shutter.obj.position.y = model.shutter.restY - shutterKick;
      if (model.trigger) model.trigger.obj.rotation.x = model.trigger.restRotX - triggerPull;
      for (const part of model.magazine) part.obj.position.copy(part.rest).addScaledVector(part.travel, magDrop);
    }

    const sprintTarget = movement.isSprinting && this.action === 'none' ? 1 : 0;
    const raiseRate = 1 / Math.max(0.03, movement.gunRaiseTime || 0.15);
    if (sprintTarget > this.sprintBlend) {
      this.sprintBlend = Math.min(1, this.sprintBlend + dt * raiseRate);
    } else {
      this.sprintBlend = Math.max(0, this.sprintBlend - dt * raiseRate);
    }
    const sprintDropY = -this.sprintBlend * 0.16;
    const sprintPitch = -this.sprintBlend * 0.42;
    const sprintRoll = -this.sprintBlend * 0.22;

    this.animPivot.position.set(
      this.swayX + breatheX + bobX + actX,
      this.swayY + breatheY + bobY + airLagY + this.landDip * 0.35 - this.crouchBlend * 0.055 + sprintDropY + actY,
      dashKickZ + actZ
    );
    this.animPivot.rotation.set(
      bobPitch + this.landDip * 0.45 + actPitch + sprintPitch + this.swayY * 0.35,
      actYaw,
      this.rollCurrent + actRoll + sprintRoll,
      'YXZ'
    );
  }
}
