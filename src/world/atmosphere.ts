import * as THREE from 'three';
import { AtmospherePresetId } from './types';

export interface AtmospherePreset {
  name: string;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  sunColor: THREE.Color;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  sunLightColor: THREE.Color;
  sunLightIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  waterColor: THREE.Color;
  particleColor: THREE.Color;
  defaultFogDensity: number;
}

export const ATMOSPHERE_PRESETS: Record<AtmospherePresetId, AtmospherePreset> = {
  overcast: {
    name: 'Overcast Bleak',
    skyTop: new THREE.Color('#4a525a'),
    skyHorizon: new THREE.Color('#9ea6ae'),
    fogColor: new THREE.Color('#8e969e'),
    sunColor: new THREE.Color('#cfd6dc'),
    ambientColor: new THREE.Color('#6a737d'),
    ambientIntensity: 0.75,
    sunLightColor: new THREE.Color('#d2dae0'),
    sunLightIntensity: 1.05,
    hemiSky: new THREE.Color('#c2ccd6'),
    hemiGround: new THREE.Color('#3b302c'),
    waterColor: new THREE.Color('#232a30'),
    particleColor: new THREE.Color('#c2c8ce'),
    defaultFogDensity: 0.0072,
  },
  crimson: {
    name: 'Crimson Miasma',
    skyTop: new THREE.Color('#260708'),
    skyHorizon: new THREE.Color('#9e241b'),
    fogColor: new THREE.Color('#731c17'),
    sunColor: new THREE.Color('#ff6440'),
    ambientColor: new THREE.Color('#6e322e'),
    ambientIntensity: 0.85,
    sunLightColor: new THREE.Color('#ff9473'),
    sunLightIntensity: 1.55,
    hemiSky: new THREE.Color('#b84f44'),
    hemiGround: new THREE.Color('#291c1a'),
    waterColor: new THREE.Color('#2a0b0a'),
    particleColor: new THREE.Color('#ff6a45'),
    defaultFogDensity: 0.0078,
  },
  beacon: {
    name: 'Beacon Dusk',
    skyTop: new THREE.Color('#090b10'),
    skyHorizon: new THREE.Color('#9e5222'),
    fogColor: new THREE.Color('#472618'),
    sunColor: new THREE.Color('#ffba59'),
    ambientColor: new THREE.Color('#453530'),
    ambientIntensity: 0.72,
    sunLightColor: new THREE.Color('#ffb86b'),
    sunLightIntensity: 1.65,
    hemiSky: new THREE.Color('#7c523b'),
    hemiGround: new THREE.Color('#1f1918'),
    waterColor: new THREE.Color('#1a1412'),
    particleColor: new THREE.Color('#ffaa55'),
    defaultFogDensity: 0.0072,
  },
};

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uBeaconDir;
  uniform vec3 uBeaconColor;
  uniform float uEclipse;
  uniform float uTime;
  varying vec3 vWorldDir;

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
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.52));

    vec3 sDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sDir), 0.0);

    // Richer rolling storm clouds with rim-lit undersides near sun & beacon
    if (dir.y > 0.005) {
      vec2 uv = dir.xz / (dir.y + 0.16) * 1.5;
      float n1 = fbm(uv + vec2(uTime * 0.012, uTime * 0.006));
      float n2 = fbm(uv * 2.1 - vec2(uTime * 0.018, -uTime * 0.005));
      float cloud = smoothstep(0.32, 0.82, n1 * 0.72 + n2 * 0.28) * smoothstep(0.005, 0.22, dir.y);
      vec3 cloudDark = uTopColor * 0.38;
      vec3 cloudRim = uHorizonColor * 0.85 + uSunColor * pow(sunDot, 5.0) * 0.55;
      float rimMask = smoothstep(0.68, 0.25, n1);
      vec3 cloudCol = mix(cloudDark, cloudRim, rimMask * 0.65);
      col = mix(col, cloudCol, cloud * 0.78);
    }

    // Sun disc OR stark black eclipsed sun with crimson corona & vertical flare
    if (uEclipse > 0.5) {
      float corona = pow(sunDot, 16.0) * 0.85 + pow(sunDot, 90.0) * 1.35;
      float ring = smoothstep(0.9965, 0.9982, sunDot) * (1.0 - smoothstep(0.9984, 0.9991, sunDot));
      col += uSunColor * (corona + ring * 2.4);

      // Subtle vertical lens/eclipse flare like Rocky Spiked Landscape
      vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), sDir));
      float horizOff = abs(dot(dir - sDir, right));
      float vertOff = abs(dir.y - sDir.y);
      float vFlare = exp(-horizOff * 95.0) * exp(-vertOff * 5.5) * 0.65 * smoothstep(0.7, 0.98, sunDot);
      col += uSunColor * vFlare;

      // Pitch-black eclipse core
      float coreMask = smoothstep(0.9982, 0.9986, sunDot);
      col = mix(col, vec3(0.01, 0.005, 0.008), coreMask);
    } else {
      col += uSunColor * pow(sunDot, 22.0) * 0.52;
      col += uSunColor * smoothstep(0.996, 0.999, sunDot) * 0.95;
    }

    // Obelisk pillar sky illumination blooming across the overhead clouds
    if (dir.y > 0.0) {
      vec3 bDir = normalize(uBeaconDir);
      float beaconDot = max(dot(dir, bDir), 0.0);
      float skyBloom = pow(beaconDot, 7.0) * 0.6 + pow(beaconDot, 28.0) * 0.95;
      col += uBeaconColor * skyBloom * smoothstep(0.0, 0.25, dir.y);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uWaterColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uTopColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uBeaconColor;
  uniform vec3 uBeaconDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorldPos;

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

  float waveHeight(vec2 p) {
    float w1 = noise(p * 0.35 + vec2(uTime * 0.22, uTime * 0.14));
    float w2 = noise(p * 0.78 - vec2(uTime * 0.18, -uTime * 0.25));
    return w1 * 0.65 + w2 * 0.35;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float eps = 0.25;
    float hC = waveHeight(p);
    float hX = waveHeight(p + vec2(eps, 0.0));
    float hZ = waveHeight(p + vec2(0.0, eps));
    vec3 normal = normalize(vec3((hC - hX) * 0.42, 1.0, (hC - hZ) * 0.42));

    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.001);
    vec3 reflDir = reflect(-viewDir, normal);

    // Fresnel sky mirror (strong grazing reflections like Creek With Trees / Rocky Spiked Landscape)
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
    fresnel = clamp(0.18 + fresnel * 0.82, 0.0, 1.0);

    vec3 skyRefl = mix(uHorizonColor * 1.15, uTopColor * 0.85, clamp(reflDir.y, 0.0, 1.0));

    // Sun / eclipse & obelisk beacon specular streaks across the ripples
    float sunSpec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 36.0);
    float beaconSpec = pow(max(dot(reflDir, normalize(uBeaconDir)), 0.0), 18.0);
    skyRefl += uSunColor * sunSpec * 1.85;
    skyRefl += uBeaconColor * beaconSpec * 1.15;

    vec3 col = mix(uWaterColor, skyRefl, fresnel);

    // Match scene FogExp2
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.94);
  }
`;

const MOUNTAIN_VERTEX = /* glsl */ `
  varying float vHeight;
  varying float vRidgeLayer;
  attribute float aLayer;
  void main() {
    vHeight = position.y;
    vRidgeLayer = aLayer;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOUNTAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uFogColor;
  uniform vec3 uTopColor;
  uniform float uFogDensity;
  varying float vHeight;
  varying float vRidgeLayer;

  void main() {
    // Dark brooding silhouette color, slightly lighter on the farther ridge for aerial perspective
    vec3 peakDark = mix(uTopColor * 0.22, uFogColor * 0.42, vRidgeLayer * 0.45);
    // Base blends seamlessly into the horizon fog
    float heightFade = smoothstep(-5.0, 55.0, vHeight);
    float haze = clamp(uFogDensity * 28.0, 0.18, 0.68);
    vec3 col = mix(uFogColor, peakDark, heightFade * (1.0 - haze * 0.55));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function createMountainGeometry(): THREE.BufferGeometry {
  const layers = [
    { radius: 840, baseHeight: -55, minPeak: 35, maxPeak: 132, layerVal: 0.0, phase: 0.0 },
    { radius: 1080, baseHeight: -55, minPeak: 78, maxPeak: 248, layerVal: 1.0, phase: 1.7 },
  ];
  const segs = 220;
  const positions: number[] = [];
  const layerAttr: number[] = [];
  const indices: number[] = [];

  let vOffset = 0;
  for (const layer of layers) {
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      const x = Math.cos(t) * layer.radius;
      const z = Math.sin(t) * layer.radius;

      // Layered jagged ridged-like profile
      const w1 = 1.0 - Math.abs(Math.sin(t * 5.0 + layer.phase));
      const w2 = 1.0 - Math.abs(Math.sin(t * 13.0 - layer.phase * 1.4));
      const w3 = Math.sin(t * 29.0 + layer.phase * 2.1) * 0.5 + 0.5;
      const ridge = Math.pow(w1, 1.4) * 0.58 + Math.pow(w2, 1.8) * 0.3 + w3 * 0.12;
      const peakY = layer.minPeak + ridge * (layer.maxPeak - layer.minPeak);

      // Bottom vertex
      positions.push(x, layer.baseHeight, z);
      layerAttr.push(layer.layerVal);
      // Top peak vertex
      positions.push(x, peakY, z);
      layerAttr.push(layer.layerVal);
    }

    for (let i = 0; i < segs; i++) {
      const a = vOffset + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
    vOffset += (segs + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layerAttr, 1));
  geo.setIndex(indices);
  return geo;
}

export class AtmosphereSystem {
  public readonly skyMesh: THREE.Mesh;
  public readonly mountainMesh: THREE.Mesh;
  public readonly fog: THREE.FogExp2;
  public readonly ambientLight: THREE.AmbientLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly beaconLight: THREE.DirectionalLight;
  public readonly particles: THREE.Points;
  public readonly waterMaterial: THREE.ShaderMaterial;

  private skyMaterial: THREE.ShaderMaterial;
  private mountainMaterial: THREE.ShaderMaterial;
  private particlePositions: Float32Array;
  private particleCount = 1800;

  constructor(scene: THREE.Scene, presetId: AtmospherePresetId) {
    const preset = ATMOSPHERE_PRESETS[presetId];

    // Sky dome
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: preset.skyTop.clone() },
        uHorizonColor: { value: preset.skyHorizon.clone() },
        uSunColor: { value: preset.sunColor.clone() },
        uSunDir: { value: new THREE.Vector3(0.55, 0.26, -0.78).normalize() },
        uBeaconDir: { value: new THREE.Vector3(0.0, 0.9, -0.4).normalize() },
        uBeaconColor: { value: new THREE.Color('#ff6a30') },
        uEclipse: { value: presetId === 'crimson' ? 1.0 : 0.0 },
        uTime: { value: 0 },
      },
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1750, 32, 20), this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // Distant fake horizon mountain silhouettes
    this.mountainMaterial = new THREE.ShaderMaterial({
      vertexShader: MOUNTAIN_VERTEX,
      fragmentShader: MOUNTAIN_FRAGMENT,
      side: THREE.DoubleSide,
      depthWrite: true,
      uniforms: {
        uFogColor: { value: preset.fogColor.clone() },
        uTopColor: { value: preset.skyTop.clone() },
        uFogDensity: { value: preset.defaultFogDensity },
      },
    });
    this.mountainMesh = new THREE.Mesh(createMountainGeometry(), this.mountainMaterial);
    this.mountainMesh.frustumCulled = false;
    scene.add(this.mountainMesh);

    // Exponential fog
    this.fog = new THREE.FogExp2(preset.fogColor.getHex(), preset.defaultFogDensity);
    scene.fog = this.fog;
    scene.background = preset.fogColor.clone();

    // Lighting
    this.ambientLight = new THREE.AmbientLight(preset.ambientColor, preset.ambientIntensity);
    scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, 0.92);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunLightColor, preset.sunLightIntensity);
    this.sunLight.position.set(110, 65, -150);
    scene.add(this.sunLight);

    // Wide moody key light radiated by the Obelisk's sky-piercing pillar of light
    // Gives dramatic rim/directional contrast across trenches, craters, ridges, and cover walls
    this.beaconLight = new THREE.DirectionalLight(new THREE.Color('#ffaa66'), 1.35);
    this.beaconLight.position.set(60, 140, -60);
    scene.add(this.beaconLight);

    // Sky-mirroring Fresnel creek water shader
    this.waterMaterial = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uWaterColor: { value: preset.waterColor.clone() },
        uHorizonColor: { value: preset.skyHorizon.clone() },
        uTopColor: { value: preset.skyTop.clone() },
        uSunColor: { value: preset.sunColor.clone() },
        uSunDir: { value: new THREE.Vector3(0.55, 0.26, -0.78).normalize() },
        uBeaconColor: { value: new THREE.Color('#ff6a30') },
        uBeaconDir: { value: new THREE.Vector3(0.0, 0.9, -0.4).normalize() },
        uFogColor: { value: preset.fogColor.clone() },
        uFogDensity: { value: preset.defaultFogDensity },
      },
    });

    // Atmospheric ash/ember particles
    this.particlePositions = new Float32Array(this.particleCount * 3);
    for (let i = 0; i < this.particleCount; i++) {
      this.particlePositions[i * 3] = (Math.random() - 0.5) * 180;
      this.particlePositions[i * 3 + 1] = Math.random() * 45;
      this.particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 180;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: preset.particleColor,
      size: 0.28,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.particles = new THREE.Points(pGeo, pMat);
    this.particles.frustumCulled = false;
    scene.add(this.particles);
  }

  public applyPreset(presetId: AtmospherePresetId, fogDensity: number, scene: THREE.Scene): void {
    const preset = ATMOSPHERE_PRESETS[presetId];
    this.skyMaterial.uniforms.uTopColor.value.copy(preset.skyTop);
    this.skyMaterial.uniforms.uHorizonColor.value.copy(preset.skyHorizon);
    this.skyMaterial.uniforms.uSunColor.value.copy(preset.sunColor);
    this.skyMaterial.uniforms.uEclipse.value = presetId === 'crimson' ? 1.0 : 0.0;

    this.mountainMaterial.uniforms.uFogColor.value.copy(preset.fogColor);
    this.mountainMaterial.uniforms.uTopColor.value.copy(preset.skyTop);
    this.mountainMaterial.uniforms.uFogDensity.value = fogDensity;

    this.fog.color.copy(preset.fogColor);
    this.fog.density = fogDensity;
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(preset.fogColor);
    }

    this.ambientLight.color.copy(preset.ambientColor);
    this.ambientLight.intensity = preset.ambientIntensity;
    this.hemiLight.color.copy(preset.hemiSky);
    this.hemiLight.groundColor.copy(preset.hemiGround);
    this.sunLight.color.copy(preset.sunLightColor);
    this.sunLight.intensity = preset.sunLightIntensity;

    this.waterMaterial.uniforms.uWaterColor.value.copy(preset.waterColor);
    this.waterMaterial.uniforms.uHorizonColor.value.copy(preset.skyHorizon);
    this.waterMaterial.uniforms.uTopColor.value.copy(preset.skyTop);
    this.waterMaterial.uniforms.uSunColor.value.copy(preset.sunColor);
    this.waterMaterial.uniforms.uFogColor.value.copy(preset.fogColor);
    this.waterMaterial.uniforms.uFogDensity.value = fogDensity;
    (this.particles.material as THREE.PointsMaterial).color.copy(preset.particleColor);
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    const dir = this.skyMaterial.uniforms.uBeaconDir.value as THREE.Vector3;
    dir.set(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z).normalize();
    (this.waterMaterial.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    // Anchor the wide terrain-grazing beacon key light above the obelisk
    this.beaconLight.position.set(worldX, 155, worldZ);
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3): void {
    this.skyMesh.position.copy(cameraPos);
    this.mountainMesh.position.set(cameraPos.x, 0, cameraPos.z);
    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;

    // Wrap particles in a 180m box around camera
    const half = 90;
    const pos = this.particlePositions;
    for (let i = 0; i < this.particleCount; i++) {
      const idx = i * 3;
      pos[idx] += Math.sin(elapsed * 0.4 + i) * dt * 1.4 + dt * 1.2;
      pos[idx + 1] -= dt * (0.9 + (i % 5) * 0.2);
      pos[idx + 2] += Math.cos(elapsed * 0.3 + i) * dt * 0.9;

      if (pos[idx] - cameraPos.x > half) pos[idx] -= half * 2;
      if (pos[idx] - cameraPos.x < -half) pos[idx] += half * 2;
      if (pos[idx + 2] - cameraPos.z > half) pos[idx + 2] -= half * 2;
      if (pos[idx + 2] - cameraPos.z < -half) pos[idx + 2] += half * 2;
      if (pos[idx + 1] < cameraPos.y - 15) pos[idx + 1] = cameraPos.y + 30;
      if (pos[idx + 1] > cameraPos.y + 32) pos[idx + 1] = cameraPos.y - 10;
    }
    this.particles.geometry.attributes.position.needsUpdate = true;
  }
}
