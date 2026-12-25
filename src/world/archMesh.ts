import * as THREE from 'three';
import { Simplex2D, lerp } from './noise';
import type { Arch } from './places';

const STEPS = 26;
const SIDES = 14;

/**
 * Bridges of standing rock. They use the terrain's own material, so the layers of the cliffs run right through them.
 * Nobody touches them: their feet are inside the cliffs and the span is far overhead.
 */
export function buildArches(arches: readonly Arch[], seed: number, color: THREE.Color, material: THREE.Material, floor: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  const noise = new Simplex2D(seed + 2451);
  for (const arch of arches) {
    const dx = arch.bx - arch.ax;
    const dz = arch.bz - arch.az;
    const span = Math.hypot(dx, dz);
    const ux = dx / span;
    const uz = dz / span;
    const base = floor((arch.ax + arch.bx) / 2, (arch.az + arch.bz) / 2);
    const count = (STEPS + 1) * SIDES;
    const pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const colors = new Float32Array(count * 3);
    const biome = new Float32Array(count * 4);
    const index: number[] = [];
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS;
      const out = Math.abs(t * 2 - 1);
      // The underside is a deep bow, the top a shallow one
      const under = base + arch.under - arch.rise * out ** 2.2;
      const top = base + arch.under + arch.thick * (1 + 0.5 * noise.noise(t * span * 0.05, arch.az * 0.1)) - arch.rise * 0.34 * out ** 2;
      const half = arch.width * 0.5 * lerp(0.75, 1.6, out ** 2.5);
      for (let i = 0; i < SIDES; i++) {
        const a = (i / SIDES) * Math.PI * 2;
        const v = k * SIDES + i;
        // A rounded box
        const c = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.6;
        const s = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6;
        const x0 = arch.ax + dx * t;
        const z0 = arch.az + dz * t;
        const rough = 1 + 0.32 * noise.noise(t * span * 0.09 + i * 0.7, arch.ax * 0.1) + 0.14 * noise.noise(t * span * 0.31, i * 1.3 + arch.az);
        const y = lerp(under, top, 0.5 + 0.5 * s) + (s < 0 ? noise.noise(t * span * 0.14, i * 0.5) * arch.thick * 0.18 : 0);
        pos[v * 3] = x0 - uz * c * half * rough;
        pos[v * 3 + 1] = y;
        pos[v * 3 + 2] = z0 + ux * c * half * rough;
        uv[v * 2] = (t * span) / 9;
        uv[v * 2 + 1] = i / 3;
        // Darker below, like everything the sky does not reach
        const light = s < 0 ? 0.62 : 1;
        colors.set([color.r * light, color.g * light, color.b * light], v * 3);
        biome[v * 4 + 1] = 1;
        if (k < STEPS) {
          const j = k * SIDES + ((i + 1) % SIDES);
          index.push(v, v + SIDES, j, j, v + SIDES, j + SIDES);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aBiome', new THREE.BufferAttribute(biome, 4));
    geo.setAttribute('aFeat', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
