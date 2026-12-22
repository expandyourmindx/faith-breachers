import * as THREE from 'three';
import { ATMOSPHERE_PRESETS } from './atmosphere';
import { MistQualityId } from './atmosphereConfig';
import { WorldSampler } from './biomes';
import { hash2D } from './noise';
import { AtmospherePresetId, GAS_START_RADIUS, WorldParams } from './types';

const DEPTH_HELPERS_GLSL = /* glsl */ `
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
}

float depthSoftFade(float softRange) {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float sceneDepthRaw = texture2D(uDepthTex, screenUv).x;
  float sceneDist = linearizeDepth(sceneDepthRaw);
  float fragDist = linearizeDepth(gl_FragCoord.z);
  float diff = sceneDist - fragDist;
  if (diff <= 0.0) return 0.0;
  return smoothstep(0.0, softRange, diff);
}
`;

const NOISE_GLSL = /* glsl */ `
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
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}
`;

const PLANE_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PLANE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uWindSpeed;
uniform vec3 uColor;
uniform vec3 uBeaconColor;
uniform vec3 uBeaconDir;
uniform float uOpacity;
uniform float uOpacityScale;
uniform float uScatterScale;
uniform float uMaxR;
varying vec3 vWorldPos;

${NOISE_GLSL}
${DEPTH_HELPERS_GLSL}

void main() {
  float r = length(vWorldPos.xz);
  float edgeFade = 1.0 - smoothstep(uMaxR - 45.0, uMaxR, r);
  vec2 uv = vWorldPos.xz * 0.022 + vec2(uTime * 0.018, -uTime * 0.011) * uWindSpeed;
  float n = fbm(uv);
  float wisp = smoothstep(0.38, 0.84, n);

  float depthFade = depthSoftFade(6.5);
  float alpha = wisp * edgeFade * uOpacity * uOpacityScale * depthFade;
  if (alpha < 0.004) discard;

  vec2 toFragXZ = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-5));
  vec2 beacXZ = normalize(uBeaconDir.xz + vec2(1e-5));
  float scatter = pow(max(dot(toFragXZ, beacXZ), 0.0), 4.0) * uScatterScale;
  vec3 litCol = mix(uColor, uBeaconColor * 1.15, clamp(scatter * 0.55, 0.0, 1.0));
  float outA = clamp(alpha * (1.0 + scatter * 0.3), 0.0, 0.92);

  // Premultiplied alpha output avoids dark halos on composite
  gl_FragColor = vec4(litCol * outA, outA);
}
`;

const BANK_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BANK_FRAG = /* glsl */ `
uniform float uTime;
uniform float uWindSpeed;
uniform float uSeed;
uniform vec3 uColor;
uniform vec3 uBeaconColor;
uniform vec3 uBeaconDir;
uniform float uOpacityScale;
uniform float uScatterScale;
uniform float uBaseOpacity;
uniform float uFadeAlpha;
varying vec2 vUv;
varying vec3 vWorldPos;

${NOISE_GLSL}
${DEPTH_HELPERS_GLSL}

void main() {
  // Smooth organic silhouette: zero hard card borders
  vec2 centered = (vUv - vec2(0.5)) * 2.0;
  vec2 drift = vec2(uTime * 0.045, uTime * 0.012) * uWindSpeed;
  float n1 = fbm(vUv * vec2(2.8, 1.8) + drift + vec2(uSeed * 11.7, uSeed * 5.3));
  float n2 = fbm(vUv * vec2(5.2, 3.1) - drift * 0.6 + vec2(uSeed * 3.1, -uSeed * 8.9));
  float shapeNoise = n1 * 0.68 + n2 * 0.32;

  float radial = length(centered * vec2(1.0, 1.18));
  float edgeMask = 1.0 - smoothstep(0.32, 0.96, radial + (shapeNoise - 0.5) * 0.42);
  // Heavier at bottom, feather softly at top and ground skirt
  float bottomWeight = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.45, 0.98, vUv.y));
  float billow = smoothstep(0.28, 0.86, shapeNoise);

  // Near-camera fade driven on CPU from nearest part of bank so wide banks fade early
  // and completely skip rendering when opacity hits zero
  float depthFade = depthSoftFade(14.0);

  float alpha = edgeMask * bottomWeight * billow * uFadeAlpha * depthFade * uBaseOpacity * uOpacityScale;
  if (alpha < 0.004) discard;

  // Backlit & side-lit from the beacon direction
  vec2 toFragXZ = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-5));
  vec2 beacXZ = normalize(uBeaconDir.xz + vec2(1e-5));
  float fwdScatter = pow(max(dot(toFragXZ, beacXZ), 0.0), 3.0) * uScatterScale;
  float topRim = smoothstep(0.25, 0.85, vUv.y);
  vec3 litCol = mix(uColor * 0.82, uBeaconColor * 1.1, clamp(fwdScatter * (0.45 + topRim * 0.38), 0.0, 1.0));

  float outA = clamp(alpha * (1.0 + fwdScatter * 0.28), 0.0, 0.82);
  // Premultiplied alpha output avoids dark halos on composite
  gl_FragColor = vec4(litCol * outA, outA);
}
`;

interface MistBankEntry {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseW: number;
  baseH: number;
  groundY: number;
  currentYaw: number;
  hasInitYaw: boolean;
}

const MAX_BANKS = 36;
const LOW_BANKS = 20;

export class ValleyMistSystem {
  public readonly mistScene = new THREE.Scene();
  public enabled = true;
  public quality: MistQualityId = 'high';

  private planeMat: THREE.ShaderMaterial;
  private planeMesh: THREE.Mesh;
  private banks: MistBankEntry[] = [];
  private sharedBankGeo: THREE.PlaneGeometry;
  private windSpeed = 1.0;
  private sizeScale = 1.0;
  private heightScale = 1.0;
  private opacityScale = 1.0;
  private scatterScale = 1.0;
  private fadeStart = 90;
  private fadeEnd = 40;
  private fogColor = new THREE.Color('#1c0808');
  private beaconColor = new THREE.Color('#ff6a30');

  constructor(_scene: THREE.Scene, presetId: AtmospherePresetId, waterLevel: number) {
    const preset = ATMOSPHERE_PRESETS[presetId];
    this.fogColor.copy(preset.fogColor);
    this.beaconColor.copy(preset.sunColor);

    const baseMistCol = this.fogColor.clone().lerp(new THREE.Color('#c8c4be'), 0.2);

    // Keep ONLY the single lowest horizontal valley mist plane
    this.planeMat = new THREE.ShaderMaterial({
      vertexShader: PLANE_VERT,
      fragmentShader: PLANE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uWindSpeed: { value: 1.0 },
        uColor: { value: baseMistCol.clone() },
        uBeaconColor: { value: this.beaconColor.clone() },
        uBeaconDir: { value: new THREE.Vector3(0, 0.9, -0.4).normalize() },
        uOpacity: { value: 0.22 },
        uOpacityScale: { value: 1.0 },
        uScatterScale: { value: 1.0 },
        uMaxR: { value: GAS_START_RADIUS - 8 },
        uDepthTex: { value: null },
        uResolution: { value: new THREE.Vector2(640, 360) },
        uCameraNear: { value: 0.2 },
        uCameraFar: { value: 2100 },
      },
    });

    const planeGeo = new THREE.CircleGeometry(GAS_START_RADIUS - 4, 48);
    planeGeo.rotateX(-Math.PI / 2);
    this.planeMesh = new THREE.Mesh(planeGeo, this.planeMat);
    this.planeMesh.position.y = waterLevel + 0.9;
    this.planeMesh.frustumCulled = false;
    this.mistScene.add(this.planeMesh);

    this.sharedBankGeo = new THREE.PlaneGeometry(1, 1);
  }

  /**
   * Populate 36 upright mist banks deterministically across valleys, ridgeline gaps,
   * and a dramatic ring around the Obelisk's base.
   */
  public populateBanks(sampler: WorldSampler, params: WorldParams): void {
    for (const b of this.banks) {
      this.mistScene.remove(b.mesh);
      b.mat.dispose();
    }
    this.banks.length = 0;

    const seed = sampler.seedNum;
    const ob = sampler.layout?.obeliskPos ?? { x: 0, z: -220 };
    const obY = sampler.sample(ob.x, ob.z, params).height;
    const candidates: Array<{ x: number; z: number; y: number; w: number; h: number; op: number; seed: number }> = [];

    // 1. Ring of 8 dramatic banks around the Obelisk's base
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + (hash2D(i, 1, seed + 901) - 0.5) * 0.35;
      const dist = 36 + hash2D(i, 2, seed + 902) * 58;
      const x = ob.x + Math.cos(ang) * dist;
      const z = ob.z + Math.sin(ang) * dist;
      const s = sampler.sample(x, z, params);
      candidates.push({
        x,
        z,
        y: Math.min(s.height, obY + 2),
        w: 68 + hash2D(i, 3, seed + 903) * 48,
        h: 22 + hash2D(i, 4, seed + 904) * 18,
        op: 0.36 + hash2D(i, 5, seed + 905) * 0.16,
        seed: hash2D(i, 6, seed + 906),
      });
    }

    // 2. Remaining 28 banks placed in low valleys & between ridgelines
    let placed = 0;
    for (let attempt = 0; attempt < 260 && placed < MAX_BANKS - 8; attempt++) {
      const r1 = hash2D(attempt * 3, 7, seed + 911);
      const r2 = hash2D(attempt * 5, 13, seed + 912);
      const ang = r1 * Math.PI * 2;
      const dist = 70 + Math.sqrt(r2) * (GAS_START_RADIUS - 110);
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;

      // Keep spaced out so banks feel natural rather than clumped
      let tooClose = false;
      for (const c of candidates) {
        if (Math.hypot(x - c.x, z - c.z) < 52) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const s = sampler.sample(x, z, params);
      if (s.wallDistance < 4) continue;
      const valleyBias = s.height < params.waterLevel + 7.5 || s.riverFactor > 0.15;
      if (!valleyBias && attempt < 180) continue;

      const w = 78 + hash2D(attempt, 19, seed + 913) * 86;
      const h = 18 + hash2D(attempt, 23, seed + 914) * 24;
      candidates.push({
        x,
        z,
        y: Math.max(s.height, params.waterLevel),
        w,
        h,
        op: 0.24 + hash2D(attempt, 29, seed + 915) * 0.18,
        seed: hash2D(attempt, 31, seed + 916),
      });
      placed++;
    }

    const baseMistCol = this.fogColor.clone().lerp(new THREE.Color('#c8c4be'), 0.2);

    for (const c of candidates) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: BANK_VERT,
        fragmentShader: BANK_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        premultipliedAlpha: true,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uWindSpeed: { value: this.windSpeed },
          uSeed: { value: c.seed },
          uColor: { value: baseMistCol.clone() },
          uBeaconColor: { value: this.beaconColor.clone() },
          uBeaconDir: { value: new THREE.Vector3(0, 0.9, -0.4).normalize() },
          uOpacityScale: { value: this.opacityScale },
          uScatterScale: { value: this.scatterScale },
          uBaseOpacity: { value: c.op },
          uFadeAlpha: { value: 1.0 },
          uDepthTex: { value: null },
          uResolution: { value: new THREE.Vector2(640, 360) },
          uCameraNear: { value: 0.2 },
          uCameraFar: { value: 2100 },
        },
      });
      const mesh = new THREE.Mesh(this.sharedBankGeo, mat);
      const scaledW = c.w * this.sizeScale;
      const scaledH = c.h * this.heightScale;
      mesh.scale.set(scaledW, scaledH, 1);
      mesh.position.set(c.x, c.y + scaledH * 0.42, c.z);
      mesh.frustumCulled = false;
      this.mistScene.add(mesh);
      this.banks.push({ mesh, mat, baseW: c.w, baseH: c.h, groundY: c.y, currentYaw: 0, hasInitYaw: false });
    }

    this.applyQualityVisibility();
  }

  private applyQualityVisibility(): void {
    const activeCount =
      !this.enabled || this.quality === 'off'
        ? 0
        : this.quality === 'low'
          ? LOW_BANKS
          : MAX_BANKS;
    this.planeMesh.visible = activeCount > 0;
    for (let i = 0; i < this.banks.length; i++) {
      this.banks[i].mesh.visible = i < activeCount;
    }
  }

  public getResolutionScale(): number {
    if (!this.enabled || this.quality === 'off') return 0;
    return this.quality === 'low' ? 0.25 : 0.5;
  }

  public bindDepthAndCamera(
    depthTex: THREE.DepthTexture,
    width: number,
    height: number,
    camera: THREE.PerspectiveCamera
  ): void {
    this.planeMat.uniforms.uDepthTex.value = depthTex;
    this.planeMat.uniforms.uResolution.value.set(width, height);
    this.planeMat.uniforms.uCameraNear.value = camera.near;
    this.planeMat.uniforms.uCameraFar.value = camera.far;
    for (const b of this.banks) {
      b.mat.uniforms.uDepthTex.value = depthTex;
      b.mat.uniforms.uResolution.value.set(width, height);
      b.mat.uniforms.uCameraNear.value = camera.near;
      b.mat.uniforms.uCameraFar.value = camera.far;
    }
  }

  public applyPreset(presetId: AtmospherePresetId): void {
    const preset = ATMOSPHERE_PRESETS[presetId];
    this.setConfig(preset.fogColor.getStyle(), preset.sunColor.getStyle(), this.opacityScale, this.scatterScale);
  }

  public setConfig(
    fogColorHex: string,
    beaconColorHex: string,
    opacityScale: number,
    scatterScale: number,
    options?: {
      enabled?: boolean;
      quality?: MistQualityId;
      sizeScale?: number;
      heightScale?: number;
      windSpeed?: number;
      fadeStart?: number;
      fadeEnd?: number;
    }
  ): void {
    this.fogColor.set(fogColorHex);
    this.beaconColor.set(beaconColorHex);
    this.opacityScale = opacityScale;
    this.scatterScale = scatterScale;
    if (options) {
      if (options.enabled !== undefined) this.enabled = options.enabled;
      if (options.quality !== undefined) this.quality = options.quality;
      if (options.sizeScale !== undefined) this.sizeScale = options.sizeScale;
      if (options.heightScale !== undefined) this.heightScale = options.heightScale;
      if (options.windSpeed !== undefined) this.windSpeed = options.windSpeed;
      if (options.fadeStart !== undefined) this.fadeStart = options.fadeStart;
      if (options.fadeEnd !== undefined) this.fadeEnd = options.fadeEnd;
    }

    const col = this.fogColor.clone().lerp(new THREE.Color('#c8c4be'), 0.2);
    this.planeMat.uniforms.uColor.value.copy(col);
    this.planeMat.uniforms.uBeaconColor.value.copy(this.beaconColor);
    this.planeMat.uniforms.uOpacityScale.value = this.opacityScale;
    this.planeMat.uniforms.uScatterScale.value = this.scatterScale;
    this.planeMat.uniforms.uWindSpeed.value = this.windSpeed;

    for (const b of this.banks) {
      b.mat.uniforms.uColor.value.copy(col);
      b.mat.uniforms.uBeaconColor.value.copy(this.beaconColor);
      b.mat.uniforms.uOpacityScale.value = this.opacityScale;
      b.mat.uniforms.uScatterScale.value = this.scatterScale;
      b.mat.uniforms.uWindSpeed.value = this.windSpeed;

      const scaledW = b.baseW * this.sizeScale;
      const scaledH = b.baseH * this.heightScale;
      b.mesh.scale.set(scaledW, scaledH, 1);
      b.mesh.position.y = b.groundY + scaledH * 0.42;
    }

    this.applyQualityVisibility();
  }

  public setWaterLevel(waterLevel: number): void {
    this.planeMesh.position.y = waterLevel + 0.9;
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    const dir = this.planeMat.uniforms.uBeaconDir.value as THREE.Vector3;
    dir.set(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z).normalize();
    for (const b of this.banks) {
      (b.mat.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    }
  }

  public update(elapsed: number, cameraPos?: THREE.Vector3, dt = 0.016): void {
    this.planeMat.uniforms.uTime.value = elapsed;
    const activeCount =
      !this.enabled || this.quality === 'off'
        ? 0
        : this.quality === 'low'
          ? LOW_BANKS
          : MAX_BANKS;
    const fStart = Math.max(this.fadeStart, this.fadeEnd + 1);
    const fEnd = Math.min(this.fadeEnd, fStart - 1);
    const easeFactor = 1.0 - Math.exp(-dt * 4.5);

    for (let i = 0; i < this.banks.length; i++) {
      const b = this.banks[i];
      b.mat.uniforms.uTime.value = elapsed;
      if (i >= activeCount) {
        b.mesh.visible = false;
        continue;
      }
      if (!cameraPos) {
        b.mesh.visible = true;
        continue;
      }

      const cx = b.mesh.position.x;
      const cz = b.mesh.position.z;
      const cy = b.mesh.position.y;
      const halfW = b.baseW * this.sizeScale * 0.5;
      const halfH = b.baseH * this.heightScale * 0.5;

      // Nearest point on the upright bank plane (using its current frozen/active yaw)
      const relX = cameraPos.x - cx;
      const relZ = cameraPos.z - cz;
      const rightX = Math.cos(b.currentYaw);
      const rightZ = -Math.sin(b.currentYaw);
      const proj = Math.max(-halfW, Math.min(halfW, relX * rightX + relZ * rightZ));
      const nearestX = cx + rightX * proj;
      const nearestZ = cz + rightZ * proj;
      const nearestY = Math.max(cy - halfH, Math.min(cy + halfH, cameraPos.y));
      const nearestDist = Math.hypot(cameraPos.x - nearestX, cameraPos.y - nearestY, cameraPos.z - nearestZ);

      // Smooth cubic Hermite fade: 0 at fadeEnd, 1 at fadeStart
      const t = Math.max(0, Math.min(1, (nearestDist - fEnd) / (fStart - fEnd)));
      const fadeAlpha = t * t * (3.0 - 2.0 * t);

      b.mat.uniforms.uFadeAlpha.value = fadeAlpha;
      // Skip drawing completely once opacity reaches zero
      b.mesh.visible = fadeAlpha > 0.002;

      // Upright Y-axis rotation strictly toward camera POSITION (never view direction).
      // Freeze turning while fading; ease smoothly back when moving out of fade range.
      const targetYaw = Math.atan2(relX, relZ);
      if (!b.hasInitYaw) {
        b.currentYaw = targetYaw;
        b.hasInitYaw = true;
        b.mesh.rotation.set(0, b.currentYaw, 0);
      } else if (nearestDist > fStart) {
        const diff = targetYaw - b.currentYaw;
        const wrapped = Math.atan2(Math.sin(diff), Math.cos(diff));
        b.currentYaw += wrapped * easeFactor;
        b.mesh.rotation.set(0, b.currentYaw, 0);
      }
    }
  }
}
