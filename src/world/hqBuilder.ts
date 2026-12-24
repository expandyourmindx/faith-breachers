import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HQ_FLOOR, HQ_ROOMS, HQ_WALLS, HqWall } from './hqLayout';

/** Walls start this far below the floor, so no gap shows where they meet it. */
const WALL_BASE = HQ_FLOOR - 2.4;
/** Texture repeats per meter on the new walls. */
const UV_SCALE = 1 / 12;
const SLAB = 0.8;

export interface HqMaterials {
  wall: THREE.Material;
  floor: THREE.Material;
  ceiling: THREE.Material;
}

/** A solid stretch of wall at foot height, for a collider. Sizes are along local x and z. */
export interface HqColliderBox {
  x: number;
  z: number;
  width: number;
  depth: number;
}

function runsAlongX(w: HqWall): boolean {
  return w.from[1] === w.to[1];
}

/** The wall drawn in (along, height) with a hole for each opening, extruded through its thickness. */
function wallGeometry(w: HqWall): THREE.BufferGeometry {
  const alongX = runsAlongX(w);
  const a = alongX ? w.from[0] : w.from[1];
  const b = alongX ? w.to[0] : w.to[1];
  const start = Math.min(a, b);
  const length = Math.abs(b - a);
  const top = HQ_FLOOR + w.top;

  const shape = new THREE.Shape();
  shape.moveTo(0, WALL_BASE);
  shape.lineTo(length, WALL_BASE);
  shape.lineTo(length, top);
  shape.lineTo(0, top);
  shape.closePath();
  for (const o of w.openings ?? []) {
    const u0 = o.at - o.width * 0.5;
    const u1 = o.at + o.width * 0.5;
    const v0 = HQ_FLOOR + o.sill;
    // An equilateral pointed arch rises 0.866 of its width; `height` is to the apex
    const rise = o.arch ? o.width * 0.866 : 0;
    const spring = v0 + Math.max(0.2, o.height - rise);
    const hole = new THREE.Path();
    hole.moveTo(u0, v0);
    hole.lineTo(u1, v0);
    hole.lineTo(u1, spring);
    if (o.arch) {
      hole.absarc(u0, spring, o.width, 0, Math.PI / 3, false);
      hole.absarc(u1, spring, o.width, (Math.PI * 2) / 3, Math.PI, false);
    } else {
      hole.lineTo(u0, spring);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: w.thickness, bevelEnabled: false, curveSegments: 6 });
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * UV_SCALE, uv.getY(i) * UV_SCALE);
  geo.translate(0, 0, -w.thickness * 0.5);
  if (alongX) {
    geo.translate(start, 0, w.from[1]);
  } else {
    // Along becomes z, the extrusion runs across x
    geo.rotateY(-Math.PI / 2);
    geo.translate(w.from[0], 0, start);
  }
  return geo;
}

function slab(x0: number, x1: number, z0: number, z1: number, y: number, grow: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(x1 - x0 + grow * 2, SLAB, z1 - z0 + grow * 2);
  geo.translate((x0 + x1) * 0.5, y, (z0 + z1) * 0.5);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // Box faces map 0-1 each way; stretch that to meters on the big faces
  const sx = (x1 - x0) * UV_SCALE;
  const sz = (z1 - z0) * UV_SCALE;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sz);
  return geo;
}

/** Builds every room but the nave into `group`: walls, floors and ceilings, one merged mesh each. */
export function buildHq(group: THREE.Group, mats: HqMaterials): void {
  const walls = HQ_WALLS.map(wallGeometry);
  const floors: THREE.BufferGeometry[] = [];
  const ceilings: THREE.BufferGeometry[] = [];
  for (const r of HQ_ROOMS) {
    // Open terraces are drawn by the world outside, the nave by hand
    if (r.custom || r.ceiling === null) continue;
    floors.push(slab(r.x0, r.x1, r.z0, r.z1, r.floor - SLAB * 0.5, 0.6));
    ceilings.push(slab(r.x0, r.x1, r.z0, r.z1, r.floor + r.ceiling + SLAB * 0.5, 0.6));
  }
  for (const [parts, mat] of [[walls, mats.wall], [floors, mats.floor], [ceilings, mats.ceiling]] as const) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    for (const g of parts) g.dispose();
  }
}

/** The solid stretches of a wall, leaving gaps for its doors. */
export function hqColliderBoxes(w: HqWall, out: HqColliderBox[]): void {
  const alongX = runsAlongX(w);
  const a = alongX ? w.from[0] : w.from[1];
  const b = alongX ? w.to[0] : w.to[1];
  const start = Math.min(a, b);
  const doors = (w.openings ?? []).filter((o) => o.door).sort((p, q) => p.at - q.at);
  let u = 0;
  const push = (u0: number, u1: number): void => {
    if (u1 - u0 < 0.05) return;
    const mid = start + (u0 + u1) * 0.5;
    out.push(alongX
      ? { x: mid, z: w.from[1], width: u1 - u0, depth: w.thickness }
      : { x: w.from[0], z: mid, width: w.thickness, depth: u1 - u0 });
  };
  for (const d of doors) {
    push(u, d.at - d.width * 0.5);
    u = d.at + d.width * 0.5;
  }
  push(u, Math.abs(b - a));
}
