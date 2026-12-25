import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldSampler } from './biomes';
import { mulberry32 } from './noise';
import { patchMaterialWithSharedFog } from './sharedFog';
import type { TrenchPiece } from './places';
import { FRONT as C } from './terrainConfig';
import type { WorldParams } from './types';

/** Length of one panel of boards, and the tiles they are culled by. */
const PANEL = 2.45;
const TILE = 220;
const BOARDS = 6;
const BAG_ROWS = 3;
/** The side of a line that faces the breach. */
const WIRE_SIDE = -1;
/** Where a lamp hangs from its beam, from the middle, and how far below. */
export const LAMP_SIDE = 1.3;
export const LAMP_DROP = 0.55;

/** A box in a shade of its own, so boards do not melt into one surface. */
function box(w: number, h: number, d: number, shade: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  // The bark's grain runs along v: along the longest side, at the same scale on every board
  const size = [w, h, d];
  const long = size.indexOf(Math.max(w, h, d));
  const { position, normal, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    const at = [position.getX(i), position.getY(i), position.getZ(i)];
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)].findIndex((v) => Math.abs(v) > 0.5);
    const v = n === long ? (long + 1) % 3 : long;
    const u = 3 - n - v;
    uv.setXY(i, at[u] * 0.7 + shade * 5, at[v] * 0.28 + shade * 3);
  }
  return tint(geo, shade);
}

function tint(geo: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  return geo;
}

/** Boards against one wall: x along the trench, z outwards, from the foot of the wall at the origin up to its lip. */
function wallGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(2741);
  const slope = Math.hypot(C.lean, C.depth);
  const height = (slope + 0.25) / BOARDS;
  for (let k = 0; k < BOARDS; k++) {
    const sag = rand() - 0.5;
    parts.push(box(PANEL + 0.14, 0.07, height * 0.9, 0.62 + rand() * 0.38).rotateY(sag * 0.04).translate(sag * 0.06, 0.2 + rand() * 0.05, (k + 0.5) * height));
  }
  for (const x of [-0.95, 0.72]) parts.push(box(0.18, 0.18, slope + 0.9, 0.42).translate(x, 0.32, slope / 2 + 0.1));
  // Flat on the ground so far; now leaning
  return mergeGeometries(parts).rotateX(-Math.atan2(C.depth, C.lean));
}

/** Rows of sagging sacks, as long as a panel, so they join into one parapet. */
function bagGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(2751);
  for (let row = 0; row < BAG_ROWS; row++) {
    for (let k = 0; k < 3; k++) {
      const bag = new THREE.BoxGeometry(0.9, 0.34, 0.6, 4, 2, 2);
      const pos = bag.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i) / 0.45, pos.getY(i) / 0.17, pos.getZ(i) / 0.3];
        // Fat in the middle, tied off at the ends
        const round = 1 - 0.3 * x ** 4;
        pos.setXYZ(i, x * 0.47 * (1 - 0.1 * (y * y + z * z) * 0.5), y * 0.19 * round * (1 - 0.24 * z * z), z * 0.33 * round * (1 - 0.24 * y * y));
      }
      bag.computeVertexNormals();
      const x = ((k + 0.5 + (row % 2 ? 0.5 : 0)) / 3 - 0.5) * PANEL;
      parts.push(
        tint(bag, 0.66 + rand() * 0.34)
          .rotateY((rand() - 0.5) * 0.22)
          .rotateX((rand() - 0.5) * 0.16)
          .translate(x, 0.12 + row * 0.28 + (rand() - 0.5) * 0.04, row * 0.07 + (rand() - 0.5) * 0.1)
      );
    }
  }
  return mergeGeometries(parts);
}

function duckboardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(2757);
  for (let k = 0; k < 7; k++) {
    if (k === 4) continue;
    parts.push(box(0.27, 0.06, 1.7 + rand() * 0.25, 0.7 + rand() * 0.3).rotateY((rand() - 0.5) * 0.1).translate(-PANEL / 2 + (k + 0.5) * (PANEL / 7), 0.15, (rand() - 0.5) * 0.1));
  }
  for (const z of [-0.6, 0.6]) parts.push(box(PANEL + 0.05, 0.08, 0.1, 0.5).translate(0, 0.09, z));
  return mergeGeometries(parts);
}

function beamGeometry(): THREE.BufferGeometry {
  const half = C.floorHalf + C.lean;
  const parts = [box(0.28, 0.26, half * 2 + 0.5, 0.6)];
  // What the lamp hangs in, see `buildTrenchLamps`
  parts.push(box(0.03, 0.3, 0.03, 0.2).translate(0, -0.2, LAMP_SIDE), box(0.36, 0.05, 0.36, 0.25).translate(0, -0.36, LAMP_SIDE), box(0.3, 0.05, 0.3, 0.25).translate(0, -0.74, LAMP_SIDE));
  for (const z of [-1, 1]) parts.push(box(0.24, C.depth, 0.24, 0.5).translate(0, -C.depth / 2, z * (C.floorHalf - 0.1)));
  return mergeGeometries(parts);
}

/** Boards, sandbags, duckboards and beams of the trenches. Nothing here is solid: the ground itself is the wall. */
export class TrenchMeshes {
  private readonly bagMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#5c5043'), vertexColors: true, roughness: 1, metalness: 0 });
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly wireMat = new THREE.LineBasicMaterial({ color: new THREE.Color('#1a1614'), transparent: true, opacity: 0.85 });

  constructor(bark: THREE.MeshStandardMaterial) {
    this.woodMat = bark.clone();
    // The bark is nearly black
    this.woodMat.color.set('#e6d8cc').multiplyScalar(1.15);
    this.woodMat.vertexColors = true;
    this.woodMat.metalness = 0;
    patchMaterialWithSharedFog(this.woodMat);
    patchMaterialWithSharedFog(this.bagMat);
  }

  public build(sampler: WorldSampler, params: WorldParams, heightAt: (x: number, z: number) => number): THREE.Group {
    const land = sampler.land!;
    const rand = mulberry32(sampler.seedNum + 2761);
    const group = new THREE.Group();
    const tiles = new Map<string, { walls: THREE.Matrix4[]; bags: THREE.Matrix4[]; floors: THREE.Matrix4[]; beams: THREE.Matrix4[]; stakes: THREE.Matrix4[]; wire: number[] }>();
    const dummy = new THREE.Object3D();
    const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, length = 1): void => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(length, 1, 1);
      dummy.updateMatrix();
      list.push(dummy.matrix.clone());
    };
    const tileAt = (x: number, z: number): NonNullable<ReturnType<typeof tiles.get>> => {
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = { walls: [], bags: [], floors: [], beams: [], stakes: [], wire: [] }));
      return tile;
    };
    const lip = C.floorHalf + C.lean;
    for (const b of land.beams!) place(tileAt(b.x, b.z).beams, b.x, heightAt(b.x, b.z) + C.depth + 0.1, b.z, b.yaw);
    for (const t of land.trenches!) {
      const len = Math.hypot(t.bx - t.ax, t.bz - t.az);
      const [ux, uz] = [(t.bx - t.ax) / len, (t.bz - t.az) / len];
      const count = Math.max(1, Math.round(len / PANEL));
      for (let k = 0; k < count; k++) {
        const d = ((k + 0.5) / count) * len;
        const [x, z] = [t.ax + ux * d, t.az + uz * d];
        // Only where it is dug all the way
        if (land.trench!(x, z) < 0.97) continue;
        const tile = tileAt(x, z);
        const floor = heightAt(x, z);
        place(tile.floors, x, floor, z, Math.atan2(-uz, ux), len / count / PANEL);
        for (const s of [-1, 1]) {
          const [ox, oz] = [-uz * s, ux * s];
          // No boards on ramps and where another trench leads off
          const mid = land.trench!(x + ox * (C.floorHalf + C.lean / 2), z + oz * (C.floorHalf + C.lean / 2));
          if (mid > 0.68 || mid < 0.32 || land.trench!(x + ox * (lip + 0.4), z + oz * (lip + 0.4)) > 0.12) continue;
          const top = heightAt(x + ox * (lip + 0.5), z + oz * (lip + 0.5));
          const yaw = Math.atan2(ox, oz);
          place(tile.walls, x + ox * C.floorHalf, top - C.depth, z + oz * C.floorHalf, yaw, len / count / PANEL);
          if (rand() < C.bagShare) place(tile.bags, x + ox * (lip + 0.25), top - 0.06, z + oz * (lip + 0.25), yaw, len / count / PANEL);
        }
      }
    }
    this.stretchWire(land.trenches!, sampler, params, heightAt, rand, tileAt, place);
    const shapes = [
      ['walls', wallGeometry(), this.woodMat],
      ['bags', bagGeometry(), this.bagMat],
      ['floors', duckboardGeometry(), this.woodMat],
      ['beams', beamGeometry(), this.woodMat],
      ['stakes', box(0.09, 1.7, 0.09, 0.4).translate(0, 0.6, 0), this.woodMat],
    ] as const;
    for (const tile of tiles.values()) {
      for (const [name, geo, material] of shapes) {
        const list = tile[name];
        if (list.length === 0) continue;
        const mesh = new THREE.InstancedMesh(geo.clone(), material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      if (tile.wire.length === 0) continue;
      const wire = new THREE.BufferGeometry();
      wire.setAttribute('position', new THREE.Float32BufferAttribute(tile.wire, 3));
      group.add(new THREE.LineSegments(wire, this.wireMat));
    }
    for (const [, geo] of shapes) geo.dispose();
    return group;
  }

  /** Two rows of leaning stakes in front of the lines, tangled in wire. Nobody is stopped by it. */
  private stretchWire(
    trenches: readonly TrenchPiece[], sampler: WorldSampler, params: WorldParams, heightAt: (x: number, z: number) => number, rand: () => number,
    tileAt: (x: number, z: number) => { stakes: THREE.Matrix4[]; wire: number[] },
    place: (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number) => void
  ): void {
    const land = sampler.land!;
    let last: THREE.Vector3[] | null = null;
    for (const t of trenches) {
      const len = Math.hypot(t.bx - t.ax, t.bz - t.az);
      // Bays run along the line, the short steps between them do not
      if (!t.line || len < 11) continue;
      const [ux, uz] = [(t.bx - t.ax) / len, (t.bz - t.az) / len];
      const count = Math.round(len / 4.2);
      for (let k = 0; k <= count; k++) {
        const tops: THREE.Vector3[] = [];
        for (const row of [0, 2.4]) {
          const out = C.floorHalf + C.lean + C.wireOut + row + (rand() - 0.5) * 0.8;
          const d = (k / count) * len + (rand() - 0.5) * 1.2;
          const [x, z] = [t.ax + ux * d + uz * out * WIRE_SIDE, t.az + uz * d - ux * out * WIRE_SIDE];
          if (land.trench!(x, z) > 0.01 || sampler.sample(x, z, params).pathFactor > 0.05 || sampler.pois.some((p) => p.isInside(x, z, 3)) || Math.hypot(x, z) > 415) break;
          tops.push(new THREE.Vector3(x, heightAt(x, z), z));
        }
        if (tops.length < 2) {
          last = null;
          continue;
        }
        const tile = tileAt(tops[0].x, tops[0].z);
        for (const p of tops) place(tile.stakes, p.x, p.y, p.z, rand() * 3);
        const strand = (a: THREE.Vector3, ya: number, b: THREE.Vector3, yb: number): void => {
          const mid = (ya + yb) / 2 - 0.22 - rand() * 0.2;
          const [mx, my, mz] = [(a.x + b.x) / 2, (a.y + b.y) / 2 + mid, (a.z + b.z) / 2];
          tile.wire.push(a.x, a.y + ya, a.z, mx, my, mz, mx, my, mz, b.x, b.y + yb, b.z);
        };
        strand(tops[0], 1.35, tops[1], 0.3);
        if (last && last[0].distanceTo(tops[0]) < 9) {
          for (let r = 0; r < 2; r++) for (const y of [0.45, 0.95, 1.38]) strand(last[r], y, tops[r], y);
          strand(last[0], 1.35, tops[1], 0.5);
          strand(last[1], 1.2, tops[0], 0.4);
        }
        last = tops;
      }
    }
  }
}
