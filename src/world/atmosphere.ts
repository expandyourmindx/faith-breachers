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
    skyTop: new THREE.Color('#3b424c'),
    skyHorizon: new THREE.Color('#9ea6ae'),
    fogColor: new THREE.Color('#8e969e'),
    sunColor: new THREE.Color('#cfd6dc'),
    ambientColor: new THREE.Color('#4a525e'),
    ambientIntensity: 0.42,
    sunLightColor: new THREE.Color('#dce4ec'),
    sunLightIntensity: 1.32,
    hemiSky: new THREE.Color('#b6c2cf'),
    hemiGround: new THREE.Color('#242228'),
    waterColor: new THREE.Color('#1d242b'),
    particleColor: new THREE.Color('#c2c8ce'),
    defaultFogDensity: 0.0072,
  },
  crimson: {
    name: 'Crimson Miasma',
    skyTop: new THREE.Color('#260708'),
    skyHorizon: new THREE.Color('#9e241b'),
    fogColor: new THREE.Color('#731c17'),
    sunColor: new THREE.Color('#ff6440'),
    ambientColor: new THREE.Color('#322833'),
    ambientIntensity: 0.36,
    sunLightColor: new THREE.Color('#ff9a76'),
    sunLightIntensity: 1.85,
    hemiSky: new THREE.Color('#a84740'),
    hemiGround: new THREE.Color('#1b1a20'),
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
    ambientColor: new THREE.Color('#292c38'),
    ambientIntensity: 0.34,
    sunLightColor: new THREE.Color('#ffbc70'),
    sunLightIntensity: 1.95,
    hemiSky: new THREE.Color('#7c523b'),
    hemiGround: new THREE.Color('#14151c'),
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
    float w1 = noise(p * 0.24 + vec2(uTime * 0.16, uTime * 0.11));
    float w2 = noise(p * 0.62 - vec2(uTime * 0.21, -uTime * 0.17));
    float w3 = noise(p * 1.45 + vec2(-uTime * 0.28, uTime * 0.24));
    return w1 * 0.55 + w2 * 0.3 + w3 * 0.15;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float eps = 0.18;
    float hC = waveHeight(p);
    float hX = waveHeight(p + vec2(eps, 0.0));
    float hZ = waveHeight(p + vec2(0.0, eps));
    vec3 normal = normalize(vec3((hC - hX) * 0.62, 1.0, (hC - hZ) * 0.62));

    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 viewDir = toCam / max(dist, 0.001);
    vec3 reflDir = reflect(-viewDir, normal);

    // Dark oil/blood mirror Fresnel: deep dark looking down, fiery sky glint at grazing angles
    float ndotv = max(dot(viewDir, normal), 0.0);
    float fresnel = pow(1.0 - ndotv, 4.2);
    fresnel = clamp(0.08 + fresnel * 0.88, 0.0, 1.0);

    // Richer zenith-to-horizon reflected gradient instead of flat bright red
    vec3 darkBase = uWaterColor * 0.42;
    float skyBand = pow(clamp(reflDir.y, 0.0, 1.0), 0.62);
    vec3 skyRefl = mix(uHorizonColor * 0.82, uTopColor * 0.48, skyBand);

    // Subtle dark ripple contrast so surface reads as wet & moving
    float sheen = smoothstep(0.35, 0.85, hC);
    darkBase *= mix(0.7, 1.25, sheen);

    // Sun / eclipse & vertical obelisk-beam shimmer streaks across the ripples
    vec3 sunD = normalize(uSunDir);
    vec3 beaconD = normalize(uBeaconDir);
    float sunSpec = pow(max(dot(reflDir, sunD), 0.0), 64.0) * 2.2 + pow(max(dot(reflDir, sunD), 0.0), 12.0) * 0.22;

    // Vertical column reflection matching the towering obelisk pillar
    vec2 reflXZ = normalize(vec2(reflDir.x, reflDir.z) + vec2(1e-5));
    vec2 beacXZ = normalize(vec2(beaconD.x, beaconD.z) + vec2(1e-5));
    float beacAlign = max(dot(reflXZ, beacXZ), 0.0);
    float beamCol = pow(beacAlign, 90.0) * 1.65 + pow(beacAlign, 18.0) * 0.35;
    float beaconSpec = beamCol * smoothstep(-0.08, 0.25, reflDir.y);

    vec3 col = mix(darkBase, skyRefl, fresnel);
    col += uSunColor * sunSpec;
    col += mix(uBeaconColor, vec3(1.0, 0.85, 0.65), 0.35) * beaconSpec;

    // Match scene FogExp2
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.96);
  }
`;

const EMBER_VERTEX = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vSeed;
  varying float vAlpha;

  void main() {
    vSeed = aSeed;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPos.z, 1.0);

    // Mix of tiny ash flecks and slightly larger glowing embers
    float isEmber = step(0.58, aSeed);
    float baseSize = mix(14.0, 28.0, isEmber) * (0.7 + fract(aSeed * 13.37) * 0.7);
    float flicker = mix(0.85, 0.62 + 0.38 * sin(uTime * (4.0 + aSeed * 7.0) + aSeed * 40.0), isEmber);

    gl_PointSize = clamp((baseSize * uPixelRatio) / dist, 1.2, 11.0);
    // Fade smoothly when very close to camera or far into the mist
    vAlpha = smoothstep(2.0, 9.0, dist) * (1.0 - smoothstep(55.0, 95.0, dist)) * flicker;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const EMBER_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vSeed;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    float isEmber = step(0.58, vSeed);
    // Soft circular core with smooth feathered halo (replaces hard square PointsMaterial)
    float soft = pow(1.0 - d, 2.2);
    float core = pow(1.0 - d, 5.5) * isEmber;

    vec3 ashCol = uColor * 0.45;
    vec3 emberCol = mix(uColor * 1.35, vec3(1.0, 0.9, 0.65), core * 0.75);
    vec3 col = mix(ashCol, emberCol, isEmber);

    float alpha = soft * vAlpha * mix(0.38, 0.9, isEmber);
    gl_FragColor = vec4(col, alpha);
  }
`;

const MOUNTAIN_VERTEX = /* glsl */ `
  varying float vHeight;
  varying float vRidgeLayer;
  varying vec3 vWorldDir;
  attribute float aLayer;
  void main() {
    vHeight = position.y;
    vRidgeLayer = aLayer;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(wp.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MOUNTAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uFogColor;
  uniform vec3 uTopColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uBeaconColor;
  uniform vec3 uBeaconDir;
  uniform float uFogDensity;
  varying float vHeight;
  varying float vRidgeLayer;
  varying vec3 vWorldDir;

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec2 dirXZ = normalize(dir.xz + vec2(1e-5));
    vec2 sunXZ = normalize(uSunDir.xz + vec2(1e-5));
    vec2 beacXZ = normalize(uBeaconDir.xz + vec2(1e-5));

    // Dark brooding silhouette color, slightly lighter on the farther ridge for aerial perspective
    vec3 peakDark = mix(uTopColor * 0.16, uFogColor * 0.36, vRidgeLayer * 0.5);

    // Base blends seamlessly into the horizon fog
    float heightFade = smoothstep(-5.0, 58.0, vHeight);
    float haze = clamp(uFogDensity * 28.0, 0.18, 0.68);
    vec3 col = mix(uFogColor, peakDark, heightFade * (1.0 - haze * 0.52));

    // Backlit atmospheric rim scattering along ridge crests facing the obelisk & eclipse
    float sunAlign = pow(max(dot(dirXZ, sunXZ), 0.0), 4.0);
    float beacAlign = pow(max(dot(dirXZ, beacXZ), 0.0), 6.0);
    float crestBand = smoothstep(32.0, 125.0, vHeight) * (1.0 - vRidgeLayer * 0.35);
    col += uSunColor * sunAlign * crestBand * 0.24;
    col += uBeaconColor * beacAlign * crestBand * 0.38;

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
  private particleMaterial: THREE.ShaderMaterial;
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
        uSunColor: { value: preset.sunColor.clone() },
        uSunDir: { value: new THREE.Vector3(0.55, 0.26, -0.78).normalize() },
        uBeaconColor: { value: new THREE.Color('#ff6a30') },
        uBeaconDir: { value: new THREE.Vector3(0.0, 0.9, -0.4).normalize() },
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

    this.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, 0.62);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunLightColor, preset.sunLightIntensity);
    this.sunLight.position.set(110, 65, -150);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const shadowHalf = 110;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Wide moody key light radiated by the Obelisk's sky-piercing pillar of light
    // Gives dramatic rim/directional contrast across trenches, craters, ridges, and cover walls
    this.beaconLight = new THREE.DirectionalLight(new THREE.Color('#ffab64'), 1.6);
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

    // Soft glowing ash/ember particles (custom shader, no hard square sprites)
    this.particlePositions = new Float32Array(this.particleCount * 3);
    const particleSeeds = new Float32Array(this.particleCount);
    for (let i = 0; i < this.particleCount; i++) {
      this.particlePositions[i * 3] = (Math.random() - 0.5) * 180;
      this.particlePositions[i * 3 + 1] = Math.random() * 45;
      this.particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 180;
      particleSeeds[i] = Math.random();
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(particleSeeds, 1));
    this.particleMaterial = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERTEX,
      fragmentShader: EMBER_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColor: { value: preset.particleColor.clone() },
      },
    });
    this.particles = new THREE.Points(pGeo, this.particleMaterial);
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
    this.mountainMaterial.uniforms.uSunColor.value.copy(preset.sunColor);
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
    this.particleMaterial.uniforms.uColor.value.copy(preset.particleColor);
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    const dir = this.skyMaterial.uniforms.uBeaconDir.value as THREE.Vector3;
    dir.set(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z).normalize();
    (this.waterMaterial.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    (this.mountainMaterial.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    // Anchor the wide terrain-grazing beacon key light above the obelisk
    this.beaconLight.position.set(worldX, 155, worldZ);
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3): void {
    this.skyMesh.position.copy(cameraPos);
    this.mountainMesh.position.set(cameraPos.x, 0, cameraPos.z);
    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;
    this.particleMaterial.uniforms.uTime.value = elapsed;

    // Snap camera-following directional shadow frustum to texel grid to prevent shimmering
    const texelSize = 220 / 2048;
    const snapX = Math.floor(cameraPos.x / texelSize) * texelSize;
    const snapZ = Math.floor(cameraPos.z / texelSize) * texelSize;
    this.sunLight.target.position.set(snapX, cameraPos.y, snapZ);
    this.sunLight.position.set(snapX + 110, cameraPos.y + 65, snapZ - 150);
    this.sunLight.target.updateMatrixWorld();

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
