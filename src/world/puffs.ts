import * as THREE from 'three';

/** Technical limit. The oldest puffs make room. */
const CAPACITY = 640;

interface PuffKind {
  from: THREE.Color;
  to: THREE.Color;
  life: number;
  /** Speed lost per second, and upward pull in m/s². */
  drag: number;
  rise: number;
  /** Height relative to width. */
  stretch: number;
  /** Share of its life spent growing. The rest it shrinks. */
  grow: number;
}

/** Colors stay under the bloom threshold, so nothing here glows. */
const KINDS = {
  fireball: { from: new THREE.Color(0.72, 0.24, 0.045), to: new THREE.Color(0.1, 0.03, 0.02), life: 0.55, drag: 5, rise: 5, stretch: 1, grow: 0.3 },
  smoke: { from: new THREE.Color(0.045, 0.034, 0.03), to: new THREE.Color(0.09, 0.065, 0.055), life: 1.5, drag: 2.6, rise: 3, stretch: 0.9, grow: 0.25 },
  flame: { from: new THREE.Color(0.72, 0.3, 0.05), to: new THREE.Color(0.2, 0.04, 0.015), life: 0.45, drag: 2, rise: 4, stretch: 3.4, grow: 0.2 },
  gore: { from: new THREE.Color(0.2, 0.012, 0.01), to: new THREE.Color(0.06, 0.008, 0.008), life: 0.4, drag: 3, rise: -9, stretch: 0.8, grow: 0.15 },
  dust: { from: new THREE.Color(0.15, 0.1, 0.065), to: new THREE.Color(0.08, 0.05, 0.035), life: 0.7, drag: 1.2, rise: 1, stretch: 0.7, grow: 0.35 },
} satisfies Record<string, PuffKind>;

export type PuffKindId = keyof typeof KINDS;

interface Puff {
  kind: PuffKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  yaw: number;
  age: number;
  life: number;
}

/** A lump with flat faces, each with its own brightness since the material is unlit. */
function createPuffGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const up = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    col.fill(0.72 + up * 0.3, i * 3, i * 3 + 9);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Smoke, dust and fire as chunky lumps. One draw call for all of them, and nothing allocated once running. */
export class Puffs {
  private readonly mesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private cursor = 0;
  private readonly tint = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(createPuffGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), CAPACITY);
    this.mesh.name = 'Puffs';
    this.mesh.setColorAt(0, KINDS.smoke.from);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < CAPACITY; i++) {
      this.puffs.push({ kind: KINDS.smoke, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, yaw: 0, age: 1, life: 0 });
    }
    scene.add(this.mesh);
    this.update(0);
  }

  public clear(): void {
    for (const p of this.puffs) p.life = 0;
    this.update(0);
  }

  public emit(id: PuffKindId, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    const p = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % CAPACITY;
    p.kind = KINDS[id];
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size = size * (0.75 + Math.random() * 0.5);
    p.yaw = Math.random() * Math.PI * 2;
    p.age = 0;
    p.life = p.kind.life * (0.8 + Math.random() * 0.4);
  }

  /** An explosion at (x, y, z). The dust runs along the ground at `groundY`, out to `radius`: what it reaches was hit. */
  public blast(x: number, y: number, z: number, groundY: number, radius: number): void {
    this.ring(x, groundY, z, radius);
    for (let i = 0; i < 54; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const v = radius * (0.5 + Math.random() * 1.3);
      const fire = i < 32;
      this.emit(fire ? 'fireball' : 'smoke', x, y, z, Math.cos(a) * v, up * v * 0.7, Math.sin(a) * v, 0.5 + Math.random() * 1.1);
    }
  }

  /** Something heavy hits the ground: earth and smoke thrown up, larger the farther away it is, or nobody would see it. */
  public impact(x: number, y: number, z: number, away: number): void {
    const k = 1.4 + away / 90;
    this.ring(x, y, z, 7 * k);
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = (1 + Math.random() * 6) * k;
      const kind = i < 20 ? 'fireball' : i < 28 ? 'dust' : 'smoke';
      this.emit(kind, x, y + 0.5, z, Math.cos(a) * out, (5 + Math.random() * 13) * k, Math.sin(a) * out, (0.7 + Math.random()) * k);
    }
  }

  /** Dust running out along the ground to `radius`. */
  public ring(x: number, groundY: number, z: number, radius: number): void {
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2 + Math.random() * 0.1;
      const v = radius * (1.7 + Math.random() * 0.5);
      this.emit('dust', x + Math.cos(a), groundY + 0.4, z + Math.sin(a), Math.cos(a) * v, 1.5, Math.sin(a) * v, 0.45 + Math.random() * 0.6);
    }
  }

  /** A body bursting. Few pieces, because dozens can burst within a second. */
  public burst(x: number, y: number, z: number): void {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.6;
      const v = 5 + Math.random() * 6;
      this.emit('gore', x, y, z, Math.cos(a) * v, 1 + Math.random() * 4, Math.sin(a) * v, 0.1 + Math.random() * 0.16);
    }
  }

  public update(dt: number): void {
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const color = this.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const { kind } = p;
      const keep = Math.exp(-kind.drag * dt);
      p.vx *= keep;
      p.vz *= keep;
      p.vy = p.vy * keep + kind.rise * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = p.age / p.life;
      const s = p.size * (k < kind.grow ? 0.35 + 0.65 * (k / kind.grow) : 1 - (k - kind.grow) / (1 - kind.grow));
      const c = Math.cos(p.yaw) * s;
      const d = Math.sin(p.yaw) * s;
      const o = n * 16;
      m[o] = c;
      m[o + 1] = 0;
      m[o + 2] = -d;
      m[o + 3] = 0;
      m[o + 4] = 0;
      m[o + 5] = s * kind.stretch;
      m[o + 6] = 0;
      m[o + 7] = 0;
      m[o + 8] = d;
      m[o + 9] = 0;
      m[o + 10] = c;
      m[o + 11] = 0;
      m[o + 12] = p.x;
      m[o + 13] = p.y;
      m[o + 14] = p.z;
      m[o + 15] = 1;
      this.tint.copy(kind.from).lerp(kind.to, k).toArray(color, n * 3);
      n++;
    }
    // One of size zero is always drawn, to keep the shader warm
    if (n === 0) m.fill(0, 0, 15);
    const count = Math.max(1, n);
    this.mesh.count = count;
    for (const attr of [this.mesh.instanceMatrix, this.mesh.instanceColor!]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}
