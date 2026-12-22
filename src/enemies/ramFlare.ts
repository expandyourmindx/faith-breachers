import * as THREE from 'three';

const MAX_FLARES = 24;
const COLOR_AIM = new THREE.Color(2.2, 0.7, 0.16);
const COLOR_LOCK = new THREE.Color(2.9, 2.3, 1.5);

const VERTEX = /* glsl */ `
  varying vec2 vP;
  varying vec3 vColor;
  void main() {
    vP = position.xy;
    vColor = instanceColor;
    float size = length(instanceMatrix[0].xyz);
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // Faces the camera, and sits in front of the wheel so its rings do not hide it
    mv.xyz -= normalize(mv.xyz) * min(1.6, length(mv.xyz) * 0.3);
    mv.xy += position.xy * size;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vP;
  varying vec3 vColor;
  void main() {
    float r = length(vP);
    float core = exp(-r * r * 26.0);
    float halo = pow(max(0.0, 1.0 - r), 2.5) * 0.3;
    float streak = exp(-abs(vP.y) * 34.0) * pow(max(0.0, 1.0 - abs(vP.x)), 2.0) * 0.8;
    float a = core + halo + streak;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

/** The light in a ramming wheel's eye: swells while it aims, bursts white when the aim locks. */
export class RamFlares {
  public readonly mesh: THREE.InstancedMesh;
  private readonly mat = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private count = 0;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), material, MAX_FLARES);
    this.mesh.name = 'RamFlares';
    this.mesh.setColorAt(0, this.color);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
    this.begin();
    this.end();
  }

  public begin(): void {
    this.count = 0;
  }

  /** `aim` runs 0..1 over the wind-up. `lock` is 1 at the moment the aim locks and fades to 0. */
  public add(x: number, y: number, z: number, aim: number, locked: boolean, lock: number): void {
    if (this.count >= MAX_FLARES) return;
    const size = locked ? 2.2 + lock * 2 : 0.8 + aim * 1.5;
    this.mat.makeScale(size, size, size).setPosition(x, y, z);
    this.color.copy(locked ? COLOR_LOCK : COLOR_AIM);
    this.mesh.setMatrixAt(this.count, this.mat);
    this.mesh.setColorAt(this.count++, this.color);
  }

  public end(): void {
    if (this.count === 0) {
      // Always draw one, if only at size zero, so its shader is ready before the first ram
      this.mesh.setMatrixAt(0, this.mat.makeScale(0, 0, 0));
    }
    this.mesh.count = Math.max(1, this.count);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
