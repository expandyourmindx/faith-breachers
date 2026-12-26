import * as THREE from 'three';

/** Technical limit. Past it a kill simply shows no soul. */
const CAPACITY = 96;
/** Stays under the bloom threshold, even where two overlap. */
const COLOR = new THREE.Color(0.4, 0.58, 0.62);
/** Meters above the feet where it leaves the body, and how far it rises before it sets off. */
const CHEST = 1.1;
const RISE = 1.9;
/** It dives into a crate from this high above it. */
const DIVE = { x: 0, y: 7, z: 0 };
/** Widest turn of the spiral it flies in, meters, and how many turns. */
const SWIRL = 1.3;
const TURNS = 2.2;

interface Soul {
  /** What it flies to, or null while unused. */
  to: { readonly x: number; readonly y: number; readonly z: number } | null;
  /** Where it comes in from, seen from there: over a crate, or out in front of a wall. */
  from: { readonly x: number; readonly y: number; readonly z: number };
  id: number;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  age: number;
  turn: number;
  size: number;
}

/** Outline from the nose back to the tip of the tail: how far along, how thick. Meters. */
const OUTLINE = [[0.3, 0], [0.22, 0.15], [0.05, 0.25], [-0.2, 0.25], [-0.6, 0.17], [-1.1, 0.11], [-1.7, 0.06], [-2.5, 0]];

/** A drop with a long, waving tail behind it, flying along +z. It is drawn additively, so dark means see-through. */
function createSoulGeometry(): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(OUTLINE.map(([along, r]) => new THREE.Vector2(r, along)), 7).rotateX(Math.PI / 2).toNonIndexed();
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    // Each face has its own brightness, since nothing lights it
    const up = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const face = 0.62 + up * 1.5;
    for (let k = i; k < i + 3; k++) {
      const z = pos.getZ(k);
      const fade = Math.min(1, Math.max(0, 1 + (z + 0.1) / 2.4));
      col.fill(face * fade * fade, k * 3, k * 3 + 3);
      const back = Math.max(0, -z - 0.2);
      pos.setX(k, pos.getX(k) + Math.sin(back * 3.2) * back * 0.13);
      pos.setY(k, pos.getY(k) + Math.cos(back * 2.6) * back * 0.1);
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Souls of those killed in a ring, on their way into its crate or the Obelisk. One draw call, and nothing allocated once running. */
export class Souls {
  /** One has reached what it flew to. `id` is what `send` was given. */
  public onArrive?: (id: number) => void;

  private readonly mesh: THREE.InstancedMesh;
  private readonly souls: Soul[] = [];
  private started = false;

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshBasicMaterial({
      color: COLOR, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(createSoulGeometry(), mat, CAPACITY);
    this.mesh.name = 'Souls';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
    for (let i = 0; i < CAPACITY; i++) this.souls.push({ to: null, from: DIVE, id: 0, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, age: 0, turn: 0, size: 1 });
    scene.add(this.mesh);
    this.update(0, 1, 1);
  }

  public clear(): void {
    for (const s of this.souls) s.to = null;
  }

  /** From the feet of a body at (x, y, z). `to` is read every frame. False if too many are out. */
  public send(x: number, y: number, z: number, to: { readonly x: number; readonly y: number; readonly z: number }, id: number, from: Soul['from'] = DIVE): boolean {
    const s = this.souls.find((o) => !o.to);
    if (!s) return false;
    s.to = to;
    s.from = from;
    s.id = id;
    s.x = s.px = x;
    s.y = s.py = y + CHEST;
    s.z = s.pz = z;
    s.age = 0;
    s.turn = Math.random() * Math.PI * 2;
    s.size = 0.85 + Math.random() * 0.3;
    return true;
  }

  public update(dt: number, riseSec: number, flySec: number): void {
    if (dt <= 0 && this.started) return; // paused: they hang where they are
    this.started = true;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (const s of this.souls) {
      const { to } = s;
      if (!to) continue;
      s.age += dt;
      const k = (s.age - riseSec) / flySec;
      if (k >= 1) {
        s.to = null;
        this.onArrive?.(s.id);
        continue;
      }
      const up = Math.min(1, s.age / riseSec);
      const top = s.y + RISE * (1 - (1 - up) * (1 - up));
      let x = s.x;
      let y = top;
      let z = s.z;
      let size = s.size * (0.25 + 0.75 * up);
      if (k > 0) {
        // Slow at first, then sucked in: along a curve through `from`, spiralling around it
        const e = k * k * (1.6 - 0.6 * k);
        const a = (1 - e) * (1 - e);
        const b = 2 * e * (1 - e);
        const c = e * e;
        const wide = SWIRL * Math.sin(Math.PI * e);
        const turn = s.turn + e * TURNS * Math.PI * 2;
        x = s.x * a + (to.x + s.from.x) * b + to.x * c + Math.cos(turn) * wide;
        y = top * a + (to.y + s.from.y) * b + to.y * c;
        z = s.z * a + (to.z + s.from.z) * b + to.z * c + Math.sin(turn) * wide;
        size *= 1 - 0.6 * e * e;
      }
      // Nose along the way it moves
      let fx = x - s.px;
      let fy = y - s.py;
      let fz = z - s.pz;
      const len = Math.hypot(fx, fy, fz);
      if (len < 1e-5) {
        fx = 0;
        fy = 1;
        fz = 0;
      } else {
        fx /= len;
        fy /= len;
        fz /= len;
      }
      s.px = x;
      s.py = y;
      s.pz = z;
      // Sideways: level, unless it flies straight up
      let rx = fz;
      let rz = -fx;
      const flat = Math.hypot(rx, rz);
      rx = flat < 1e-3 ? 1 : rx / flat;
      rz = flat < 1e-3 ? 0 : rz / flat;
      const o = n * 16;
      m[o] = rx * size;
      m[o + 1] = 0;
      m[o + 2] = rz * size;
      m[o + 3] = 0;
      m[o + 4] = fy * rz * size;
      m[o + 5] = (fz * rx - fx * rz) * size;
      m[o + 6] = -fy * rx * size;
      m[o + 7] = 0;
      m[o + 8] = fx * size;
      m[o + 9] = fy * size;
      m[o + 10] = fz * size;
      m[o + 11] = 0;
      m[o + 12] = x;
      m[o + 13] = y;
      m[o + 14] = z;
      m[o + 15] = 1;
      n++;
    }
    // One of size zero is always drawn, to keep the shader warm
    if (n === 0) m.fill(0, 0, 15);
    this.mesh.count = Math.max(1, n);
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.mesh.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
