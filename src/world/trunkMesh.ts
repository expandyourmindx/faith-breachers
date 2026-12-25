import * as THREE from 'three';
import type { CollisionWorld } from './collision';
import { hash2D, lerp } from './noise';
import type { Trunk, TrunkKind } from './places';

/** Every shape is built around this trunk and stretched to each tree's own size. */
const HEIGHT = 24;
const RADIUS = 0.55;
/** Meters one repeat of the bark covers. */
const BARK = 3.2;

/** A tapering tube through `points`, open at the bottom. `jag` tears its top edge up and down, in meters. */
function tube(points: THREE.Vector3[], radii: number[], sides: number, seed: number, jag = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const rings = points.length;
  let along = 0;
  for (let k = 0; k < rings; k++) {
    if (k > 0) along += points[k].distanceTo(points[k - 1]);
    const dir = points[Math.min(rings - 1, k + 1)].clone().sub(points[Math.max(0, k - 1)]).normalize();
    const u = new THREE.Vector3(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = radii[k] * (0.86 + hash2D(i % sides, k * 5 + 1, seed) * 0.28);
      const p = points[k].clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r);
      if (k === rings - 1) p.addScaledVector(dir, hash2D(i % sides, 77, seed) * jag);
      pos.push(p.x, p.y, p.z);
      uv.push((i / sides) * Math.max(1, Math.round((radii[0] * 6.3) / BARK)), along / BARK);
    }
  }
  const ring = sides + 1;
  for (let k = 0; k < rings - 1; k++) {
    for (let i = 0; i < sides; i++) {
      const a = k * ring + i;
      index.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1);
    }
  }
  // Close the top
  const tip = points[rings - 1].clone().addScaledVector(points[rings - 1].clone().sub(points[rings - 2]).normalize(), jag * 0.2);
  pos.push(tip.x, tip.y, tip.z);
  uv.push(0.5, along / BARK);
  const top = pos.length / 3 - 1;
  for (let i = 0; i < sides; i++) index.push((rings - 1) * ring + i, top, (rings - 1) * ring + i + 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    out.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((p) => Array.from(p.attributes[name].array)), size));
  }
  let from = 0;
  const index: number[] = [];
  for (const p of parts) {
    for (const i of Array.from(p.index!.array)) index.push(i + from);
    from += p.attributes.position.count;
    p.dispose();
  }
  out.setIndex(index);
  return out;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function limb(from: THREE.Vector3, yaw: number, length: number, rise: number, radius: number, seed: number): THREE.BufferGeometry {
  const out = V(Math.cos(yaw), 0, Math.sin(yaw));
  return tube(
    [from, from.clone().addScaledVector(out, length * 0.55).add(V(0, rise * 0.35, 0)), from.clone().addScaledVector(out, length).add(V(0, rise, 0))],
    [radius, radius * 0.6, radius * 0.15], 4, seed
  );
}

/** Tall and nearly bare, with the stubs of burned-off branches. */
function spar(): THREE.BufferGeometry {
  const parts = [tube(
    [V(0, -1, 0), V(0, 0.9, 0), V(0.1, 7, 0.05), V(-0.12, 14, 0.15), V(0.1, 20, 0), V(0.25, HEIGHT, 0.1)],
    [RADIUS * 1.9, RADIUS, RADIUS * 0.82, RADIUS * 0.6, RADIUS * 0.36, RADIUS * 0.1], 7, 11, 0.6
  )];
  for (let i = 0; i < 9; i++) {
    const h = 6.5 + i * 1.85;
    parts.push(limb(V(0, h, 0.05), i * 2.4, lerp(2.6, 0.9, i / 8) * (0.6 + hash2D(i, 3, 5) * 0.7), 0.5 - hash2D(i, 4, 5) * 1.1, 0.1, 20 + i));
  }
  return merge(parts);
}

/** Two bare arms reaching up. */
function forked(): THREE.BufferGeometry {
  const parts = [
    tube([V(0, -1, 0), V(0, 0.9, 0), V(0.25, 5, 0.1), V(0.1, 11, -0.1)], [RADIUS * 2, RADIUS, RADIUS * 0.85, RADIUS * 0.62], 7, 31),
    tube([V(0.1, 10.6, -0.1), V(1.5, 14.5, 0.3), V(1.9, 19, 0.1), V(2.9, HEIGHT, 0.6)], [RADIUS * 0.55, RADIUS * 0.42, RADIUS * 0.27, RADIUS * 0.06], 6, 32),
    tube([V(0.1, 10.6, -0.1), V(-1.2, 13.6, -0.6), V(-1.5, 17.5, -0.4), V(-2.6, 21, -1.2)], [RADIUS * 0.5, RADIUS * 0.36, RADIUS * 0.22, RADIUS * 0.05], 6, 33),
  ];
  for (let i = 0; i < 6; i++) parts.push(limb(V(i % 2 ? 1.6 : -1.3, 14 + i * 0.9, i % 2 ? 0.25 : -0.5), i * 2.1 + 0.4, 1.9 - i * 0.12, 1.3, 0.09, 40 + i));
  return merge(parts);
}

/** Broken off, with a splintered top. */
function snapped(): THREE.BufferGeometry {
  return merge([
    tube([V(0, -1, 0), V(0, HEIGHT * 0.06, 0), V(0.1, HEIGHT * 0.55, 0.05), V(0.05, HEIGHT * 0.8, 0)], [RADIUS * 1.8, RADIUS, RADIUS * 0.86, RADIUS * 0.7], 7, 51, HEIGHT * 0.2),
  ]);
}

/** Lies along +x from the origin. */
function fallen(): THREE.BufferGeometry {
  return merge([
    tube([V(0, 0, 0), V(HEIGHT * 0.4, 0.1, 0.2), V(HEIGHT * 0.75, 0, -0.1), V(HEIGHT, 0, 0.1)], [RADIUS, RADIUS * 0.85, RADIUS * 0.6, RADIUS * 0.25], 6, 61, 0.8),
  ]);
}

const KINDS: TrunkKind[] = ['spar', 'forked', 'snapped', 'fallen'];

/** Builds a burned forest, one instanced mesh per chunk of the map and kind of trunk. */
export class TrunkMeshes {
  public readonly material: THREE.MeshStandardMaterial;
  private readonly shapes: Record<TrunkKind, THREE.BufferGeometry> = { spar: spar(), forked: forked(), snapped: snapped(), fallen: fallen() };
  private readonly dummy = new THREE.Object3D();

  /** `bark`: any bark material. The trunks use its textures, charred, and so its shader too. */
  constructor(bark: THREE.MeshStandardMaterial) {
    this.material = bark.clone();
    this.material.color.set('#2e2927');
  }

  public build(trunks: readonly Trunk[], chunkSize: number, groundHeight: (x: number, z: number) => number, collisions: CollisionWorld): THREE.Group {
    const group = new THREE.Group();
    const bins = new Map<string, Trunk[]>();
    for (const t of trunks) {
      const key = `${t.kind},${Math.floor(t.x / chunkSize)},${Math.floor(t.z / chunkSize)}`;
      const bin = bins.get(key);
      if (bin) bin.push(t);
      else bins.set(key, [t]);
    }
    const { dummy } = this;
    for (const kind of KINDS) {
      for (const [key, bin] of bins) {
        if (!key.startsWith(`${kind},`)) continue;
        // The shared shapes stay when a map is freed, so each mesh gets a light copy of its own
        const inst = new THREE.InstancedMesh(this.shapes[kind].clone(), this.material, bin.length);
        bin.forEach((t, i) => {
          const y = groundHeight(t.x, t.z);
          const wide = t.radius / RADIUS;
          if (kind === 'fallen') {
            const ex = t.x + Math.cos(t.yaw) * t.height;
            const ez = t.z + Math.sin(t.yaw) * t.height;
            // Sunk to half, so it never trips anyone
            dummy.position.set(t.x, y + t.radius * 0.2, t.z);
            dummy.rotation.set(0, -t.yaw, Math.atan2(groundHeight(ex, ez) - y, t.height), 'YZX');
            dummy.scale.set(t.height / HEIGHT, wide, wide);
          } else {
            dummy.position.set(t.x, y, t.z);
            dummy.rotation.set(t.lean, t.yaw, 0, 'YXZ');
            dummy.scale.set(wide, t.height / HEIGHT, wide);
            collisions.addCircle(t.x, t.z, t.radius, y + t.height * 0.9);
          }
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.castShadow = kind !== 'fallen';
        inst.receiveShadow = true;
        group.add(inst);
      }
    }
    return group;
  }
}
