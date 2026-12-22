import * as THREE from 'three';
import { AtmosphereConfig } from './atmosphereConfig';
import { SHARED_FOG_GLSL, SHARED_FOG_UNIFORMS } from './sharedFog';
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
    skyTop: new THREE.Color('#090b0f'),
    skyHorizon: new THREE.Color('#2a2f36'),
    fogColor: new THREE.Color('#1a1e24'),
    sunColor: new THREE.Color('#cfd6dc'),
    ambientColor: new THREE.Color('#1c2029'),
    ambientIntensity: 0.14,
    sunLightColor: new THREE.Color('#dce4ec'),
    sunLightIntensity: 0.0,
    hemiSky: new THREE.Color('#3a424d'),
    hemiGround: new THREE.Color('#0a0b0e'),
    waterColor: new THREE.Color('#0b0f14'),
    particleColor: new THREE.Color('#ffb884'),
    defaultFogDensity: 0.0086,
  },
  crimson: {
    name: 'Crimson Miasma',
    skyTop: new THREE.Color('#080203'),
    skyHorizon: new THREE.Color('#330908'),
    fogColor: new THREE.Color('#1c0808'),
    sunColor: new THREE.Color('#ff6440'),
    ambientColor: new THREE.Color('#1c1a26'),
    ambientIntensity: 0.12,
    sunLightColor: new THREE.Color('#ff9a76'),
    sunLightIntensity: 0.0,
    hemiSky: new THREE.Color('#3d1a1c'),
    hemiGround: new THREE.Color('#0a090d'),
    waterColor: new THREE.Color('#120404'),
    particleColor: new THREE.Color('#ff6e38'),
    defaultFogDensity: 0.0088,
  },
  beacon: {
    name: 'Beacon Dusk',
    skyTop: new THREE.Color('#05060a'),
    skyHorizon: new THREE.Color('#2c140a'),
    fogColor: new THREE.Color('#170b07'),
    sunColor: new THREE.Color('#ffba59'),
    ambientColor: new THREE.Color('#181a24'),
    ambientIntensity: 0.11,
    sunLightColor: new THREE.Color('#ffbc70'),
    sunLightIntensity: 0.0,
    hemiSky: new THREE.Color('#382319'),
    hemiGround: new THREE.Color('#08080c'),
    waterColor: new THREE.Color('#0e0a08'),
    particleColor: new THREE.Color('#ffaa55'),
    defaultFogDensity: 0.0084,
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
  uniform float uSunEnabled;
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

    vec3 bDir = normalize(uBeaconDir);
    float beaconDot = max(dot(dir, bDir), 0.0);

    // Brooding dark storm clouds illuminated SOLELY from below/side by the obelisk pillar
    if (dir.y > 0.005) {
      vec2 uv = dir.xz / (dir.y + 0.16) * 1.5;
      float n1 = fbm(uv + vec2(uTime * 0.012, uTime * 0.006));
      float n2 = fbm(uv * 2.1 - vec2(uTime * 0.018, -uTime * 0.005));
      float cloud = smoothstep(0.30, 0.82, n1 * 0.72 + n2 * 0.28) * smoothstep(0.005, 0.22, dir.y);
      vec3 cloudDark = uTopColor * 0.28;
      vec3 cloudRim = uHorizonColor * 0.55 + uBeaconColor * (pow(beaconDot, 3.5) * 0.85 + pow(beaconDot, 12.0) * 0.9);
      float rimMask = smoothstep(0.68, 0.24, n1);
      vec3 cloudCol = mix(cloudDark, cloudRim, rimMask * 0.78);
      col = mix(col, cloudCol, cloud * 0.82);
    }

    // Sun disabled when obelisk is the sole light source
    if (uSunEnabled > 0.5) {
      if (uEclipse > 0.5) {
        float corona = pow(sunDot, 16.0) * 0.85 + pow(sunDot, 90.0) * 1.35;
        float ring = smoothstep(0.9965, 0.9982, sunDot) * (1.0 - smoothstep(0.9984, 0.9991, sunDot));
        col += uSunColor * (corona + ring * 2.4);

        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), sDir));
        float horizOff = abs(dot(dir - sDir, right));
        float vertOff = abs(dir.y - sDir.y);
        float vFlare = exp(-horizOff * 95.0) * exp(-vertOff * 5.5) * 0.65 * smoothstep(0.7, 0.98, sunDot);
        col += uSunColor * vFlare;

        float coreMask = smoothstep(0.9982, 0.9986, sunDot);
        col = mix(col, vec3(0.01, 0.005, 0.008), coreMask);
      } else {
        col += uSunColor * pow(sunDot, 22.0) * 0.52;
        col += uSunColor * smoothstep(0.996, 0.999, sunDot) * 0.95;
      }
    }

    // Massive obelisk pillar sky bloom radiating through the dark sky & horizon haze
    vec2 dirXZ = normalize(dir.xz + vec2(1e-5));
    vec2 beacXZ = normalize(bDir.xz + vec2(1e-5));
    float azAlign = max(dot(dirXZ, beacXZ), 0.0);
    float horizonGlow = pow(azAlign, 3.2) * exp(-abs(dir.y) * 5.2) * 0.95;
    col += uBeaconColor * horizonGlow;

    if (dir.y > 0.0) {
      float skyBloom = pow(beaconDot, 5.0) * 0.72 + pow(beaconDot, 22.0) * 1.15;
      col += uBeaconColor * skyBloom * smoothstep(0.0, 0.22, dir.y);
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
  uniform float uBeamReflStrength;
  varying vec3 vWorldPos;

  ${SHARED_FOG_GLSL}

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

    // Dark oil/blood mirror Fresnel: near-black looking down, blazing obelisk reflection at grazing angles
    float ndotv = max(dot(viewDir, normal), 0.0);
    float fresnel = pow(1.0 - ndotv, 4.2);
    fresnel = clamp(0.06 + fresnel * 0.9, 0.0, 1.0);

    vec3 darkBase = uWaterColor * 0.28;
    float skyBand = pow(clamp(reflDir.y, 0.0, 1.0), 0.62);
    vec3 skyRefl = mix(uHorizonColor * 0.72, uTopColor * 0.32, skyBand);

    float sheen = smoothstep(0.35, 0.85, hC);
    darkBase *= mix(0.65, 1.25, sheen);

    // Vertical column reflection matching the solitary obelisk pillar
    vec3 beaconD = normalize(uBeaconDir);
    vec2 reflXZ = normalize(vec2(reflDir.x, reflDir.z) + vec2(1e-5));
    vec2 beacXZ = normalize(vec2(beaconD.x, beaconD.z) + vec2(1e-5));
    float beacAlign = max(dot(reflXZ, beacXZ), 0.0);
    float beamCol = pow(beacAlign, 85.0) * 2.4 + pow(beacAlign, 14.0) * 0.48;
    float beaconSpec = beamCol * smoothstep(-0.08, 0.28, reflDir.y) * uBeamReflStrength;

    vec3 col = mix(darkBase, skyRefl, fresnel);
    col += mix(uBeaconColor, vec3(1.0, 0.85, 0.65), 0.42) * beaconSpec;

    // Match scene FogExp2 + shared beacon forward-scatter / noise-broken low-ground pooling
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
    col = applySharedBeaconFog(col, vWorldPos, cameraPosition);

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
  uniform float uRimStrength;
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

    // Backlit atmospheric rim scattering along ridge crests facing ONLY the obelisk
    float beacAlign = pow(max(dot(dirXZ, beacXZ), 0.0), 5.0);
    float crestBand = smoothstep(28.0, 120.0, vHeight) * (1.0 - vRidgeLayer * 0.3);
    col += uBeaconColor * beacAlign * crestBand * uRimStrength;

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
  private beaconTargetPos = new THREE.Vector3(0, 155, -200);
  private beaconElevation = 68;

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
        uEclipse: { value: 0.0 },
        uSunEnabled: { value: 0.0 },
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
        uRimStrength: { value: 0.58 },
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

    this.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, 0.16);
    scene.add(this.hemiLight);

    // Sun disabled — the obelisk beam is the sole light source
    this.sunLight = new THREE.DirectionalLight(preset.sunLightColor, 0.0);
    this.sunLight.position.set(110, 65, -150);
    this.sunLight.castShadow = false;
    scene.add(this.sunLight);

    // Obelisk pillar acts as the sole moody key light, casting long shadows radiating AWAY from the beam
    this.beaconLight = new THREE.DirectionalLight(new THREE.Color('#ff9652'), 2.85);
    this.beaconLight.position.set(60, 140, -60);
    this.beaconLight.castShadow = true;
    this.beaconLight.shadow.mapSize.set(2048, 2048);
    this.beaconLight.shadow.camera.near = 10;
    this.beaconLight.shadow.camera.far = 420;
    const shadowHalf = 110;
    this.beaconLight.shadow.camera.left = -shadowHalf;
    this.beaconLight.shadow.camera.right = shadowHalf;
    this.beaconLight.shadow.camera.top = shadowHalf;
    this.beaconLight.shadow.camera.bottom = -shadowHalf;
    this.beaconLight.shadow.bias = -0.0005;
    this.beaconLight.shadow.normalBias = 0.04;
    scene.add(this.beaconLight);
    scene.add(this.beaconLight.target);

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
        uBeamReflStrength: { value: 1.0 },
        uSharedBeaconDir: SHARED_FOG_UNIFORMS.uSharedBeaconDir,
        uSharedBeaconColor: SHARED_FOG_UNIFORMS.uSharedBeaconColor,
        uSharedScatterScale: SHARED_FOG_UNIFORMS.uSharedScatterScale,
        uSharedFogTime: SHARED_FOG_UNIFORMS.uSharedFogTime,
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
    this.skyMaterial.uniforms.uEclipse.value = 0.0;
    this.skyMaterial.uniforms.uSunEnabled.value = 0.0;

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

  public applyConfig(cfg: AtmosphereConfig, scene: THREE.Scene): void {
    this.skyMaterial.uniforms.uTopColor.value.set(cfg.skyTop);
    this.skyMaterial.uniforms.uHorizonColor.value.set(cfg.skyHorizon);
    this.skyMaterial.uniforms.uBeaconColor.value.set(cfg.beaconColor);
    this.skyMaterial.uniforms.uSunEnabled.value = cfg.sunEnabled ? 1.0 : 0.0;
    this.skyMaterial.uniforms.uEclipse.value = cfg.eclipse ? 1.0 : 0.0;

    this.mountainMaterial.uniforms.uFogColor.value.set(cfg.fogColor);
    this.mountainMaterial.uniforms.uTopColor.value.set(cfg.skyTop);
    this.mountainMaterial.uniforms.uBeaconColor.value.set(cfg.beaconColor);
    this.mountainMaterial.uniforms.uFogDensity.value = cfg.fogDensity;
    this.mountainMaterial.uniforms.uRimStrength.value = cfg.mountainRimStrength;

    this.fog.color.set(cfg.fogColor);
    this.fog.density = cfg.fogDensity;
    if (scene.background instanceof THREE.Color) {
      scene.background.set(cfg.fogColor);
    }

    this.ambientLight.color.set(cfg.ambientColor);
    this.ambientLight.intensity = cfg.ambientIntensity;
    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;

    this.beaconLight.color.set(cfg.beaconLightColor);
    this.beaconLight.intensity = cfg.beaconLightIntensity;
    this.beaconElevation = cfg.beaconElevation;

    this.sunLight.color.set(cfg.sunLightColor);
    this.sunLight.intensity = cfg.sunEnabled ? cfg.sunLightIntensity : 0.0;

    this.waterMaterial.uniforms.uWaterColor.value.set(cfg.waterColor);
    this.waterMaterial.uniforms.uHorizonColor.value.set(cfg.skyHorizon);
    this.waterMaterial.uniforms.uTopColor.value.set(cfg.skyTop);
    this.waterMaterial.uniforms.uBeaconColor.value.set(cfg.beaconColor);
    this.waterMaterial.uniforms.uFogColor.value.set(cfg.fogColor);
    this.waterMaterial.uniforms.uFogDensity.value = cfg.fogDensity;
    this.waterMaterial.uniforms.uBeamReflStrength.value = cfg.beamReflectionStrength;

    this.particleMaterial.uniforms.uColor.value.set(cfg.beaconColor);
  }

  /**
   * `mapSize` 0 turns shadows off. Flipping `castShadow` changes the light state hash, so
   * Three.js swaps every lit material to its (un)shadowed program on the next render.
   */
  public setShadowQuality(mapSize: number): void {
    this.beaconLight.castShadow = mapSize > 0;
    if (mapSize > 0 && this.beaconLight.shadow.mapSize.x !== mapSize) {
      this.beaconLight.shadow.mapSize.set(mapSize, mapSize);
      this.beaconLight.shadow.map?.dispose();
      this.beaconLight.shadow.map = null;
    }
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    const dir = this.skyMaterial.uniforms.uBeaconDir.value as THREE.Vector3;
    dir.set(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z).normalize();
    (this.waterMaterial.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    (this.mountainMaterial.uniforms.uBeaconDir.value as THREE.Vector3).copy(dir);
    this.beaconTargetPos.set(worldX, worldY, worldZ);
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3, updateShadowLight = true): void {
    this.skyMesh.position.copy(cameraPos);
    this.mountainMesh.position.set(cameraPos.x, 0, cameraPos.z);
    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uTime.value = elapsed;
    this.particleMaterial.uniforms.uTime.value = elapsed;

    // Position the sole obelisk key-light shadow frustum pointing from the obelisk toward the player
    if (updateShadowLight) {
      const texelSize = 220 / this.beaconLight.shadow.mapSize.x;
      const snapX = Math.floor(cameraPos.x / texelSize) * texelSize;
      const snapZ = Math.floor(cameraPos.z / texelSize) * texelSize;
      let dx = this.beaconTargetPos.x - snapX;
      let dz = this.beaconTargetPos.z - snapZ;
      const dLen = Math.max(0.001, Math.hypot(dx, dz));
      dx /= dLen;
      dz /= dLen;
      this.beaconLight.target.position.set(snapX, cameraPos.y, snapZ);
      this.beaconLight.position.set(snapX + dx * 165, cameraPos.y + this.beaconElevation, snapZ + dz * 165);
      this.beaconLight.target.updateMatrixWorld();
    }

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

  /**
   * Bake a sky-only PMREM environment map (explicitly excluding the obelisk beam
   * hotspot so metallic reflections don't show a false beam when behind cover).
   */
  public bakeEnvironmentMap(
    renderer: THREE.WebGLRenderer,
    cfg: AtmosphereConfig
  ): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envSkyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(cfg.skyTop) },
        uHorizonColor: { value: new THREE.Color(cfg.skyHorizon) },
        uGroundColor: { value: new THREE.Color(cfg.hemiGround) },
        uSunColor: { value: new THREE.Color(cfg.sunLightColor) },
        uSunDir: { value: (this.skyMaterial.uniforms.uSunDir.value as THREE.Vector3).clone() },
        uSunEnabled: { value: cfg.sunEnabled ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uSunEnabled;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col;
          if (d.y >= 0.0) {
            col = mix(uHorizonColor, uTopColor, pow(d.y, 0.52));
          } else {
            col = mix(uHorizonColor * 0.55, uGroundColor, smoothstep(0.0, -0.45, d.y));
          }
          if (uSunEnabled > 0.5) {
            float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
            col += uSunColor * (pow(sunDot, 10.0) * 0.45 + smoothstep(0.996, 0.999, sunDot) * 0.6);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envGeo = new THREE.SphereGeometry(10, 24, 16);
    const envMesh = new THREE.Mesh(envGeo, envSkyMat);
    envScene.add(envMesh);

    const rt = pmrem.fromScene(envScene, 0.04);
    envGeo.dispose();
    envSkyMat.dispose();
    pmrem.dispose();
    return rt;
  }
}
