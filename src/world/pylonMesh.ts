import * as THREE from 'three';
import type { CollisionWorld } from './collision';
import { hash2D } from './noise';
import type { Pylon } from './places';

/** The one shape, stretched to each pylon's own size. Its arms lie along x. */
const HEIGHT = 50;
/** Half the distance between two feet, at the waist and at the top. */
const FOOT = 5;
const WAIST = 1.35;
const WAIST_Y = 30;
const TOP = 0.8;
/** Legs go on below the ground, under water and mud. */
const SUNK = 3;
/** Height, reach and drop of the insulators of each pair of arms. */
const ARMS = [{ y: 32, reach: 8 }, { y: 38, reach: 10 }, { y: 44, reach: 7 }];
const INSULATOR = 2.4;
const LEG_RADIUS = 0.42;
/** Two pylons farther apart than this are not linked. */
const MAX_SPAN = 175;
const SAG = 0.075;
const CUT_CHANCE = 0.16;
const WIRE_STEPS = 12;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function pylonGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const beam = (a: THREE.Vector3, b: THREE.Vector3, width: number): void => {
    const dir = b.clone().sub(a).normalize();
    const u = (Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).cross(dir).normalize();
    const v = dir.clone().cross(u);
    const length = a.distanceTo(b);
    for (const [n, s] of [[u, v], [v, u.clone().negate()], [u.clone().negate(), v.clone().negate()], [v.clone().negate(), u]]) {
      const first = pos.length / 3;
      for (const [end, side, w] of [[a, -1, 0], [a, 1, 0], [b, -1, 1], [b, 1, 1]] as const) {
        const p = end.clone().addScaledVector(n, width / 2).addScaledVector(s, (side * width) / 2);
        pos.push(p.x, p.y, p.z);
        normal.push(n.x, n.y, n.z);
        uv.push(side * 0.1, w * length * 0.3);
      }
      index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
    }
  };
  const half = (y: number): number => (y < WAIST_Y ? FOOT + ((WAIST - FOOT) * y) / WAIST_Y : WAIST + ((TOP - WAIST) * (y - WAIST_Y)) / (HEIGHT - 2 - WAIST_Y));
  const corner = (y: number, k: number): THREE.Vector3 => V(k === 0 || k === 3 ? half(y) : -half(y), y, k < 2 ? half(y) : -half(y));

  for (let k = 0; k < 4; k++) {
    beam(corner(-SUNK, k), corner(WAIST_Y, k), 0.5);
    beam(corner(WAIST_Y, k), corner(HEIGHT - 2, k), 0.34);
    beam(corner(HEIGHT - 2, k), V(0, HEIGHT, 0), 0.26);
  }
  const levels = [0, 10, 18, 24.5, WAIST_Y, 34, 38, 42, 45, HEIGHT - 2];
  for (let i = 0; i < levels.length - 1; i++) {
    const width = i < 4 ? 0.26 : 0.2;
    for (let k = 0; k < 4; k++) {
      const next = (k + 1) % 4;
      beam(corner(levels[i], k), corner(levels[i + 1], next), width);
      beam(corner(levels[i], next), corner(levels[i + 1], k), width);
      if (i > 0) beam(corner(levels[i], k), corner(levels[i], next), width);
    }
  }
  for (const { y, reach } of ARMS) {
    for (const s of [-1, 1]) {
      const tip = V(s * reach, y + 0.5, 0);
      const h = half(y);
      const above = half(y + 3);
      for (const z of [-1, 1]) {
        beam(V(s * h, y, z * h), tip, 0.24);
        beam(V(s * above, y + 3, z * above), tip, 0.2);
      }
      for (const k of [0.35, 0.68]) beam(V(s * reach * k, y + 0.5 * k, 0), V(s * reach * k, y + 3 - 2.5 * k, 0), 0.16);
      beam(tip, V(s * reach, y + 0.5 - INSULATOR, 0), 0.3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
}

/** Steel pylons and the cables between them. */
export class PylonMeshes {
  public readonly material: THREE.MeshStandardMaterial;
  private readonly wires = new THREE.LineBasicMaterial({ color: new THREE.Color('#151312'), transparent: true, opacity: 0.8 });
  private readonly shape = pylonGeometry();
  private readonly dummy = new THREE.Object3D();

  /** `bark`: the same kind of material as the trees, so the pylons need no shader of their own. */
  constructor(bark: THREE.MeshStandardMaterial) {
    this.material = bark.clone();
    this.material.color.set('#3a302c');
  }

  public build(pylons: readonly Pylon[], groundHeight: (x: number, z: number) => number, collisions: CollisionWorld): THREE.Group {
    const group = new THREE.Group();
    const { dummy } = this;
    const inst = new THREE.InstancedMesh(this.shape.clone(), this.material, pylons.length);
    const wire: number[] = [];
    const matrices = pylons.map((p, i) => {
      const y = groundHeight(p.x, p.z);
      const scale = p.height / HEIGHT;
      dummy.position.set(p.x, y, p.z);
      dummy.quaternion
        .setFromAxisAngle(V(Math.cos(p.leanYaw), 0, Math.sin(p.leanYaw)), p.lean)
        .multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), p.yaw));
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      for (let k = 0; k < 4; k++) {
        const foot = V(k === 0 || k === 3 ? FOOT : -FOOT, 0, k < 2 ? FOOT : -FOOT).applyMatrix4(dummy.matrix);
        collisions.addCircle(foot.x, foot.z, LEG_RADIUS, y + 7);
      }
      return dummy.matrix.clone();
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    group.add(inst);

    const line = (at: (t: number) => THREE.Vector3): void => {
      let last = at(0);
      for (let s = 1; s <= WIRE_STEPS; s++) {
        const next = at(s / WIRE_STEPS);
        wire.push(last.x, last.y, last.z, next.x, next.y, next.z);
        last = next;
      }
    };
    for (let i = 0; i < pylons.length - 1; i++) {
      const span = Math.hypot(pylons[i].x - pylons[i + 1].x, pylons[i].z - pylons[i + 1].z);
      if (span > MAX_SPAN) continue;
      ARMS.forEach(({ y, reach }, tier) => {
        for (const s of [-1, 1]) {
          const from = V(s * reach, y + 0.5 - INSULATOR, 0).applyMatrix4(matrices[i]);
          const to = V(s * reach, y + 0.5 - INSULATOR, 0).applyMatrix4(matrices[i + 1]);
          if (hash2D(Math.round(from.x), Math.round(from.z), tier * 2 + s) < CUT_CHANCE) {
            // Torn: it hangs from its insulator and trails off along the ground
            const end = from.clone().lerp(to, 0.24);
            const drop = from.y - groundHeight(end.x, end.z);
            line((t) => from.clone().lerp(end, t).setY(from.y - drop * Math.min(1, 1.6 * t) ** 1.4));
          } else {
            line((t) => {
              const p = from.clone().lerp(to, t);
              p.y -= span * SAG * 4 * t * (1 - t);
              return p;
            });
          }
        }
      });
    }
    if (wire.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
      group.add(new THREE.LineSegments(geo, this.wires));
    }
    return group;
  }
}
