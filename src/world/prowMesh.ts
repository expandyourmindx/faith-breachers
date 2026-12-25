import * as THREE from 'three';
import type { CollisionWorld } from './collision';
import { hash2D, lerp } from './noise';
import type { Prow } from './places';

const RINGS = 10;
const SIDES = 13;
/** Meters one repeat of the rock texture covers. */
const TEXTURE_SIZE = 9;

/**
 * A slab of rock leaning out over the valley, sheer in front with a long back. Only the slab: the footing it grows
 * out of is part of the terrain (`RockWalls`), which is what stops the player and the horde.
 */
function createProwGeometry(p: Prow, seed: number): THREE.BufferGeometry {
  const rings: THREE.Vector3[][] = [];
  for (let k = 0; k <= RINGS; k++) {
    const h = k / RINGS;
    const back = lerp(-0.82, 0.62, Math.pow(h, 0.85));
    const front = lerp(0.6, 1.2, Math.pow(h, 1.5));
    const thick = lerp(0.74, 0.2, Math.pow(h, 0.9)) * (0.9 + hash2D(k, 3, seed) * 0.24);
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      const c = Math.cos(a);
      const rough = 0.86 + hash2D(i, k * 7 + 1, seed + 5) * 0.3;
      ring.push(new THREE.Vector3(
        ((back + front) / 2 + ((front - back) / 2) * c * rough) * p.a,
        // The top is broken off at a slant, highest at the tip
        p.height * (h + h * c * 0.09 + (hash2D(i, k, seed + 9) - 0.5) * 0.05 * Math.min(1, k)),
        Math.sin(a) * thick * p.b * rough * (1 - 0.35 * Math.max(0, c))
      ));
    }
    rings.push(ring);
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const around = (p.a + p.b) * 2.6;
  const add = (v: THREE.Vector3, u: number): void => {
    positions.push(v.x, v.y, v.z);
    uvs.push((u * around) / TEXTURE_SIZE, v.y / TEXTURE_SIZE);
  };
  for (let k = 0; k < RINGS; k++) {
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES;
      const [u0, u1] = [i / SIDES, (i + 1) / SIDES];
      add(rings[k][i], u0); add(rings[k + 1][i], u0); add(rings[k][j], u1);
      add(rings[k][j], u1); add(rings[k + 1][i], u0); add(rings[k + 1][j], u1);
    }
  }
  const top = rings[RINGS];
  const middle = top.reduce((sum, v) => sum.add(v), new THREE.Vector3()).multiplyScalar(1 / SIDES);
  for (let i = 0; i < SIDES; i++) {
    for (const v of [top[i], middle, top[(i + 1) % SIDES]]) {
      positions.push(v.x, v.y, v.z);
      uvs.push(v.x / TEXTURE_SIZE, v.z / TEXTURE_SIZE);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function buildProws(
  prows: readonly Prow[],
  seed: number,
  material: THREE.Material,
  groundHeight: (x: number, z: number) => number,
  collisions: CollisionWorld
): THREE.Group {
  const group = new THREE.Group();
  prows.forEach((p, i) => {
    const mesh = new THREE.Mesh(createProwGeometry(p, seed + i * 31), material);
    // Lowest ground around the footing, so no edge of the slab ever floats
    let y = Infinity;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      y = Math.min(y, groundHeight(p.x + Math.cos(a) * (p.b + 8), p.z + Math.sin(a) * (p.b + 8)));
    }
    mesh.position.set(p.x, y - 1, p.z);
    mesh.rotation.y = Math.atan2(-p.dirZ, p.dirX);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    // For bullets. Nobody walks into it: the footing is wider
    collisions.addBox(p.x + p.dirX * p.a * 0.1, p.z + p.dirZ * p.a * 0.1, p.a * 1.2, p.b * 1.1, mesh.rotation.y, y + p.height * 0.9);
  });
  return group;
}
