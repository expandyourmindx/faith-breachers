import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ViewmodelSystem } from './viewmodel';

type StudioTargetId = 'gun' | 'rArm' | 'rElbow' | 'lArm';
type GizmoMode = 'translate' | 'rotate' | 'scale';

const TARGET_LABELS: Record<StudioTargetId, string> = {
  gun: 'Gun',
  rArm: 'R Arm',
  rElbow: 'R Elbow',
  lArm: 'L Arm',
};

const TARGET_BONES: Record<Exclude<StudioTargetId, 'gun'>, string> = {
  rArm: 'R_arm_024',
  rElbow: 'R_elbow_025',
  lArm: 'L_arm_01',
};

/**
 * Interactive 3D Rig Studio (`F3`):
 * - Lets you orbit around the gloved hand and weapon from any angle (`OrbitControls`).
 * - Attaches real Blender-style move/rotate/scale gizmos (`TransformControls`)
 *   directly onto the gun or skeleton arm bones.
 * - Minimal bottom-center pill UI so nothing blocks the model.
 * - Exports clean JSON matching `DEFAULT_WEAPON_FIT`.
 */
export class RigStudio {
  public active = false;
  public useOrbitCamera = true;
  public readonly orbitCamera: THREE.PerspectiveCamera;

  private readonly viewmodel: ViewmodelSystem;
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  private readonly gizmoHelper: THREE.Object3D;
  private readonly gridHelper: THREE.GridHelper;
  private readonly pillEl: HTMLElement;

  private targetId: StudioTargetId = 'gun';
  private gizmoMode: GizmoMode = 'translate';
  private gizmoSpace: 'local' | 'world' = 'local';
  private onToggleCallback?: (active: boolean) => void;

  private readonly tmpWorldPos = new THREE.Vector3();

  constructor(
    viewmodel: ViewmodelSystem,
    domElement: HTMLElement,
    aspect: number,
    onToggle?: (active: boolean) => void
  ) {
    this.viewmodel = viewmodel;
    this.onToggleCallback = onToggle;

    this.orbitCamera = new THREE.PerspectiveCamera(45, aspect, 0.01, 20);
    this.orbitCamera.position.set(0.55, 0.15, 0.72);

    this.orbit = new OrbitControls(this.orbitCamera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 0.12;
    this.orbit.maxDistance = 3.5;
    this.orbit.target.set(0.08, -0.1, -0.25);
    this.orbit.enabled = false;

    this.gizmo = new TransformControls(this.orbitCamera, domElement);
    this.gizmo.setSize(0.75);
    this.gizmo.setSpace(this.gizmoSpace);
    this.gizmoHelper = this.gizmo.getHelper();
    this.gizmoHelper.visible = false;
    this.viewmodel.scene.add(this.gizmoHelper);

    this.gridHelper = new THREE.GridHelper(2.0, 20, 0xb8382c, 0x333036);
    this.gridHelper.position.set(0, -0.65, -0.2);
    this.gridHelper.visible = false;
    this.viewmodel.scene.add(this.gridHelper);

    // Pause OrbitControls while dragging a gizmo handle so arrows don't spin the camera
    this.gizmo.addEventListener('dragging-changed', (event) => {
      this.orbit.enabled = this.active && this.useOrbitCamera && !event.value;
    });
    this.gizmo.addEventListener('objectChange', () => {
      if (this.active) {
        this.viewmodel.syncWeaponFitFromRig();
      }
    });

    this.pillEl = this.createPillUI();
    document.body.appendChild(this.pillEl);

    window.addEventListener('keydown', this.onKeyDown);
  }

  private createPillUI(): HTMLElement {
    const el = document.createElement('div');
    el.id = 'rig-studio-pill';
    el.innerHTML = `
      <span class="rs-badge">RIG STUDIO</span>
      <div class="rs-group">
        <button data-target="gun" class="rs-btn active" type="button">1 Gun</button>
        <button data-target="rArm" class="rs-btn" type="button">2 R Arm</button>
        <button data-target="rElbow" class="rs-btn" type="button">3 Elbow</button>
        <button data-target="lArm" class="rs-btn" type="button">4 L Arm</button>
      </div>
      <div class="rs-group">
        <button data-mode="translate" class="rs-btn active" type="button">W Move</button>
        <button data-mode="rotate" class="rs-btn" type="button">E Rot</button>
        <button data-mode="scale" class="rs-btn" type="button">R Scale</button>
      </div>
      <button id="rs-view-btn" class="rs-btn" type="button">V: Orbit</button>
      <button id="rs-space-btn" class="rs-btn" type="button">Q: Local</button>
      <button id="rs-copy-btn" class="rs-btn rs-accent" type="button">Copy Config</button>
      <button id="rs-exit-btn" class="rs-btn" type="button">F3 Exit</button>
    `;

    el.querySelectorAll('[data-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTarget((btn as HTMLElement).dataset.target as StudioTargetId);
      });
    });
    el.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setMode((btn as HTMLElement).dataset.mode as GizmoMode);
      });
    });
    el.querySelector('#rs-view-btn')?.addEventListener('click', () => this.toggleCamera());
    el.querySelector('#rs-space-btn')?.addEventListener('click', () => this.toggleSpace());
    el.querySelector('#rs-copy-btn')?.addEventListener('click', () => this.copyConfig());
    el.querySelector('#rs-exit-btn')?.addEventListener('click', () => this.setActive(false));
    return el;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'F3') {
      e.preventDefault();
      this.setActive(!this.active);
      return;
    }
    if (!this.active) return;

    if (e.code === 'KeyW') this.setMode('translate');
    else if (e.code === 'KeyE') this.setMode('rotate');
    else if (e.code === 'KeyR') this.setMode('scale');
    else if (e.code === 'KeyV') this.toggleCamera();
    else if (e.code === 'KeyQ') this.toggleSpace();
    else if (e.code === 'Digit1') this.setTarget('gun');
    else if (e.code === 'Digit2') this.setTarget('rArm');
    else if (e.code === 'Digit3') this.setTarget('rElbow');
    else if (e.code === 'Digit4') this.setTarget('lArm');
  };

  public setActive(next: boolean): void {
    this.active = next;
    this.viewmodel.studioMode = next;
    this.gizmoHelper.visible = next;
    this.gridHelper.visible = next;
    this.pillEl.classList.toggle('active', next);

    if (next) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.useOrbitCamera = true;
      this.viewmodel.config.visible = true;
      this.focusOrbitOnHand();
      this.attachTarget();
      this.updateActiveCamera();
      this.updateUI();
    } else {
      this.gizmo.detach();
      this.orbit.enabled = false;
      this.viewmodel.syncWeaponFitFromRig();
    }

    this.onToggleCallback?.(next);
  }

  private focusOrbitOnHand(): void {
    const focusObj = this.viewmodel.rightHandSocket ?? this.viewmodel.weaponAnchor;
    focusObj.updateWorldMatrix(true, false);
    focusObj.getWorldPosition(this.tmpWorldPos);
    if (this.tmpWorldPos.lengthSq() > 0.0001) {
      this.orbit.target.copy(this.tmpWorldPos);
      this.orbitCamera.position.set(
        this.tmpWorldPos.x + 0.55,
        this.tmpWorldPos.y + 0.25,
        this.tmpWorldPos.z + 0.55
      );
      this.orbit.update();
    }
  }

  public setTarget(target: StudioTargetId): void {
    this.targetId = target;
    // Bones should only rotate (not translate/scale) to keep the skeleton intact
    if (target !== 'gun' && this.gizmoMode !== 'rotate') {
      this.gizmoMode = 'rotate';
    }
    this.attachTarget();
    this.updateUI();
  }

  public setMode(mode: GizmoMode): void {
    if (this.targetId !== 'gun' && mode !== 'rotate') {
      this.gizmoMode = 'rotate';
    } else {
      this.gizmoMode = mode;
    }
    this.gizmo.setMode(this.gizmoMode);
    this.updateUI();
  }

  public toggleCamera(): void {
    this.useOrbitCamera = !this.useOrbitCamera;
    this.updateActiveCamera();
    this.updateUI();
  }

  public toggleSpace(): void {
    this.gizmoSpace = this.gizmoSpace === 'local' ? 'world' : 'local';
    this.gizmo.setSpace(this.gizmoSpace);
    this.updateUI();
  }

  private updateActiveCamera(): void {
    const cam = this.useOrbitCamera ? this.orbitCamera : this.viewmodel.camera;
    this.gizmo.camera = cam;
    this.orbit.enabled = this.active && this.useOrbitCamera;
  }

  private attachTarget(): void {
    let obj: THREE.Object3D | undefined;
    if (this.targetId === 'gun') {
      obj = this.viewmodel.weaponAnchor;
    } else {
      obj = this.viewmodel.getBone(TARGET_BONES[this.targetId]);
    }
    if (obj) {
      this.gizmo.setMode(this.gizmoMode);
      this.gizmo.attach(obj);
    } else {
      this.gizmo.detach();
    }
  }

  private updateUI(): void {
    this.pillEl.querySelectorAll('[data-target]').forEach((btn) => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.target === this.targetId);
    });
    this.pillEl.querySelectorAll('[data-mode]').forEach((btn) => {
      const m = (btn as HTMLElement).dataset.mode as GizmoMode;
      btn.classList.toggle('active', m === this.gizmoMode);
      (btn as HTMLButtonElement).disabled = this.targetId !== 'gun' && m !== 'rotate';
    });
    const viewBtn = this.pillEl.querySelector('#rs-view-btn');
    if (viewBtn) viewBtn.textContent = this.useOrbitCamera ? 'V: Orbit' : 'V: 1st-Person';
    const spaceBtn = this.pillEl.querySelector('#rs-space-btn');
    if (spaceBtn) spaceBtn.textContent = this.gizmoSpace === 'local' ? 'Q: Local' : 'Q: World';
  }

  private async copyConfig(): Promise<void> {
    const w = this.viewmodel.syncWeaponFitFromRig();
    const snippet = JSON.stringify(
      Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Number((v as number).toFixed(3))])),
      null,
      2
    );
    const btn = this.pillEl.querySelector('#rs-copy-btn');
    try {
      await navigator.clipboard.writeText(snippet);
      if (btn) {
        btn.textContent = `Copied (${TARGET_LABELS[this.targetId]})!`;
        setTimeout(() => { btn.textContent = 'Copy Config'; }, 1400);
      }
    } catch {
      window.prompt('Copy pistol config:', snippet);
    }
  }

  public setAspect(aspect: number): void {
    this.orbitCamera.aspect = aspect;
    this.orbitCamera.updateProjectionMatrix();
  }

  public getActiveCamera(): THREE.PerspectiveCamera {
    return this.useOrbitCamera ? this.orbitCamera : this.viewmodel.camera;
  }

  public update(): void {
    if (this.active && this.useOrbitCamera) {
      this.orbit.update();
    }
  }
}
