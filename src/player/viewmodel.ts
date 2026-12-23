import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { audioBus } from '../audio/events';
import { AtmosphereConfig } from '../world/atmosphereConfig';
import { AtmospherePresetId } from '../world/types';
import { PlayerMovementState } from '../ui/controls';
import { ARM_BONES, ArmSolver, GunPose, HandPose, setQuat, Side, SIDES, toTriple, Triple } from './armRig';
import {
  Clip, ClipId, CompiledClip, compileClip, GunKey, HAND_BONES, HandKey, JOINTS_AT, Key, PartId, PartKey, PoseSample, sampleClip, writeRest,
} from './clips';
import savedRig from './savedRig.json';

export interface WeaponProfile {
  model: string;
  targetLength: number;
  muzzle: [number, number, number];
  gun: GunPose;
  hands: Record<Side, HandPose>;
  /** Joint rotations away from the arms model's own pose: fingers, palms, and the arm twist to start from. */
  bones: Record<string, Triple>;
  /** Turns the raw model so its barrel points along -Z. */
  modelYaw?: number;
  /** Levels a barrel that points up or down in the file. */
  modelPitch?: number;
  /** Parts of the file that are not on the gun, such as loose shells. */
  hide?: string[];
  /** Slides along `travel` after every shot and while reloading. In the turned, scaled model's units. */
  bolt?: { part: string; travel: [number, number, number] };
  /** Swings open by `angle` around `at` while reloading. */
  hinge?: { part: string; at: [number, number, number]; angle: number };
  /** Moves made in Rig Studio. One that is missing uses the built-in move. */
  clips?: Partial<Record<ClipId, Clip>>;
}

export interface SavedRigData {
  activeWeapon: string;
  viewmodel: Omit<ViewmodelConfig, 'visible'>;
  weapons: Record<string, WeaponProfile>;
}

const initialActiveId = savedRig.activeWeapon || 'mannlicher_m1896';
const initialWeaponProfiles = (savedRig.weapons ?? {}) as unknown as Record<string, WeaponProfile>;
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

export const DEFAULT_VIEWMODEL_CONFIG: ViewmodelConfig = {
  ...savedRig.viewmodel,
  visible: true,
};

/** A loaded weapon and the parts its fire and reload animations move. */
interface WeaponModel {
  group: THREE.Group;
  shutter: { obj: THREE.Object3D; restY: number } | null;
  trigger: { obj: THREE.Object3D; restRotX: number } | null;
  bolt: { obj: THREE.Object3D; rest: THREE.Vector3; travel: THREE.Vector3 } | null;
  hinge: { pivot: THREE.Object3D; angle: number } | null;
  magazine: MagazinePart[];
}

interface MagazinePart {
  obj: THREE.Object3D;
  rest: THREE.Vector3;
  travel: THREE.Vector3;
  /** Its own turn and size, and the way from its parent to the gun and back. For carrying it in the hand. */
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
  toGun: THREE.Matrix4;
  fromGun: THREE.Matrix4;
}

function magazinePart(obj: THREE.Object3D, travel: THREE.Vector3): MagazinePart {
  return {
    obj, rest: obj.position.clone(), travel, quat: obj.quaternion.clone(), scale: obj.scale.clone(),
    toGun: new THREE.Matrix4(), fromGun: new THREE.Matrix4(),
  };
}

// How far the built-in moves take a part. In a clip, 1 is this far
const SHUTTER_TRAVEL = 6;
const MAGAZINE_TRAVEL = 14;
const TRIGGER_TURN = 0.35;
const KICK_SEC = 0.22;
export const MELEE_SEC = 0.42;
export const EQUIP_SEC = 0.35;
/** Where the gun starts when it is raised, as while sprinting. */
const LOWERED = { y: -0.16, pitch: -0.42, roll: -0.22 };
/** How long a move takes to blend in over whatever was going on. */
const BLEND_SEC = 0.1;
const FIRE_BLEND_SEC = 0.03;

const MP18_MAGAZINE_PARTS = new Set([
  'magazynek_long_low', 'slimak_low', 'przodslimak_low', 'tylslimak_low', 'eltyl_low', 'pat_low', 'patel_low', 'st_low',
]);

type ActionType = 'none' | ClipId;

/**
 * Dedicated first-person arms + weapon viewmodel rendered in its own
 * depth-cleared pass so arms and weapons never clip through terrain or walls.
 *
 * - Arms: `/models/fp_arms.glb` (49-bone rig)
 * - The gun leads. Each hand holds a spot on it, and the arms bend to reach (`armRig.ts`).
 * - A weapon's profile in `savedRig.json` is its whole pose. Change it, then call `applyProfile()`.
 */
export class ViewmodelSystem {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly root = new THREE.Group();
  public readonly config: ViewmodelConfig = { ...DEFAULT_VIEWMODEL_CONFIG };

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
  private readonly armMeshes: THREE.SkinnedMesh[] = [];
  private solvers: Record<Side, ArmSolver> | null = null;
  /** The gun and both wrists, in `modelAnchor`'s space. */
  private readonly gunPos = new THREE.Vector3();
  private readonly gunQuat = new THREE.Quaternion();
  /** Rig Studio: the pose at the playhead of a clip, edited in place of the profile. */
  private working: WeaponProfile | null = null;
  private readonly rest = new PoseSample();
  private readonly pose = new PoseSample();
  private readonly fadeFrom = new PoseSample();
  private fadeLeft = 0;
  private fadeSec = 1;
  private readonly compiled = new Map<string, CompiledClip>();
  private actionClip: CompiledClip | null = null;
  /** The built-in moves: an offset for everything, and how far each part has gone. */
  private readonly act = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, shutter: 0, trigger: 0, bolt: 0, mag: 0, open: 0, lift: 0, swing: 0 };
  private poseDirty = true;
  private armsSwung = false;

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
  /** Working the bolt after a shot: seconds in, and how long it takes. */
  private boltTimer = 0;
  private boltDuration = 0;

  // Reusable scratch math objects
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuatA = new THREE.Quaternion();
  private readonly tmpQuatB = new THREE.Quaternion();
  private readonly tmpInvCamQuat = new THREE.Quaternion();
  private readonly tmpEnvQuat = new THREE.Quaternion();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpMatB = new THREE.Matrix4();
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly wristPos = new THREE.Vector3();
  private readonly wristQuat = new THREE.Quaternion();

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
    this.modelAnchor.add(this.weaponAnchor);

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
            if ((obj as THREE.SkinnedMesh).isSkinnedMesh) this.armMeshes.push(obj as THREE.SkinnedMesh);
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

        const solver = (side: Side): ArmSolver => {
          const names = ARM_BONES[side];
          return new ArmSolver(
            this.bones.get(names.arm)!, this.bones.get(names.elbow)!, this.bones.get(names.wrist)!,
            (bone, out) => this.basePose(bone, out), this.modelAnchor
          );
        };
        this.solvers = { R: solver('R'), L: solver('L') };
        this.loaded = true;
        this.applyProfile();
        this.loadWeapon(this.activeWeaponId);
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
    const nextPath = modelPath ?? this.weaponProfiles[weaponId]?.model ?? `/models/${weaponId}.glb`;
    if (!this.weaponProfiles[weaponId]) {
      // A model without a profile starts from the pose of the gun in hand
      const from = this.weaponProfiles[this.activeWeaponId];
      this.weaponProfiles[weaponId] = structuredClone({
        model: nextPath, targetLength: 72, muzzle: [0, 0, 0] as Triple, gun: from.gun, hands: from.hands, bones: from.bones,
      });
    }
    this.activeWeaponId = weaponId;
    this.working = null;
    this.action = 'none';
    this.actionClip = null;
    this.fadeLeft = 0;
    this.applyProfile();
    this.loadWeapon(weaponId);
  }

  /** Loads weapon models ahead of time, so equipping one mid-run is instant. */
  public async preloadWeapons(ids: readonly string[]): Promise<void> {
    await Promise.all(ids.map((id) => this.loadModel(id, this.weaponProfiles[id]?.model ?? `/models/${id}.glb`)));
  }

  /** The loaded, normalized model for `id` (barrel along -Z, up +Y), or null. Clone it before use elsewhere. */
  public getWeaponModel(id: string): THREE.Group | null {
    return this.weaponModels.get(id)?.group ?? null;
  }

  /** Equips a weapon with its own move, or a quick raise from the lowered pose. Its model should be preloaded. */
  public equip(weaponId: string): void {
    if (weaponId !== this.activeWeaponId) this.switchWeapon(weaponId);
    this.playEquip();
  }

  public playEquip(): void {
    const clip = this.getCompiled('equip');
    this.actionClip = null;
    this.action = 'none';
    this.fadeLeft = 0;
    this.sprintBlend = clip ? 0 : 1;
    if (clip) this.begin('equip', clip.length);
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
    const isNew = profile !== undefined && profile.muzzle.every((v) => v === 0);
    if (isNew && profile.modelYaw === undefined) {
      const raw = new THREE.Box3().setFromObject(gun).getSize(new THREE.Vector3());
      profile.modelYaw = raw.x > raw.z ? Math.PI / 2 : 0;
    }
    const model: WeaponModel = { group: new THREE.Group(), shutter: null, trigger: null, bolt: null, hinge: null, magazine: [] };
    for (const name of profile?.hide ?? []) gun.getObjectByName(name)?.removeFromParent();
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
        model.magazine.push(magazinePart(obj, new THREE.Vector3(0, -0.2, -1)));
      }
    });
    // Some models point their barrel along another axis; the profile turns them to face -Z
    gun.rotation.set(profile?.modelPitch ?? 0, profile?.modelYaw ?? 0, 0);

    // Auto-normalize any Sketchfab/FBX weapon scale so a gun scale of 0.014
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

    const bolt = profile?.bolt && gun.getObjectByName(profile.bolt.part);
    if (bolt?.parent) {
      const toLocal = bolt.parent.matrixWorld.clone().invert();
      const travel = new THREE.Vector3(...profile.bolt!.travel).applyMatrix4(toLocal).sub(new THREE.Vector3().applyMatrix4(toLocal));
      model.bolt = { obj: bolt, rest: bolt.position.clone(), travel };
    }
    const swing = profile?.hinge && gun.getObjectByName(profile.hinge.part);
    if (swing) {
      const pivot = new THREE.Group();
      pivot.position.set(...profile.hinge!.at).divideScalar(normGroup.scale.x);
      normGroup.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(swing);
      model.hinge = { pivot, angle: profile.hinge!.angle };
    }

    if (isNew) {
      const b = new THREE.Box3().setFromObject(normGroup);
      profile.muzzle = [0, b.max.y * 0.5, b.min.z];
    }

    // The MP-18's side-mounted drum is many small meshes that slide out together to the gun's left
    gun.traverse((obj) => {
      if (!MP18_MAGAZINE_PARTS.has(obj.name) || !obj.parent) return;
      const toLocal = obj.parent.matrixWorld.clone().invert();
      const travel = new THREE.Vector3(-1, -0.45, 0).applyMatrix4(toLocal).sub(new THREE.Vector3().applyMatrix4(toLocal));
      model.magazine.push(magazinePart(obj, travel));
    });
    normGroup.updateMatrixWorld(true);
    for (const part of model.magazine) {
      part.toGun.copy(part.obj.parent!.matrixWorld);
      part.fromGun.copy(part.toGun).invert();
    }
    return model;
  }

  private loadWeapon(weaponId: string): void {
    this.weaponLoaded = false;
    if (this.activeModel) this.activeModel.group.visible = false;
    this.activeModel = null;

    const show = (model: WeaponModel): void => {
      if (this.activeWeaponId !== weaponId) return; // switched again while this one was loading
      this.activeModel = model;
      model.group.visible = true;
      this.weaponLoaded = true;
      this.applyProfile();
    };

    const ready = this.weaponModels.get(weaponId);
    if (ready) {
      show(ready);
      return;
    }
    const modelPath = this.weaponProfiles[weaponId].model;
    this.loadModel(weaponId, modelPath).then(show, (err) => {
      console.error(`[ViewmodelSystem] Failed to load ${modelPath}:`, err);
    });
  }

  /** Rig Studio: turns the active gun's model a quarter turn, for one that does not point its barrel along -Z. */
  public turnModel(): void {
    const profile = this.profile;
    profile.modelYaw = ((profile.modelYaw ?? 0) + Math.PI / 2) % (Math.PI * 2);
    this.reloadModel(this.activeWeaponId);
  }

  private reloadModel(id: string): void {
    this.weaponModels.get(id)?.group.removeFromParent();
    this.weaponModels.delete(id);
    this.weaponLoads.delete(id);
    if (id === this.activeWeaponId) this.loadWeapon(id);
  }

  public getBone(name: string): THREE.Object3D | undefined {
    return this.bones.get(name);
  }

  /** The active gun's whole pose. Edit it in place, then call `applyProfile()`. */
  public get profile(): WeaponProfile {
    return this.working ?? this.restProfile;
  }

  /** The active gun as it is saved. While a clip is shown, `profile` is the pose at its playhead instead. */
  public get restProfile(): WeaponProfile {
    return this.weaponProfiles[this.activeWeaponId];
  }

  // --- Clips ---

  private getCompiled(id: ClipId): CompiledClip | null {
    const clip = this.restProfile.clips?.[id];
    if (!clip) return null;
    const key = `${this.activeWeaponId}/${id}`;
    let out = this.compiled.get(key);
    if (!out) this.compiled.set(key, (out = compileClip(clip, this.restProfile)));
    return out;
  }

  /** Call after editing a clip. */
  public clipsChanged(): void {
    this.compiled.clear();
  }

  /** The parts of the active gun that can move. */
  public getParts(): PartId[] {
    const m = this.activeModel;
    if (!m) return [];
    const out: PartId[] = [];
    if (m.shutter || m.bolt) out.push('bolt');
    if (m.hinge) out.push('hinge');
    if (m.magazine.length) out.push('magazine');
    if (m.trigger) out.push('trigger');
    return out;
  }

  /** How far a part is out right now, 0 to 1. */
  public partAmount(id: PartId): number {
    const { act, pose } = this;
    if (!Number.isNaN(pose.parts[id])) return pose.parts[id];
    if (id === 'hinge') return act.open;
    if (id === 'magazine') return act.mag / MAGAZINE_TRAVEL;
    if (id === 'trigger') return act.trigger / TRIGGER_TURN;
    return this.activeModel?.bolt ? act.bolt : act.shutter / SHUTTER_TRAVEL;
  }

  public get magazineHeld(): boolean {
    return this.pose.held;
  }

  /** Rig Studio: shows a clip at `t`. The pose there can be edited through `profile`, then read with `readGunKey` and `readHandKey`. */
  public showClip(id: ClipId, t: number): void {
    const rest = this.restProfile;
    const clip = this.getCompiled(id);
    const pose = this.pose;
    const { clips: _clips, ...own } = rest;
    const working: WeaponProfile = (this.working = structuredClone(own));
    if (clip) {
      sampleClip(clip, t, pose);
      const { gun } = working;
      gun.pos = [pose.gun[0], pose.gun[1], pose.gun[2]];
      gun.rot = toTriple(this.tmpQuat.fromArray(pose.gun, 3));
      for (const side of SIDES) {
        const from = pose[side];
        working.hands[side].onGun = pose.onGun[side];
        working.hands[side].elbow = from[7];
        this.writeWrist(side, this.wristPos.fromArray(from), this.wristQuat.fromArray(from, 3));
        HAND_BONES[side].forEach((name, i) => {
          working.bones[name] = [from[JOINTS_AT + i * 3], from[JOINTS_AT + 1 + i * 3], from[JOINTS_AT + 2 + i * 3]];
        });
      }
    }
    this.action = 'none';
    this.actionClip = null;
    this.fadeLeft = 0;
    this.applyProfile();
    this.builtInMove(id, t);
    if (clip) sampleClip(clip, t, pose);
    this.applyParts(clip ? pose : null);
  }

  public leaveClip(): void {
    if (!this.working) return;
    this.working = null;
    this.applyProfile();
    this.builtInMove('none', 0);
    this.applyParts(null);
  }

  /** The gun's place now, as a key. Null when it is at rest. */
  public readGunKey(): GunKey | null {
    const { gun } = this.profile;
    const rest = this.restProfile.gun;
    const turn = setQuat(new THREE.Quaternion(), gun.rot).multiply(setQuat(new THREE.Quaternion(), rest.rot).invert());
    const pos = gun.pos.map((n, i) => n - rest.pos[i]) as Triple;
    if (Math.hypot(...pos) < 1e-5 && Math.abs(turn.w) > 1 - 1e-9) return null;
    return { pos, rot: toTriple(turn) };
  }

  public readHandKey(side: Side): HandKey | null {
    const { hands, bones } = this.profile;
    const rest = this.restProfile;
    const hand = hands[side];
    const home = rest.hands[side];
    const turn = setQuat(new THREE.Quaternion(), hand.rot).angleTo(setQuat(new THREE.Quaternion(), home.rot));
    const move = Math.hypot(...hand.pos.map((n, i) => n - home.pos[i])) * (hand.onGun ? rest.gun.scale : 1);
    const same = (name: string): boolean => [0, 1, 2].every((i) => Math.abs((bones[name]?.[i] ?? 0) - (rest.bones[name]?.[i] ?? 0)) < 1e-5);
    if (hand.onGun === home.onGun && move < 1e-5 && turn < 1e-4 && Math.abs(hand.elbow - home.elbow) < 1e-5 && HAND_BONES[side].every(same)) return null;
    const joints: Record<string, Triple> = {};
    for (const name of HAND_BONES[side]) if (bones[name]?.some((n) => n !== 0)) joints[name] = [...bones[name]];
    return { ...structuredClone(hand), bones: joints };
  }

  /** The built-in move as a clip, to start from. `seconds`: how long the game gives this move. */
  public bakeClip(id: ClipId, seconds: number, recoil: number): Clip {
    this.leaveClip();
    this.fireKick = recoil;
    const model = this.activeModel;
    if (id === 'equip') {
      Object.assign(this.act, { x: 0, z: 0, yaw: 0, lift: 0, swing: 0, ...LOWERED });
      return { length: EQUIP_SEC, gun: [{ t: 0, at: this.bakeKey().gun }] };
    }
    const kick = Math.min(KICK_SEC, seconds);
    const length = id === 'melee' ? MELEE_SEC : id === 'reload' || model?.bolt ? seconds : kick;
    const times = id === 'reload' ? [0.12, 0.3, 0.5, 0.7, 0.88]
      : id === 'melee' ? [0.13, 0.26, 0.33, 0.42, 0.55, 0.75]
      : [0, 0.2, 0.45, 0.75].map((t) => (t * kick) / length);
    if (id === 'fire' && model?.bolt) times.push(0.45, 0.6, 0.75);
    const clip: Clip = { length, gun: [], parts: {} };
    const left: Key<HandKey>[] = [];
    for (const t of times.sort((a, b) => a - b)) {
      this.builtInMove(id, id === 'fire' ? Math.min(1, (t * length) / kick) : t);
      if (id === 'fire' && model?.bolt) this.rockForBolt(this.boltAt(t));
      const key = this.bakeKey();
      clip.gun!.push({ t, at: key.gun });
      if (id === 'reload' && !this.restProfile.hands.L.onGun) left.push({ t, at: key.left });
    }
    if (left.length) clip.L = left;
    const parts = this.getParts();
    const put = (part: PartId, keys: Array<[number, number]>): void => {
      if (parts.includes(part)) clip.parts![part] = keys.map(([t, at]): PartKey => ({ t, at, ease: 'smooth' }));
    };
    if (id === 'fire') {
      put('bolt', model?.bolt ? [[0.3, 0], [0.6, 1], [0.9, 0]] : [[0, 0.87], [0.35, 0.33], [0.7, 0.06]]);
      put('trigger', [[0.5, 1]]);
    } else if (id === 'reload') {
      put('magazine', [[0.15, 0], [0.4, 1], [0.65, 0]]);
      put('hinge', [[0.05, 0], [0.25, 1], [0.72, 1], [0.9, 0]]);
      put('bolt', [[0.68, 0], [0.815, 1], [0.95, 0]]);
      clip.sounds = [{ t: 0, id: 'player:reload' }, { t: 0.95, id: 'player:reload_end' }];
    }
    this.builtInMove('none', 0);
    this.poseDirty = true;
    this.poseArms(null, 0, 0);
    return clip;
  }

  /** The gun and the left hand where `act` puts them. That offset sits outside the arms, so it is brought inside. */
  private bakeKey(): { gun: GunKey; left: HandKey } {
    const { act } = this;
    this.poseDirty = true;
    this.poseArms(null, 0, 0);
    this.modelAnchor.updateMatrix();
    const offset = new THREE.Matrix4().compose(
      new THREE.Vector3(act.x, act.y, act.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(act.pitch, act.yaw, act.roll, 'YXZ')), this.unitScale
    );
    offset.premultiply(this.modelAnchor.matrix.clone().invert()).multiply(this.modelAnchor.matrix);
    const turn = new THREE.Quaternion();
    offset.decompose(new THREE.Vector3(), turn, new THREE.Vector3());
    const rest = this.restProfile;
    const pos = this.gunPos.clone().applyMatrix4(offset).sub(new THREE.Vector3().fromArray(rest.gun.pos));
    const rot = turn.clone().multiply(this.gunQuat).multiply(setQuat(new THREE.Quaternion(), rest.gun.rot).invert());
    const wrist = new THREE.Vector3();
    const wristQ = new THREE.Quaternion();
    this.solvers?.L.readWrist(wrist, wristQ);
    const bones: Record<string, Triple> = {};
    for (const name of HAND_BONES.L) if (rest.bones[name]) bones[name] = [...rest.bones[name]];
    return {
      gun: { pos: pos.toArray(), rot: toTriple(rot) },
      left: { onGun: false, pos: wrist.applyMatrix4(offset).toArray(), rot: toTriple(wristQ.premultiply(turn)), elbow: rest.hands.L.elbow, bones },
    };
  }

  public setProfile(weaponId: string, profile: WeaponProfile): void {
    const yaw = this.weaponProfiles[weaponId]?.modelYaw;
    this.weaponProfiles[weaponId] = profile;
    this.compiled.clear();
    if (yaw !== profile.modelYaw) this.reloadModel(weaponId);
  }

  public getProfile(weaponId: string): WeaponProfile | undefined {
    return this.weaponProfiles[weaponId];
  }

  public getSolver(side: Side): ArmSolver | null {
    return this.solvers?.[side] ?? null;
  }

  public getRest(boneName: string): THREE.Quaternion | undefined {
    return this.restQuats.get(boneName);
  }

  /** An action is playing, so the pose on screen is not the one being edited. */
  public get busy(): boolean {
    return this.action !== 'none';
  }

  /** What a click in Rig Studio can hit, measured in the pose shown now. */
  public pickables(): THREE.Object3D[] {
    for (const mesh of this.armMeshes) {
      Object.assign(mesh, { boundingSphere: null, boundingBox: null }); // three.js keeps those of the first pose
    }
    return this.activeModel ? [...this.armMeshes, this.activeModel.group] : this.armMeshes;
  }

  /** The lowest point of the active gun near (x, z), within `reach`. In the gun's units. */
  public gunUnderside(x: number, z: number, reach: number): number {
    let low = Infinity;
    const p = new THREE.Vector3();
    this.weaponAnchor.updateWorldMatrix(true, false);
    const inv = this.weaponAnchor.matrixWorld.clone().invert();
    this.activeModel?.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.updateWorldMatrix(true, false);
      const at = mesh.geometry.attributes.position;
      const toGun = inv.clone().multiply(mesh.matrixWorld);
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(toGun);
        if (Math.abs(p.z - z) < reach * 2 && Math.abs(p.x - x) < reach) low = Math.min(low, p.y);
      }
    });
    return Number.isFinite(low) ? low : 0;
  }

  /** Neutral, bright light for posing. The number of lights stays the same, so nothing recompiles. */
  public withStudioLight(room: THREE.Texture, draw: () => void): void {
    const { ambientLight: a, hemiLight: h, beaconLight: b, sunLight: s, scene } = this;
    const lights = [a, h, b, s].map((l) => ({ l, color: l.color.clone(), intensity: l.intensity, pos: l.position.clone() }));
    const ground = h.groundColor.clone();
    const env = scene.environmentIntensity;
    const world = scene.environment;
    scene.environment = room; // dark metal shows only what it reflects
    for (const { l } of lights) l.color.setHex(0xffffff);
    h.groundColor.setHex(0x8a8a90);
    a.intensity = 0.3;
    h.intensity = 1.2;
    b.intensity = 2.4;
    b.position.set(-2, 3, 2.5);
    s.intensity = 1.2;
    s.position.set(3, 1, -1);
    scene.environmentIntensity = 0.7;
    draw();
    for (const { l, color, intensity, pos } of lights) {
      l.color.copy(color);
      l.intensity = intensity;
      l.position.copy(pos);
    }
    h.groundColor.copy(ground);
    scene.environmentIntensity = env;
    scene.environment = world;
  }

  /** Shows the active profile: gun, muzzle and every joint. The arms follow on the next update. */
  public applyProfile(): void {
    const { gun, muzzle, bones } = this.profile;
    this.gunPos.fromArray(gun.pos);
    setQuat(this.gunQuat, gun.rot);
    this.weaponAnchor.position.copy(this.gunPos);
    this.weaponAnchor.quaternion.copy(this.gunQuat);
    this.weaponAnchor.scale.setScalar(gun.scale);
    this.muzzleAnchor.position.fromArray(muzzle);
    for (const [name, bone] of this.bones) {
      const rest = this.restQuats.get(name)!;
      const delta = bones[name];
      if (delta) bone.quaternion.copy(rest).multiply(setQuat(this.tmpQuat, delta));
      else bone.quaternion.copy(rest);
    }
    writeRest(this.rest, this.profile);
    if (this.studioMode && !this.working) this.compiled.clear();
    this.poseDirty = true;
    this.poseArms(null, 0, 0);
  }

  private basePose(bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
    out.copy(this.restQuats.get(bone.name)!);
    const delta = this.profile.bones[bone.name];
    return delta ? out.multiply(setQuat(this.tmpQuat, delta)) : out;
  }

  /** Where the profile puts a wrist, in `modelAnchor`'s space. */
  public readWrist(side: Side, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const { gun, hands } = this.profile;
    const hand = hands[side];
    pos.fromArray(hand.pos);
    setQuat(quat, hand.rot);
    if (!hand.onGun) return;
    pos.multiplyScalar(gun.scale).applyQuaternion(this.gunQuat).add(this.gunPos);
    quat.premultiply(this.gunQuat);
  }

  /** The reverse of `readWrist`: stores it on the gun, or in the arms' space for a free hand. */
  public writeWrist(side: Side, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const { gun, hands } = this.profile;
    const hand = hands[side];
    const p = this.tmpPos.copy(pos);
    const q = this.tmpQuatA.copy(quat);
    if (hand.onGun) {
      const inv = this.tmpQuatB.copy(setQuat(this.tmpQuat, gun.rot)).invert();
      p.sub(this.tmpDir.fromArray(gun.pos)).applyQuaternion(inv).divideScalar(gun.scale);
      q.premultiply(inv);
    }
    hand.pos = p.toArray();
    hand.rot = toTriple(q);
  }

  /** Bends both arms to their hands: at rest, in a clip, or swung by a built-in move, with the gun in the right hand. */
  private poseArms(clip: CompiledClip | null, t: number, dt: number): void {
    const solvers = this.solvers;
    if (!solvers) return;
    const { lift, swing } = this.act;
    const moving = clip !== null || this.fadeLeft > 0 || lift > 0.001 || Math.abs(swing) > 0.001;
    if (!moving && !this.armsSwung && !this.poseDirty) return;
    this.armsSwung = moving;
    this.poseDirty = false;
    const { pose } = this;
    if (clip) sampleClip(clip, t, pose);
    else pose.copy(this.rest);
    if (this.fadeLeft > 0) {
      this.fadeLeft = Math.max(0, this.fadeLeft - dt);
      pose.blendFrom(this.fadeFrom, THREE.MathUtils.smoothstep(1 - this.fadeLeft / this.fadeSec, 0, 1));
    }
    this.gunPos.fromArray(pose.gun);
    this.gunQuat.fromArray(pose.gun, 3);

    const pos = this.wristPos.fromArray(pose.R);
    const quat = this.wristQuat.fromArray(pose.R, 3);
    solvers.R.solve(pos, quat, pose.R[7]);
    const swung = Math.abs(swing) > 0.001;
    if (swung) {
      this.bones.get(ARM_BONES.R.arm)!.quaternion.multiply(
        this.tmpQuat.setFromEuler(this.tmpEuler.set(swing * -0.55, swing * 0.45, 0, 'YXZ')));
      this.bones.get(ARM_BONES.R.elbow)!.quaternion.multiply(
        this.tmpQuat.setFromEuler(this.tmpEuler.set(swing * -0.25, 0, 0, 'YXZ')));
      // The gun keeps its place in the hand
      this.tmpQuatA.copy(quat).invert();
      this.gunPos.sub(pos).applyQuaternion(this.tmpQuatA);
      this.gunQuat.premultiply(this.tmpQuatA);
      solvers.R.readWrist(pos, quat);
      this.gunPos.applyQuaternion(quat).add(pos);
      this.gunQuat.premultiply(quat);
    }
    this.weaponAnchor.position.copy(this.gunPos);
    this.weaponAnchor.quaternion.copy(this.gunQuat);

    if (swung) this.readWrist('L', pos, quat);
    else {
      pos.fromArray(pose.L);
      quat.fromArray(pose.L, 3);
    }
    solvers.L.solve(pos, quat, pose.L[7]);
    if (lift > 0.001 && !this.profile.hands.L.onGun) {
      this.bones.get(ARM_BONES.L.arm)!.quaternion.multiply(
        this.tmpQuat.setFromEuler(this.tmpEuler.set(-lift * 0.55, lift * -0.28, lift * -0.15, 'YXZ')));
      this.bones.get(ARM_BONES.L.elbow)!.quaternion.multiply(
        this.tmpQuat.setFromEuler(this.tmpEuler.set(lift * -0.45, 0, 0, 'YXZ')));
    }

    for (const side of SIDES) {
      const names = HAND_BONES[side];
      for (let i = 0; i < names.length; i++) {
        const k = JOINTS_AT + i * 3;
        this.tmpQuat.setFromEuler(this.tmpEuler.set(pose[side][k], pose[side][k + 1], pose[side][k + 2], 'YXZ'));
        this.bones.get(names[i])!.quaternion.copy(this.restQuats.get(names[i])!).multiply(this.tmpQuat);
      }
    }
  }

  /** Moves bolt, barrels, magazine and trigger. A part the clip leaves alone keeps its built-in motion. */
  private applyParts(clip: PoseSample | null): void {
    const model = this.activeModel;
    if (!model) return;
    const { act } = this;
    const at = (id: PartId, builtIn: number, full = 1): number => (clip && !Number.isNaN(clip.parts[id]) ? clip.parts[id] * full : builtIn);
    if (model.shutter) model.shutter.obj.position.y = model.shutter.restY - at('bolt', act.shutter, SHUTTER_TRAVEL);
    if (model.trigger) model.trigger.obj.rotation.x = model.trigger.restRotX - at('trigger', act.trigger, TRIGGER_TURN);
    if (model.bolt) model.bolt.obj.position.copy(model.bolt.rest).addScaledVector(model.bolt.travel, at('bolt', act.bolt));
    if (model.hinge) model.hinge.pivot.rotation.x = model.hinge.angle * at('hinge', act.open);
    const out = at('magazine', act.mag, MAGAZINE_TRAVEL);
    const held = clip !== null && clip.held;
    if (held) {
      this.tmpMat.compose(this.tmpPos.copy(clip.heldPos).divideScalar(this.restProfile.gun.scale), clip.heldQuat, this.unitScale);
    }
    for (const part of model.magazine) {
      const { obj } = part;
      obj.position.copy(part.rest).addScaledVector(part.travel, out);
      obj.quaternion.copy(part.quat);
      obj.scale.copy(part.scale);
      if (!held) continue;
      this.tmpMatB.compose(obj.position, obj.quaternion, obj.scale);
      this.tmpMatB.premultiply(part.toGun).premultiply(this.tmpMat).premultiply(part.fromGun);
      this.tmpMatB.decompose(obj.position, obj.quaternion, obj.scale);
    }
  }

  /** Everything the studio saves: the shared framing and every gun's profile. */
  public exportFullRig(): SavedRigData {
    const { visible: _visible, ...framing } = this.config;
    const round = (_key: string, v: unknown): unknown => (typeof v === 'number' ? Number(v.toFixed(5)) : v);
    return JSON.parse(JSON.stringify({ activeWeapon: this.activeWeaponId, viewmodel: framing, weapons: this.weaponProfiles }, round));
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

  private begin(action: ClipId, duration: number): void {
    const clip = this.getCompiled(action);
    if (clip || this.actionClip) {
      this.fadeFrom.copy(this.pose);
      this.fadeSec = this.fadeLeft = Math.min(action === 'fire' ? FIRE_BLEND_SEC : BLEND_SEC, duration * 0.25);
    }
    if (action === 'equip') this.fadeLeft = 0;
    this.action = action;
    this.actionClip = clip;
    this.actionTimer = 0;
    this.actionDuration = duration;
  }

  /** The muzzle flash alone, for previews. */
  public flash(): void {
    this.muzzleFlashTimer = 0.055;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.y = Math.random() * Math.PI * 2;
    this.muzzleLight.intensity = 6.5;
  }

  /** `interval`: seconds between shots, so fast guns finish the move in time. `kick` scales the built-in one. */
  public playFire(worldCamera?: THREE.PerspectiveCamera, interval = 0.22, kick = 1): void {
    this.begin('fire', Math.min(this.getCompiled('fire')?.length ?? KICK_SEC, interval));
    this.fireKick = kick;
    this.boltTimer = 0;
    this.boltDuration = interval;
    this.flash();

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
    this.begin('reload', duration);
    // A clip with its own sounds replaces the built-in ones
    this.lastReloadNotified = !!this.actionClip?.sounds.length;
    if (worldCamera && !this.lastReloadNotified) {
      audioBus.emit('player:reload', {
        weapon: this.activeWeaponId,
        phase: 'start',
        position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
      });
    }
  }

  public playMelee(worldCamera?: THREE.PerspectiveCamera): void {
    this.begin('melee', this.getCompiled('melee')?.length ?? MELEE_SEC);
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

    // --- 5. Action Animations (Fire / Reload / Melee Bash / Equip) ---
    const { act } = this;
    const clip = this.action === 'none' ? null : this.actionClip;
    let t = 0;
    if (this.action !== 'none') {
      const before = this.actionTimer / this.actionDuration;
      this.actionTimer += dt;
      t = Math.min(1, this.actionTimer / this.actionDuration);
      if (clip) {
        for (const s of clip.sounds) if (s.t <= t && (s.t > before || (s.t === 0 && before === 0))) this.playFoley(s.id, worldCamera);
      }
    }
    this.builtInMove(this.action, t);
    if (this.action === 'reload' && t >= 0.98 && !this.lastReloadNotified) {
      this.lastReloadNotified = true;
      audioBus.emit('player:reload', {
        weapon: this.activeWeaponId,
        phase: 'end',
        position: { x: worldCamera.position.x, y: worldCamera.position.y, z: worldCamera.position.z },
      });
    }
    // Bolt: up and back after the kick, then home before the next shot
    if (this.activeModel?.bolt && this.action !== 'reload' && this.boltTimer < this.boltDuration) {
      this.boltTimer += dt;
      this.rockForBolt(this.boltAt(this.boltTimer / this.boltDuration));
    }
    // A clip moves the gun and hands itself
    if (clip) act.x = act.y = act.z = act.pitch = act.yaw = act.roll = act.lift = act.swing = 0;
    if (t >= 1) {
      this.action = 'none';
      this.actionClip = null;
    }
    this.poseArms(clip, t, dt);
    this.applyParts(clip ? this.pose : null);

    const sprintTarget = movement.isSprinting && this.action === 'none' ? 1 : 0;
    const raiseRate = 1 / Math.max(0.03, movement.gunRaiseTime || 0.15);
    if (sprintTarget > this.sprintBlend) {
      this.sprintBlend = Math.min(1, this.sprintBlend + dt * raiseRate);
    } else {
      this.sprintBlend = Math.max(0, this.sprintBlend - dt * raiseRate);
    }
    const sprintDropY = this.sprintBlend * LOWERED.y;
    const sprintPitch = this.sprintBlend * LOWERED.pitch;
    const sprintRoll = this.sprintBlend * LOWERED.roll;

    this.animPivot.position.set(
      this.swayX + breatheX + bobX + act.x,
      this.swayY + breatheY + bobY + airLagY + this.landDip * 0.35 - this.crouchBlend * 0.055 + sprintDropY + act.y,
      dashKickZ + act.z
    );
    this.animPivot.rotation.set(
      bobPitch + this.landDip * 0.45 + act.pitch + sprintPitch + this.swayY * 0.35,
      act.yaw,
      this.rollCurrent + act.roll + sprintRoll,
      'YXZ'
    );
  }

  /** Plays a sound marker. Second sounds of an event and foley have their own folders. */
  public playFoley(sound: string, worldCamera: THREE.Camera): void {
    const { x, y, z } = worldCamera.position;
    audioBus.emit('player:foley', { weapon: this.activeWeaponId, sound, position: { x, y, z } });
  }

  private boltAt(t: number): number {
    return Math.sin(THREE.MathUtils.clamp((t - 0.3) / 0.6, 0, 1) * Math.PI);
  }

  private rockForBolt(back: number): void {
    const { act } = this;
    act.bolt = back;
    act.pitch += 0.09 * back;
    act.roll += 0.16 * back;
    act.y -= 0.02 * back;
  }

  /** Fills `act` with a built-in move at `t`. */
  private builtInMove(action: ActionType, t: number): void {
    const { act } = this;
    act.x = act.y = act.z = act.pitch = act.yaw = act.roll = 0;
    act.shutter = act.trigger = act.bolt = act.mag = act.open = act.lift = act.swing = 0;
    if (action === 'fire') {
      const kick = Math.sin(t * Math.PI);
      const sharp = Math.pow(1 - t, 2.2);
      act.shutter = sharp * 5.2;
      act.trigger = kick * TRIGGER_TURN;
      act.z = 0.068 * sharp * this.fireKick;
      act.y = 0.02 * kick * this.fireKick;
      act.pitch = 0.16 * sharp * this.fireKick;
    } else if (action === 'reload') {
      const env = Math.sin(t * Math.PI);
      if (t > 0.15 && t < 0.65) act.mag = Math.sin(((t - 0.15) / 0.5) * Math.PI) * MAGAZINE_TRAVEL;
      if (t > 0.68 && t < 0.95) act.shutter = Math.sin(((t - 0.68) / 0.27) * Math.PI) * SHUTTER_TRAVEL;
      act.bolt = act.shutter / SHUTTER_TRAVEL;
      act.open = THREE.MathUtils.smoothstep(t, 0.05, 0.25) * (1 - THREE.MathUtils.smoothstep(t, 0.72, 0.9));
      act.y = -0.075 * env;
      act.x = -0.03 * env;
      act.pitch = -0.22 * env;
      act.roll = 0.24 * env + Math.sin(t * Math.PI * 2) * 0.06;
      act.yaw = -0.14 * env;
      act.lift = env;
      if (this.activeModel?.hinge) {
        // Stays up, so the open barrels can be seen
        act.y *= 0.2;
        act.x *= 2;
        act.pitch *= -0.6;
      }
    } else if (action === 'melee') {
      if (t < 0.26) {
        const w = t / 0.26;
        act.x = 0.08 * w;
        act.z = 0.065 * w;
        act.y = -0.025 * w;
        act.yaw = -0.28 * w;
        act.roll = -0.18 * w;
        act.swing = -0.4 * w;
      } else {
        const p = (t - 0.26) / 0.74;
        const thrust = Math.sin(Math.pow(p, 0.45) * Math.PI);
        act.x = 0.08 * (1 - p) - 0.12 * thrust;
        act.z = 0.065 * (1 - p) - 0.2 * thrust;
        act.pitch = 0.1 * thrust;
        act.yaw = 0.42 * thrust;
        act.roll = 0.22 * thrust;
        act.swing = thrust;
      }
    }
  }
}
