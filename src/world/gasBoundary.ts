import * as THREE from 'three';
import { GAS_START_RADIUS, PLAYABLE_RADIUS } from './types';

/** Directions sampled around the gas edge. The walls hug the terrain at each one. */
const COLUMNS = 96;
/** Ground heights refreshed per frame: the whole edge takes a quarter of a second, far faster than it moves. */
const GROUND_SAMPLES_PER_FRAME = 6;

/**
 * Geometry is stored as (direction, 0..1 up or out). The edge itself is the safe circle or the map
 * boundary, whichever comes first in that direction. Must match `frontDistance()` below.
 */
const GAS_FRONT_GLSL = /* glsl */ `
  uniform vec2 uCenter;
  uniform float uSafeR;
  uniform float uMapR;
  uniform float uGround[${COLUMNS + 1}];
  attribute float aCol;
  float mapDistance(vec2 dir) {
    float b = dot(uCenter, dir);
    return -b + sqrt(max(0.0, b * b - dot(uCenter, uCenter) + uMapR * uMapR));
  }
`;

const GAS_WALL_VERTEX = /* glsl */ `
  ${GAS_FRONT_GLSL}
  uniform float uOffset;
  uniform float uBase;
  uniform float uHeight;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec2 dir = position.xz;
    float r = min(uSafeR, mapDistance(dir)) + uOffset;
    vec3 wp = vec3(uCenter.x + dir.x * r, uGround[int(aCol)] + uBase + position.y * uHeight, uCenter.y + dir.y * r);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const GAS_BLANKET_VERTEX = /* glsl */ `
  ${GAS_FRONT_GLSL}
  uniform float uBase;
  varying vec3 vWorldPos;
  varying float vPast; // meters beyond the edge
  varying float vOut; // 0 at the edge, 1 past the map
  void main() {
    vec2 dir = position.xz;
    float mapD = mapDistance(dir);
    float front = min(uSafeR, mapD);
    vOut = position.y;
    vPast = mix(-14.0, mapD + 93.0 - front, vOut * vOut);
    vec2 xz = uCenter + dir * (front + vPast);
    vWorldPos = vec3(xz.x, uGround[int(aCol)] + uBase, xz.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
  }
`;

const GAS_WALL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uGasColor;
  uniform vec3 uGasDeep;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // Billowing low-hanging mustard gas turbulence
    vec2 uv = vec2(vUv.x * 16.0 + uTime * 0.025, vUv.y * 2.5 - uTime * 0.015);
    float n1 = fbm(uv);
    float n2 = fbm(uv * 1.9 - vec2(uTime * 0.02, 0.0));
    float cloud = smoothstep(0.22, 0.82, n1 * 0.65 + n2 * 0.35);

    // Dense near ground, ragged wispy top edge
    float topFade = 1.0 - smoothstep(0.32, 0.96, vUv.y + (n1 - 0.5) * 0.35);
    float botFade = smoothstep(0.0, 0.12, vUv.y);
    float alpha = cloud * topFade * botFade * uOpacity;

    vec3 col = mix(uGasDeep, uGasColor, n2 * 0.8 + (1.0 - vUv.y) * 0.2);
    gl_FragColor = vec4(col, alpha);
  }
`;

const GAS_BLANKET_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uGasColor;
  uniform vec3 uGasDeep;
  varying vec3 vWorldPos;
  varying float vPast;
  varying float vOut;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float n = fbm(vWorldPos.xz * 0.032 + vec2(uTime * 0.04, -uTime * 0.02));
    float edge = (n - 0.5) * 18.0;
    float innerFade = smoothstep(edge, edge + 26.0, vPast);
    float outerFade = 1.0 - smoothstep(0.9, 1.0, vOut);
    float alpha = innerFade * outerFade * (0.35 + n * 0.45);
    vec3 col = mix(uGasDeep, uGasColor, n);
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Turns the square points into soft, uneven puffs, and thins them out before they fill the screen. */
function shapeGasPuffs(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vNear;\nvarying float vTurn;')
    .replace('#include <fog_vertex>', '#include <fog_vertex>\nvNear = smoothstep(5.0, 20.0, -mvPosition.z);\nvTurn = float(gl_VertexID) * 2.4;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vNear;\nvarying float vTurn;')
    .replace(
      '#include <map_particle_fragment>',
      `vec2 puff = gl_PointCoord - 0.5;
      float around = atan(puff.y, puff.x) + vTurn;
      float edge = 0.4 + 0.06 * sin(around * 3.0) + 0.04 * sin(around * 5.0 + vTurn);
      float body = 1.0 - smoothstep(0.0, edge, length(puff));
      diffuseColor.a *= body * body * vNear;
      if (diffuseColor.a < 0.004) discard;`
    );
}

/** The gas edge the visuals follow: a safe circle, in world XZ. */
export interface GasCircle {
  x: number;
  z: number;
  r: number;
}

/** Flat strip around the full circle: `rows` steps of (direction, 0..1). */
function createFrontGeometry(rows: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= COLUMNS; c++) {
      const a = (c / COLUMNS) * Math.PI * 2;
      pos.push(Math.cos(a), r / rows, Math.sin(a));
      uv.push(c / COLUMNS, r / rows);
      col.push(c);
      if (r < rows && c < COLUMNS) {
        const v = r * (COLUMNS + 1) + c;
        index.push(v, v + 1, v + COLUMNS + 1, v + 1, v + COLUMNS + 2, v + COLUMNS + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 1));
  geo.setIndex(index);
  return geo;
}

/** Mustard gas visuals. The edge moves, and all of it stays one set of meshes with uniforms. */
export class GasBoundarySystem {
  private readonly group = new THREE.Group();
  private readonly ground = new Float32Array(COLUMNS + 1);
  private groundCursor = 0;
  private readonly circle: GasCircle = { x: 0, z: 0, r: GAS_START_RADIUS };
  // Shared by every material
  private readonly uTime = { value: 0 };
  private readonly uCenter = { value: new THREE.Vector2() };
  private readonly uSafeR = { value: GAS_START_RADIUS };
  private readonly uGround = { value: this.ground };
  private readonly gasParticles: THREE.Points;
  private readonly particleAngles: Float32Array;
  private readonly particleOffsets: Float32Array;
  private readonly particleHeights: Float32Array;
  private readonly particleCount = 900;

  constructor(scene: THREE.Scene) {
    const shared = {
      uTime: this.uTime,
      uCenter: this.uCenter,
      uSafeR: this.uSafeR,
      uMapR: { value: GAS_START_RADIUS },
      uGround: this.uGround,
      uGasColor: { value: new THREE.Color('#b5a336') },
      uGasDeep: { value: new THREE.Color('#4f4714') },
    };
    const add = (geo: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, own: object): void => {
      const mat = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { ...shared, ...own },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false; // the shader places the vertices
      this.group.add(mesh);
    };

    // 3 low-hanging gas walls, each thicker than the one in front
    const wallGeo = createFrontGeometry(1);
    for (const w of [
      { offset: 8, base: -5, height: 24, opacity: 0.42 },
      { offset: 39, base: -6, height: 32, opacity: 0.65 },
      { offset: 55, base: -7, height: 40, opacity: 0.85 },
    ]) {
      add(wallGeo, GAS_WALL_VERTEX, GAS_WALL_FRAGMENT, {
        uOffset: { value: w.offset },
        uBase: { value: w.base },
        uHeight: { value: w.height },
        uOpacity: { value: w.opacity },
      });
    }

    // 2 ground-hugging gas sheets reaching from the edge to beyond the map
    const blanketGeo = createFrontGeometry(6);
    for (const base of [1.2, 5]) {
      add(blanketGeo, GAS_BLANKET_VERTEX, GAS_BLANKET_FRAGMENT, { uBase: { value: base } });
    }

    // Swirling mustard-gas cloud particles along the edge
    const positions = new Float32Array(this.particleCount * 3);
    this.particleAngles = new Float32Array(this.particleCount);
    this.particleOffsets = new Float32Array(this.particleCount);
    this.particleHeights = new Float32Array(this.particleCount);
    for (let i = 0; i < this.particleCount; i++) {
      this.particleAngles[i] = Math.random() * Math.PI * 2;
      this.particleOffsets[i] = Math.random() * (PLAYABLE_RADIUS - GAS_START_RADIUS + 26);
      this.particleHeights[i] = Math.random() * 16 - 1;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color('#c2af3b'),
      size: 5,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    pMat.onBeforeCompile = shapeGasPuffs;
    this.gasParticles = new THREE.Points(pGeo, pMat);
    this.gasParticles.frustumCulled = false;
    this.group.add(this.gasParticles);

    scene.add(this.group);
  }

  /** Distance from the circle's center to the gas along (dx, dz). Same math as GAS_FRONT_GLSL. */
  private frontDistance(dx: number, dz: number): number {
    const { x, z, r } = this.circle;
    const b = x * dx + z * dz;
    const map = -b + Math.sqrt(Math.max(0, b * b - (x * x + z * z) + GAS_START_RADIUS * GAS_START_RADIUS));
    return Math.min(r, map);
  }

  private sampleGround(col: number, groundY: (x: number, z: number) => number): void {
    const a = (col / COLUMNS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const d = this.frontDistance(dx, dz) + 8;
    this.ground[col] = groundY(this.circle.x + dx * d, this.circle.z + dz * d);
    if (col === 0) this.ground[COLUMNS] = this.ground[0];
  }

  public update(dt: number, elapsed: number, safe: Readonly<GasCircle>, groundY: (x: number, z: number) => number): void {
    const c = this.circle;
    // A jump (new run, new seed, Dev Mode skip) needs the whole edge re-read at once
    const jumped = Math.hypot(safe.x - c.x, safe.z - c.z) + Math.abs(safe.r - c.r) > 20;
    c.x = safe.x;
    c.z = safe.z;
    c.r = safe.r;
    this.uTime.value = elapsed;
    this.uCenter.value.set(c.x, c.z);
    this.uSafeR.value = c.r;
    const n = jumped ? COLUMNS : GROUND_SAMPLES_PER_FRAME;
    for (let i = 0; i < n; i++) {
      this.sampleGround(this.groundCursor, groundY);
      this.groundCursor = (this.groundCursor + 1) % COLUMNS;
    }

    const attr = this.gasParticles.geometry.attributes.position;
    const pos = attr.array as Float32Array;
    for (let i = 0; i < this.particleCount; i++) {
      this.particleAngles[i] = (this.particleAngles[i] + dt * 0.018 * (0.7 + (i % 3) * 0.2)) % (Math.PI * 2);
      const ang = this.particleAngles[i];
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const d = this.frontDistance(dx, dz) + this.particleOffsets[i] + Math.sin(elapsed * 0.4 + i) * 1.5;
      pos[i * 3] = c.x + dx * d;
      pos[i * 3 + 1] = this.ground[Math.floor((ang / (Math.PI * 2)) * COLUMNS)] + this.particleHeights[i];
      pos[i * 3 + 2] = c.z + dz * d;
    }
    attr.needsUpdate = true;
  }
}
