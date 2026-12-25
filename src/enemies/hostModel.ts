import * as THREE from 'three';
import { mulberry32 } from '../world/noise';
import { patchMaterialWithSharedFog } from '../world/sharedFog';

/** Height of the model before scaling, in meters. Also the top of its hit shape. */
export const HOST_HEIGHT = 2.85;

const BONE = new THREE.Color(0.31, 0.245, 0.155);
const GRIME = new THREE.Color(0.13, 0.095, 0.06);
const MUD = new THREE.Color(0.035, 0.024, 0.016);

type Point = [x: number, y: number, z: number];

/**
 * The robed figure, facing +Z: pleated robe, sleeves joined in front, and a cowl tipped forward over
 * nothing but black. Colors are baked per face, so it needs no texture.
 */
function createHostGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(4113);
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();

  const tri = (a: Point, b: Point, d: Point, black = false): void => {
    pos.push(...a, ...b, ...d);
    const y = (a[1] + b[1] + d[1]) / 3;
    const mud = Math.max(0, Math.min(1, 1.2 - y / 0.95 + (rand() - 0.5) * 0.55));
    // Old stains: a few folds much darker than the rest
    const stain = rand() < 0.28 ? 0.45 + rand() * 0.4 : rand() * 0.2;
    c.copy(BONE).multiplyScalar(0.8 + rand() * 0.3).lerp(GRIME, stain).lerp(MUD, mud * 0.95);
    if (black) c.setRGB(0, 0, 0);
    for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
  };
  const band = (lo: Point[], hi: Point[]): void => {
    for (let i = 0; i < lo.length; i++) {
      const j = (i + 1) % lo.length;
      tri(lo[i], lo[j], hi[j]);
      tri(lo[i], hi[j], hi[i]);
    }
  };

  // Robe: alternate corners pulled in to make pleats that die out towards the shoulders
  const SIDES = 10;
  const ring = (y: number, rx: number, rz: number, cz: number, pleat: number, ragged = 0): Point[] =>
    Array.from({ length: SIDES }, (_, i) => {
      const a = (i / SIDES) * Math.PI * 2;
      const k = 1 + (i % 2 ? -pleat : pleat);
      return [Math.sin(a) * rx * k, y + rand() * ragged, Math.cos(a) * rz * k + cz];
    });
  const robe = [
    ring(0.02, 0.84, 0.8, -0.1, 0.13, 0.26),
    ring(0.6, 0.64, 0.6, -0.05, 0.1),
    ring(1.35, 0.47, 0.41, 0, 0.05),
    ring(1.98, 0.6, 0.38, 0, 0.02),
    ring(2.34, 0.27, 0.25, 0.04, 0),
  ];
  for (let i = 0; i < robe.length - 1; i++) band(robe[i], robe[i + 1]);

  // Cowl: sections along an axis that points forward and down, so the head reads as bowed
  const COWL = 8;
  const axisY = -0.56;
  const axisZ = 0.83;
  const section = (y: number, z: number, w: number, h: number): Point[] =>
    Array.from({ length: COWL }, (_, i) => {
      const a = (i / COWL) * Math.PI * 2;
      // Drawn up to a point on top, or it looks like a helmet
      const v = Math.cos(a) * h * (i === 0 ? 1.32 : 1);
      return [-Math.sin(a) * w, y + v * axisZ, z - v * axisY];
    });
  const cowl = [
    section(2.66, -0.5, 0.05, 0.05),
    section(2.56, -0.2, 0.3, 0.32),
    section(2.44, 0.1, 0.36, 0.43),
    section(2.27, 0.42, 0.27, 0.42),
  ];
  for (let i = 0; i < cowl.length - 1; i++) band(cowl[i], cowl[i + 1]);
  const face = section(2.35, 0.28, 0.3, 0.41);
  for (let i = 1; i < COWL - 1; i++) tri(face[0], face[i], face[i + 1], true);

  // Sleeves: from each shoulder, forward and in, meeting in the middle
  for (const s of [-1, 1]) {
    const cut = (x: number, y: number, z: number, w: number, h: number): Point[] => {
      const p: Point[] = [[x + w, y - h, z], [x + w * 0.6, y + h, z], [x - w * 0.6, y + h, z], [x - w, y - h, z]];
      return s > 0 ? p : p.reverse();
    };
    const upper = cut(s * 0.5, 1.88, 0.02, 0.15, 0.16);
    const elbow = cut(s * 0.48, 1.42, 0.24, 0.16, 0.17);
    const cuff: Point[] = [[s * 0.02, 1.0, 0.5], [s * 0.02, 1.5, 0.42], [s * 0.05, 1.5, 0.62], [s * 0.05, 0.98, 0.66]];
    band(upper, elbow);
    band(elbow, cuff);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** How long a Host that lies on the ground is, as a share of its height: it curls up a little. */
export const LYING_LENGTH = 0.8;

/**
 * One draw call for every Host. The dead and the knocked down must never look alike: the dead leave flat, dark, empty
 * cloth, while those that will get up again keep their body, lie at full length and struggle.
 */
export class HostMesh {
  public readonly mesh: THREE.InstancedMesh;
  /** Per Host: sway phase, collapse 0-1, stagger 0-1, forward lean. */
  public readonly motion: THREE.InstancedBufferAttribute;
  /** Per Host: which way it lies on the ground times how far it is down (0-1), in its own axes, and the ground's slope that way. */
  public readonly lie: THREE.InstancedBufferAttribute;
  private readonly time = { value: 0 };

  constructor(capacity: number) {
    const geo = createHostGeometry();
    this.motion = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.motion.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aMotion', this.motion);
    this.lie = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.lie.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aLie', this.lie);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHostTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aMotion;\nattribute vec3 aLie;\nuniform float uHostTime;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          {
            float up = position.y;
            float fall = aMotion.y * aMotion.y * (3.0 - 2.0 * aMotion.y);
            float lieLen = length(aLie.xy);
            float lie = lieLen * lieLen * (3.0 - 2.0 * lieLen);
            float body = 1.0 - fall;
            float alive = body * (1.0 - lie);
            float ph = aMotion.x;
            transformed.x += sin(uHostTime * 1.5 + ph) * 0.05 * up * alive;
            transformed.z += (sin(uHostTime * 1.13 + ph * 1.7) * 0.03 + aMotion.w * 0.09) * up * alive;
            // The hem drags behind
            transformed.z -= max(0.0, 0.9 - up) * aMotion.w * 0.3 * alive;
            transformed.y += (0.5 + 0.5 * sin(uHostTime * 2.1 + ph * 2.3)) * 0.06 * alive;
            // Shot: knocked back from the chest up
            transformed.z -= aMotion.z * up * up * 0.11;
            // Knocked down: the whole figure tips over around its middle, and struggles until it is back up
            if (lie > 0.0) {
              vec2 dir = aLie.xy / lieLen;
              // Wide figures are not taller lying down
              float k = instanceMatrix[1].y / max(1e-4, length(instanceMatrix[0].xyz));
              float along = dot(transformed.xz, dir);
              vec2 across = transformed.xz - dir * along;
              float chest = smoothstep(0.9, 2.3, up);
              float high = transformed.y * k * (1.0 - ${(1 - LYING_LENGTH).toFixed(2)} * lie - 0.25 * sin(lie * 3.1416));
              along *= 1.0 - 0.4 * lie;
              float ca = cos(lie * 1.5);
              float sa = sin(lie * 1.5);
              // Tries to sit up again and again, so from the feet you see a head and not a rock
              float heave = (0.25 + 0.75 * max(0.0, sin(uHostTime * 4.0 + ph))) * 0.85 * chest * lie * body;
              float s = along * ca + high * sa - ${((HOST_HEIGHT * LYING_LENGTH) / 2).toFixed(2)} * k * lie;
              across += vec2(-dir.y, dir.x) * sin(uHostTime * 3.7 + ph * 1.3) * 0.16 * (up - 1.2) * lie * body;
              transformed.xz = across + dir * s;
              transformed.y = max(0.03, (high * ca - along * sa + 0.42 * lie + heave) / k);
            }
            // Collapse: the body goes, the cloth drops forward and settles in folds
            float fold = fract(sin(dot(floor(position.xz * 9.0), vec2(12.9, 78.2)) + ph) * 437.5);
            transformed.y = mix(transformed.y, 0.04 + fold * 0.17, fall);
            transformed.z += up * 0.34 * fall * (1.0 - lie);
            transformed.xz *= 1.0 + 0.3 * fall * fold;
            transformed.y += aLie.z * dot(transformed.xz, aLie.xy);
          }`
        );
    };
    mat.customProgramCacheKey = () => 'fb-host-v3';
    patchMaterialWithSharedFog(mat);

    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = 'Hosts';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    // The crowd surrounds the player, so culling it as one object never helps
    this.mesh.frustumCulled = false;
    // No castShadow: see the shadow caster note in AGENTS.md
    this.mesh.receiveShadow = true;
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.count = 1;
  }

  /** `count` instances were written this frame. One zero-size instance is always drawn, to keep the shader warm. */
  public commit(count: number, dt: number): void {
    this.time.value += dt;
    if (count === 0) (this.mesh.instanceMatrix.array as Float32Array).fill(0, 0, 15);
    const n = Math.max(1, count);
    this.mesh.count = n;
    const upload = (attr: THREE.BufferAttribute): void => {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * attr.itemSize);
      attr.needsUpdate = true;
    };
    upload(this.mesh.instanceMatrix);
    upload(this.motion);
    upload(this.lie);
    upload(this.mesh.instanceColor!);
  }
}
