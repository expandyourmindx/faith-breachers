import * as THREE from 'three';
import { audioBus } from '../audio/events';

interface HorizonExplosion {
  flashMesh: THREE.Mesh;
  plumeMesh: THREE.Mesh;
  angle: number;
  age: number;
  duration: number;
  intensity: number;
  baseScale: number;
}

/**
 * Occasional distant artillery shell explosions backlighting the horizon
 * behind the outer mountain ridge (radius ~590–640m).
 */
export class DistantArtillerySystem {
  private group = new THREE.Group();
  private explosions: HorizonExplosion[] = [];
  private flashGeo: THREE.BufferGeometry;
  private plumeGeo: THREE.BufferGeometry;
  private nextTimer = 2.8;
  private volleyRemaining = 0;

  constructor(scene: THREE.Scene) {
    this.flashGeo = new THREE.SphereGeometry(1, 14, 10);
    this.plumeGeo = new THREE.SphereGeometry(1, 12, 10);
    this.group.frustumCulled = false;
    scene.add(this.group);
  }

  private spawnExplosion(cameraPos: THREE.Vector3): void {
    // Behind the outer mountain ring (radius = 1080m)
    const angle = Math.random() * Math.PI * 2;
    const dist = 1120 + Math.random() * 70;
    const intensity = 0.65 + Math.random() * 0.6;
    const baseScale = 65 + intensity * 55;
    const y = 32 + Math.random() * 48;

    const lx = Math.cos(angle) * dist;
    const lz = Math.sin(angle) * dist;

    // Wide additive sky-glow flash backlighting the mountains
    const flashMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(Math.random() > 0.3 ? '#ff6b2b' : '#ff9f43'),
      transparent: true,
      opacity: 0.72 * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashMesh = new THREE.Mesh(this.flashGeo, flashMat);
    flashMesh.position.set(lx, y, lz);
    flashMesh.scale.set(baseScale, baseScale * 0.85, baseScale);
    // Keep behind the mountain silhouettes
    flashMesh.renderOrder = -1;
    this.group.add(flashMesh);

    // Secondary softer amber plume rising into the storm clouds
    const plumeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#cc3b18'),
      transparent: true,
      opacity: 0.4 * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const plumeMesh = new THREE.Mesh(this.plumeGeo, plumeMat);
    plumeMesh.position.set(lx, y + 22, lz);
    plumeMesh.scale.set(baseScale * 0.8, baseScale * 1.1, baseScale * 0.8);
    plumeMesh.renderOrder = -1;
    this.group.add(plumeMesh);

    const duration = 1.15 + Math.random() * 1.1;
    this.explosions.push({
      flashMesh,
      plumeMesh,
      angle,
      age: 0,
      duration,
      intensity,
      baseScale,
    });

    // Notify audio bus for distant delayed thunder/boom SFX
    audioBus.emit('artillery:flash', {
      position: { x: cameraPos.x + lx, y, z: cameraPos.z + lz },
      azimuth: angle,
      intensity,
      distance: dist,
    });
  }

  public update(dt: number, cameraPos: THREE.Vector3): void {
    // Anchor behind the camera-centered mountain ring so blasts always frame the horizon
    this.group.position.set(cameraPos.x, 0, cameraPos.z);

    this.nextTimer -= dt;
    if (this.nextTimer <= 0) {
      this.spawnExplosion(cameraPos);
      if (this.volleyRemaining > 0) {
        this.volleyRemaining--;
        this.nextTimer = 0.35 + Math.random() * 0.65;
      } else {
        // Occasionally trigger a 2–3 shell distant barrage
        if (Math.random() < 0.32) {
          this.volleyRemaining = 1 + Math.floor(Math.random() * 2);
          this.nextTimer = 0.4 + Math.random() * 0.5;
        } else {
          this.nextTimer = 3.8 + Math.random() * 6.5;
        }
      }
    }

    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      const t = ex.age / ex.duration;
      if (t >= 1.0) {
        this.group.remove(ex.flashMesh);
        this.group.remove(ex.plumeMesh);
        (ex.flashMesh.material as THREE.Material).dispose();
        (ex.plumeMesh.material as THREE.Material).dispose();
        this.explosions.splice(i, 1);
        continue;
      }

      // Fast bright ignition followed by flickering decay
      const flicker = 0.85 + Math.sin(ex.age * 38.0) * 0.15;
      const flashAlpha = Math.pow(1.0 - t, 2.2) * 0.78 * ex.intensity * flicker;
      const flashMat = ex.flashMesh.material as THREE.MeshBasicMaterial;
      flashMat.opacity = flashAlpha;
      const expand = 1.0 + t * 0.55;
      ex.flashMesh.scale.set(
        ex.baseScale * expand,
        ex.baseScale * 0.85 * expand,
        ex.baseScale * expand
      );

      // Plume blooms upward and lingers slightly longer
      const plumeAlpha = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.42 * ex.intensity;
      const plumeMat = ex.plumeMesh.material as THREE.MeshBasicMaterial;
      plumeMat.opacity = Math.max(0, plumeAlpha);
      ex.plumeMesh.position.y += dt * 16.0;
    }
  }
}
