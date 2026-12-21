import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { DEFAULT_WEAPON_FIT, PoseSlotId, SavedRigData, ViewmodelSystem } from './viewmodel';

const POSE_SLOTS: Array<{ id: PoseSlotId; label: string }> = [
  { id: 'idle', label: 'idle' },
  { id: 'fire_peak', label: 'fire_peak' },
  { id: 'reload_mid', label: 'reload_mid' },
  { id: 'melee_peak', label: 'melee_peak' },
];

type GizmoMode = 'translate' | 'rotate' | 'scale';
export type StudioViewMode = 'split' | 'orbit' | 'fps';
type HandPresetId = 'open' | 'relaxed' | 'pistol' | 'trigger' | 'fist';

interface JointGroup {
  label: string;
  items: Array<{ id: string; label: string }>;
}

const JOINT_GROUPS: JointGroup[] = [
  {
    label: 'Rig & Weapon',
    items: [
      { id: 'armsRoot', label: 'Arms Root (Framing)' },
      { id: 'gun', label: 'Gun Mesh' },
      { id: 'muzzle', label: 'Muzzle Tip (M)' },
    ],
  },
  {
    label: 'Right Arm',
    items: [
      { id: 'R_arm_024', label: 'R Shoulder' },
      { id: 'R_elbow_025', label: 'R Elbow' },
      { id: 'R_wrist_026', label: 'R Wrist' },
      { id: 'R_palm_039', label: 'R Palm' },
    ],
  },
  {
    label: 'Right Fingers',
    items: [
      { id: 'R_thumb1_027', label: 'R Thumb 1' }, { id: 'R_thumb2_028', label: 'R Thumb 2' }, { id: 'R_thumb3_029', label: 'R Thumb 3' },
      { id: 'R_point1_031', label: 'R Index 1' }, { id: 'R_point2_032', label: 'R Index 2' }, { id: 'R_point3_033', label: 'R Index 3' },
      { id: 'R_middle1_035', label: 'R Middle 1' }, { id: 'R_middle2_036', label: 'R Middle 2' }, { id: 'R_middle3_037', label: 'R Middle 3' },
      { id: 'R_ring1_040', label: 'R Ring 1' }, { id: 'R_ring2_041', label: 'R Ring 2' }, { id: 'R_ring3_042', label: 'R Ring 3' },
      { id: 'R_pink1_044', label: 'R Pinky 1' }, { id: 'R_pink2_045', label: 'R Pinky 2' }, { id: 'R_pink3_046', label: 'R Pinky 3' },
    ],
  },
  {
    label: 'Left Arm',
    items: [
      { id: 'L_arm_01', label: 'L Shoulder' },
      { id: 'L_elbow_02', label: 'L Elbow' },
      { id: 'L_wrist_03', label: 'L Wrist' },
      { id: 'L_palm_015', label: 'L Palm' },
    ],
  },
  {
    label: 'Left Fingers',
    items: [
      { id: 'L_thumb1_04', label: 'L Thumb 1' }, { id: 'L_thumb2_05', label: 'L Thumb 2' }, { id: 'L_thumb3_06', label: 'L Thumb 3' },
      { id: 'L_point1_08', label: 'L Index 1' }, { id: 'L_point2_09', label: 'L Index 2' }, { id: 'L_point3_010', label: 'L Index 3' },
      { id: 'L_middle1_012', label: 'L Middle 1' }, { id: 'L_middle2_013', label: 'L Middle 2' }, { id: 'L_middle3_00', label: 'L Middle 3' },
      { id: 'L_ring1_016', label: 'L Ring 1' }, { id: 'L_ring2_017', label: 'L Ring 2' }, { id: 'L_ring3_018', label: 'L Ring 3' },
      { id: 'L_pink1_020', label: 'L Pinky 1' }, { id: 'L_pink2_021', label: 'L Pinky 2' }, { id: 'L_pink3_022', label: 'L Pinky 3' },
    ],
  },
];

const HAND_BONES = {
  R: {
    thumb: ['R_thumb1_027', 'R_thumb2_028', 'R_thumb3_029'],
    index: ['R_point1_031', 'R_point2_032', 'R_point3_033'],
    grip: [
      'R_middle1_035', 'R_middle2_036', 'R_middle3_037',
      'R_ring1_040', 'R_ring2_041', 'R_ring3_042',
      'R_pink1_044', 'R_pink2_045', 'R_pink3_046',
    ],
  },
  L: {
    thumb: ['L_thumb1_04', 'L_thumb2_05', 'L_thumb3_06'],
    index: ['L_point1_08', 'L_point2_09', 'L_point3_010'],
    grip: [
      'L_middle1_012', 'L_middle2_013', 'L_middle3_00',
      'L_ring1_016', 'L_ring2_017', 'L_ring3_018',
      'L_pink1_020', 'L_pink2_021', 'L_pink3_022',
    ],
  },
};

const HAND_PRESET_CURL: Record<HandPresetId, { thumb: number; index: number; grip: number }> = {
  open: { thumb: 0.0, index: 0.0, grip: 0.0 },
  relaxed: { thumb: 0.14, index: 0.22, grip: 0.28 },
  pistol: { thumb: 0.38, index: 0.34, grip: 0.92 },
  trigger: { thumb: 0.42, index: 0.62, grip: 0.96 },
  fist: { thumb: 0.62, index: 1.05, grip: 1.08 },
};

const VIEW_MODE_LABELS: Record<StudioViewMode, string> = {
  split: 'V: Split',
  orbit: 'V: Orbit',
  fps: 'V: 1st-Person',
};

const STUDIO_BG = new THREE.Color(0x111014);
const MAX_HISTORY = 60;

/**
 * Interactive 3D Viewmodel Studio (`F3`):
 * - Default **50/50 Split View**: Orbit + 3D gizmos on left, live 1st-Person preview on right.
 * - Full skeleton Joint Picker dropdown (Gun + shoulders, elbows, wrists, palms, ALL finger joints).
 * - One-click Hand Pose Presets (Open / Relaxed / Pistol Grip / Trigger / Fist) per hand.
 * - `Ctrl+Z` / `Ctrl+Shift+Z` Undo/Redo stack + Reset Selected Joint (`Backspace`).
 * - Direct `Save` to `src/player/savedRig.json` + `Copy All`.
 */
export class RigStudio {
  public active = false;
  public viewMode: StudioViewMode = 'split';
  public readonly orbitCamera: THREE.PerspectiveCamera;

  private readonly viewmodel: ViewmodelSystem;
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  private readonly gizmoHelper: THREE.Object3D;
  private readonly gridHelper: THREE.GridHelper;
  private readonly playerHelperGroup: THREE.Group;
  private readonly pillEl: HTMLElement;
  private readonly splitOverlayEl: HTMLElement;
  private readonly weaponSelectEl: HTMLSelectElement;
  private readonly poseSelectEl: HTMLSelectElement;
  private readonly jointSelectEl: HTMLSelectElement;
  private readonly presetSelectEl: HTMLSelectElement;
  private readonly undoBtnEl: HTMLButtonElement;
  private readonly redoBtnEl: HTMLButtonElement;
  private readonly slowMoBtnEl: HTMLButtonElement;

  private activePoseSlot: PoseSlotId = 'idle';

  private targetId = 'gun';
  private gizmoMode: GizmoMode = 'translate';
  private gizmoSpace: 'local' | 'world' = 'local';
  private onToggleCallback?: (active: boolean) => void;
  private fullWidth = window.innerWidth;
  private fullHeight = window.innerHeight;

  // Undo / Redo history stack
  private undoStack: SavedRigData[] = [];
  private redoStack: SavedRigData[] = [];

  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly prevBg = new THREE.Color();

  constructor(
    viewmodel: ViewmodelSystem,
    domElement: HTMLElement,
    aspect: number,
    onToggle?: (active: boolean) => void
  ) {
    this.viewmodel = viewmodel;
    this.onToggleCallback = onToggle;

    this.orbitCamera = new THREE.PerspectiveCamera(45, aspect, 0.02, 40);
    this.orbitCamera.position.set(1.3, 0.45, 1.6);

    this.orbit = new OrbitControls(this.orbitCamera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 0.08;
    this.orbit.maxDistance = 8.0;
    this.orbit.zoomSpeed = 1.25;
    this.orbit.panSpeed = 0.85;
    this.orbit.target.set(0.1, -0.35, -0.45);
    this.orbit.enabled = false;

    this.gizmo = new TransformControls(this.orbitCamera, domElement);
    this.gizmo.setSize(0.75);
    this.gizmo.setSpace(this.gizmoSpace);
    this.gizmoHelper = this.gizmo.getHelper();
    this.gizmoHelper.visible = false;
    this.viewmodel.scene.add(this.gizmoHelper);

    this.gridHelper = new THREE.GridHelper(3.0, 24, 0xb8382c, 0x333036);
    this.gridHelper.position.set(0, -2.15, 0);
    this.gridHelper.visible = false;
    this.viewmodel.scene.add(this.gridHelper);

    // Subtle Player Collider Cylinder (r=0.7m, eye=2.15m) + 1st-Person Eye/Forward indicator
    this.playerHelperGroup = this.createPlayerHelper();
    this.playerHelperGroup.visible = false;
    this.viewmodel.scene.add(this.playerHelperGroup);

    // Pause OrbitControls while dragging a gizmo handle & snapshot for Undo on drag start
    this.gizmo.addEventListener('dragging-changed', (event) => {
      const isDragging = Boolean(event.value);
      this.orbit.enabled = this.active && this.viewMode !== 'fps' && !isDragging;
      if (isDragging && this.active) {
        this.pushUndoSnapshot();
      }
    });
    this.gizmo.addEventListener('objectChange', () => {
      if (this.active) {
        this.viewmodel.syncWeaponFitFromRig();
      }
    });

    this.splitOverlayEl = this.createSplitOverlay();
    document.body.appendChild(this.splitOverlayEl);

    this.pillEl = this.createPillUI();
    this.weaponSelectEl = this.pillEl.querySelector('#rs-weapon-select') as HTMLSelectElement;
    this.poseSelectEl = this.pillEl.querySelector('#rs-pose-select') as HTMLSelectElement;
    this.jointSelectEl = this.pillEl.querySelector('#rs-joint-select') as HTMLSelectElement;
    this.presetSelectEl = this.pillEl.querySelector('#rs-preset-select') as HTMLSelectElement;
    this.undoBtnEl = this.pillEl.querySelector('#rs-undo-btn') as HTMLButtonElement;
    this.redoBtnEl = this.pillEl.querySelector('#rs-redo-btn') as HTMLButtonElement;
    this.slowMoBtnEl = this.pillEl.querySelector('#rs-slow-btn') as HTMLButtonElement;
    document.body.appendChild(this.pillEl);

    this.refreshWeaponList();
    window.addEventListener('keydown', this.onKeyDown);
  }

  private createPlayerHelper(): THREE.Group {
    const group = new THREE.Group();

    // Player Collider Cylinder matching PLAYER_RADIUS = 0.7m and eyeHeight = 2.15m (eye at y=0)
    // Uses DoubleSide + crisp rings so it stays clearly visible even when orbiting INSIDE the cylinder!
    const eyeHeight = 2.15;
    const r = 0.7;

    const cylGeo = new THREE.CylinderGeometry(r, r, eyeHeight, 24, 1, true);
    const cylMat = new THREE.MeshBasicMaterial({
      color: 0x6ba6ff,
      wireframe: true,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cyl = new THREE.Mesh(cylGeo, cylMat);
    cyl.position.set(0, -eyeHeight * 0.5, 0);
    group.add(cyl);

    // Crisp horizontal reference rings at feet, knee, waist, chest, and eye height
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x6ba6ff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const y of [-eyeHeight + 0.005, -1.5, -1.0, -0.45, 0]) {
      const ringGeo = new THREE.RingGeometry(r - 0.012, r + 0.012, 40);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, y, 0);
      group.add(ring);
    }

    // Eye camera point + forward sightline arrow along -Z
    const eyeGeo = new THREE.SphereGeometry(0.032, 12, 10);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffd066, depthWrite: false });
    const eyeDot = new THREE.Mesh(eyeGeo, eyeMat);
    group.add(eyeDot);

    // Tiny wireframe camera frustum cone pointing down -Z so exact 1st-person POV is obvious
    const frustumGeo = new THREE.ConeGeometry(0.16, 0.28, 4, 1, true);
    frustumGeo.rotateX(Math.PI / 2);
    frustumGeo.rotateZ(Math.PI / 4);
    const frustumMat = new THREE.MeshBasicMaterial({
      color: 0xffd066,
      wireframe: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const frustum = new THREE.Mesh(frustumGeo, frustumMat);
    frustum.position.set(0, 0, -0.14);
    group.add(frustum);

    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 0, 0),
      1.1,
      0xffd066,
      0.16,
      0.08
    );
    group.add(arrow);

    return group;
  }

  private createSplitOverlay(): HTMLElement {
    const el = document.createElement('div');
    el.id = 'rs-split-overlay';
    el.innerHTML = `
      <div class="rs-divider"></div>
      <div class="rs-tag rs-tag-left">ORBIT / GIZMO</div>
      <div class="rs-tag rs-tag-right">1ST-PERSON PREVIEW</div>
    `;
    return el;
  }

  private createPillUI(): HTMLElement {
    const jointOptions = JOINT_GROUPS.map(
      (g) =>
        `<optgroup label="${g.label}">${g.items
          .map((item) => `<option value="${item.id}">${item.label}</option>`)
          .join('')}</optgroup>`
    ).join('');

    const el = document.createElement('div');
    el.id = 'rig-studio-pill';
    el.innerHTML = `
      <span class="rs-badge">RIG</span>
      <div class="rs-group">
        <select id="rs-weapon-select" class="rs-select rs-select-sm" title="Switch Weapon GLB"></select>
        <button id="rs-refresh-btn" class="rs-btn" type="button" title="Rescan public/models/*.glb">↻</button>
      </div>
      <div class="rs-group">
        <select id="rs-pose-select" class="rs-select rs-select-sm" title="Edit Pose Keyframe Slot"></select>
        <button id="rs-key-btn" class="rs-btn rs-accent" type="button" title="Capture Keyframe (K)">Key</button>
      </div>
      <select id="rs-joint-select" class="rs-select" title="Select Rig, Gun, Muzzle, or Joint">${jointOptions}</select>
      <select id="rs-preset-select" class="rs-select rs-select-sm" title="Apply Hand Preset to Active Hand">
        <option value="">Hand…</option>
        <option value="open">Open</option>
        <option value="relaxed">Relaxed</option>
        <option value="pistol">Pistol Grip</option>
        <option value="trigger">Trigger</option>
        <option value="fist">Fist</option>
      </select>
      <div class="rs-group">
        <button data-mode="translate" class="rs-btn active" type="button" title="Move (W)">W</button>
        <button data-mode="rotate" class="rs-btn" type="button" title="Rotate (E)">E</button>
        <button data-mode="scale" class="rs-btn" type="button" title="Scale (R)">R</button>
      </div>
      <div class="rs-group">
        <button id="rs-undo-btn" class="rs-btn" type="button" title="Undo (Ctrl+Z)" disabled>↶</button>
        <button id="rs-redo-btn" class="rs-btn" type="button" title="Redo (Ctrl+Shift+Z)" disabled>↷</button>
        <button id="rs-reset-btn" class="rs-btn" type="button" title="Reset Selected (Backspace)">↺</button>
      </div>
      <div class="rs-group">
        <button id="rs-fire-btn" class="rs-btn" type="button" title="Test Fire">Fire</button>
        <button id="rs-reload-btn" class="rs-btn" type="button" title="Test Reload">Rel</button>
        <button id="rs-melee-btn" class="rs-btn" type="button" title="Test Melee">Mel</button>
        <button id="rs-slow-btn" class="rs-btn" type="button" title="Toggle 0.25x Slow-Mo">1×</button>
      </div>
      <button id="rs-view-btn" class="rs-btn" type="button">V: Split</button>
      <button id="rs-space-btn" class="rs-btn" type="button">Q: Local</button>
      <button id="rs-save-btn" class="rs-btn rs-accent" type="button">Save</button>
      <button id="rs-copy-btn" class="rs-btn" type="button">Copy</button>
      <button id="rs-exit-btn" class="rs-btn" type="button">F3</button>
    `;

    el.querySelector('#rs-weapon-select')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      if (id) {
        this.pushUndoSnapshot();
        this.viewmodel.switchWeapon(id, `/models/${id}.glb`);
        this.activePoseSlot = 'idle';
        this.refreshPoseList();
        this.attachTarget();
      }
    });
    el.querySelector('#rs-pose-select')?.addEventListener('change', (e) => {
      const slot = (e.target as HTMLSelectElement).value as PoseSlotId;
      this.activePoseSlot = slot;
      this.viewmodel.loadPose(slot);
      this.refreshPoseList();
    });
    el.querySelector('#rs-key-btn')?.addEventListener('click', () => this.keyCurrentPose());
    el.querySelector('#rs-refresh-btn')?.addEventListener('click', () => this.refreshWeaponList());
    el.querySelector('#rs-joint-select')?.addEventListener('change', (e) => {
      this.setTarget((e.target as HTMLSelectElement).value);
    });
    el.querySelector('#rs-preset-select')?.addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const val = sel.value as HandPresetId | '';
      if (val) {
        this.applyHandPreset(val);
        sel.value = '';
      }
    });
    el.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setMode((btn as HTMLElement).dataset.mode as GizmoMode);
      });
    });
    el.querySelector('#rs-undo-btn')?.addEventListener('click', () => this.undo());
    el.querySelector('#rs-redo-btn')?.addEventListener('click', () => this.redo());
    el.querySelector('#rs-reset-btn')?.addEventListener('click', () => this.resetSelected());
    el.querySelector('#rs-fire-btn')?.addEventListener('click', () => this.viewmodel.playFire());
    el.querySelector('#rs-reload-btn')?.addEventListener('click', () => this.viewmodel.playReload());
    el.querySelector('#rs-melee-btn')?.addEventListener('click', () => this.viewmodel.playMelee());
    el.querySelector('#rs-slow-btn')?.addEventListener('click', () => {
      this.viewmodel.slowMo = !this.viewmodel.slowMo;
      this.slowMoBtnEl.textContent = this.viewmodel.slowMo ? '0.25×' : '1×';
      this.slowMoBtnEl.classList.toggle('active', this.viewmodel.slowMo);
    });
    el.querySelector('#rs-view-btn')?.addEventListener('click', () => this.cycleViewMode());
    el.querySelector('#rs-space-btn')?.addEventListener('click', () => this.toggleSpace());
    el.querySelector('#rs-save-btn')?.addEventListener('click', () => this.saveToDisk());
    el.querySelector('#rs-copy-btn')?.addEventListener('click', () => this.copyConfig());
    el.querySelector('#rs-exit-btn')?.addEventListener('click', () => this.setActive(false));
    return el;
  }

  private async refreshWeaponList(): Promise<void> {
    const known = new Set<string>(this.viewmodel.getWeaponIds());
    known.add(this.viewmodel.activeWeaponId);
    try {
      const res = await fetch('/__models');
      if (res.ok) {
        const json = (await res.json()) as { models?: Array<{ id: string }> };
        for (const m of json.models ?? []) known.add(m.id);
      }
    } catch {
      // Static build fallback: keep saved weapon profiles
    }
    const list = Array.from(known).sort();
    this.weaponSelectEl.innerHTML = list
      .map((id) => `<option value="${id}">${id}</option>`)
      .join('');
    this.weaponSelectEl.value = this.viewmodel.activeWeaponId;
    this.refreshPoseList();
  }

  private refreshPoseList(): void {
    this.poseSelectEl.innerHTML = POSE_SLOTS.map(({ id, label }) => {
      const keyed = this.viewmodel.hasPose(id) ? '● ' : '';
      return `<option value="${id}">${keyed}${label}</option>`;
    }).join('');
    this.poseSelectEl.value = this.activePoseSlot;
  }

  private keyCurrentPose(): void {
    this.viewmodel.keyPose(this.activePoseSlot);
    this.refreshPoseList();
    const btn = this.pillEl.querySelector('#rs-key-btn');
    if (btn) {
      btn.textContent = 'Keyed!';
      setTimeout(() => { btn.textContent = 'Key'; }, 900);
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'F3') {
      e.preventDefault();
      this.setActive(!this.active);
      return;
    }
    if (!this.active) return;

    // Undo / Redo
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      this.redo();
      return;
    }

    if (e.code === 'Backspace') {
      e.preventDefault();
      this.resetSelected();
    } else if (e.code === 'KeyW') this.setMode('translate');
    else if (e.code === 'KeyE') this.setMode('rotate');
    else if (e.code === 'KeyR') this.setMode('scale');
    else if (e.code === 'KeyV') this.cycleViewMode();
    else if (e.code === 'KeyQ') this.toggleSpace();
    else if (e.code === 'KeyZ') this.focusOrbitOnTarget();
    else if (e.code === 'KeyK') this.keyCurrentPose();
    else if (e.code === 'KeyM') this.setTarget('muzzle');
    else if (e.code === 'Digit0') this.setTarget('armsRoot');
    else if (e.code === 'Digit1') this.setTarget('gun');
    else if (e.code === 'Digit2') this.setTarget('R_arm_024');
    else if (e.code === 'Digit3') this.setTarget('R_elbow_025');
    else if (e.code === 'Digit4') this.setTarget('L_arm_01');
  };

  private pushUndoSnapshot(): void {
    this.undoStack.push(this.viewmodel.exportFullRig());
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
    this.updateHistoryUI();
  }

  public undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.viewmodel.exportFullRig());
    this.viewmodel.applyRigSnapshot(prev);
    this.updateHistoryUI();
  }

  public redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.viewmodel.exportFullRig());
    this.viewmodel.applyRigSnapshot(next);
    this.updateHistoryUI();
  }

  private updateHistoryUI(): void {
    this.undoBtnEl.disabled = this.undoStack.length === 0;
    this.redoBtnEl.disabled = this.redoStack.length === 0;
  }

  public resetSelected(): void {
    this.pushUndoSnapshot();
    if (this.targetId === 'armsRoot') {
      Object.assign(this.viewmodel.config, {
        offsetX: 0,
        offsetY: -0.1667,
        offsetZ: -0.5,
        rotX: -0.49,
        rotY: 3.14,
        rotZ: 0.03,
        scale: 1,
      });
      this.viewmodel.applyConfig();
    } else if (this.targetId === 'gun') {
      Object.assign(this.viewmodel.weaponFit, DEFAULT_WEAPON_FIT);
      this.viewmodel.weaponAnchor.position.set(
        DEFAULT_WEAPON_FIT.offsetX,
        DEFAULT_WEAPON_FIT.offsetY,
        DEFAULT_WEAPON_FIT.offsetZ
      );
      this.viewmodel.weaponAnchor.rotation.set(
        DEFAULT_WEAPON_FIT.rotX,
        DEFAULT_WEAPON_FIT.rotY,
        DEFAULT_WEAPON_FIT.rotZ,
        'YXZ'
      );
      this.viewmodel.weaponAnchor.scale.setScalar(DEFAULT_WEAPON_FIT.scale);
    } else {
      this.viewmodel.resetBone(this.targetId);
    }
  }

  public applyHandPreset(preset: HandPresetId): void {
    const side: 'R' | 'L' = this.targetId.startsWith('L_') ? 'L' : 'R';
    const set = HAND_BONES[side];
    const curls = HAND_PRESET_CURL[preset];
    const s = side === 'L' ? 1 : -1;

    this.pushUndoSnapshot();
    for (const b of set.thumb) {
      this.viewmodel.rotateBoneAdditive(b, -curls.thumb * 0.65, s * 0.14, s * 0.16);
    }
    for (const b of set.index) {
      this.viewmodel.rotateBoneAdditive(b, -curls.index, 0, s * -0.02);
    }
    for (const b of set.grip) {
      this.viewmodel.rotateBoneAdditive(b, -curls.grip, 0, s * -0.03);
    }
    this.viewmodel.commitLiveBones();
  }

  public setActive(next: boolean): void {
    this.active = next;
    this.viewmodel.studioMode = next;
    this.gizmoHelper.visible = next;
    this.gridHelper.visible = next;
    this.playerHelperGroup.visible = next;
    this.viewmodel.muzzleMarker.visible = next;
    this.pillEl.classList.toggle('active', next);

    if (next) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.viewMode = 'split';
      this.viewmodel.config.visible = true;
      this.refreshWeaponList();
      this.focusOrbitOnTarget();
      this.attachTarget();
      this.applyCameraProjection();
      this.updateUI();
      this.updateHistoryUI();
    } else {
      this.gizmo.detach();
      this.orbit.enabled = false;
      this.viewmodel.slowMo = false;
      this.slowMoBtnEl.textContent = '1×';
      this.slowMoBtnEl.classList.remove('active');
      this.orbitCamera.clearViewOffset();
      this.splitOverlayEl.classList.remove('active');
      this.viewmodel.syncWeaponFitFromRig();
      this.viewmodel.commitLiveBones();
      this.viewmodel.loadPose('idle');
    }

    this.onToggleCallback?.(next);
  }

  private focusOrbitOnTarget(): void {
    const focusObj =
      this.targetId === 'armsRoot'
        ? this.viewmodel.modelAnchor
        : this.targetId === 'muzzle'
          ? this.viewmodel.muzzleAnchor
          : (this.targetId === 'gun' ? this.viewmodel.rightHandSocket : this.viewmodel.getBone(this.targetId)) ??
            this.viewmodel.weaponAnchor;
    focusObj.updateWorldMatrix(true, false);
    focusObj.getWorldPosition(this.tmpWorldPos);
    if (this.tmpWorldPos.lengthSq() > 0.0001) {
      const dist = this.targetId === 'armsRoot'
        ? 1.9
        : this.targetId.includes('thumb') || this.targetId.includes('point') || this.targetId.includes('middle') || this.targetId.includes('ring') || this.targetId.includes('pink')
          ? 0.42
          : 0.95;
      this.orbit.target.copy(this.tmpWorldPos);
      this.orbitCamera.position.set(
        this.tmpWorldPos.x + dist * 0.85,
        this.tmpWorldPos.y + dist * 0.42,
        this.tmpWorldPos.z + dist
      );
      this.orbit.update();
    }
  }

  private isTransformableTarget(): boolean {
    return this.targetId === 'gun' || this.targetId === 'armsRoot' || this.targetId === 'muzzle';
  }

  public setTarget(target: string): void {
    this.targetId = target;
    this.jointSelectEl.value = target;
    if (!this.isTransformableTarget() && this.gizmoMode !== 'rotate') {
      this.gizmoMode = 'rotate';
    }
    this.attachTarget();
    this.updateUI();
  }

  public setMode(mode: GizmoMode): void {
    if (!this.isTransformableTarget() && mode !== 'rotate') {
      this.gizmoMode = 'rotate';
    } else {
      this.gizmoMode = mode;
    }
    this.gizmo.setMode(this.gizmoMode);
    this.updateUI();
  }

  public cycleViewMode(): void {
    if (this.viewMode === 'split') this.viewMode = 'orbit';
    else if (this.viewMode === 'orbit') this.viewMode = 'fps';
    else this.viewMode = 'split';
    this.applyCameraProjection();
    this.updateUI();
  }

  public toggleSpace(): void {
    this.gizmoSpace = this.gizmoSpace === 'local' ? 'world' : 'local';
    this.gizmo.setSpace(this.gizmoSpace);
    this.updateUI();
  }

  private applyCameraProjection(): void {
    const w = this.fullWidth;
    const h = this.fullHeight;
    if (this.viewMode === 'split') {
      // Shift orbit frustum center to x = 0.25 * w so TransformControls raycasting matches 1:1 on the left half
      this.orbitCamera.aspect = w / h;
      this.orbitCamera.setViewOffset(w, h, w * 0.25, 0, w, h);
    } else {
      this.orbitCamera.aspect = w / h;
      this.orbitCamera.clearViewOffset();
    }
    this.orbitCamera.updateProjectionMatrix();

    const useOrbit = this.viewMode !== 'fps';
    this.gizmo.camera = useOrbit ? this.orbitCamera : this.viewmodel.camera;
    this.orbit.enabled = this.active && useOrbit;
    this.splitOverlayEl.classList.toggle('active', this.active && this.viewMode === 'split');
  }

  private attachTarget(): void {
    const obj =
      this.targetId === 'armsRoot'
        ? this.viewmodel.modelAnchor
        : this.targetId === 'muzzle'
          ? this.viewmodel.muzzleAnchor
          : this.targetId === 'gun'
            ? this.viewmodel.weaponAnchor
            : this.viewmodel.getBone(this.targetId);
    if (obj) {
      this.gizmo.setMode(this.gizmoMode);
      this.gizmo.attach(obj);
    } else {
      this.gizmo.detach();
    }
  }

  private updateUI(): void {
    this.jointSelectEl.value = this.targetId;
    this.pillEl.querySelectorAll('[data-mode]').forEach((btn) => {
      const m = (btn as HTMLElement).dataset.mode as GizmoMode;
      btn.classList.toggle('active', m === this.gizmoMode);
      (btn as HTMLButtonElement).disabled = !this.isTransformableTarget() && m !== 'rotate';
    });
    const viewBtn = this.pillEl.querySelector('#rs-view-btn');
    if (viewBtn) viewBtn.textContent = VIEW_MODE_LABELS[this.viewMode];
    const spaceBtn = this.pillEl.querySelector('#rs-space-btn');
    if (spaceBtn) spaceBtn.textContent = this.gizmoSpace === 'local' ? 'Q: Local' : 'Q: World';
    this.presetSelectEl.title = `Apply Hand Preset to ${this.targetId.startsWith('L_') ? 'Left' : 'Right'} Hand`;
  }

  private async saveToDisk(): Promise<void> {
    const data = this.viewmodel.exportFullRig();
    const btn = this.pillEl.querySelector('#rs-save-btn');
    try {
      const res = await fetch('/__rig-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (btn) {
        btn.textContent = 'Saved!';
        setTimeout(() => { btn.textContent = 'Save'; }, 1400);
      }
    } catch {
      try {
        localStorage.setItem('faith_breachers_rig', JSON.stringify(data));
      } catch {
        // ignore storage errors
      }
      if (btn) {
        btn.textContent = 'Cached!';
        setTimeout(() => { btn.textContent = 'Save'; }, 1400);
      }
    }
  }

  private async copyConfig(): Promise<void> {
    const data = this.viewmodel.exportFullRig();
    const snippet = JSON.stringify(data, null, 2);
    const btn = this.pillEl.querySelector('#rs-copy-btn');
    try {
      await navigator.clipboard.writeText(snippet);
      if (btn) {
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
      }
    } catch {
      window.prompt('Copy full rig config:', snippet);
    }
  }

  public setSize(width: number, height: number): void {
    this.fullWidth = width;
    this.fullHeight = height;
    if (this.active) {
      this.applyCameraProjection();
    } else {
      this.orbitCamera.aspect = width / height;
      this.orbitCamera.updateProjectionMatrix();
    }
  }

  public update(): void {
    if (this.active && this.viewMode !== 'fps') {
      this.orbit.update();
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    worldScene: THREE.Scene,
    worldCamera: THREE.PerspectiveCamera
  ): void {
    const w = this.fullWidth;
    const h = this.fullHeight;
    const halfW = Math.floor(w / 2);

    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.getClearColor(this.prevBg);

    if (this.viewMode === 'split') {
      renderer.setScissorTest(true);

      // --- Left Half: Orbit + Gizmo + Grid ---
      renderer.setViewport(0, 0, w, h);
      renderer.setScissor(0, 0, halfW, h);
      renderer.setClearColor(STUDIO_BG, 1);
      renderer.clear(true, true, true);
      this.gizmoHelper.visible = true;
      this.gridHelper.visible = true;
      this.playerHelperGroup.visible = true;
      this.viewmodel.muzzleMarker.visible = true;
      renderer.render(this.viewmodel.scene, this.orbitCamera);

      // --- Right Half: Clean 1st-Person Preview over the live world ---
      const prevWorldAspect = worldCamera.aspect;
      const prevVmAspect = this.viewmodel.camera.aspect;
      const rightW = w - halfW;
      worldCamera.aspect = rightW / h;
      worldCamera.updateProjectionMatrix();
      this.viewmodel.camera.aspect = rightW / h;
      this.viewmodel.camera.updateProjectionMatrix();

      renderer.setViewport(halfW, 0, rightW, h);
      renderer.setScissor(halfW, 0, rightW, h);
      renderer.setClearColor(this.prevBg, 1);
      renderer.clear(true, true, true);
      renderer.render(worldScene, worldCamera);
      renderer.clearDepth();
      this.gizmoHelper.visible = false;
      this.gridHelper.visible = false;
      this.playerHelperGroup.visible = false;
      this.viewmodel.muzzleMarker.visible = false;
      renderer.render(this.viewmodel.scene, this.viewmodel.camera);

      this.gizmoHelper.visible = true;
      this.gridHelper.visible = true;
      this.playerHelperGroup.visible = true;
      this.viewmodel.muzzleMarker.visible = true;
      worldCamera.aspect = prevWorldAspect;
      worldCamera.updateProjectionMatrix();
      this.viewmodel.camera.aspect = prevVmAspect;
      this.viewmodel.camera.updateProjectionMatrix();

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
    } else if (this.viewMode === 'orbit') {
      renderer.setViewport(0, 0, w, h);
      renderer.setClearColor(STUDIO_BG, 1);
      renderer.clear(true, true, true);
      this.gizmoHelper.visible = true;
      this.gridHelper.visible = true;
      this.playerHelperGroup.visible = true;
      this.viewmodel.muzzleMarker.visible = true;
      renderer.render(this.viewmodel.scene, this.orbitCamera);
    } else {
      renderer.setViewport(0, 0, w, h);
      renderer.setClearColor(this.prevBg, 1);
      renderer.clear(true, true, true);
      renderer.render(worldScene, worldCamera);
      renderer.clearDepth();
      this.gizmoHelper.visible = true;
      this.gridHelper.visible = false;
      this.playerHelperGroup.visible = false;
      this.viewmodel.muzzleMarker.visible = false;
      renderer.render(this.viewmodel.scene, this.viewmodel.camera);
    }

    renderer.setClearColor(this.prevBg, 1);
    renderer.autoClear = prevAutoClear;
  }
}
