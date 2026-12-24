import * as THREE from 'three';

const MAX_FUSES = 24;
/** Meters across the wheel, and the smallest it is drawn, as a share of its distance: wheels spawn far away. */
const RADIUS = 2.5;
const MIN_ANGLE = 0.032;

const VERTEX = /* glsl */ `
  attribute float aLeft;
  varying vec2 vP;
  varying float vLeft;
  void main() {
    vP = position.xy;
    vLeft = aLeft;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float size = aLeft <= 0.0 ? 0.0 : max(${RADIUS.toFixed(2)}, length(mv.xyz) * ${MIN_ANGLE.toFixed(3)});
    mv.xy += position.xy * size;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vP;
  varying float vLeft;
  void main() {
    float r = length(vP);
    if (r > 1.0 || r < 0.72) discard;
    // Clockwise from the top, burning down
    float turn = fract(atan(vP.x, vP.y) / 6.2831853 + 1.0);
    bool edge = r > 0.95 || r < 0.77;
    vec3 lit = vec3(0.78, 0.7, 0.52);
    if (turn > vLeft) {
      if (edge) discard;
      gl_FragColor = vec4(0.02, 0.015, 0.012, 1.0);
      return;
    }
    gl_FragColor = vec4(edge ? vec3(0.02, 0.015, 0.012) : lit, 1.0);
  }
`;

/** A ring around each wheel that can still be made to explode, burning down like a clock. Flat color, no glow. */
export class WheelFuses {
  public readonly mesh: THREE.InstancedMesh;
  private readonly left = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FUSES), 1);
  private readonly mat = new THREE.Matrix4();
  private count = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(2, 2);
    this.left.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aLeft', this.left);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT }), MAX_FUSES);
    this.mesh.name = 'WheelFuses';
    this.mesh.frustumCulled = false;
    this.begin();
    this.end();
  }

  public begin(): void {
    this.count = 0;
  }

  /** `left` runs from 1 to 0 over the window. */
  public add(x: number, y: number, z: number, left: number): void {
    if (this.count >= MAX_FUSES) return;
    this.mesh.setMatrixAt(this.count, this.mat.makeTranslation(x, y, z));
    this.left.setX(this.count++, left);
  }

  public end(): void {
    // Always draw one, if only at size zero, so its shader is ready before the first wheel
    if (this.count === 0) this.left.setX(0, 0);
    this.mesh.count = Math.max(1, this.count);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.left.needsUpdate = true;
  }
}
