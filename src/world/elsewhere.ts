import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HQ_FLOOR, HQ_ROOMS } from './hqLayout';

/*
 * The Order's own world, seen only through the Reliquary's windows: a sunny land where the Order lays siege
 * to Heaven. Everything here is in the Reliquary's space (+x right looking at the breach, +z towards it).
 * None of it draws where the breach shows the real world, so the portal keeps the battlefield's sky.
 */

/**
 * Towards the sun: low in the east and a little towards the breach, so it pours through the east windows
 * of the nave, armory and sanctum. From behind, the HQ's tall rooms shaded the nave.
 */
export const ELSEWHERE_SUN = new THREE.Vector3(0.8, 0.4, 0.2).normalize();
/** Towards Heaven: a golden cloud bank low over the left-hand windows, where the chains go. */
const HEAVEN = new THREE.Vector3(-0.86, 0.36, -0.22).normalize();
const SKY_RADIUS = 1000;
const HEAVEN_DISTANCE = 900;
/** Where the haze is measured from: the middle of the nave. */
const CENTER = new THREE.Vector3(0, 0, -17);
const HAZE_COLOR = new THREE.Color(0.44, 0.6, 0.84);
const HAZE_DISTANCE = 650;
const SHADOW_TINT = new THREE.Color(0.62, 0.7, 0.86);
const GROUND_Y = -125;
/** After the Reliquary's own opaque meshes (0), before its glowing see-through ones (25). */
const OUTSIDE_RENDER_ORDER = 5;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uHeaven;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(vec3(0.42, 0.6, 0.86), vec3(0.06, 0.2, 0.58), pow(clamp(h, 0.0, 1.0), 0.5));
    // Below the horizon: haze over the land
    col = mix(col, vec3(0.46, 0.58, 0.7), smoothstep(0.0, -0.06, h));

    float s = max(dot(d, uSun), 0.0);
    col += vec3(0.3, 0.24, 0.14) * pow(s, 24.0);

    // Fair-weather clouds, thinning towards the horizon and the zenith
    if (h > 0.0) {
      vec2 uv = d.xz / (h + 0.12) * 1.6 + vec2(uTime * 0.004, 0.0);
      float c = smoothstep(0.52, 0.78, fbm(uv));
      c *= smoothstep(0.01, 0.12, h) * (1.0 - smoothstep(0.55, 0.9, h));
      col = mix(col, vec3(0.8, 0.8, 0.78) * (0.78 + 0.22 * s), c * 0.85);
    }

    // Heaven: a towering bank of gold-lit cloud the chains disappear into
    float hv = dot(d, uHeaven) + (fbm(d.xy * 9.0 + d.z * 5.0 + uTime * 0.002) - 0.5) * 0.07;
    float bank = smoothstep(0.94, 0.975, hv);
    col = mix(col, mix(vec3(0.78, 0.7, 0.52), vec3(0.85, 0.8, 0.64), smoothstep(0.975, 1.0, hv)), bank);

    col = mix(col, vec3(0.84, 0.8, 0.68), smoothstep(0.99955, 0.9998, s));
    // Kept under the bloom threshold: nothing new may glow
    gl_FragColor = vec4(min(col, vec3(0.84)), 1.0);
  }
`;

/** Only where the breach does not show the real world. */
function outsideTheBreach(mat: THREE.Material): void {
  mat.stencilWrite = true;
  mat.stencilRef = 1;
  mat.stencilFunc = THREE.NotEqualStencilFunc;
  mat.stencilFail = THREE.KeepStencilOp;
  mat.stencilZFail = THREE.KeepStencilOp;
  mat.stencilZPass = THREE.KeepStencilOp;
}

/** Collects shapes into one mesh, with sunlight and distance haze baked into the vertex colors. */
class Builder {
  public readonly parts: THREE.BufferGeometry[] = [];
  /** Applied after each shape's own placement, so a group of shapes can be moved as one. */
  public readonly base = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly c = new THREE.Color();

  public add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1): void {
    this.q.setFromEuler(this.e.set(0, rotY, 0));
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    this.addMatrix(geo, color, this.m);
  }

  /** A long thin box from `a` to `b`. */
  public beam(a: THREE.Vector3, b: THREE.Vector3, width: number, color: THREE.ColorRepresentation): void {
    const dir = this.n.subVectors(b, a);
    const len = dir.length();
    this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir.divideScalar(len));
    this.m.compose(this.p.addVectors(a, b).multiplyScalar(0.5), this.q, this.s.set(width, len, width));
    this.addMatrix(new THREE.BoxGeometry(1, 1, 1), color, this.m);
  }

  public addMatrix(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m: THREE.Matrix4): void {
    let g = geo.applyMatrix4(m.premultiply(this.base));
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    const base = new THREE.Color(color);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      this.p.fromBufferAttribute(pos, i);
      this.n.fromBufferAttribute(nor, i);
      const sun = Math.max(0, this.n.dot(ELSEWHERE_SUN));
      // Shadowed faces take the blue of the sky, lit faces the warmth of the sun
      this.c.copy(base).multiply(SHADOW_TINT).multiplyScalar(0.5).lerp(base, sun).multiplyScalar(0.55 + 0.6 * sun);
      this.c.lerp(HAZE_COLOR, 1 - Math.exp(-this.p.distanceTo(CENTER) / HAZE_DISTANCE));
      colors[i * 3] = this.c.r;
      colors[i * 3 + 1] = this.c.g;
      colors[i * 3 + 2] = this.c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  public build(mat: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeGeometries(this.parts), mat);
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
    return mesh;
  }
}

const LIMESTONE = '#c9bfa8';
const SLATE = '#4a505c';
const ROCK = '#9b8770';
const IRON = '#3a3a3e';
const PLAIN = '#7d8a52';

/** Every siege tower: x, z and height above the plain. Those on the left are chained to Heaven. */
const SIEGE_TOWERS: ReadonlyArray<[number, number, number, boolean]> = [
  [-260, -150, 520, true],
  [-420, 120, 640, true],
  [-330, -430, 580, true],
  [-620, -60, 720, true],
  [300, -260, 480, false],
  [520, 140, 600, false],
  [260, 380, 420, false],
];

/** The world outside the Reliquary's windows. Add `group` to the Reliquary, call `update` while inside. */
export class Elsewhere {
  public readonly group = new THREE.Group();
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly airships: Array<{ mesh: THREE.Mesh; phase: number }> = [];

  constructor() {
    this.group.name = 'Elsewhere';
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uSun: { value: ELSEWHERE_SUN },
        uHeaven: { value: HEAVEN },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    outsideTheBreach(this.skyMat);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 16), this.skyMat);
    // Drawn after the room, so the depth test skips every pixel the walls already cover
    sky.renderOrder = OUTSIDE_RENDER_ORDER + 1;
    sky.frustumCulled = false;
    this.group.add(sky);

    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    outsideTheBreach(mat);
    const b = new Builder();
    this.buildHeadquarters(b);
    this.buildSiege(b);
    // The plain far below the cliff
    b.add(new THREE.PlaneGeometry(2600, 2600, 24, 24).rotateX(-Math.PI / 2), PLAIN, 0, GROUND_Y, 0);
    const land = b.build(mat);
    land.renderOrder = OUTSIDE_RENDER_ORDER;
    this.group.add(land);

    // Built where they hang, so their haze is right; the mesh itself only bobs
    for (const [x, y, z, rotY, phase] of [[-230, 170, 60, 0.4, 0], [-400, 280, -250, -0.9, 2.1]]) {
      b.base.makeRotationY(rotY).setPosition(x, y, z);
      this.buildAirship(b);
      b.base.identity();
      const mesh = b.build(mat);
      mesh.renderOrder = OUTSIDE_RENDER_ORDER;
      this.group.add(mesh);
      this.airships.push({ mesh, phase });
    }
  }

  /** The Order's citadel: terraces and battlements right outside the windows, towers, and the cliff it stands on. */
  private buildHeadquarters(b: Builder): void {
    // The walkable terraces, level with the HQ's floor, with battlements along their outer edge
    for (const t of HQ_ROOMS) {
      if (t.ceiling !== null || t.custom) continue;
      const edge = t.x0 < 0 ? t.x0 : t.x1;
      const length = t.z1 - t.z0;
      const midZ = (t.z0 + t.z1) * 0.5;
      b.add(new THREE.BoxGeometry(t.x1 - t.x0, 4, length), LIMESTONE, (t.x0 + t.x1) * 0.5, HQ_FLOOR - 2, midZ);
      b.add(new THREE.BoxGeometry(1.2, 3, length), LIMESTONE, edge, HQ_FLOOR - 0.3, midZ);
      for (let z = t.z0 + 1; z <= t.z1 - 0.5; z += 2.4) b.add(new THREE.BoxGeometry(1.2, 1.4, 1.2), LIMESTONE, edge, HQ_FLOOR + 1.9, z);
    }
    for (const side of [-1, 1]) {
      // Round corner towers and taller keeps further out
      for (const [x, z, h, r] of [[31, 3, 30, 3.6], [58, -70, 58, 5.5], [58, 24, 66, 6], [96, -20, 44, 4.5], [30, -92, 40, 4.5]]) {
        b.add(new THREE.CylinderGeometry(r, r * 1.08, h, 10), LIMESTONE, side * x, -5 + h * 0.5, z);
        b.add(new THREE.ConeGeometry(r * 1.25, r * 2.6, 10), SLATE, side * x, -5 + h + r * 1.3, z);
        // A banner pole on each roof
        b.add(new THREE.BoxGeometry(0.3, r * 2, 0.3), IRON, side * x, -5 + h + r * 3.4, z);
        b.add(new THREE.BoxGeometry(0.15, r * 0.9, r * 1.4), '#5a1c1c', side * x, -5 + h + r * 3.9, z + r * 0.7);
      }
      // Curtain walls along the cliff edge
      b.add(new THREE.BoxGeometry(3, 14, 90), LIMESTONE, side * 70, 2, -18);
    }
    // The cliff the citadel stands on, its top under the terraces and below the Reliquary's lowest floor,
    // or it shows inside the room as a flat plane. Then the lower crags around it
    const cliffTop = -9.5;
    b.add(new THREE.CylinderGeometry(140, 200, cliffTop - GROUND_Y, 14), ROCK, 0, (cliffTop + GROUND_Y) * 0.5, -40);
    for (const [x, z, r, h] of [[-190, -80, 60, 70], [170, 120, 70, 55], [140, -230, 55, 80], [-150, 210, 45, 50]]) {
      b.add(new THREE.ConeGeometry(r, h, 7), ROCK, x, GROUND_Y + h * 0.5, z, x * 0.01);
    }
    // Mountains on the horizon
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.sin(i * 7.3) * 0.12;
      const d = 760 + Math.sin(i * 3.1) * 70;
      const h = 150 + (Math.sin(i * 5.7) * 0.5 + 0.5) * 170;
      b.add(new THREE.ConeGeometry(110 + (i % 3) * 30, h, 6), '#8a8f86', Math.cos(a) * d, GROUND_Y + h * 0.5, Math.sin(a) * d, a);
    }
  }

  /** Iron siege towers taller than mountains, and the chains from them up into Heaven. */
  private buildSiege(b: Builder): void {
    const heaven = HEAVEN.clone().multiplyScalar(HEAVEN_DISTANCE).add(CENTER);
    for (const [x, z, h, chained] of SIEGE_TOWERS) {
      const rBot = h * 0.045;
      const rTop = h * 0.012;
      b.add(new THREE.CylinderGeometry(rTop, rBot, h, 4), IRON, x, GROUND_Y + h * 0.5, z, Math.PI / 4);
      for (let k = 1; k <= 5; k++) {
        const t = k / 6;
        const r = rBot + (rTop - rBot) * t;
        b.add(new THREE.BoxGeometry(r * 2.8, 5, r * 2.8), IRON, x, GROUND_Y + h * t, z);
      }
      // A crane arm at the top
      b.add(new THREE.BoxGeometry(h * 0.14, 4, 4), IRON, x + h * 0.05, GROUND_Y + h - 6, z, x * 0.003);
      if (chained) b.beam(new THREE.Vector3(x, GROUND_Y + h, z), heaven, 5, IRON);
    }
    // Great chains anchored in the plain close by, so they read even through a narrow window
    for (const [x, z] of [[-150, -70], [-175, 55], [-120, 150]]) {
      b.add(new THREE.BoxGeometry(26, 12, 26), IRON, x, GROUND_Y + 6, z);
      b.beam(new THREE.Vector3(x, GROUND_Y + 12, z), heaven, 6, IRON);
    }
  }

  private buildAirship(b: Builder): void {
    b.add(new THREE.SphereGeometry(1, 16, 8), '#8f8b7c', 0, 0, 0, 0, 22, 5.5, 5.5);
    b.add(new THREE.BoxGeometry(9, 2.4, 2.6), IRON, 0, -6.4, 0);
    for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(5, 0.4, 3.5), '#6e6a5e', -19, 0, s * 4);
    b.add(new THREE.BoxGeometry(5, 7, 0.4), '#6e6a5e', -19, 0, 0);
  }

  public update(elapsed: number): void {
    this.skyMat.uniforms.uTime.value = elapsed;
    for (const a of this.airships) a.mesh.position.y = Math.sin(elapsed * 0.25 + a.phase) * 3;
  }
}
