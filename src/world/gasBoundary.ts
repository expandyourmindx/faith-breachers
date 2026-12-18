import * as THREE from 'three';
import { GAS_START_RADIUS, PLAYABLE_RADIUS } from './types';

const GAS_WALL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GAS_WALL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uGasColor;
  uniform vec3 uGasDeep;
  varying vec2 vUv;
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
  uniform float uInnerR;
  uniform float uOuterR;
  varying vec2 vUv;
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
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vWorldPos.xz);
    float n = fbm(vWorldPos.xz * 0.032 + vec2(uTime * 0.04, -uTime * 0.02));
    float edgeR = uInnerR + (n - 0.5) * 18.0;
    float innerFade = smoothstep(edgeR, edgeR + 26.0, r);
    float outerFade = 1.0 - smoothstep(uOuterR - 18.0, uOuterR, r);
    float alpha = innerFade * outerFade * (0.35 + n * 0.45);
    vec3 col = mix(uGasDeep, uGasColor, n);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class GasBoundarySystem {
  private group = new THREE.Group();
  private wallMaterials: THREE.ShaderMaterial[] = [];
  private blanketMaterials: THREE.ShaderMaterial[] = [];
  private gasParticles: THREE.Points;
  private particleAngles: Float32Array;
  private particleRadii: Float32Array;
  private particleCount = 900;

  constructor(scene: THREE.Scene) {
    const gasColor = new THREE.Color('#b5a336');
    const gasDeep = new THREE.Color('#4f4714');

    // 3 concentric low-hanging gas walls around the playable perimeter
    const wallConfigs = [
      { radius: GAS_START_RADIUS + 8, height: 22, yCenter: 4, opacity: 0.42 },
      { radius: PLAYABLE_RADIUS + 4, height: 28, yCenter: 6, opacity: 0.65 },
      { radius: PLAYABLE_RADIUS + 20, height: 34, yCenter: 8, opacity: 0.85 },
    ];

    for (const cfg of wallConfigs) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: GAS_WALL_VERTEX,
        fragmentShader: GAS_WALL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: cfg.opacity },
          uGasColor: { value: gasColor },
          uGasDeep: { value: gasDeep },
        },
      });
      this.wallMaterials.push(mat);

      const geo = new THREE.CylinderGeometry(cfg.radius, cfg.radius, cfg.height, 96, 1, true);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = cfg.yCenter;
      this.group.add(mesh);
    }

    // 2 low-hanging ground-hugging gas blanket sheets
    const blanketHeights = [3.2, 8.5];
    for (const y of blanketHeights) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: GAS_WALL_VERTEX,
        fragmentShader: GAS_BLANKET_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uGasColor: { value: gasColor },
          uGasDeep: { value: gasDeep },
          uInnerR: { value: GAS_START_RADIUS - 4 },
          uOuterR: { value: PLAYABLE_RADIUS + 55 },
        },
      });
      this.blanketMaterials.push(mat);

      const geo = new THREE.RingGeometry(GAS_START_RADIUS - 14, PLAYABLE_RADIUS + 58, 96, 4);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = y;
      this.group.add(mesh);
    }

    // Swirling mustard-gas cloud particles along the boundary
    const positions = new Float32Array(this.particleCount * 3);
    this.particleAngles = new Float32Array(this.particleCount);
    this.particleRadii = new Float32Array(this.particleCount);
    for (let i = 0; i < this.particleCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = GAS_START_RADIUS + Math.random() * (PLAYABLE_RADIUS - GAS_START_RADIUS + 26);
      this.particleAngles[i] = ang;
      this.particleRadii[i] = rad;
      positions[i * 3] = Math.cos(ang) * rad;
      positions[i * 3 + 1] = Math.random() * 16 - 1;
      positions[i * 3 + 2] = Math.sin(ang) * rad;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color('#c2af3b'),
      size: 2.2,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.gasParticles = new THREE.Points(pGeo, pMat);
    this.group.add(this.gasParticles);

    scene.add(this.group);
  }

  public update(dt: number, elapsed: number): void {
    for (const mat of this.wallMaterials) {
      mat.uniforms.uTime.value = elapsed;
    }
    for (const mat of this.blanketMaterials) {
      mat.uniforms.uTime.value = elapsed;
    }

    const pos = this.gasParticles.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < this.particleCount; i++) {
      this.particleAngles[i] += dt * 0.018 * (0.7 + (i % 3) * 0.2);
      const ang = this.particleAngles[i];
      const rad = this.particleRadii[i] + Math.sin(elapsed * 0.4 + i) * 1.5;
      pos[i * 3] = Math.cos(ang) * rad;
      pos[i * 3 + 2] = Math.sin(ang) * rad;
    }
    this.gasParticles.geometry.attributes.position.needsUpdate = true;
  }
}
