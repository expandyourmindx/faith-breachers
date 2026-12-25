import * as THREE from 'three';
import { SharedPropAssets } from '../props';

/** What a part is made of. Each surface of a POI ends up as one mesh, however many parts it has. */
export type Surface = 'stone' | 'concrete' | 'metal' | 'wood' | 'mud' | 'cloth' | 'skin' | 'bone' | 'blood' | 'glow';

/** UV units per meter, across and up. The textures repeat twice per unit, bark once across. */
const UV_SCALE: Record<Surface, [number, number]> = {
  stone: [0.17, 0.17],
  concrete: [0.19, 0.19],
  metal: [0.16, 0.16],
  wood: [0.4, 0.2],
  mud: [0.14, 0.14],
  cloth: [1, 1],
  skin: [0.12, 0.12],
  bone: [1, 1],
  blood: [1, 1],
  glow: [1, 1],
};

/**
 * Makes up for textures that are nearly black by themselves, so a tint looks about the way it is written. Per channel,
 * because the mud is so red that it stayed red under a grey sky.
 */
const GAIN: Record<Surface, [number, number, number]> = {
  stone: [4.6, 4.6, 4.6],
  concrete: [1.7, 1.7, 1.7],
  metal: [2, 2, 2],
  wood: [1.4, 1.4, 1.4],
  mud: [2.2, 4.8, 8.5],
  cloth: [1, 1, 1],
  skin: [2.6, 2.6, 2.6],
  bone: [1, 1, 1],
  blood: [1, 1, 1],
  glow: [1, 1, 1],
};

export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export type Random = () => number;

/** Seeded random numbers from 0 to 1. */
export function seeded(seed: number): Random {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Bin {
  pos: number[];
  normal: number[];
  uv: number[];
  color: number[];
}

/** Collects the parts of a POI and bakes them into one mesh per surface, so detail costs triangles but no draw calls. */
export class PoiKit {
  /** Multiplies the tint of every vertex by where it ends up in the POI. For soot, damp and dirt. */
  public shade: ((x: number, y: number, z: number) => number) | null = null;

  private readonly bins = new Map<Surface, Bin>();
  private readonly wires: number[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly normalMatrix = new THREE.Matrix3();
  private readonly tints = new Map<string, THREE.Color>();
  private readonly p = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  /** Everything built inside `parts` is moved, turned and scaled as one. Calls nest. */
  public at(place: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; scale?: number }, parts: () => void): void {
    const before = this.matrix.clone();
    const s = place.scale ?? 1;
    const local = new THREE.Matrix4().compose(
      V(place.x ?? 0, place.y ?? 0, place.z ?? 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(place.rx ?? 0, place.ry ?? 0, place.rz ?? 0, 'YXZ')),
      V(s, s, s)
    );
    this.setMatrix(before.clone().multiply(local));
    parts();
    this.setMatrix(before);
  }

  private setMatrix(m: THREE.Matrix4): void {
    this.matrix.copy(m);
    this.normalMatrix.getNormalMatrix(m);
  }

  /** Where a point built now ends up. */
  public toRoot(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().applyMatrix4(this.matrix);
  }

  private bin(surface: Surface): Bin {
    let bin = this.bins.get(surface);
    if (!bin) this.bins.set(surface, (bin = { pos: [], normal: [], uv: [], color: [] }));
    return bin;
  }

  private vertex(bin: Bin, gain: [number, number, number], dim: number, tint: string, p: THREE.Vector3, n: THREE.Vector3, u: number, v: number): void {
    let c = this.tints.get(tint);
    if (!c) this.tints.set(tint, (c = new THREE.Color(tint)));
    this.p.copy(p).applyMatrix4(this.matrix);
    const k = this.shade ? dim * this.shade(this.p.x, this.p.y, this.p.z) : dim;
    this.n.copy(n).applyMatrix3(this.normalMatrix).normalize();
    bin.pos.push(this.p.x, this.p.y, this.p.z);
    bin.normal.push(this.n.x, this.n.y, this.n.z);
    bin.uv.push(u, v);
    bin.color.push(c.r * k * gain[0], c.g * k * gain[1], c.b * k * gain[2]);
  }

  /** One triangle. Without normals of its own it is flat. */
  public tri(surface: Surface, tint: string, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, normals?: [THREE.Vector3, THREE.Vector3, THREE.Vector3], shades?: number[]): void {
    const flat = b.clone().sub(a).cross(c.clone().sub(a));
    if (flat.lengthSq() < 1e-12) return;
    flat.normalize();
    const [su, sv] = UV_SCALE[surface];
    const ax = Math.abs(flat.x);
    const ay = Math.abs(flat.y);
    const az = Math.abs(flat.z);
    const bin = this.bin(surface);
    [a, b, c].forEach((p, i) => {
      const u = ax > az && ax > ay ? p.z : p.x;
      const v = ay >= ax && ay >= az ? p.z : p.y;
      this.vertex(bin, GAIN[surface], shades ? shades[i] : 1, tint, p, normals ? normals[i] : flat, u * su, v * sv);
    });
  }

  /** a, b, c, d run counterclockwise seen from the front. */
  public quad(surface: Surface, tint: string, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void {
    this.tri(surface, tint, a, b, c);
    this.tri(surface, tint, a, c, d);
  }

  /** Any three.js geometry. Its texture is laid on in meters. `shades` darkens each of its vertices by itself. */
  public geo(surface: Surface, tint: string, geometry: THREE.BufferGeometry, shades?: ArrayLike<number>): void {
    const pos = geometry.attributes.position;
    const nor = geometry.attributes.normal;
    const count = geometry.index ? geometry.index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const at = [0, 1, 2].map((k) => (geometry.index ? geometry.index.getX(i + k) : i + k));
      const p = at.map((k) => new THREE.Vector3().fromBufferAttribute(pos, k));
      const n = at.map((k) => new THREE.Vector3().fromBufferAttribute(nor, k));
      this.tri(surface, tint, p[0], p[1], p[2], [n[0], n[1], n[2]], shades && at.map((k) => shades[k]));
    }
    geometry.dispose();
  }

  /** A box around (x, y, z). */
  public box(surface: Surface, tint: string, x: number, y: number, z: number, w: number, h: number, d: number, turn: { rx?: number; ry?: number; rz?: number } = {}): void {
    this.at({ x, y, z, ...turn }, () => {
      const a = w / 2;
      const b = h / 2;
      const c = d / 2;
      const q = (p: number[][]): void => this.quad(surface, tint, V(p[0][0], p[0][1], p[0][2]), V(p[1][0], p[1][1], p[1][2]), V(p[2][0], p[2][1], p[2][2]), V(p[3][0], p[3][1], p[3][2]));
      q([[-a, -b, c], [a, -b, c], [a, b, c], [-a, b, c]]);
      q([[a, -b, -c], [-a, -b, -c], [-a, b, -c], [a, b, -c]]);
      q([[a, -b, c], [a, -b, -c], [a, b, -c], [a, b, c]]);
      q([[-a, -b, -c], [-a, -b, c], [-a, b, c], [-a, b, -c]]);
      q([[-a, b, c], [a, b, c], [a, b, -c], [-a, b, -c]]);
      q([[-a, -b, -c], [a, -b, -c], [a, -b, c], [-a, -b, c]]);
    });
  }

  /** A straight square bar from a to b. */
  public beam(surface: Surface, tint: string, a: THREE.Vector3, b: THREE.Vector3, width: number, height = width): void {
    const dir = b.clone().sub(a);
    const length = dir.length();
    if (length < 1e-4) return;
    dir.divideScalar(length);
    const side = (Math.abs(dir.y) > 0.95 ? V(1, 0, 0) : V(0, 1, 0)).cross(dir).normalize().multiplyScalar(width / 2);
    const up = dir.clone().cross(side).normalize().multiplyScalar(height / 2);
    const c = (end: THREE.Vector3, s: number, u: number): THREE.Vector3 => end.clone().addScaledVector(side, s).addScaledVector(up, u);
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [s0, u0] = ring[i];
      const [s1, u1] = ring[(i + 1) % 4];
      this.quad(surface, tint, c(a, s0, u0), c(a, s1, u1), c(b, s1, u1), c(b, s0, u0));
    }
    this.quad(surface, tint, c(a, -1, 1), c(a, 1, 1), c(a, 1, -1), c(a, -1, -1));
    this.quad(surface, tint, c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1));
  }

  /** A round limb through `points`, closed at both ends. `rough` (0-1) dents it. */
  public tube(surface: Surface, tint: string, points: THREE.Vector3[], radii: number[], sides: number, rough = 0, random: Random = Math.random): void {
    const [su, sv] = UV_SCALE[surface];
    const last = points.length - 1;
    const rings: Array<Array<{ p: THREE.Vector3; n: THREE.Vector3; u: number; v: number }>> = [];
    let along = 0;
    let u = V(1, 0, 0);
    for (let k = 0; k <= last; k++) {
      if (k > 0) along += points[k].distanceTo(points[k - 1]);
      const dir = points[Math.min(last, k + 1)].clone().sub(points[Math.max(0, k - 1)]).normalize();
      // Carry the ring's own axis along, or a bent limb would twist
      u = u.clone().addScaledVector(dir, -u.dot(dir));
      if (u.lengthSq() < 0.01) u = Math.abs(dir.y) > 0.9 ? V(0, 0, 1) : V(0, 1, 0).cross(dir);
      u.normalize();
      const v = dir.clone().cross(u);
      const dents = Array.from({ length: sides }, () => 1 + (random() - 0.5) * rough);
      rings.push(Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
        return { p: points[k].clone().addScaledVector(n, radii[k] * dents[i % sides]), n, u: (i / sides) * Math.max(1, Math.round(radii[0] * 6.28 * su)), v: along * sv };
      }));
    }
    const bin = this.bin(surface);
    for (let k = 0; k < last; k++) {
      for (let i = 0; i < sides; i++) {
        const q = [rings[k][i], rings[k][i + 1], rings[k + 1][i + 1], rings[k + 1][i]];
        for (const j of [0, 1, 2, 0, 2, 3]) this.vertex(bin, GAIN[surface], 1, tint, q[j].p, q[j].n, q[j].u, q[j].v);
      }
    }
    for (const [k, flip] of [[0, true], [last, false]] as const) {
      if (radii[k] < 0.05) continue;
      for (let i = 0; i < sides; i++) {
        const a = rings[k][i].p;
        const b = rings[k][i + 1].p;
        if (flip) this.tri(surface, tint, points[k], b, a);
        else this.tri(surface, tint, points[k], a, b);
      }
    }
  }

  /** A round post from the ground up, with its foot at (x, y, z). */
  public post(surface: Surface, tint: string, x: number, y: number, z: number, height: number, foot: number, top = foot, sides = 8): void {
    this.tube(surface, tint, [V(x, y, z), V(x, y + height, z)], [foot, top], sides);
  }

  /** A ring of `radius` around the y axis at height y. */
  public ring(surface: Surface, tint: string, y: number, radius: number, thick: number, steps = 24, sides = 4): void {
    const pts = Array.from({ length: steps + 1 }, (_, i) => V(Math.cos((i / steps) * Math.PI * 2) * radius, y, Math.sin((i / steps) * Math.PI * 2) * radius));
    this.tube(surface, tint, pts, pts.map(() => thick), sides);
  }

  /** A broken block of stone. */
  public chunk(surface: Surface, tint: string, x: number, y: number, z: number, size: number, random: Random, flat = 0.7): void {
    const g = new THREE.DodecahedronGeometry(size, 0);
    const pos = g.attributes.position;
    const stretch = V(0.75 + random() * 0.7, flat * (0.7 + random() * 0.6), 0.75 + random() * 0.7);
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * stretch.x, pos.getY(i) * stretch.y, pos.getZ(i) * stretch.z);
    g.computeVertexNormals();
    this.at({ x, y, z, ry: random() * 6.28, rx: (random() - 0.5) * 0.8, rz: (random() - 0.5) * 0.8 }, () => this.geo(surface, tint, g));
  }

  /** Extrudes a flat outline by `depth`, centered on z = 0. */
  public slab(surface: Surface, tint: string, shape: THREE.Shape, depth: number, curveSegments = 8): void {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments });
    g.translate(0, 0, -depth / 2);
    this.geo(surface, tint, g);
  }

  /** A thin line through `points`. */
  public wire(points: THREE.Vector3[]): void {
    for (let i = 0; i < points.length - 1; i++) {
      for (const p of [points[i], points[i + 1]]) {
        this.p.copy(p).applyMatrix4(this.matrix);
        this.wires.push(this.p.x, this.p.y, this.p.z);
      }
    }
  }

  /** A cable hanging from a to b, `sag` meters lower in the middle. */
  public cable(a: THREE.Vector3, b: THREE.Vector3, sag: number, steps = 8): void {
    this.wire(Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const p = a.clone().lerp(b, t);
      p.y -= sag * 4 * t * (1 - t);
      return p;
    }));
  }

  /** Bakes the meshes and lines of an object made the usual way. `surfaces` says what each of its materials becomes. */
  public absorb(object: THREE.Object3D, surfaces: Map<THREE.Material, [Surface, string]>): void {
    object.updateMatrixWorld(true);
    const before = this.matrix.clone();
    object.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const [surface, tint] = surfaces.get(obj.material as THREE.Material) ?? ['metal', '#6f6763'];
        // Sizes baked in first, so the texture keeps its scale
        const g = (obj.geometry as THREE.BufferGeometry).clone().applyMatrix4(obj.matrixWorld);
        this.geo(surface, tint, g);
      } else if (obj instanceof THREE.Line) {
        this.setMatrix(before.clone().multiply(obj.matrixWorld));
        const pos = (obj.geometry as THREE.BufferGeometry).attributes.position;
        this.wire(Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i)));
        this.setMatrix(before);
      }
    });
    // Shapes are shared between parts, so they can only go once all are baked
    object.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) obj.geometry.dispose();
    });
  }

  /** Bakes everything into `group`. */
  public build(materials: PoiMaterials, group = new THREE.Group()): THREE.Group {
    for (const [surface, bin] of this.bins) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(bin.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(bin.normal, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(bin.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(bin.color, 3));
      const mesh = new THREE.Mesh(g, materials.get(surface));
      const solid = surface !== 'glow' && surface !== 'blood';
      mesh.castShadow = solid;
      mesh.receiveShadow = solid;
      group.add(mesh);
    }
    if (this.wires.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.wires, 3));
      group.add(new THREE.LineSegments(g, materials.wire));
    }
    return group;
  }
}

/** The materials of one POI. They take their color from the vertices, so all parts of a surface share one. */
export class PoiMaterials {
  public readonly wire = new THREE.LineBasicMaterial({ color: new THREE.Color('#14110f') });
  private readonly made = new Map<Surface, THREE.Material>();
  private readonly assets: SharedPropAssets;

  constructor(assets: SharedPropAssets) {
    this.assets = assets;
  }

  public get(surface: Surface): THREE.Material {
    let m = this.made.get(surface);
    if (!m) this.made.set(surface, (m = this.make(surface)));
    return m;
  }

  private make(surface: Surface): THREE.Material {
    const t = this.assets.textures;
    const textured = (map: THREE.Texture, normalMap: THREE.Texture, roughnessMap: THREE.Texture, metalness: number, side: THREE.Side = THREE.FrontSide): THREE.Material =>
      new THREE.MeshStandardMaterial({ vertexColors: true, map, normalMap, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap, roughness: 0.92, metalness, side });
    switch (surface) {
      case 'stone': return textured(t.stoneAlbedo, t.stoneNormal, t.stoneRoughness, 0.03);
      case 'concrete': return textured(t.concreteAlbedo, t.concreteNormal, t.concreteRoughness, 0.03);
      case 'metal': return textured(t.metalAlbedo, t.metalNormal, t.metalRoughness, 0.35);
      case 'skin': return textured(t.metalAlbedo, t.metalNormal, t.metalRoughness, 0.1, THREE.DoubleSide);
      case 'wood': return textured(t.barkAlbedo, t.barkNormal, t.barkRoughness, 0.02);
      case 'mud': return textured(t.mudAlbedo, t.mudNormal, t.mudRoughness, 0.02);
      case 'cloth': return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
      // Lifted a little out of the dark, like the stone of the HQ: these are meant to be seen from far below
      case 'bone': return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: new THREE.Color('#0d0705') });
      case 'blood': return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0, emissive: new THREE.Color('#140101') });
      case 'glow': return new THREE.MeshBasicMaterial({ vertexColors: true });
    }
  }
}

const SMOKE_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute float aSeed;
  uniform float uTime;
  uniform float uRise;
  uniform float uSize;
  varying vec2 vAt;
  varying float vSeed;
  varying float vFade;
  #include <fog_pars_vertex>
  void main() {
    float t = fract(aSeed * 0.618 + uTime * 0.045);
    vec3 p = aFrom;
    p.y += t * uRise;
    p.x += sin(aSeed * 40.0 + uTime * 0.3) * (0.3 + t * 2.2) + t * t * uRise * 0.55;
    p.z += cos(aSeed * 29.0 + uTime * 0.25) * (0.3 + t * 2.0);
    float turn = aSeed * 9.0 + uTime * 0.12;
    vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    mvPosition.xy += corner * uSize * (0.6 + t * 3.4);
    gl_Position = projectionMatrix * mvPosition;
    vAt = position.xy;
    vSeed = aSeed;
    vFade = min(1.0, t * 7.0) * (1.0 - t) * (1.0 - t);
    #include <fog_vertex>
  }`;

const SMOKE_FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying float vSeed;
  varying float vFade;
  #include <fog_pars_fragment>
  float spot(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cloud(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(spot(i), spot(i + vec2(1.0, 0.0)), f.x), mix(spot(i + vec2(0.0, 1.0)), spot(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 q = vAt * 2.6 + vSeed * 17.0;
    float ragged = cloud(q) * 0.65 + cloud(q * 2.3) * 0.35;
    float a = smoothstep(1.0, 0.15, length(vAt) + (ragged - 0.5) * 0.95) * vFade * 0.72;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.016, 0.011, 0.01) * (0.6 + ragged), a);
    #include <fog_fragment>
  }`;

/** Thick black smoke rising from a few places. It moves in the shader, in one draw call. */
export class SmokeColumn {
  public readonly mesh: THREE.Mesh;
  private readonly time = { value: 0 };

  constructor(from: THREE.Vector3[], perSource: number, rise: number, size: number) {
    const count = from.length * perSource;
    const plane = new THREE.PlaneGeometry(2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position);
    g.instanceCount = count;
    const origins = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      from[i % from.length].toArray(origins, i * 3);
      seeds[i] = i + 0.37;
    }
    g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(origins, 3));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: this.time, uRise: { value: rise }, uSize: { value: size } },
      vertexShader: SMOKE_VERTEX,
      fragmentShader: SMOKE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: true,
    }));
    this.mesh.frustumCulled = false;
  }

  public update(elapsed: number): void {
    this.time.value = elapsed;
  }
}

/** A sandbag of w x h x d, sagging at its edges. */
export function sandbag(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 2, 2, 3, 2, 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const k = 1 / Math.max(1, (Math.abs(x) ** 3.2 + Math.abs(y) ** 3.2 + Math.abs(z) ** 3.2) ** (1 / 3.2));
    pos.setXYZ(i, (x * k * w) / 2, (y * k * h) / 2, (z * k * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** Turns a POI's own coordinates into the world's, for colliders. */
export function localToWorld(center: { x: number; z: number }, yaw: number): (x: number, z: number) => { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return (x, z) => ({ x: center.x + x * c + z * s, z: center.z - x * s + z * c });
}
