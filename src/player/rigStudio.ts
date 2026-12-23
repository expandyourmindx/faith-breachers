import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ARM_BONES, FINGER_IDS, FingerId, FINGERS, setQuat, Side, SIDES, toTriple } from './armRig';
import { ClipId } from './clips';
import { RigTimeline } from './rigTimeline';
import { ViewmodelConfig, ViewmodelSystem, WeaponProfile } from './viewmodel';

/** What can be selected. `joint:<bone>` is a single finger joint or palm. */
type Part = 'gun' | 'handR' | 'handL' | 'elbowR' | 'elbowL' | 'muzzle' | 'view' | `joint:${string}`;

const PARTS: Array<{ id: Part; label: string; key: string }> = [
  { id: 'gun', label: 'Gun', key: '1' },
  { id: 'handR', label: 'Right hand', key: '2' },
  { id: 'handL', label: 'Left hand', key: '3' },
  { id: 'elbowR', label: 'Right elbow', key: '4' },
  { id: 'elbowL', label: 'Left elbow', key: '5' },
  { id: 'muzzle', label: 'Muzzle', key: '6' },
];

const FINGER_LABELS: Record<FingerId, string> = { thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring', pinky: 'Pinky' };
const JOINT_LABELS = ['knuckle', 'middle', 'tip'];

const GRIPS: Record<string, { label: string; thumb: number; index: number; rest: number }> = {
  open: { label: 'Open', thumb: 0, index: 0, rest: 0 },
  relaxed: { label: 'Relaxed', thumb: 0.09, index: 0.22, rest: 0.28 },
  support: { label: 'Support', thumb: 0.15, index: 0.42, rest: 0.42 },
  trigger: { label: 'Trigger', thumb: 0.27, index: 0.5, rest: 0.94 },
  fist: { label: 'Fist', thumb: 0.4, index: 1.05, rest: 1.08 },
};

const BACKDROP = new THREE.Color(0x3a3a40);
const MAX_HISTORY = 80;
/** Size of the small view, as a share of the window. */
const INSET = 0.28;
const INSET_MARGIN = 16;
/** Height of the timeline, as in the style sheet. */
const DOCK = 292;
/** From the wrist to the middle of the palm, along the hand. Meters. */
const PALM = 0.11;

interface Snapshot {
  weaponId: string;
  profile: WeaponProfile;
  config: ViewmodelConfig;
  place: { clip: ClipId; t: number };
}

/** Everything a move is measured from, in the arms' space. */
interface EditStart {
  gunPos: THREE.Vector3;
  gunQuat: THREE.Quaternion;
  wrists: Record<Side, { pos: THREE.Vector3; quat: THREE.Quaternion }>;
  elbows: Record<Side, THREE.Vector3>;
  muzzle: THREE.Vector3;
  proxy: THREE.Matrix4;
}

const sideOf = (part: Part): Side => (part.endsWith('L') || part.startsWith('joint:L_') ? 'L' : 'R');

/**
 * Rig Studio (`F3`): poses the gun and both hands. The big view is what the player sees, with a side view to judge
 * depth. Click a part to pick it, drag it to move it, or use the handles. The gun leads: hands that hold it follow.
 */
export class RigStudio {
  public active = false;
  private readonly orbitCamera: THREE.PerspectiveCamera;
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  private readonly gizmoHelper: THREE.Object3D;
  private readonly eyeMarker: THREE.Object3D;
  /** The handles sit on this. Moving it moves the selected part by the same amount. */
  private readonly proxy = new THREE.Object3D();
  private readonly panel: HTMLElement;
  private readonly insetEl: HTMLElement;
  private readonly tipEl: HTMLElement;
  private readonly timeline: RigTimeline;
  private readonly raycaster = new THREE.Raycaster();

  private part: Part = 'gun';
  private mode: 'translate' | 'rotate' = 'translate';
  private axes: 'gun' | 'view' = 'gun';
  /** Move the gun and leave the hands where they are. */
  private gunOnly = false;
  private sideMain = false;
  private gameLook = false;
  private unsaved = false;

  private width = window.innerWidth;
  private height = window.innerHeight;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private saved: Record<string, WeaponProfile>;
  private start: EditStart | null = null;
  private sliderHeld: HTMLInputElement | null = null;
  private drag: { from: THREE.Vector3; plane: THREE.Plane; depth: number; x: number; y: number; moved: boolean; last: THREE.Vector3 } | null = null;
  private lastHover = 0;
  /** A plain lit room for the gun to reflect. Made the first time the studio draws. */
  private room: THREE.Texture | null = null;
  private readonly prevClear = new THREE.Color();

  constructor(
    private readonly vm: ViewmodelSystem,
    private readonly dom: HTMLElement,
    aspect: number,
    /** How long the game gives a gun's move, and its recoil. */
    private readonly game: (weaponId: string, clip: ClipId) => { seconds: number; kick: number },
    private readonly onToggle?: (active: boolean) => void
  ) {
    this.saved = structuredClone(vm.exportFullRig().weapons);
    this.orbitCamera = new THREE.PerspectiveCamera(40, aspect, 0.02, 40);
    this.orbit = new OrbitControls(this.orbitCamera, dom);
    this.orbit.minDistance = 0.1;
    this.orbit.maxDistance = 6;
    this.orbit.enabled = false;

    this.gizmo = new TransformControls(vm.camera, dom);
    this.gizmo.setSize(0.8);
    this.gizmoHelper = this.gizmo.getHelper();
    this.gizmoHelper.visible = false;
    vm.scene.add(this.gizmoHelper);
    vm.modelAnchor.add(this.proxy);
    this.eyeMarker = this.createEyeMarker();
    vm.scene.add(this.eyeMarker);

    this.gizmo.addEventListener('dragging-changed', (e) => {
      if (e.value) this.beginEdit();
      else this.endEdit();
    });
    this.gizmo.addEventListener('objectChange', () => this.onGizmoMoved());

    this.insetEl = document.createElement('div');
    this.insetEl.id = 'rs-inset';
    this.tipEl = document.createElement('div');
    this.tipEl.id = 'rs-tip';
    this.panel = this.createPanel();
    this.timeline = new RigTimeline(vm, {
      edit: (change) => this.edit(change),
      refresh: () => {
        this.attach();
        this.refresh();
      },
      selectTrack: (track) => this.select(track === 'gun' ? 'gun' : `hand${track}`),
      selectedTrack: () => (this.part === 'gun' ? 'gun' : this.part === 'view' || this.part === 'muzzle' ? null : sideOf(this.part)),
      game,
      camera: vm.camera,
    });
    document.body.append(this.insetEl, this.tipEl, this.panel, this.timeline.el);

    window.addEventListener('keydown', this.onKeyDown);
    // Capture runs before the camera's and the handles' own listeners, so a drag can be claimed first
    dom.addEventListener('pointerdown', this.onPointerDown, true);
    dom.addEventListener('pointermove', this.onPointerMove, true);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    dom.addEventListener('dblclick', this.onDoubleClick);
    dom.addEventListener('pointerleave', () => this.hideTip());
  }

  /** The studio draws its own frame. With the game look on, the normal picture is used instead. */
  public get drawsFrame(): boolean {
    return this.active && !this.gameLook;
  }

  public setActive(next: boolean): void {
    if (next === this.active) return;
    this.active = next;
    this.vm.studioMode = next;
    document.body.classList.toggle('in-rig-studio', next);
    this.panel.classList.toggle('active', next);
    this.insetEl.classList.toggle('active', next && !this.gameLook);
    if (next) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.vm.config.visible = true;
      void this.refreshGuns();
      this.select('gun');
      this.frameSideView();
      this.applyViews();
    } else {
      this.setAnimating(false);
      this.endDrag();
      this.timeline.setActive(false);
      this.gizmo.detach();
      this.orbit.enabled = false;
      this.vm.slowMo = false;
      this.hideTip();
      this.vm.applyProfile();
    }
    this.refresh();
    this.onToggle?.(next);
  }

  public setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.orbitCamera.aspect = width / height;
    this.orbitCamera.updateProjectionMatrix();
    this.applyViews();
  }

  /** An animation is playing, so there is nothing to grab. */
  private get busy(): boolean {
    return this.vm.busy || this.timeline.playing;
  }

  public update(): void {
    if (!this.active) return;
    this.timeline.update();
    const { busy } = this;
    this.gizmoHelper.visible = !busy && !this.gameLook;
    this.orbit.update();
  }

  public render(renderer: THREE.WebGLRenderer): void {
    const { width: w, height: h } = this;
    const main = this.sideMain ? this.orbitCamera : this.vm.camera;
    const small = this.sideMain ? this.vm.camera : this.orbitCamera;
    const handles = this.gizmoHelper.visible;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.getClearColor(this.prevClear);
    renderer.setRenderTarget(null);
    renderer.setClearColor(BACKDROP, 1);
    if (!this.room) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.room = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    this.vm.withStudioLight(this.room, () => {
      renderer.setViewport(0, 0, w, h);
      renderer.clear();
      this.eyeMarker.visible = this.sideMain;
      renderer.render(this.vm.scene, main);

      const iw = Math.round(w * INSET);
      const ih = Math.round(h * INSET);
      renderer.setScissorTest(true);
      renderer.setViewport(w - iw - INSET_MARGIN, h - ih - INSET_MARGIN, iw, ih);
      renderer.setScissor(w - iw - INSET_MARGIN, h - ih - INSET_MARGIN, iw, ih);
      renderer.clear();
      this.gizmoHelper.visible = false;
      this.eyeMarker.visible = !this.sideMain;
      // The big view is shifted up to make room for the timeline. The small one shows its whole picture
      small.clearViewOffset();
      renderer.render(this.vm.scene, small);
      renderer.setScissorTest(false);
    });
    this.gizmoHelper.visible = handles;
    this.eyeMarker.visible = false;
    renderer.setViewport(0, 0, w, h);
    renderer.setClearColor(this.prevClear, 1);
    renderer.autoClear = autoClear;
  }

  // --- Editing ---

  private snapshot(): Snapshot {
    return structuredClone({ weaponId: this.vm.activeWeaponId, profile: this.vm.restProfile, config: this.vm.config, place: this.timeline.getPlace() });
  }

  /** Call before a change: remembers it for undo, and where everything is now. */
  private beginEdit(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
    this.unsaved = true;
    this.timeline.beforePose();
    const { gun, muzzle } = this.vm.profile;
    const wrist = (side: Side): { pos: THREE.Vector3; quat: THREE.Quaternion } => {
      const out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
      this.vm.readWrist(side, out.pos, out.quat);
      return out;
    };
    const elbow = (side: Side): THREE.Vector3 => this.vm.getSolver(side)!.elbowPos.clone();
    this.proxy.updateMatrix();
    this.start = {
      gunPos: new THREE.Vector3().fromArray(gun.pos),
      gunQuat: setQuat(new THREE.Quaternion(), gun.rot),
      wrists: { R: wrist('R'), L: wrist('L') },
      elbows: { R: elbow('R'), L: elbow('L') },
      muzzle: new THREE.Vector3().fromArray(muzzle),
      proxy: this.proxy.matrix.clone(),
    };
  }

  private endEdit(): void {
    this.start = null;
    this.timeline.afterPose();
    this.attach();
    this.refresh();
  }

  /** One change from start to end, for buttons and keys. */
  private edit(change: (start: EditStart) => void): void {
    this.beginEdit();
    change(this.start!);
    if (!this.timeline.active) this.vm.applyProfile();
    this.endEdit();
  }

  private onGizmoMoved(): void {
    if (!this.start) return;
    if (this.part === 'view') {
      const { config, modelAnchor } = this.vm;
      [config.offsetX, config.offsetY, config.offsetZ] = modelAnchor.position.toArray();
      [config.rotX, config.rotY, config.rotZ] = toTriple(modelAnchor.quaternion);
      return;
    }
    if (this.part.startsWith('joint:')) {
      const name = this.part.slice(6);
      const bone = this.vm.getBone(name);
      if (bone) this.vm.profile.bones[name] = toTriple(this.vm.getRest(name)!.clone().invert().multiply(bone.quaternion));
      return;
    }
    this.proxy.updateMatrix();
    this.moveSelected(this.proxy.matrix.clone().multiply(this.start.proxy.clone().invert()));
  }

  /** Moves the selected part to where `delta` takes it from its place at the start of the edit. */
  private moveSelected(delta: THREE.Matrix4): void {
    const s = this.start!;
    const turn = new THREE.Quaternion().setFromRotationMatrix(delta);
    const { gun } = this.vm.profile;
    const side = sideOf(this.part);
    if (this.part === 'gun') {
      gun.pos = s.gunPos.clone().applyMatrix4(delta).toArray();
      gun.rot = toTriple(turn.clone().multiply(s.gunQuat));
      if (this.gunOnly) this.holdHands(s);
    } else if (this.part === 'handR' || this.part === 'handL') {
      const from = s.wrists[side];
      this.vm.writeWrist(side, from.pos.clone().applyMatrix4(delta), turn.multiply(from.quat));
    } else if (this.part === 'elbowR' || this.part === 'elbowL') {
      const point = s.elbows[side].clone().applyMatrix4(delta);
      this.vm.profile.hands[side].elbow = this.vm.getSolver(side)!.elbowAngleTowards(point, s.wrists[side].pos);
    } else if (this.part === 'muzzle') {
      const move = new THREE.Vector3().setFromMatrixPosition(delta);
      move.applyQuaternion(s.gunQuat.clone().invert()).divideScalar(gun.scale);
      this.vm.profile.muzzle = move.add(s.muzzle).toArray();
    }
    this.vm.applyProfile();
    this.refreshReach();
  }

  /** Puts both hands back where they were, after the gun moved or changed size under them. */
  private holdHands(s: EditStart): void {
    for (const side of SIDES) this.vm.writeWrist(side, s.wrists[side].pos, s.wrists[side].quat);
  }

  private setLength(meters: number): void {
    const { profile } = this.vm;
    const before = new THREE.Vector3();
    const after = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.vm.readWrist('R', before, q);
    profile.gun.scale = meters / profile.targetLength;
    // Grows around the right hand, so the grip stays in it
    this.vm.readWrist('R', after, q);
    const pos = new THREE.Vector3().fromArray(profile.gun.pos).add(before).sub(after);
    profile.gun.pos = pos.toArray();
    this.vm.applyProfile();
  }

  private getCurl(side: Side, fingers: readonly FingerId[]): number {
    let sum = 0;
    for (const f of fingers) for (const bone of FINGERS[side][f]) sum -= this.vm.profile.bones[bone]?.[0] ?? 0;
    return sum / (fingers.length * 3);
  }

  /** Curls by the difference, so joints that were posed by hand keep their shape. */
  private setCurl(side: Side, fingers: readonly FingerId[], curl: number): void {
    const diff = curl - this.getCurl(side, fingers);
    for (const f of fingers) {
      for (const bone of FINGERS[side][f]) {
        const d = this.vm.profile.bones[bone] ?? [0, 0, 0];
        this.vm.profile.bones[bone] = [d[0] - diff, d[1], d[2]];
      }
    }
    this.vm.applyProfile();
  }

  private setGrip(side: Side, id: string): void {
    const grip = GRIPS[id];
    const s = side === 'L' ? 1 : -1;
    for (const f of FINGER_IDS) {
      const curl = f === 'thumb' ? grip.thumb : f === 'index' ? grip.index : grip.rest;
      for (const bone of FINGERS[side][f]) {
        this.vm.profile.bones[bone] = f === 'thumb' ? [-curl, s * 0.14, s * 0.16] : [-curl, 0, s * -0.03];
      }
    }
  }

  private copyFingers(to: Side): void {
    const from: Side = to === 'L' ? 'R' : 'L';
    const { bones } = this.vm.profile;
    const copy = (a: string, b: string): void => {
      const d = bones[a] ?? [0, 0, 0];
      bones[b] = [d[0], -d[1], -d[2]];
    };
    for (const f of FINGER_IDS) FINGERS[from][f].forEach((bone, i) => copy(bone, FINGERS[to][f][i]));
    copy(ARM_BONES[from].palm, ARM_BONES[to].palm);
  }

  /** Left hand, palm up under the front of the gun: a starting point to adjust. */
  private putUnderBarrel(): void {
    const { profile } = this.vm;
    const { gun, hands, muzzle } = profile;
    const spot = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.vm.readWrist('R', spot, q);
    spot.addScaledVector(new THREE.Vector3(0, 0, -PALM).applyQuaternion(q), 1);
    spot.sub(new THREE.Vector3().fromArray(gun.pos)).applyQuaternion(setQuat(new THREE.Quaternion(), gun.rot).invert()).divideScalar(gun.scale);
    const z = Math.max(spot.z - 0.32 / gun.scale, muzzle[2] + 0.1 / gun.scale);
    const under = this.vm.gunUnderside(muzzle[0], z, 0.03 / gun.scale);
    // Fingers point across the gun and a little forward
    const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.9, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
    const wrist = new THREE.Vector3(muzzle[0], under - 0.03 / gun.scale, z).sub(new THREE.Vector3(0, 0, -PALM / gun.scale).applyQuaternion(rot));
    hands.L = { onGun: true, pos: wrist.toArray(), rot: toTriple(rot), elbow: 0 };
    delete profile.bones[ARM_BONES.L.palm];
    this.setGrip('L', 'support');
  }

  /** Takes over another gun's arms and hands. This gun keeps its size, and the spot its right hand holds. */
  private copyPoseFrom(id: string): void {
    const from = this.vm.getProfile(id);
    if (!from) return;
    const { profile } = this.vm;
    const gunQ = setQuat(new THREE.Quaternion(), from.gun.rot);
    const wrists = SIDES.map((side) => {
      const h = from.hands[side];
      const pos = new THREE.Vector3().fromArray(h.pos);
      const quat = setQuat(new THREE.Quaternion(), h.rot);
      if (h.onGun) {
        pos.multiplyScalar(from.gun.scale).applyQuaternion(gunQ).add(new THREE.Vector3().fromArray(from.gun.pos));
        quat.premultiply(gunQ);
      }
      return { side, pos, quat };
    });
    const grip = new THREE.Vector3().fromArray(profile.hands.R.pos).multiplyScalar(profile.gun.scale).applyQuaternion(gunQ);
    const heldHere = profile.hands.R.onGun && from.hands.R.onGun;
    profile.gun.rot = [...from.gun.rot];
    profile.gun.pos = heldHere ? wrists[0].pos.clone().sub(grip).toArray() : [...from.gun.pos];
    profile.bones = structuredClone(from.bones);
    profile.hands = structuredClone(from.hands);
    for (const w of wrists) this.vm.writeWrist(w.side, w.pos, w.quat);
  }

  private setOnGun(side: Side, on: boolean): void {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    this.vm.readWrist(side, pos, quat);
    this.vm.profile.hands[side].onGun = on;
    this.vm.writeWrist(side, pos, quat);
  }

  /** The left hand is posed at the front of the gun, but not set to hold it. */
  private leftHandIsLoose(): boolean {
    const { gun, hands, muzzle } = this.vm.restProfile;
    if (hands.L.onGun) return false;
    const gunQ = setQuat(new THREE.Quaternion(), gun.rot);
    const wrist = new THREE.Vector3().fromArray(hands.L.pos).sub(new THREE.Vector3().fromArray(gun.pos)).applyQuaternion(gunQ.invert());
    const front = muzzle[2] * gun.scale;
    return wrist.z > front && wrist.z < front + 1.2 && Math.hypot(wrist.x - muzzle[0] * gun.scale, wrist.y - muzzle[1] * gun.scale) < 0.3;
  }

  /** At rest, not at the playhead: the left hand keeps its place, but on the gun. */
  private holdLeft(): void {
    const animating = this.timeline.active;
    this.setAnimating(false);
    this.edit(() => this.setOnGun('L', true));
    this.setAnimating(animating);
  }

  private restore(s: Snapshot): void {
    this.vm.setProfile(s.weaponId, s.profile);
    Object.assign(this.vm.config, s.config);
    this.vm.applyConfig();
    if (s.weaponId !== this.vm.activeWeaponId) this.vm.switchWeapon(s.weaponId);
    else this.vm.applyProfile();
    this.unsaved = true;
    this.timeline.reset(s.place);
    this.attach();
    this.refresh();
  }

  private undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restore(s);
  }

  private redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restore(s);
  }

  private async save(): Promise<void> {
    const data = this.vm.exportFullRig();
    const btn = this.panel.querySelector<HTMLButtonElement>('[data-do="save"]')!;
    try {
      const res = await fetch('/__rig-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.saved = structuredClone(data.weapons);
      this.unsaved = false;
      btn.textContent = 'Saved';
    } catch (err) {
      console.error('[RigStudio] Save failed:', err);
      btn.textContent = 'Save failed';
    }
    window.setTimeout(() => this.refresh(), 1400);
  }

  // --- Selecting and moving with the mouse ---

  private select(part: Part): void {
    this.part = part;
    if (part.startsWith('joint:')) this.mode = 'rotate';
    else if (part.startsWith('elbow') || part === 'muzzle') this.mode = 'translate';
    this.attach();
    this.refresh();
  }

  private hideTip(): void {
    this.tipEl.classList.remove('active');
    this.dom.style.cursor = '';
  }

  private setMode(mode: 'translate' | 'rotate'): void {
    if (this.part.startsWith('joint:') || this.part.startsWith('elbow') || this.part === 'muzzle') return;
    this.mode = mode;
    this.attach();
    this.refresh();
  }

  /** Puts the handles on the selected part. */
  private attach(): void {
    if (!this.active) return;
    this.gizmo.setMode(this.mode);
    this.gizmo.setSpace('local');
    if (this.part === 'view') {
      this.gizmo.attach(this.vm.modelAnchor);
      return;
    }
    if (this.part.startsWith('joint:')) {
      const bone = this.vm.getBone(this.part.slice(6));
      if (bone) this.gizmo.attach(bone);
      return;
    }
    const { gun, muzzle, hands } = this.vm.profile;
    const side = sideOf(this.part);
    const gunQ = setQuat(new THREE.Quaternion(), gun.rot);
    if (this.axes === 'gun') this.proxy.quaternion.copy(gunQ);
    else this.proxy.quaternion.copy(this.vm.modelAnchor.quaternion).invert();
    const q = new THREE.Quaternion();
    if (this.part === 'muzzle') {
      this.proxy.position.fromArray(muzzle).multiplyScalar(gun.scale).applyQuaternion(gunQ).add(new THREE.Vector3().fromArray(gun.pos));
    } else if (this.part.startsWith('elbow')) {
      const solver = this.vm.getSolver(side);
      if (solver) this.proxy.position.copy(solver.elbowPos);
    } else if (this.part === 'gun' && !hands.R.onGun) {
      this.proxy.position.fromArray(gun.pos);
    } else {
      // The gun turns around the hand that holds it, and a hand around its own palm
      this.vm.readWrist(side, this.proxy.position, q);
      this.proxy.position.add(new THREE.Vector3(0, 0, -PALM).applyQuaternion(q));
    }
    if (this.part === 'gun') this.keepInView(gunQ);
    this.gizmo.attach(this.proxy);
  }

  /** Slides the gun's handles up the barrel when the grip is off screen. */
  private keepInView(gunQ: THREE.Quaternion): void {
    const { gun, muzzle } = this.vm.profile;
    const from = this.proxy.position.clone();
    const to = new THREE.Vector3().fromArray(muzzle).multiplyScalar(gun.scale).applyQuaternion(gunQ).add(new THREE.Vector3().fromArray(gun.pos));
    const seen = new THREE.Vector3();
    this.mainCamera.updateWorldMatrix(true, false);
    for (let t = 0; t <= 1; t += 0.05) {
      this.proxy.position.lerpVectors(from, to, t);
      this.vm.modelAnchor.localToWorld(seen.copy(this.proxy.position)).project(this.mainCamera);
      if (seen.z < 1 && Math.abs(seen.x) < 0.8 && Math.abs(seen.y) < 0.7) return;
    }
    this.proxy.position.copy(from);
  }

  private get mainCamera(): THREE.PerspectiveCamera {
    return this.sideMain ? this.orbitCamera : this.vm.camera;
  }

  private overInset(e: MouseEvent): boolean {
    if (this.gameLook) return false;
    const r = this.insetEl.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  private aim(e: MouseEvent): void {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.mainCamera);
  }

  private pick(e: MouseEvent): { part: Part; joint: Part | null; point: THREE.Vector3 } | null {
    this.aim(e);
    this.vm.scene.updateMatrixWorld();
    for (const hit of this.raycaster.intersectObjects(this.vm.pickables(), true)) {
      const mesh = hit.object as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || !hit.face) return { part: 'gun', joint: null, point: hit.point };
      // The bone with the biggest say over the spot that was hit
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      let best = 0;
      for (let i = 1; i < 4; i++) if (skinWeight.getComponent(hit.face.a, i) > skinWeight.getComponent(hit.face.a, best)) best = i;
      const bone = mesh.skeleton.bones[skinIndex.getComponent(hit.face.a, best)]?.name ?? '';
      const side: Side = bone.startsWith('L_') ? 'L' : 'R';
      if (bone === ARM_BONES[side].arm || bone === ARM_BONES[side].elbow) return { part: `elbow${side}`, joint: null, point: hit.point };
      const finger = FINGER_IDS.find((f) => FINGERS[side][f].includes(bone));
      return { part: `hand${side}`, joint: finger ? `joint:${bone}` : null, point: hit.point };
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.active || this.busy) return;
    const inset = this.overInset(e);
    // Turning the side view: anywhere in it that is not a part or a handle
    this.orbit.enabled = this.sideMain ? !inset && !this.gizmo.axis : inset;
    this.gizmo.enabled = !inset && !this.gameLook;
    if (inset || e.button !== 0 || (this.gizmo.enabled && this.gizmo.axis)) return;
    this.hideTip();
    const hit = this.pick(e);
    if (!hit) return;
    this.orbit.enabled = false;
    const keepJoint = this.part.startsWith('joint:') && this.part === hit.joint;
    if (keepJoint) return;
    this.select(hit.part);
    const normal = this.mainCamera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    this.drag = { from: hit.point, plane, depth: 0, x: e.clientX, y: e.clientY, moved: false, last: hit.point.clone() };
    this.dom.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.active) return;
    if (this.drag) {
      e.stopImmediatePropagation();
      if (!this.drag.moved) {
        if (Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) < 4) return;
        this.drag.moved = true;
        this.beginEdit();
      }
      this.aim(e);
      const at = this.raycaster.ray.intersectPlane(this.drag.plane, new THREE.Vector3());
      if (at) this.drag.last = at;
      this.applyDrag();
      return;
    }
    if (e.buttons) return;
    const inset = this.overInset(e);
    this.orbit.enabled = this.sideMain ? !inset : inset;
    this.gizmo.enabled = !inset && !this.gameLook;
    // Finding what is under the mouse goes through every triangle of the arms, so not on every move
    const now = performance.now();
    if (now - this.lastHover < 70) return;
    this.lastHover = now;
    const hit = inset || this.busy || (this.gizmo.enabled && this.gizmo.axis) ? null : this.pick(e);
    this.dom.style.cursor = hit ? 'grab' : '';
    this.tipEl.classList.toggle('active', hit !== null);
    if (hit) {
      this.tipEl.textContent = this.partLabel(hit.part);
      this.tipEl.style.transform = `translate(${e.clientX + 16}px, ${e.clientY + 14}px)`;
    }
  };

  private applyDrag(): void {
    const { vm, drag } = this;
    if (!drag) return;
    const to = drag.last.clone().addScaledVector(drag.plane.normal, drag.depth);
    const move = vm.modelAnchor.worldToLocal(to).sub(vm.modelAnchor.worldToLocal(drag.from.clone()));
    this.moveSelected(new THREE.Matrix4().makeTranslation(move));
    this.attach();
  }

  private onPointerUp = (): void => this.endDrag();

  private endDrag(): void {
    const moved = this.drag?.moved;
    this.drag = null;
    if (moved) this.endEdit();
  }

  /** While dragging, the wheel moves the part away or closer. */
  private onWheel = (e: WheelEvent): void => {
    if (!this.active || !this.drag) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!this.drag.moved) {
      this.drag.moved = true;
      this.beginEdit();
    }
    this.drag.depth -= Math.sign(e.deltaY) * (e.shiftKey ? 0.002 : 0.01);
    this.applyDrag();
  };

  private onDoubleClick = (e: MouseEvent): void => {
    if (!this.active || this.busy || this.overInset(e)) return;
    const hit = this.pick(e);
    if (hit?.joint) this.select(hit.joint);
  };

  private nudge(right: number, up: number, away: number, big: boolean): void {
    if (this.part === 'view') return;
    const joint = this.part.startsWith('joint:');
    const camQ = this.mainCamera.getWorldQuaternion(new THREE.Quaternion()).premultiply(this.vm.modelAnchor.getWorldQuaternion(new THREE.Quaternion()).invert());
    this.edit((s) => {
      if (joint) {
        const step = (big ? 5 : 1) * THREE.MathUtils.DEG2RAD;
        const name = this.part.slice(6);
        const d = this.vm.profile.bones[name] ?? [0, 0, 0];
        this.vm.profile.bones[name] = [d[0] + up * step, d[1] + right * step, d[2] + away * step];
        return;
      }
      const delta = new THREE.Matrix4();
      if (this.mode === 'rotate') {
        const axis = new THREE.Vector3(-up, right, away).applyQuaternion(camQ);
        const pivot = new THREE.Vector3().setFromMatrixPosition(s.proxy);
        delta.makeRotationAxis(axis, (big ? 5 : 1) * THREE.MathUtils.DEG2RAD);
        delta.premultiply(new THREE.Matrix4().makeTranslation(pivot)).multiply(new THREE.Matrix4().makeTranslation(pivot.negate()));
      } else {
        const move = new THREE.Vector3(right, up, -away).multiplyScalar(big ? 0.01 : 0.001).applyQuaternion(camQ);
        delta.makeTranslation(move);
      }
      this.moveSelected(delta);
    });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const el = e.target;
    if ((el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'checkbox') || el instanceof HTMLSelectElement) return;
    if (e.code === 'F3') {
      e.preventDefault();
      this.setActive(!this.active);
      return;
    }
    if (!this.active || this.drag || this.gizmo.dragging) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      this.setAnimating(!this.timeline.active);
      return;
    }
    if (this.timeline.active && this.timeline.onKey(e)) {
      e.preventDefault();
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) {
      if (e.code === 'KeyZ' && !e.shiftKey) this.undo();
      else if (e.code === 'KeyY' || e.code === 'KeyZ') this.redo();
      else if (e.code === 'KeyS') void this.save();
      else return;
      e.preventDefault();
      return;
    }
    const pick = PARTS.find((p) => e.code === `Digit${p.key}`);
    if (pick) {
      if (!this.timeline.active || pick.id !== 'muzzle') this.select(pick.id);
    }
    else if (e.code === 'KeyW') this.setMode('translate');
    else if (e.code === 'KeyE') this.setMode('rotate');
    else if (e.code === 'KeyG') this.gunOnly = !this.gunOnly;
    else if (e.code === 'KeyV') this.swapViews();
    else if (e.code === 'KeyL') this.setGameLook(!this.gameLook);
    else if (e.code === 'KeyZ') this.frameSideView();
    else if (e.code === 'ArrowLeft') this.nudge(-1, 0, 0, e.shiftKey);
    else if (e.code === 'ArrowRight') this.nudge(1, 0, 0, e.shiftKey);
    else if (e.code === 'ArrowUp') this.nudge(0, 1, 0, e.shiftKey);
    else if (e.code === 'ArrowDown') this.nudge(0, -1, 0, e.shiftKey);
    else if (e.code === 'PageUp') this.nudge(0, 0, 1, e.shiftKey);
    else if (e.code === 'PageDown') this.nudge(0, 0, -1, e.shiftKey);
    else return;
    e.preventDefault();
    this.refresh();
  };

  // --- Views ---

  /** Between posing the gun at rest and posing it along the timeline. */
  private setAnimating(on: boolean): void {
    if (on === this.timeline.active) return;
    if (on && (this.part === 'muzzle' || this.part === 'view')) this.part = 'gun';
    this.timeline.setActive(on);
    this.applyViews();
    this.attach();
    this.refresh();
  }

  private swapViews(): void {
    if (this.gameLook) return;
    this.sideMain = !this.sideMain;
    this.applyViews();
    this.refresh();
  }

  private setGameLook(on: boolean): void {
    this.gameLook = on;
    if (on) this.sideMain = false;
    this.applyViews();
    this.refresh();
  }

  private applyViews(): void {
    this.hideTip();
    this.gizmo.camera = this.mainCamera;
    this.orbit.enabled = false;
    this.gizmo.enabled = !this.gameLook;
    this.insetEl.classList.toggle('active', this.active && !this.gameLook);
    this.insetEl.textContent = this.sideMain ? "Player's view" : 'Side view: drag to turn, wheel to zoom';
    this.placeInset();
    this.vm.camera.clearViewOffset();
    this.orbitCamera.clearViewOffset();
    if (this.active && this.timeline.active) {
      // The timeline covers the bottom, where the gun is: slide the picture up by its height
      const { width: w, height: h } = this;
      this.mainCamera.setViewOffset(w, h, 0, this.sideMain ? DOCK / 2 : DOCK, w, h);
    }
  }

  private placeInset(): void {
    this.insetEl.style.width = `${Math.round(this.width * INSET)}px`;
    this.insetEl.style.height = `${Math.round(this.height * INSET)}px`;
    this.insetEl.style.top = `${INSET_MARGIN}px`;
    this.insetEl.style.right = `${INSET_MARGIN}px`;
  }

  /** Looks at the gun from the player's left. */
  private frameSideView(): void {
    this.proxy.updateWorldMatrix(true, false);
    this.proxy.getWorldPosition(this.orbit.target);
    this.orbit.target.z -= 0.12;
    this.orbitCamera.position.copy(this.orbit.target).add(new THREE.Vector3(-1.35, 0.3, 0.25));
    this.orbit.update();
  }

  private createEyeMarker(): THREE.Object3D {
    const cone = new THREE.ConeGeometry(0.05, 0.09, 4, 1, true).rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
    const eye = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffd066, wireframe: true }));
    eye.position.z = -0.045;
    eye.visible = false;
    return eye;
  }

  // --- Panel ---

  private partLabel(part: Part): string {
    if (part === 'view') return 'Whole view';
    if (!part.startsWith('joint:')) return PARTS.find((p) => p.id === part)!.label;
    const bone = part.slice(6);
    const side = sideOf(part);
    const finger = FINGER_IDS.find((f) => FINGERS[side][f].includes(bone));
    if (!finger) return `${side === 'L' ? 'Left' : 'Right'} palm`;
    return `${side === 'L' ? 'Left' : 'Right'} ${FINGER_LABELS[finger].toLowerCase()}, ${JOINT_LABELS[FINGERS[side][finger].indexOf(bone)]}`;
  }

  private createPanel(): HTMLElement {
    const slider = (id: string, label: string, min: number, max: number, step: number): string =>
      `<label class="rs-slider"><span>${label}</span><input type="range" data-slide="${id}" min="${min}" max="${max}" step="${step}"><b></b></label>`;
    const el = document.createElement('div');
    el.id = 'rig-studio';
    el.innerHTML = `
      <header><b>Rig Studio</b><button data-do="exit" title="F3">Close</button></header>
      <div class="rs-row"><select data-pick="gun" title="Which gun to pose"></select></div>
      <div class="rs-row"><button data-do="undo" title="Ctrl+Z">Undo</button><button data-do="redo" title="Ctrl+Y">Redo</button><button data-do="save" class="rs-main" title="Ctrl+S">Save</button></div>

      <div class="rs-row rs-tabs"><button data-tab="pose" title="How the gun is held">Pose</button><button data-tab="animate" title="Tab: fire, reload, melee and equip">Animate</button></div>
      <p data-el="loose">The left hand is not set to hold the gun, so it stays behind when the gun moves. <button data-do="holdLeft">Make it hold</button></p>

      <h4>Move</h4>
      <div class="rs-parts">${PARTS.map((p) => `<button data-part="${p.id}"><kbd>${p.key}</kbd>${p.label}</button>`).join('')}</div>
      <div class="rs-row"><button data-mode="translate"><kbd>W</kbd>Move</button><button data-mode="rotate"><kbd>E</kbd>Turn</button></div>
      <div class="rs-row"><button data-axes="gun" title="Handles line up with the barrel">Along the gun</button><button data-axes="view" title="Handles line up with the player's view">Along the view</button></div>

      <section>
        <h4 data-el="title"></h4>
        <p data-el="reach">Too far for this arm, so the end of the sleeve may show. Pull the gun closer (drag it and use the wheel).</p>
        <div data-for="gun">
          <label class="rs-check"><input type="checkbox" data-check="gunOnly"><span><kbd>G</kbd>Move the gun without the hands</span></label>
          <div data-pose>${slider('length', 'Length', 0.2, 2, 0.005)}
          <div class="rs-row"><select data-pick="copy"></select></div>
          <div class="rs-row"><button data-do="turnModel" title="For a model whose barrel points the wrong way">Turn model 90°</button><button data-do="revert" title="The pose only. Animations stay">Back to saved</button></div></div>
        </div>
        <div data-for="hand">
          <label class="rs-check"><input type="checkbox" data-check="onGun"><span>Holds the gun</span></label>
          <div class="rs-row" data-for="handL"><button data-do="under">Put it under the barrel</button></div>
          <div class="rs-grips">${Object.entries(GRIPS).map(([id, g]) => `<button data-grip="${id}">${g.label}</button>`).join('')}</div>
          ${slider('curl:all', 'All fingers', -0.6, 1.5, 0.01)}
          ${FINGER_IDS.map((f) => slider(`curl:${f}`, FINGER_LABELS[f], -0.6, 1.5, 0.01)).join('')}
          ${slider('elbow', 'Elbow', -3.14, 3.14, 0.02)}
          <div class="rs-row"><button data-do="copyFingers"></button></div>
          <div class="rs-row"><select data-pick="joint"></select></div>
        </div>
        <div data-for="elbow">${slider('elbow', 'Swing', -3.14, 3.14, 0.02)}</div>
        <div data-for="joint"><p>Drag a ring to bend this joint.</p><div class="rs-row"><button data-do="resetJoint">Reset this joint</button><button data-do="backToHand">Whole hand</button></div></div>
        <div data-for="muzzle"><p>Where the flash and the bullets start.</p></div>
        <div data-for="view"><p>Moves arms and gun together, for every gun.</p></div>
      </section>

      <div data-pose><h4>Try it</h4>
      <div class="rs-row"><button data-do="fire">Fire</button><button data-do="reload">Reload</button><button data-do="melee">Melee</button><button data-do="equip">Equip</button></div>
      <label class="rs-check"><input type="checkbox" data-check="slow"><span>Slow motion</span></label></div>
      <h4>View</h4>
      <div class="rs-row"><button data-do="swap"><kbd>V</kbd>Swap views</button><button data-do="look"><kbd>L</kbd>Game look</button></div>

      <div data-pose><h4>Every gun</h4>
      ${slider('fov', 'Field of view', 35, 100, 1)}
      <div class="rs-row"><button data-part="view">Move the whole view</button></div></div>

      <footer>Drag a part to move it; the wheel moves it nearer or further. Double-click a finger to bend one joint. Arrow keys and PgUp/PgDn move 1 mm, with Shift 1 cm. <kbd>Z</kbd> frames the side view.</footer>`;

    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      const { part, mode, axes, grip, tab } = b.dataset;
      if (tab) this.setAnimating(tab === 'animate');
      else if (part) this.select(part as Part);
      else if (mode) this.setMode(mode as 'translate' | 'rotate');
      else if (axes) {
        this.axes = axes as 'gun' | 'view';
        this.attach();
      } else if (grip) this.edit(() => this.setGrip(sideOf(this.part), grip));
      else if (b.dataset.do) this.doAction(b.dataset.do);
      b.blur(); // or the next space or arrow key goes to the button
      this.refresh();
    });
    el.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      if (!input.dataset.slide) return;
      if (this.sliderHeld !== input) {
        this.sliderHeld = input;
        this.beginEdit();
      }
      this.slide(input.dataset.slide, input.valueAsNumber);
      this.refresh();
    });
    el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement | HTMLSelectElement;
      const { slide, check, pick } = input.dataset;
      if (slide) {
        this.sliderHeld = null;
        this.endEdit();
      } else if (check) {
        const on = (input as HTMLInputElement).checked;
        if (check === 'gunOnly') this.gunOnly = on;
        else if (check === 'slow') this.vm.slowMo = on;
        else this.edit(() => this.setOnGun(sideOf(this.part), on));
      } else if (pick === 'gun' && input.value) {
        this.vm.switchWeapon(input.value);
        this.timeline.reset({ ...this.timeline.getPlace(), t: 0 });
        this.select(this.part);
      } else if (pick === 'copy' && input.value) this.edit(() => this.copyPoseFrom(input.value));
      else if (pick === 'joint' && input.value) this.select(input.value as Part);
      input.blur();
      this.refresh();
    });
    return el;
  }

  private slide(id: string, value: number): void {
    const side = sideOf(this.part);
    if (id === 'length') this.setLength(value);
    else if (id === 'elbow') {
      this.vm.profile.hands[side].elbow = value;
      this.vm.applyProfile();
    } else if (id === 'fov') {
      this.vm.config.fov = value;
      this.vm.applyConfig();
    } else if (id === 'curl:all') this.setCurl(side, ['index', 'middle', 'ring', 'pinky'], value);
    else this.setCurl(side, [id.slice(5) as FingerId], value);
    this.attach();
  }

  private doAction(id: string): void {
    const side = sideOf(this.part);
    if (id === 'exit') this.setActive(false);
    else if (id === 'undo') this.undo();
    else if (id === 'redo') this.redo();
    else if (id === 'save') void this.save();
    else if (id === 'fire') {
      const { seconds, kick } = this.game(this.vm.activeWeaponId, 'fire');
      this.vm.playFire(undefined, seconds, kick);
    } else if (id === 'reload') this.vm.playReload(undefined, this.game(this.vm.activeWeaponId, 'reload').seconds);
    else if (id === 'melee') this.vm.playMelee();
    else if (id === 'equip') this.vm.playEquip();
    else if (id === 'holdLeft') this.holdLeft();
    else if (id === 'swap') this.swapViews();
    else if (id === 'look') this.setGameLook(!this.gameLook);
    else if (id === 'under') this.edit(() => this.putUnderBarrel());
    else if (id === 'copyFingers') this.edit(() => this.copyFingers(side));
    else if (id === 'backToHand') this.select(`hand${side}`);
    else if (id === 'resetJoint') {
      this.edit(() => {
        delete this.vm.profile.bones[this.part.slice(6)];
      });
    } else if (id === 'turnModel') {
      this.edit(() => this.vm.turnModel());
    } else if (id === 'revert') {
      const saved = this.saved[this.vm.activeWeaponId];
      if (saved) this.edit(() => this.vm.setProfile(this.vm.activeWeaponId, { ...structuredClone(saved), clips: this.vm.restProfile.clips }));
    }
  }

  private async refreshGuns(): Promise<void> {
    const ids = new Set(this.vm.getWeaponIds());
    try {
      const res = await fetch('/__models');
      if (res.ok) for (const m of ((await res.json()) as { models?: Array<{ id: string }> }).models ?? []) ids.add(m.id);
    } catch {
      // Not on the dev server: only the guns already in the file
    }
    const nice = (id: string): string => id.replace(/_/g, ' ');
    const list = [...ids].sort();
    const pick = this.panel.querySelector<HTMLSelectElement>('[data-pick="gun"]')!;
    pick.innerHTML = list.map((id) => `<option value="${id}">${nice(id)}</option>`).join('');
    const copy = this.panel.querySelector<HTMLSelectElement>('[data-pick="copy"]')!;
    copy.innerHTML = `<option value="">Copy the pose of…</option>${this.vm.getWeaponIds().map((id) => `<option value="${id}">${nice(id)}</option>`).join('')}`;
    this.refresh();
  }

  private refreshReach(): void {
    const reach = this.panel.querySelector<HTMLElement>('[data-el="reach"]')!;
    const side = sideOf(this.part);
    const far = (this.vm.getSolver(side)?.stretch ?? 0) > 0.01 || (this.part === 'gun' && (this.vm.getSolver('L')?.stretch ?? 0) > 0.01);
    reach.hidden = !far || this.part === 'muzzle' || this.part === 'view';
  }

  /** Brings every control in line with the pose. */
  private refresh(): void {
    const { panel, part, vm } = this;
    const side = sideOf(part);
    const kind = part.startsWith('joint:') ? 'joint' : part.startsWith('hand') ? 'hand' : part.startsWith('elbow') ? 'elbow' : part;
    const animating = this.timeline.active;
    panel.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', (b.dataset.tab === 'animate') === animating));
    panel.querySelectorAll<HTMLElement>('[data-pose]').forEach((el) => (el.hidden = animating));
    panel.querySelector<HTMLElement>('[data-el="loose"]')!.hidden = !animating || !this.leftHandIsLoose();
    panel.querySelector<HTMLElement>('.rs-parts [data-part="muzzle"]')!.hidden = animating;
    const fixedMode = kind === 'joint' || kind === 'elbow' || kind === 'muzzle';
    panel.querySelectorAll<HTMLElement>('[data-for]').forEach((el) => {
      const want = el.dataset.for!;
      el.hidden = want !== kind && want !== part;
    });
    panel.querySelectorAll<HTMLElement>('[data-part]').forEach((b) => b.classList.toggle('on', b.dataset.part === part));
    panel.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
      b.classList.toggle('on', b.dataset.mode === this.mode);
      b.disabled = fixedMode && b.dataset.mode !== this.mode;
    });
    panel.querySelectorAll<HTMLElement>('[data-axes]').forEach((b) => b.classList.toggle('on', b.dataset.axes === this.axes));
    panel.querySelector('[data-el="title"]')!.textContent = this.partLabel(part);
    panel.querySelector('[data-do="copyFingers"]')!.textContent = `Copy fingers from the ${side === 'L' ? 'right' : 'left'} hand`;
    panel.querySelector('[data-do="look"]')!.classList.toggle('on', this.gameLook);
    panel.querySelector<HTMLButtonElement>('[data-do="undo"]')!.disabled = this.undoStack.length === 0;
    panel.querySelector<HTMLButtonElement>('[data-do="redo"]')!.disabled = this.redoStack.length === 0;
    panel.querySelector('[data-do="save"]')!.textContent = this.unsaved ? 'Save *' : 'Save';
    panel.querySelector<HTMLInputElement>('[data-check="gunOnly"]')!.checked = this.gunOnly;
    panel.querySelector<HTMLInputElement>('[data-check="slow"]')!.checked = vm.slowMo;
    panel.querySelector<HTMLInputElement>('[data-check="onGun"]')!.checked = vm.profile.hands[side].onGun;
    panel.querySelector<HTMLSelectElement>('[data-pick="gun"]')!.value = vm.activeWeaponId;
    panel.querySelector<HTMLSelectElement>('[data-pick="copy"]')!.value = '';
    panel.querySelector<HTMLSelectElement>('[data-pick="joint"]')!.innerHTML = `<option value="">Bend one joint…</option><option value="joint:${ARM_BONES[side].palm}">Palm</option>${FINGER_IDS.map(
      (f) => FINGERS[side][f].map((bone, i) => `<option value="joint:${bone}">${FINGER_LABELS[f]}, ${JOINT_LABELS[i]}</option>`).join('')
    ).join('')}`;
    panel.querySelectorAll<HTMLInputElement>('[data-slide]').forEach((input) => {
      const id = input.dataset.slide!;
      const deg = id !== 'length' && id !== 'fov';
      const v = id === 'length' ? vm.profile.gun.scale * vm.profile.targetLength
        : id === 'fov' ? vm.config.fov
        : id === 'elbow' ? vm.profile.hands[side].elbow
        : this.getCurl(side, id === 'curl:all' ? ['index', 'middle', 'ring', 'pinky'] : [id.slice(5) as FingerId]);
      if (input !== this.sliderHeld) input.value = String(v);
      input.nextElementSibling!.textContent = deg ? `${Math.round(v * THREE.MathUtils.RAD2DEG)}°` : id === 'fov' ? `${v.toFixed(0)}°` : `${v.toFixed(2)} m`;
    });
    this.refreshReach();
    this.timeline.refreshControls();
  }
}
