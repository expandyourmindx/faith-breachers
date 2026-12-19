import * as THREE from 'three';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { PLAYABLE_RADIUS, WorldParams } from '../world/types';

export class ExplorerControls {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = -0.08;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  public isPointerLocked = false;
  public onLockChange?: (locked: boolean) => void;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.camera.rotation.order = 'YXZ';

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public requestPointerLock(): void {
    this.domElement.requestPointerLock?.();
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

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    this.isDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseUp = (): void => {
    this.isDragging = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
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

    const sensitivity = 0.0022;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, this.pitch - dy * sensitivity));
  };

  public update(dt: number, sampler: WorldSampler, params: WorldParams, collisions?: CollisionWorld): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    const speed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 48 : 16) * dt;
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(params.flyMode ? this.pitch : 0, this.yaw, 0, 'YXZ'));
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, this.yaw, 0, 'YXZ'));

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.camera.position.addScaledVector(forward, speed);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.camera.position.addScaledVector(forward, -speed);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.camera.position.addScaledVector(right, speed);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.camera.position.addScaledVector(right, -speed);

    const bridgeY = sampler.layout?.getBridgeDeckHeight(this.camera.position.x, this.camera.position.z) ?? null;
    const terrainY = sampler.sample(this.camera.position.x, this.camera.position.z, params).height;
    const floorY = bridgeY !== null ? Math.max(terrainY, bridgeY) : terrainY;

    if (params.flyMode) {
      if (this.keys.has('Space') || this.keys.has('KeyE')) this.camera.position.y += speed * 0.85;
      if (this.keys.has('KeyC') || this.keys.has('KeyQ')) this.camera.position.y -= speed * 0.85;
      if (this.camera.position.y < floorY + 1.5) {
        this.camera.position.y = floorY + 1.5;
      }
    } else {
      const ground = Math.max(params.waterLevel - 0.5, floorY);
      const targetY = ground + 2.2;
      this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1, dt * 12);
    }

    // Resolve smooth sliding collisions against props, trees, spikes, walls, and POIs
    collisions?.resolve(this.camera.position, 0.7);

    // Clamp player within the mustard gas world boundary
    const distSq = this.camera.position.x * this.camera.position.x + this.camera.position.z * this.camera.position.z;
    if (distSq > PLAYABLE_RADIUS * PLAYABLE_RADIUS) {
      const dist = Math.sqrt(distSq);
      const scale = PLAYABLE_RADIUS / dist;
      this.camera.position.x *= scale;
      this.camera.position.z *= scale;
    }
  }
}
