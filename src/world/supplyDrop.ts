import * as THREE from 'three';
import type { GameplayConfig } from '../game/gameConfig';

/** Seven crates and seven machines. */
const MAX_LOADS = 14;
/** Meters: half the width of the fire around a load, and how much of the view it covers at least. */
const HEAD_WIDTH = 3.2;
const MIN_VIEW = 0.0045;
/** How far to the side of the way to it a load comes from, and how far from behind the player, for each meter down. */
const ASIDE = 1.15;
const BEHIND = 0.45;
/** Seconds between a crate and the machine that belongs to it. */
const PAIR_GAP = 0.35;
/** The most fog may cover of a trail. */
const MAX_FOG = 0.45;

const VERTEX = /* glsl */ `
  attribute vec3 aHead;
  attribute vec3 aTail;
  // Heat, 1 while it falls, and how much of the trail is left
  attribute vec2 aState;
  varying vec2 vAt;
  varying vec2 vState;
  varying float vDist;
  void main() {
    vec3 along = aTail - aHead;
    vec3 dir = normalize(along + vec3(0.0, 1e-4, 0.0));
    // Runs a little past the load, so its fire wraps around it
    float t = position.y;
    vec3 p = aHead + along * max(0.0, t) + dir * min(0.0, t) * ${(HEAD_WIDTH * 12).toFixed(1)};
    float dist = distance(p, cameraPosition);
    float width = max(${HEAD_WIDTH.toFixed(1)}, dist * ${MIN_VIEW.toFixed(4)}) * mix(1.0, 0.45, max(0.0, t));
    vec3 side = normalize(cross(dir, cameraPosition - p) + vec3(1e-5));
    vAt = vec2(position.x * 2.0, t);
    vState = aState;
    vDist = dist;
    gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * 2.0 * width, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uFog;
  uniform float uFogDensity;
  varying vec2 vAt;
  varying vec2 vState;
  varying float vDist;
  void main() {
    float t = max(0.0, vAt.y);
    float across = abs(vAt.x);
    float nose = vAt.y < 0.0 ? sqrt(max(0.0, 1.0 - pow(vAt.y / 0.1, 2.0))) : 1.0;
    float body = 1.0 - smoothstep(0.35, 1.0, across / max(0.05, nose));
    float fire = vState.x * exp(-t * 7.0);
    vec3 smoke = vec3(0.075, 0.05, 0.042);
    vec3 flame = mix(vec3(0.62, 0.16, 0.03), vec3(0.8, 0.56, 0.26), (1.0 - across) * exp(-t * 16.0));
    vec3 col = mix(smoke, flame, clamp(fire * 1.6, 0.0, 1.0));
    float alpha = body * vState.y * (0.75 * pow(1.0 - t, 1.4) + fire);
    float fog = min(${MAX_FOG.toFixed(2)}, 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist));
    // Stays under the bloom threshold (0.82)
    gl_FragColor = vec4(mix(col, uFog, fog), min(0.95, alpha));
    if (gl_FragColor.a < 0.01) discard;
  }
`;

/** Something the Order sends: it hangs in the air at `offset` from where it will stand, or is not there yet (null). */
export interface DropLoad {
  readonly position: THREE.Vector3;
  readonly active: boolean;
  hang(offset: THREE.Vector3 | null): void;
}

interface Drop {
  load: DropLoad | null;
  /** Seconds until it comes into sight, then since it landed. */
  wait: number;
  fall: number;
  smoke: number;
  state: 'waiting' | 'falling' | 'down' | 'over';
  readonly from: THREE.Vector3;
}

/**
 * The crates and stat machines of a run, thrown down from the Order's world as the player crosses the breach. Each one
 * burns across the sky and leaves a trail pointing at where it stands. One draw call, all in the shader.
 */
export class SupplyDrop {
  /** A load comes into sight, or hits the ground, at the place it will stand. */
  public onFall?: (at: THREE.Vector3) => void;
  public onLand?: (at: THREE.Vector3) => void;

  private readonly drops: Drop[] = Array.from({ length: MAX_LOADS }, () => ({ load: null, wait: 0, fall: 0, smoke: 0, state: 'over', from: new THREE.Vector3() }));
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private readonly heads = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LOADS * 3), 3);
  private readonly tails = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LOADS * 3), 3);
  private readonly states = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LOADS * 2), 2);
  private readonly at = new THREE.Vector3();
  private running = false;

  constructor(scene: THREE.Scene, private readonly cfg: GameplayConfig) {
    const plane = new THREE.PlaneGeometry(1, 1.1, 1, 14).translate(0, 0.45, 0);
    this.geo.index = plane.index;
    this.geo.setAttribute('position', plane.attributes.position);
    this.geo.setAttribute('aHead', this.heads);
    this.geo.setAttribute('aTail', this.tails);
    this.geo.setAttribute('aState', this.states);
    this.geo.instanceCount = MAX_LOADS;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      uniforms: { uFog: { value: new THREE.Color() }, uFogDensity: { value: 0 } },
    });
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.name = 'SupplyDrop';
    mesh.frustumCulled = false;
    mesh.renderOrder = 23;
    scene.add(mesh);
  }

  /** Takes all of them off the map until `start`. In pairs: a crate, then its machine or null. */
  public hold(loads: ReadonlyArray<DropLoad | null>): void {
    this.running = false;
    this.states.array.fill(0);
    this.states.needsUpdate = true;
    this.drops.forEach((d, i) => {
      d.load = loads[i]?.active ? loads[i] : null;
      d.state = d.load ? 'waiting' : 'over';
      d.load?.hang(null);
    });
  }

  /** The player crossed at (x, z), looking along (dirX, dirZ). The closest pair comes first. */
  public start(x: number, z: number, dirX: number, dirZ: number): void {
    const { cfg } = this;
    const far = (i: number): number => {
      const p = (this.drops[i].load ?? this.drops[i + 1].load)?.position;
      return p ? Math.hypot(p.x - x, p.z - z) : Infinity;
    };
    const order: number[] = [];
    for (let i = 0; i < MAX_LOADS; i += 2) order.push(i);
    order.sort((a, b) => far(a) - far(b));
    order.forEach((i, n) => {
      for (const k of [0, 1]) {
        const d = this.drops[i + k];
        if (!d.load) continue;
        const { x: px, z: pz } = d.load.position;
        // Across the view, from the other side of the way ahead: from straight behind nobody would see it come
        const side = (px - x) * -dirZ + (pz - z) * dirX > 0 ? -1 : 1;
        d.from.set(-dirX * BEHIND - dirZ * side * ASIDE, 1, -dirZ * BEHIND + dirX * side * ASIDE).normalize().multiplyScalar(cfg.dropLength);
        d.wait = cfg.dropFirstSec + n * cfg.dropGapSec + k * PAIR_GAP;
        d.fall = 0;
      }
    });
    this.running = true;
  }

  /** Puts everything where it belongs, at once. */
  public finish(): void {
    for (const d of this.drops) {
      if (d.load && d.state !== 'over') d.load.hang(ZERO);
      d.state = 'over';
    }
    this.running = false;
    this.states.array.fill(0);
    this.states.needsUpdate = true;
  }

  public update(dt: number, fog: THREE.FogExp2 | null): void {
    if (!this.running) return;
    const { cfg } = this;
    let busy = false;
    for (let i = 0; i < MAX_LOADS; i++) {
      const d = this.drops[i];
      if (!d.load || d.state === 'over') {
        this.states.setXY(i, 0, 0);
        continue;
      }
      busy = true;
      const p = d.load.position;
      if (d.state === 'waiting') {
        d.wait -= dt;
        this.states.setXY(i, 0, 0);
        if (d.wait > 0) continue;
        d.state = 'falling';
        this.onFall?.(p);
      }
      if (d.state === 'falling') {
        d.fall += dt / Math.max(0.05, cfg.dropFallSec);
        const left = 1 - Math.min(1, d.fall);
        d.load.hang(this.at.copy(d.from).multiplyScalar(left));
        this.heads.setXYZ(i, p.x + this.at.x, p.y + this.at.y + 1, p.z + this.at.z);
        // The trail grows out of the sky behind it
        this.tails.setXYZ(i, p.x + d.from.x, p.y + d.from.y + 1, p.z + d.from.z);
        this.states.setXY(i, 1, 1);
        if (left > 0) continue;
        d.state = 'down';
        d.smoke = 0;
        this.onLand?.(p);
        continue;
      }
      d.smoke += dt / Math.max(0.05, cfg.dropSmokeSec);
      const rest = Math.max(0, 1 - d.smoke);
      this.states.setXY(i, Math.max(0, 1 - d.smoke * 5), rest * rest);
      if (rest === 0) d.state = 'over';
    }
    for (const a of [this.heads, this.tails, this.states]) a.needsUpdate = true;
    if (fog) {
      this.mat.uniforms.uFog.value.copy(fog.color);
      this.mat.uniforms.uFogDensity.value = fog.density;
    }
    this.running = busy;
  }
}

const ZERO = new THREE.Vector3();
