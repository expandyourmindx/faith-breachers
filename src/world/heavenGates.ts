import * as THREE from 'three';
import { Gate, GATE_POOL } from '../enemies/gates';

/** Fog may cover this much of them at most, or they could not be made out from `hostSpawnSeen`. */
const MAX_FOG = 0.3;
/** Brightest they get. Below the bloom threshold (0.82), so they never glow or wash out whoever steps out. */
const BRIGHTEST = 0.74;
/** Meters the sheet reaches below the gate, for uneven ground, and beyond its edges, for the scorched rim. */
const BELOW = 3;
const MARGIN = 2.5;

const VERTEX = /* glsl */ `
  attribute vec4 aGate; // width, height, how far open, seed
  varying vec2 vAt;
  varying vec3 vRay;
  flat varying vec4 vGate;
  varying float vDist;
  void main() {
    vGate = aGate;
    float there = step(0.001, aGate.z);
    // Meters: across from the middle, up from the foot
    vAt = vec2(position.x * (aGate.x * 1.4 + ${(MARGIN * 2).toFixed(1)}), position.y * (aGate.y + ${(BELOW + MARGIN).toFixed(1)}) - ${BELOW.toFixed(1)});
    vec4 world = instanceMatrix * vec4(vAt * there, 0.0, 1.0);
    vec3 ray = world.xyz - cameraPosition;
    vDist = length(ray);
    // Seen from the gate: across, up, into it
    vRay = vec3(dot(ray, instanceMatrix[0].xyz), ray.y, -dot(ray, instanceMatrix[2].xyz));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFog;
  uniform float uFogDensity;
  varying vec2 vAt;
  varying vec3 vRay;
  flat varying vec4 vGate;
  varying float vDist;

  /** Whole numbers only: two ways to add up to nearly the same one must not differ, or edges break into steps. */
  float hash(float n) {
    float p = fract(floor(n + 0.5) * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }
  float hash2(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.29 + noise(p * 4.3 + 19.1) * 0.16; }
  /** Straight lines between random points: torn, not wavy. */
  float jag(float y, float seed) {
    float i = floor(y);
    return mix(hash(i + seed), hash(i + 1.0 + seed), y - i);
  }

  /** Spires side by side, their feet in the clouds. x: how much of the pixel they cover, y: how far round to the lit side. */
  vec2 spires(vec2 q, float perUnit, float low, float high, float seed, float soft) {
    float x = q.x * perUnit;
    float i = floor(x);
    float f = x - i - 0.5;
    float top = mix(low, high, hash(i + seed));
    float wide = mix(0.13, 0.27, hash(i + seed + 31.0));
    float neck = top * 0.62;
    // A shaft with a ledge, then a long point
    float half_ = q.y < neck ? wide * (q.y > neck * 0.9 ? 1.18 : 1.0) : wide * 0.82 * max(0.0, 1.0 - (q.y - neck) / (top - neck));
    float s = soft * perUnit;
    return vec2(smoothstep(-s, s, half_ - abs(f)) * step(q.y, top), clamp(f / max(wide, 0.01) * 0.5 + 0.5, 0.0, 1.0));
  }

  float ring(vec2 q, vec2 at, float r, float squash, float tilt, float soft) {
    vec2 p = q - at;
    p = vec2(p.x * cos(tilt) - p.y * sin(tilt), (p.x * sin(tilt) + p.y * cos(tilt)) / squash);
    return 1.0 - smoothstep(0.004, 0.004 + soft * 1.5, abs(length(p) - r) * mix(squash, 1.0, abs(p.x) / max(length(p), 1e-3)));
  }

  vec3 heaven(float width, float height, float seed) {
    // Things deeper inside move less than its edge as the player walks past: a window, not a picture
    vec2 slant = clamp(vRay.xy / max(abs(vRay.z), 1.0), -1.5, 1.5) * vec2(1.0, 0.35);
    vec2 at = vAt / height;
    float soft = fwidth(vAt.x) / height;
    vec2 deep = at + slant * 1.5;
    vec2 mid = at + slant * 0.8;
    vec2 close = at + slant * 0.35;

    vec3 col = mix(vec3(0.72, 0.47, 0.17), vec3(0.10, 0.25, 0.56), smoothstep(0.22, 0.85, deep.y));
    vec2 sun = deep - vec2(0.05, 0.42);
    col += vec3(0.26, 0.19, 0.08) * exp(-dot(sun, sun) * 16.0);
    float c = fbm(vec2(deep.x * 3.0 + seed + uTime * 0.02, deep.y * 4.5));
    col = mix(col, vec3(0.76, 0.62, 0.38), smoothstep(0.42, 0.85, c) * 0.7);

    float r = max(ring(deep, vec2(0.03, 0.66), 0.17, 0.26, 0.22, soft), ring(deep, vec2(0.03, 0.66), 0.13, 0.26, 0.22, soft));
    col = mix(col, vec3(0.74, 0.58, 0.28), r * 0.6);

    vec2 far = spires(mid + vec2(seed * 0.7, 0.0), 6.5, 0.36, 0.62, seed, soft);
    col = mix(col, mix(vec3(0.30, 0.30, 0.42), vec3(0.66, 0.50, 0.28), smoothstep(0.35, 0.8, far.y)), far.x * 0.85);
    float haze = smoothstep(0.42, 0.1, mid.y + 0.12 * fbm(vec2(mid.x * 5.0 + seed, uTime * 0.05)));
    col = mix(col, vec3(0.68, 0.45, 0.18), haze * 0.7);

    vec2 near = spires(close + vec2(seed * 1.3 + 0.4, 0.0), 3.1, 0.2, 0.46, seed + 9.0, soft);
    col = mix(col, mix(vec3(0.16, 0.15, 0.24), vec3(0.62, 0.44, 0.2), smoothstep(0.55, 0.85, near.y)), near.x * 0.95);

    // Clouds they walk out of, darker towards the foot so pale robes stand out
    float bank = close.y + 0.10 * (fbm(vec2(close.x * 8.0 + seed - uTime * 0.06, close.y * 9.0)) - 0.5);
    col = mix(col, vec3(0.50, 0.30, 0.11), smoothstep(0.20, 0.10, bank));
    return mix(col, vec3(0.24, 0.13, 0.05), smoothstep(0.11, 0.0, bank) * 0.8);
  }

  void main() {
    float width = vGate.x;
    float height = vGate.y;
    float seed = vGate.w;
    // First a crack from the ground up, then it is pulled apart
    float tall = height * smoothstep(0.0, 0.45, vGate.z);
    float wide = width * mix(0.05, 1.0, smoothstep(0.2, 1.0, vGate.z));
    float up = clamp(vAt.y / max(tall, 0.1), 0.0, 1.0);

    // Full width where they walk, a point at the top
    float past = clamp((up - 0.2) / 0.8, 0.0, 1.0);
    float shape = 1.0 - pow(past, 1.9);
    float s = seed * 17.0 + (vAt.x < 0.0 ? 0.0 : 50.0);
    float torn = (jag(vAt.y * 0.37, s) - 0.4) * 0.34 + (jag(vAt.y * 1.3, s + 5.0) - 0.5) * 0.13;
    // The whole tear runs crooked, and shivers a little
    float sway = ((jag(vAt.y * 0.21, seed + 3.0) - 0.5) * 0.34 + (noise(vec2(up * 3.0 + seed, uTime * 0.25)) - 0.5) * 0.06) * smoothstep(0.1, 0.45, up);
    float inside = wide * 0.5 * (shape + torn * smoothstep(0.0, 0.1, 1.0 - up)) - abs(vAt.x - sway * wide);
    inside = min(inside, (tall - vAt.y) * 0.4);

    // Wider from afar, or it would be thinner than a pixel there
    float pixel = max(fwidth(vAt.x), 1e-3);
    float rim = (0.35 + vDist * 0.006) * smoothstep(0.0, 0.3, vGate.z);
    float char_ = rim * (0.6 + 0.9 * jag(vAt.y * 2.7, s + 11.0));
    float a = smoothstep(-char_ - pixel, -char_ * 0.55, inside);
    if (a < 0.03) discard;

    vec3 col = heaven(width, height, seed);
    // Charred from the edge inwards, with a thin line still smouldering
    vec3 burnt = vec3(0.012, 0.009, 0.008);
    float ember = smoothstep(0.0, rim * 0.35, inside) * (1.0 - smoothstep(rim * 0.35, rim * 0.95, inside));
    col = mix(burnt, col, smoothstep(rim * 0.1, rim * 0.95, inside));
    col += vec3(0.42, 0.12, 0.02) * ember * (0.5 + 0.5 * noise(vec2(vAt.y * 2.0 + seed, uTime * 1.5)));
    col = min(col, vec3(${BRIGHTEST.toFixed(2)}));

    float fog = min(${MAX_FOG.toFixed(2)}, 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist));
    gl_FragColor = vec4(mix(col, uFog, fog), a);
  }
`;

/** Tears in the world with sunlit Heaven behind them, where the gates stand. One draw call, no lights. */
export class HeavenGates {
  private readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly shape: THREE.InstancedBufferAttribute;

  constructor(scene: THREE.Scene) {
    const sheet = new THREE.PlaneGeometry(1, 1);
    sheet.translate(0, 0.5, 0);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(GATE_POOL * 4), 4);
    this.shape.setUsage(THREE.DynamicDrawUsage);
    sheet.setAttribute('aGate', this.shape);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uTime: { value: 0 }, uFog: { value: new THREE.Color() }, uFogDensity: { value: 0 } },
      side: THREE.DoubleSide,
      // Blended only for its edge. It hides whoever is still behind it, so they appear as they step through
      transparent: true,
      depthWrite: true,
    });
    this.mesh = new THREE.InstancedMesh(sheet, mat, GATE_POOL);
    this.mesh.name = 'HeavenGates';
    // Always drawn, closed ones at size zero, so the shader stays warm
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  /** Every frame, also outside a run: a cleared gate has to vanish. */
  public update(dt: number, gates: ReadonlyArray<Gate<unknown>>, fog: THREE.FogExp2): void {
    const { uniforms } = this.mesh.material;
    uniforms.uTime.value += dt;
    uniforms.uFog.value.copy(fog.color);
    uniforms.uFogDensity.value = fog.density;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const s = this.shape.array as Float32Array;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      const o = i * 16;
      m[o] = g.nz;
      m[o + 2] = -g.nx;
      m[o + 5] = 1;
      m[o + 8] = g.nx;
      m[o + 10] = g.nz;
      m[o + 12] = g.x;
      m[o + 13] = g.y;
      m[o + 14] = g.z;
      m[o + 15] = 1;
      const k = i * 4;
      s[k] = g.width;
      s[k + 1] = g.height;
      s[k + 2] = g.live ? g.open : 0;
      s[k + 3] = Math.abs(g.x * 0.37 + g.z * 0.73) % 97 | 0;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.shape.needsUpdate = true;
  }
}
