import * as THREE from 'three';
import { GameplayConfig } from '../game/gameConfig';
import { WorldSampler } from './biomes';
import { Puffs } from './puffs';
import { WorldParams } from './types';

/** Technical limits: points in a trail, and meters between them. A slide out of a dash is the longest there is. */
const MAX_POINTS = 96;
const SPACING = 0.5;
/** Fuel covers this much height below and above the ground it lies on: a jump clears it, a wheel does not. */
const BELOW = 1.5;
const ABOVE = 1.2;
/** Flames per second and meter of trail. */
const FLAMES = 26;
/** The edges follow the ground unless it is this far from the middle, as beside a bridge. */
const MAX_STEP = 0.8;

const VERTEX = /* glsl */ `
  attribute vec2 aSpot;
  varying vec2 vSpot;
  void main() {
    vSpot = aSpot;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** aSpot: meters along the trail, and -1 to 1 across it. */
const FRAGMENT = /* glsl */ `
  uniform float uLeft;
  uniform float uLit;
  uniform float uTime;
  varying vec2 vSpot;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  void main() {
    // Ragged edges that draw in as it dries
    float side = sign(vSpot.y);
    float ragged = 0.13 * sin(vSpot.x * 1.7 + side) + 0.07 * sin(vSpot.x * 4.3 + side * 2.0);
    float rim = (0.8 + ragged) * smoothstep(0.0, 0.3, uLeft);
    float across = abs(vSpot.y);
    if (across > rim) discard;
    vec3 col;
    if (uLit > 0.5) {
      float patchy = hash(floor(vec2(vSpot.x * 2.5, vSpot.y * 2.0 + floor(uTime * 9.0) * 3.0)));
      col = mix(vec3(0.3, 0.06, 0.015), vec3(0.72, 0.3, 0.05), patchy);
    } else {
      // Black oil with smooth flat pools of sheen, and a soaked edge
      float sheen = sin(vSpot.x * 1.4 + 2.2 * sin(vSpot.y * 2.3)) + sin(vSpot.y * 5.0 + 1.6 * sin(vSpot.x * 0.8));
      col = sheen > 1.35 ? vec3(0.17, 0.08, 0.04) : sheen > 1.0 ? vec3(0.06, 0.028, 0.018) : vec3(0.012, 0.007, 0.007);
      if (across > rim - 0.1) col = vec3(0.07, 0.035, 0.022);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Follow Me: the fuel one player's last slide left behind. Dries up, or burns once lit. */
export class FuelTrail {
  public state: 'none' | 'wet' | 'lit' = 'none';
  /** Seconds left, of drying or of burning. */
  private left = 0;
  private count = 0;
  private readonly px = new Float32Array(MAX_POINTS);
  private readonly py = new Float32Array(MAX_POINTS);
  private readonly pz = new Float32Array(MAX_POINTS);
  private minX = 0;
  private maxX = 0;
  private minZ = 0;
  private maxZ = 0;
  private flames = 0;
  private readonly position = new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 6), 3);
  private readonly uniforms = { uLeft: { value: 0 }, uLit: { value: 0 }, uTime: { value: 0 } };
  private readonly geo = new THREE.BufferGeometry();

  constructor(
    scene: THREE.Scene,
    private readonly cfg: GameplayConfig,
    private readonly puffs: Puffs
  ) {
    const spot = new Float32Array(MAX_POINTS * 4);
    const index = new Uint16Array((MAX_POINTS - 1) * 6);
    for (let i = 0; i < MAX_POINTS; i++) {
      spot.set([i * SPACING, -1, i * SPACING, 1], i * 4);
      if (i < MAX_POINTS - 1) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    }
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.position);
    this.geo.setAttribute('aSpot', new THREE.BufferAttribute(spot, 2));
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.name = 'FuelTrail';
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.clear();
  }

  public clear(): void {
    this.state = 'none';
    this.count = 0;
    // One triangle of size zero is always drawn, to keep the shader warm
    this.geo.setDrawRange(0, 3);
    (this.position.array as Float32Array).fill(0, 0, 9);
    this.position.needsUpdate = true;
  }

  /** A new slide: whatever the last one left is gone, burning or not. */
  public start(): void {
    this.clear();
    this.state = 'wet';
    this.left = this.cfg.followDrySec;
    this.minX = this.minZ = Infinity;
    this.maxX = this.maxZ = -Infinity;
  }

  /** Pours fuel up to (x, y, z), the feet of the sliding player. Also over ground jumped in between. */
  public pour(x: number, y: number, z: number, sampler: WorldSampler, params: WorldParams): void {
    if (this.state !== 'wet') return;
    this.left = this.cfg.followDrySec;
    if (this.count === 0) {
      this.add(x, y, z, sampler, params);
      return;
    }
    const x0 = this.px[this.count - 1];
    const z0 = this.pz[this.count - 1];
    const d = Math.hypot(x - x0, z - z0);
    const steps = Math.floor(d / SPACING);
    for (let i = 1; i <= steps; i++) {
      const k = (i * SPACING) / d;
      const mx = x0 + (x - x0) * k;
      const mz = z0 + (z - z0) * k;
      const my = sampler.groundHeight(mx, mz, params);
      this.add(mx, Math.abs(my - y) > MAX_STEP && steps < 3 ? y : my, mz, sampler, params);
    }
  }

  private add(x: number, y: number, z: number, sampler: WorldSampler, params: WorldParams): void {
    if (this.count >= MAX_POINTS) return;
    const i = this.count++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.minX = Math.min(this.minX, x);
    this.maxX = Math.max(this.maxX, x);
    this.minZ = Math.min(this.minZ, z);
    this.maxZ = Math.max(this.maxZ, z);
    if (i === 0) return;
    this.lay(i, x - this.px[i - 1], z - this.pz[i - 1], sampler, params);
    if (i === 1) this.lay(0, x - this.px[0], z - this.pz[0], sampler, params);
    this.geo.setDrawRange(0, i * 6);
    this.position.needsUpdate = true;
  }

  /** Both edges of the strip at point `i`, on the ground. */
  private lay(i: number, dx: number, dz: number, sampler: WorldSampler, params: WorldParams): void {
    const half = this.cfg.followWidth / 2 / (Math.hypot(dx, dz) || 1);
    for (let side = 0; side < 2; side++) {
      const s = side === 0 ? half : -half;
      const x = this.px[i] + dz * s;
      const z = this.pz[i] - dx * s;
      const ground = sampler.groundHeight(x, z, params);
      this.position.setXYZ(i * 2 + side, x, (Math.abs(ground - this.py[i]) > MAX_STEP ? this.py[i] : ground) + 0.05, z);
    }
  }

  /** Whether a body of `radius` standing at (x, y, z) is in the fuel. */
  public touches(x: number, y: number, z: number, radius: number): boolean {
    const r = this.cfg.followWidth / 2 + radius;
    if (this.count === 0 || x < this.minX - r || x > this.maxX + r || z < this.minZ - r || z > this.maxZ + r) return false;
    // Points are close together, so the nearest one is near enough to the nearest spot
    const rr = r * r + (SPACING / 2) ** 2;
    for (let i = 0; i < this.count; i++) {
      const dy = y - this.py[i];
      if (dy < -BELOW || dy > ABOVE) continue;
      if ((x - this.px[i]) ** 2 + (z - this.pz[i]) ** 2 <= rr) return true;
    }
    return false;
  }

  /** Lights the whole trail. False if there is nothing left to light. */
  public light(): boolean {
    if (this.state !== 'wet') return false;
    this.state = 'lit';
    this.left = this.cfg.followBurnSec;
    this.flames = this.count * 2;
    return true;
  }

  public update(dt: number): void {
    if (this.state === 'none') return;
    this.left -= dt;
    if (this.left <= 0) {
      this.clear();
      return;
    }
    const lit = this.state === 'lit';
    this.uniforms.uLit.value = lit ? 1 : 0;
    this.uniforms.uTime.value += dt;
    this.uniforms.uLeft.value = Math.min(1, this.left / (lit ? this.cfg.followBurnSec : this.cfg.followDrySec));
    if (!lit) return;
    this.flames += this.count * SPACING * FLAMES * dt;
    for (; this.flames >= 1; this.flames--) {
      const i = Math.floor(Math.random() * this.count);
      const w = this.cfg.followWidth * 0.7;
      this.puffs.emit(
        'flame', this.px[i] + (Math.random() - 0.5) * w, this.py[i] + 0.2, this.pz[i] + (Math.random() - 0.5) * w, 0, 1, 0, 0.17
      );
    }
  }
}
