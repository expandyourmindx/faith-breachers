import * as THREE from 'three';
import type { WorldSampler } from './biomes';
import { hash2D, lerp, mulberry32 } from './noise';
import { CAVES as C } from './terrainConfig';

const CELL = 4;
const REACH = 448;
/** Tiles along each side, so what is behind the player is not drawn. */
const TILES = 5;
const TILE_CELLS = Math.ceil((REACH * 2) / CELL / TILES);
/** The light that falls through the holes. ChunkManager sets it to the mood's. */
export const SHAFT_COLOR = { value: new THREE.Color('#ff5e2b') };

/** Only its far side is drawn, so whatever stands in the light shows dark against it. */
const SHAFT_MATERIAL = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.BackSide,
  uniforms: { uColor: SHAFT_COLOR, uStrength: { value: C.shaftLight } },
  vertexShader: /* glsl */ `
    varying float vHeight;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
      vHeight = uv.y;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      vNormalW = mat3(modelMatrix) * normal;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uStrength;
    varying float vHeight;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
      vec2 toEye = normalize(cameraPosition.xz - vWorld.xz + vec2(1e-4));
      float soft = pow(abs(dot(normalize(vNormalW.xz), toEye)), 2.2);
      float fall = smoothstep(0.0, 0.25, vHeight) * mix(0.55, 1.0, vHeight) * (1.0 - smoothstep(0.94, 1.0, vHeight));
      gl_FragColor = vec4(uColor * soft * fall * uStrength, 1.0);
    }
  `,
});
const UP = new THREE.Vector3(0, 1, 0);

/** One long drop of stone, 1 m from its root at the top down to the tip. */
function dripGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 0.05, 1, 7, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) - 0.5;
    const ring = Math.round(-y * 6);
    const side = Math.round((Math.atan2(pos.getZ(i), pos.getX(i)) / Math.PI) * 3.5 + 3.5) % 7;
    const k = (0.45 + 0.55 * (1 + y) ** 1.6) * (0.82 + hash2D(ring, side, 77) * 0.36);
    pos.setXYZ(i, pos.getX(i) * k, y, pos.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The underside of the ground above, and the stone hanging from it. Uses the terrain's own material. */
export function buildCaveRoof(sampler: WorldSampler, floor: number, rock: THREE.Color, material: THREE.Material, dripMaterial: THREE.Material): THREE.Group {
  const land = sampler.land!;
  const group = new THREE.Group();
  const heightAt = (x: number, z: number): number => floor + land.roof!(x, z, sampler.walls!.distance(x, z));
  const inHole = (x: number, z: number): boolean => land.holes!.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius * (0.86 + 0.26 * hash2D(Math.round(x / 7), Math.round(z / 7), 5)));
  const row = TILE_CELLS + 1;
  for (let tj = 0; tj < TILES; tj++) {
    for (let ti = 0; ti < TILES; ti++) {
      const x0 = -REACH + ti * TILE_CELLS * CELL;
      const z0 = -REACH + tj * TILE_CELLS * CELL;
      // One more row on each side, so the light has no seams between tiles
      const heights = new Float32Array((row + 2) * (row + 2));
      for (let j = 0; j < row + 2; j++) for (let i = 0; i < row + 2; i++) heights[j * (row + 2) + i] = heightAt(x0 + (i - 1) * CELL, z0 + (j - 1) * CELL);
      const pos = new Float32Array(row * row * 3);
      const normal = new Float32Array(row * row * 3);
      const uv = new Float32Array(row * row * 2);
      const colors = new Float32Array(row * row * 3);
      const biome = new Float32Array(row * row * 4);
      const index: number[] = [];
      for (let j = 0; j < row; j++) {
        for (let i = 0; i < row; i++) {
          const v = j * row + i;
          const h = (j + 1) * (row + 2) + i + 1;
          const x = x0 + i * CELL;
          const z = z0 + j * CELL;
          pos.set([x, heights[h], z], v * 3);
          const gx = (heights[h + 1] - heights[h - 1]) / (2 * CELL);
          const gz = (heights[h + row + 2] - heights[h - row - 2]) / (2 * CELL);
          const len = Math.hypot(gx, 1, gz);
          normal.set([gx / len, -1 / len, gz / len], v * 3);
          uv.set([x / 9, z / 9], v * 2);
          const dim = lerp(1, 0.6, Math.min(1, Math.max(0, heights[h] - floor - 25) / 90));
          colors.set([rock.r * dim, rock.g * dim, rock.b * dim], v * 3);
          biome[v * 4 + 2] = 1;
          if (i === TILE_CELLS || j === TILE_CELLS) continue;
          const cx = x + CELL / 2;
          const cz = z + CELL / 2;
          // Inside the rock nobody sees it
          if (Math.hypot(cx, cz) > REACH || inHole(cx, cz) || sampler.walls!.distance(cx, cz) < -C.wallSlope * 2.5) continue;
          index.push(v, v + 1, v + row, v + 1, v + row + 1, v + row);
        }
      }
      if (index.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('aBiome', new THREE.BufferAttribute(biome, 4));
      geo.setAttribute('aFeat', new THREE.BufferAttribute(new Float32Array(row * row * 3), 3));
      geo.setIndex(index);
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  for (const o of land.holes!) {
    const height = heightAt(o.x, o.z);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(o.radius, o.radius * 1.5, height, 28, 1, true), SHAFT_MATERIAL);
    shaft.position.set(o.x, floor + height / 2, o.z);
    shaft.renderOrder = 2;
    group.add(shaft);
  }

  const rand = mulberry32(sampler.seedNum + 2551);
  const tiles: THREE.Matrix4[][] = Array.from({ length: 9 }, () => []);
  const q = new THREE.Quaternion();
  const tilt = new THREE.Euler();
  for (let k = 0; k < C.stalactites; k++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * (REACH - 30);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const size = rand();
    // They grow in clusters
    if (hash2D(Math.floor(x / 26), Math.floor(z / 26), sampler.seedNum + 2552) < 0.42) continue;
    const d = sampler.walls!.distance(x, z);
    if (d < 1.5 || land.holes!.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 5)) continue;
    const top = heightAt(x, z);
    const room = top - floor;
    const length = Math.min(room * 0.45, lerp(C.stalactiteLength[0], C.stalactiteLength[1], size ** 3) * (room > 60 ? 1.7 : 1));
    if (room - length < C.lowest) continue;
    const wide = 0.35 + length * 0.075;
    q.setFromEuler(tilt.set((rand() - 0.5) * 0.08, rand() * 7, (rand() - 0.5) * 0.08));
    const tile = Math.min(2, Math.floor(((x + REACH) / (REACH * 2)) * 3)) + 3 * Math.min(2, Math.floor(((z + REACH) / (REACH * 2)) * 3));
    tiles[tile].push(new THREE.Matrix4().compose(new THREE.Vector3(x, top + 1.2, z).addScaledVector(UP, wide * 0.4), q, new THREE.Vector3(wide, length + 1.2, wide)));
  }
  const drip = dripGeometry();
  for (const list of tiles) {
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(drip.clone(), dripMaterial, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.receiveShadow = true;
    group.add(inst);
  }
  return group;
}
