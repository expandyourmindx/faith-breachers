import * as THREE from 'three';
import { ATMOSPHERE_PRESETS } from './atmosphere';
import { AtmospherePresetId, GAS_START_RADIUS } from './types';

const MIST_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uBeaconColor;
  uniform vec3 uBeaconDir;
  uniform float uOpacity;
  uniform float uMaxR;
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

  void main() {
    float r = length(vWorldPos.xz);
    float edgeFade = 1.0 - smoothstep(uMaxR - 35.0, uMaxR, r);
    // Drifting low wisps pooling across creeks, trenches, and burned forest trunks
    vec2 uv = vWorldPos.xz * 0.022 + vec2(uTime * 0.018, -uTime * 0.011);
    float n = fbm(uv);
    float wisp = smoothstep(0.38, 0.82, n);
    float alpha = wisp * edgeFade * uOpacity;
    if (alpha < 0.005) discard;

    // Backlight mist warmer and brighter when looking toward the blazing obelisk
    vec2 toFragXZ = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-5));
    vec2 beacXZ = normalize(uBeaconDir.xz + vec2(1e-5));
    float scatter = pow(max(dot(toFragXZ, beacXZ), 0.0), 4.0);
    vec3 litCol = mix(uColor, uBeaconColor * 1.15, scatter * 0.55);

    gl_FragColor = vec4(litCol, alpha * (1.0 + scatter * 0.35));
  }
`;

export class ValleyMistSystem {
  private group = new THREE.Group();
  private materials: THREE.ShaderMaterial[] = [];

  constructor(scene: THREE.Scene, presetId: AtmospherePresetId, waterLevel: number) {
    const baseColor = ATMOSPHERE_PRESETS[presetId].fogColor.clone();
    const layers = [
      { dy: 0.9, opacity: 0.2 },
      { dy: 2.3, opacity: 0.14 },
      { dy: 4.1, opacity: 0.08 },
    ];

    for (const layer of layers) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: MIST_VERT,
        fragmentShader: MIST_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: baseColor.clone().lerp(new THREE.Color('#c8c4be'), 0.25) },
          uBeaconColor: { value: ATMOSPHERE_PRESETS[presetId].sunColor.clone() },
          uBeaconDir: { value: new THREE.Vector3(0, 0.9, -0.4).normalize() },
          uOpacity: { value: layer.opacity },
          uMaxR: { value: GAS_START_RADIUS - 8 },
        },
      });
      this.materials.push(mat);

      const geo = new THREE.CircleGeometry(GAS_START_RADIUS - 4, 48);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = waterLevel + layer.dy;
      mesh.userData.dy = layer.dy;
      this.group.add(mesh);
    }

    scene.add(this.group);
  }

  public applyPreset(presetId: AtmospherePresetId): void {
    const preset = ATMOSPHERE_PRESETS[presetId];
    const col = preset.fogColor.clone().lerp(new THREE.Color('#c8c4be'), 0.25);
    for (const mat of this.materials) {
      mat.uniforms.uColor.value.copy(col);
      mat.uniforms.uBeaconColor.value.copy(preset.sunColor);
    }
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    for (const mat of this.materials) {
      (mat.uniforms.uBeaconDir.value as THREE.Vector3)
        .set(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z)
        .normalize();
    }
  }

  public setWaterLevel(waterLevel: number): void {
    for (const child of this.group.children) {
      if (typeof child.userData.dy === 'number') {
        child.position.y = waterLevel + child.userData.dy;
      }
    }
  }

  public update(elapsed: number): void {
    for (const mat of this.materials) {
      mat.uniforms.uTime.value = elapsed;
    }
  }
}
