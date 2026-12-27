import * as THREE from 'three';
import { ImpactSurface, audioBus } from '../audio/events';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';

export interface HitResult {
  hit: boolean;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  surface: ImpactSurface;
  distance: number;
  object: string | null;
  isMoving: boolean;
  entityId?: string | null;
}

interface TracerEntry {
  line: THREE.Line;
  posAttr: THREE.BufferAttribute;
  mat: THREE.LineBasicMaterial;
  start: THREE.Vector3;
  dir: THREE.Vector3;
  totalDist: number;
  traveled: number;
  speed: number;
  length: number;
  active: boolean;
}

interface ParticleEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  active: boolean;
}

interface DecalEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  active: boolean;
}

const MAX_TRACERS = 32; // two shotgun shells at once
const MAX_PARTICLES = 96;
const MAX_DECALS = 64;
const MAX_SHOT_DIST = 420;

const _tmpPt = new THREE.Vector3();
const _tmpNdc = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 0, 1);

/**
 * Pure hitscan detection using CollisionWorld + terrain height march (no full-mesh raycast).
 * Kept completely separate from visual effects so remote/enemy shots can share the same pipeline.
 */
export function detectShot(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDist: number,
  collisions: CollisionWorld,
  sampler: WorldSampler,
  params: WorldParams
): HitResult {
  const dir = direction.clone().normalize();
  let bestDist = maxDist;
  let hit = false;
  const hitPoint = origin.clone().addScaledVector(dir, maxDist);
  const hitNormal = dir.clone().negate();
  let surface: ImpactSurface = 'stone';
  let objectLabel: string | null = null;

  // 1. Analytical 3D collision raycast against static trees, rock spikes, ruins, Obelisk, POIs
  const colHit = collisions.raycast(origin, dir, bestDist);
  if (colHit) {
    bestDist = colHit.distance;
    hit = true;
    hitPoint.copy(colHit.point);
    hitNormal.copy(colHit.normal);
    if (colHit.collider.kind === 'box') {
      surface = 'stone';
      objectLabel = 'structure';
    } else if (colHit.collider.radius < 0.72) {
      surface = 'wood';
      objectLabel = 'tree';
    } else if (colHit.collider.radius > 1.45) {
      surface = 'stone';
      objectLabel = 'rock';
    } else {
      surface = 'stone';
      objectLabel = 'pillar';
    }
  }

  // 2. Fast terrain height march (coarse 6m step + 6-iteration binary refine)
  const step = 6.0;
  let prevT = 0.5;
  for (let t = step; t <= bestDist; t += step) {
    _tmpPt.copy(origin).addScaledVector(dir, t);
    const groundY = sampler.groundHeight(_tmpPt.x, _tmpPt.z, params);
    if (_tmpPt.y <= groundY) {
      let lo = prevT;
      let hi = t;
      for (let r = 0; r < 6; r++) {
        const mid = (lo + hi) * 0.5;
        _tmpPt.copy(origin).addScaledVector(dir, mid);
        const gy = sampler.groundHeight(_tmpPt.x, _tmpPt.z, params);
        if (_tmpPt.y <= gy) hi = mid;
        else lo = mid;
      }
      bestDist = hi;
      hit = true;
      hitPoint.copy(origin).addScaledVector(dir, bestDist);
      const sC = sampler.sample(hitPoint.x, hitPoint.z, params);
      const eps = 0.6;
      const hX = sampler.groundHeight(hitPoint.x + eps, hitPoint.z, params);
      const hZ = sampler.groundHeight(hitPoint.x, hitPoint.z + eps, params);
      const h0 = sampler.groundHeight(hitPoint.x, hitPoint.z, params);
      hitNormal.set(h0 - hX, eps, h0 - hZ).normalize();
      surface = hitPoint.y <= params.waterLevel + 0.08 ? 'water' : sC.pathFactor > 0.35 ? 'dirt' : sC.biomes.spikes > 0.45 || sC.wallDistance < 2 ? 'stone' : 'dirt';
      objectLabel = 'terrain';
      break;
    }
    prevT = t;
  }

  return {
    hit,
    point: hitPoint,
    normal: hitNormal,
    surface,
    distance: bestDist,
    object: objectLabel,
    isMoving: false,
    entityId: null,
  };
}

/**
 * Project the viewmodel muzzle anchor from the viewmodel camera into screen space,
 * then back into world space with the main camera so tracers always leave the
 * visible barrel tip regardless of FOV differences.
 */
export function projectMuzzleToWorld(
  muzzleAnchor: THREE.Object3D,
  viewmodelCamera: THREE.PerspectiveCamera,
  mainCamera: THREE.PerspectiveCamera,
  out: THREE.Vector3
): THREE.Vector3 {
  muzzleAnchor.updateWorldMatrix(true, false);
  muzzleAnchor.getWorldPosition(_tmpNdc);
  _tmpNdc.project(viewmodelCamera);
  _tmpNdc.z = -0.82; // Place near the player in main-camera clip space
  out.copy(_tmpNdc).unproject(mainCamera);
  return out;
}

function createDecalTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 4, 4, 0.96)');
  grad.addColorStop(0.32, 'rgba(20, 14, 12, 0.85)');
  grad.addColorStop(0.65, 'rgba(42, 32, 28, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled hitscan visual effects: traveling tracers, shared-fog particles,
 * ring-buffered bullet hole decals (skipped on moving objects), and two
 * persistent world PointLights kept in the scene at intensity 0 when idle.
 */
export class BallisticsSystem {
  private readonly group = new THREE.Group();
  private readonly tracers: TracerEntry[] = [];
  private readonly particles: ParticleEntry[] = [];
  private readonly decals: DecalEntry[] = [];
  private tracerCursor = 0;
  private particleCursor = 0;
  private decalCursor = 0;

  // Two persistent world lights created at startup — NEVER added, removed, or hidden
  private readonly muzzleLight: THREE.PointLight;
  private readonly impactLight: THREE.PointLight;
  private muzzleLightTimer = 0;
  private impactLightTimer = 0;
  private impactLightPeak = 8.0;

  // Timing metrics for shot detection cost reporting
  private shotTimesMs: number[] = [];

  constructor(scene: THREE.Scene) {
    this.muzzleLight = new THREE.PointLight(0xffb466, 0, 14, 2);
    this.impactLight = new THREE.PointLight(0xffa458, 0, 12, 2);
    scene.add(this.muzzleLight, this.impactLight);

    // Traveling tracer pool
    for (let i = 0; i < MAX_TRACERS; i++) {
      const arr = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(arr, 3);
      geo.setAttribute('position', posAttr);
      const mat = new THREE.LineBasicMaterial({
        color: 0xffd28a,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.group.add(line);
      this.tracers.push({
        line,
        posAttr,
        mat,
        start: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        totalDist: 0,
        traveled: 0,
        speed: 380,
        length: 14,
        active: false,
      });
    }

    // Shared-fog impact particle pool
    const partGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x9c8c80,
        roughness: 0.85,
        metalness: 0.1,
      });
      patchMaterialWithSharedFog(mat);
      const mesh = new THREE.Mesh(partGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.35,
        gravity: 18,
        active: false,
      });
    }

    // Shared-fog bullet hole decal ring buffer
    const decalTex = createDecalTexture();
    const decalGeo = new THREE.PlaneGeometry(0.28, 0.28);
    for (let i = 0; i < MAX_DECALS; i++) {
      const mat = new THREE.MeshStandardMaterial({
        map: decalTex,
        transparent: true,
        depthWrite: false,
        roughness: 0.95,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      patchMaterialWithSharedFog(mat);
      const mesh = new THREE.Mesh(decalGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.decals.push({ mesh, mat, active: false });
    }

    scene.add(this.group);
  }

  public clearDecalsAndTracers(): void {
    for (const t of this.tracers) {
      t.active = false;
      t.line.visible = false;
    }
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const d of this.decals) {
      d.active = false;
      d.mesh.visible = false;
    }
  }

  /**
   * Temporarily reveals one tracer, one impact particle, and one decal so
   * `renderer.compile(scene, camera)` compiles all hitscan VFX shaders upfront.
   */
  public setPrecompileVisible(enable: boolean): void {
    if (this.tracers[0] && !this.tracers[0].active) this.tracers[0].line.visible = enable;
    if (this.particles[0] && !this.particles[0].active) this.particles[0].mesh.visible = enable;
    if (this.decals[0] && !this.decals[0].active) this.decals[0].mesh.visible = enable;
  }

  public fireAndPlay(
    weapon: string,
    muzzleWorldPos: THREE.Vector3,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    collisions: CollisionWorld,
    sampler: WorldSampler,
    params: WorldParams,
    range = MAX_SHOT_DIST,
    /** For all but the first pellet of a shot. */
    silent = false
  ): HitResult {
    const t0 = performance.now();
    const result = detectShot(origin, direction, range, collisions, sampler, params);
    const ms = performance.now() - t0;
    this.shotTimesMs.push(ms);
    if (this.shotTimesMs.length > 60) this.shotTimesMs.shift();

    if (silent) {
      this.playShotEffects(muzzleWorldPos, result);
      return result;
    }

    // Always emit player:shot (including misses)
    audioBus.emit('player:shot', {
      weapon,
      origin: { x: origin.x, y: origin.y, z: origin.z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
      hit: result.hit,
      distance: result.distance,
      surface: result.hit ? result.surface : undefined,
    });

    if (result.hit) {
      audioBus.emit('player:impact', {
        weapon,
        surface: result.surface,
        position: { x: result.point.x, y: result.point.y, z: result.point.z },
        normal: { x: result.normal.x, y: result.normal.y, z: result.normal.z },
        distance: result.distance,
      });
    }

    this.playShotEffects(muzzleWorldPos, result);
    return result;
  }

  /** A streak from one point to another, `length` meters long. */
  public tracer(from: THREE.Vector3, to: THREE.Vector3, speed: number, length: number): void {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    t.start.copy(from);
    t.dir.copy(to).sub(from);
    t.totalDist = Math.max(0.5, t.dir.length());
    t.dir.divideScalar(t.totalDist);
    t.traveled = 0;
    t.speed = speed;
    t.length = length;
    t.active = true;
    t.line.visible = true;
  }

  /**
   * Pure visual playback driven strictly by HitResult — reusable for remote/enemy shots.
   */
  public playShotEffects(muzzleWorldPos: THREE.Vector3, result: HitResult): void {
    // 1. Snap persistent world muzzle flash light
    this.muzzleLight.position.copy(muzzleWorldPos);
    this.muzzleLight.intensity = 6.5;
    this.muzzleLightTimer = 0.055;

    // 2. Spawn short traveling tracer streak from barrel tip to hit point
    this.tracer(muzzleWorldPos, result.point, 380, 12);

    if (!result.hit) return;

    // 3. Snap persistent world impact light
    this.impactLight.position.copy(result.point).addScaledVector(result.normal, 0.35);
    this.impactLightPeak = result.surface === 'metal' ? 11.0 : result.surface === 'stone' ? 8.5 : 5.0;
    this.impactLight.color.setHex(
      result.surface === 'metal' ? 0xffe09a : result.surface === 'wood' ? 0xc9966a : 0xff9a52
    );
    this.impactLight.intensity = this.impactLightPeak;
    this.impactLightTimer = 0.07;

    // 4. Surface-matched particle burst
    const count = result.surface === 'metal' ? 10 : result.surface === 'stone' ? 8 : 7;
    const baseColor =
      result.surface === 'metal'
        ? 0xffcf78
        : result.surface === 'stone'
          ? 0xc49c7e
          : result.surface === 'wood'
            ? 0x7d583e
            : result.surface === 'water'
              ? 0x8a2c28
              : 0x5c4a3f;

    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      p.mesh.position.copy(result.point).addScaledVector(result.normal, 0.06);
      const speed = result.surface === 'metal' ? 8 + Math.random() * 10 : 4 + Math.random() * 6;
      p.vel.set(
        result.normal.x + (Math.random() - 0.5) * 1.4,
        result.normal.y + Math.random() * 0.9,
        result.normal.z + (Math.random() - 0.5) * 1.4
      )
        .normalize()
        .multiplyScalar(speed);
      p.life = 0;
      p.maxLife = 0.22 + Math.random() * 0.25;
      p.gravity = result.surface === 'dirt' ? 16 : 22;
      p.mat.color.setHex(baseColor);
      p.mat.emissive.setHex(result.surface === 'metal' || (result.surface === 'stone' && i < 3) ? 0xff9238 : 0x000000);
      p.mat.emissiveIntensity = result.surface === 'metal' ? 1.8 : 0.9;
      p.mesh.scale.setScalar(result.surface === 'dirt' ? 1.3 : 0.75 + Math.random() * 0.6);
      p.mesh.visible = true;
      p.active = true;
    }

    // 5. Bullet hole decal (never placed on moving objects or water)
    if (!result.isMoving && result.surface !== 'water') {
      const d = this.decals[this.decalCursor];
      this.decalCursor = (this.decalCursor + 1) % this.decals.length;
      d.mesh.position.copy(result.point).addScaledVector(result.normal, 0.03);
      d.mesh.quaternion.setFromUnitVectors(_tmpUp, result.normal);
      d.mesh.rotateZ(Math.random() * Math.PI * 2);
      const sz = result.surface === 'stone' ? 1.15 : result.surface === 'wood' ? 0.85 : 1.05;
      d.mesh.scale.setScalar(sz);
      d.mesh.visible = true;
      d.active = true;
    }
  }

  public getShotStats(): { avgMs: number; worstMs: number; count: number } {
    const n = this.shotTimesMs.length;
    if (n === 0) return { avgMs: 0, worstMs: 0, count: 0 };
    let sum = 0;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      sum += this.shotTimesMs[i];
      if (this.shotTimesMs[i] > worst) worst = this.shotTimesMs[i];
    }
    return { avgMs: sum / n, worstMs: worst, count: n };
  }

  public update(dt: number): void {
    // Persistent world light decays (stay at intensity 0 when idle)
    if (this.muzzleLightTimer > 0) {
      this.muzzleLightTimer = Math.max(0, this.muzzleLightTimer - dt);
      this.muzzleLight.intensity = 6.5 * (this.muzzleLightTimer / 0.055);
    } else if (this.muzzleLight.intensity !== 0) {
      this.muzzleLight.intensity = 0;
    }

    if (this.impactLightTimer > 0) {
      this.impactLightTimer = Math.max(0, this.impactLightTimer - dt);
      this.impactLight.intensity = this.impactLightPeak * (this.impactLightTimer / 0.07);
    } else if (this.impactLight.intensity !== 0) {
      this.impactLight.intensity = 0;
    }

    // Advance traveling tracers
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.traveled += t.speed * dt;
      const head = Math.min(t.traveled, t.totalDist);
      const tail = Math.max(0, t.traveled - t.length);
      if (tail >= t.totalDist) {
        t.active = false;
        t.line.visible = false;
        continue;
      }
      const arr = t.posAttr.array as Float32Array;
      arr[0] = t.start.x + t.dir.x * tail;
      arr[1] = t.start.y + t.dir.y * tail;
      arr[2] = t.start.z + t.dir.z * tail;
      arr[3] = t.start.x + t.dir.x * head;
      arr[4] = t.start.y + t.dir.y * head;
      arr[5] = t.start.z + t.dir.z * head;
      t.posAttr.needsUpdate = true;
    }

    // Advance impact particles
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.multiplyScalar(Math.max(0.2, 1 - dt * 2.2));
    }
  }
}
