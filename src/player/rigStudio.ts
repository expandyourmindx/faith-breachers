import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ViewmodelSystem } from './viewmodel';

type StudioTargetId = 'gun' | 'rArm' | 'rElbow' | 'lArm';
type GizmoMode = 'translate' | 'rotate' | 'scale';
export type StudioViewMode = 'split' | 'orbit' | 'fps';

const TARGET_BONES: Record<Exclude<StudioTargetId, 'gun'>, string> = {
  rArm: 'R_arm_024',
  rElbow: 'R_elbow_025',
  lArm: 'L_arm_01',
};

const VIEW_MODE_LABELS: Record<StudioViewMode, string> = {
  split: 'V: Split',
  orbit: 'V: Orbit',
  fps: 'V: 1st-Person',
};

const STUDIO_BG = new THREE.Color(0x111014);

/**
 * Interactive 3D Rig Studio (`F3`):
 * - Default **50/50 Split View**: left half is Orbit + 3D TransformControls gizmos,
 *   right half is a clean live 1st-Person preview over the real game world.
 * - `V` cycles: Split -> Orbit Only -> 1st-Person Only.
 * - Minimal bottom-center pill UI so nothing blocks the model.
 * - Exports clean JSON matching `DEFAULT_WEAPON_FIT`.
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
  private readonly pillEl: HTMLElement;
  private readonly splitOverlayEl: HTMLElement;

  private targetId: StudioTargetId = 'gun';
  private gizmoMode: GizmoMode = 'translate';
  private gizmoSpace: 'local' | 'world' = 'local';
  private onToggleCallback?: (active: boolean) => void;
  private fullWidth = window.innerWidth;
  private fullHeight = window.innerHeight;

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

    this.orbitCamera = new THREE.PerspectiveCamera(45, aspect, 0.005, 25);
    this.orbitCamera.position.set(0.32, 0.12, 0.42);

    this.orbit = new OrbitControls(this.orbitCamera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 0.02;
    this.orbit.maxDistance = 4.0;
    this.orbit.zoomSpeed = 1.25;
    this.orbit.panSpeed = 0.85;
    this.orbit.target.set(0.08, -0.1, -0.25);
    this.orbit.enabled = false;

    this.gizmo = new TransformControls(this.orbitCamera, domElement);
    this.gizmo.setSize(0.55);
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
      this.orbit.enabled = this.active && this.viewMode !== 'fps' && !event.value;
    });
    this.gizmo.addEventListener('objectChange', () => {
      if (this.active) {
        this.viewmodel.syncWeaponFitFromRig();
      }
    });

    this.splitOverlayEl = this.createSplitOverlay();
    document.body.appendChild(this.splitOverlayEl);

    this.pillEl = this.createPillUI();
    document.body.appendChild(this.pillEl);

    window.addEventListener('keydown', this.onKeyDown);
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
      <button id="rs-view-btn" class="rs-btn" type="button">V: Split</button>
      <button id="rs-space-btn" class="rs-btn" type="button">Q: Local</button>
      <button id="rs-save-btn" class="rs-btn rs-accent" type="button">Save</button>
      <button id="rs-copy-btn" class="rs-btn" type="button">Copy All</button>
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
    el.querySelector('#rs-view-btn')?.addEventListener('click', () => this.cycleViewMode());
    el.querySelector('#rs-space-btn')?.addEventListener('click', () => this.toggleSpace());
    el.querySelector('#rs-save-btn')?.addEventListener('click', () => this.saveToDisk());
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
    else if (e.code === 'KeyV') this.cycleViewMode();
    else if (e.code === 'KeyQ') this.toggleSpace();
    else if (e.code === 'KeyZ') this.focusOrbitOnHand();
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
      this.viewMode = 'split';
      this.viewmodel.config.visible = true;
      this.focusOrbitOnHand();
      this.attachTarget();
      this.applyCameraProjection();
      this.updateUI();
    } else {
      this.gizmo.detach();
      this.orbit.enabled = false;
      this.orbitCamera.clearViewOffset();
      this.splitOverlayEl.classList.remove('active');
      this.viewmodel.syncWeaponFitFromRig();
      this.viewmodel.commitLiveBones();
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
        this.tmpWorldPos.x + 0.3,
        this.tmpWorldPos.y + 0.14,
        this.tmpWorldPos.z + 0.34
      );
      this.orbit.update();
    }
  }

  public setTarget(target: StudioTargetId): void {
    this.targetId = target;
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
    const obj = this.targetId === 'gun' ? this.viewmodel.weaponAnchor : this.viewmodel.getBone(TARGET_BONES[this.targetId]);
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
    if (viewBtn) viewBtn.textContent = VIEW_MODE_LABELS[this.viewMode];
    const spaceBtn = this.pillEl.querySelector('#rs-space-btn');
    if (spaceBtn) spaceBtn.textContent = this.gizmoSpace === 'local' ? 'Q: Local' : 'Q: World';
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
        btn.textContent = 'Copied All!';
        setTimeout(() => { btn.textContent = 'Copy All'; }, 1400);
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

  /**
   * Renders the active Rig Studio layout directly via WebGLRenderer:
   * - `split`: Left half = Orbit + Gizmo, Right half = live 1st-Person world + clean viewmodel.
   * - `orbit`: Full-screen Orbit + Gizmo.
   * - `fps`: Full-screen 1st-Person world + viewmodel with Gizmo.
   */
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
      renderer.render(this.viewmodel.scene, this.viewmodel.camera);

      // Restore gizmo/grid & full camera aspects
      this.gizmoHelper.visible = true;
      this.gridHelper.visible = true;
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
      renderer.render(this.viewmodel.scene, this.orbitCamera);
    } else {
      renderer.setViewport(0, 0, w, h);
      renderer.setClearColor(this.prevBg, 1);
      renderer.clear(true, true, true);
      renderer.render(worldScene, worldCamera);
      renderer.clearDepth();
      this.gizmoHelper.visible = true;
      this.gridHelper.visible = false;
      renderer.render(this.viewmodel.scene, this.viewmodel.camera);
    }

    renderer.setClearColor(this.prevBg, 1);
    renderer.autoClear = prevAutoClear;
  }
}
