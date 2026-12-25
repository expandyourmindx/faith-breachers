import * as THREE from 'three';
import type { WorldSampler } from './biomes';
import { placeHouse } from './city';
import type { CollisionWorld } from './collision';
import { hash2D, lerp, mulberry32 } from './noise';
import type { House } from './places';
import { patchMaterialWithSharedFog } from './sharedFog';
import { CITY as C } from './terrainConfig';

/** One window with the wall around it, and how many the picture holds along each side. */
const WINDOW_WIDTH = 3.1;
const FLOOR = 3.7;
const WINDOWS = 4;
const PIXELS = 512;
/** Houses are merged by tiles of this size, so what is behind the player is not drawn. */
const TILE = 150;
const SUNK = 2.5;
const COLORS = ['#a07a6e', '#93695f', '#ad8a7c', '#84645d', '#a3908a', '#8c5a50'].map((c) => new THREE.Color(c));

/** Rows of windows in stained plaster: dark, boarded up or bricked in. Windows are cut out for the ruins. */
function facadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const g = canvas.getContext('2d')!;
  const rand = mulberry32(2611);
  const cell = PIXELS / WINDOWS;
  g.fillStyle = '#b4aca6';
  g.fillRect(0, 0, PIXELS, PIXELS);
  for (let i = 0; i < 2600; i++) {
    const light = rand() < 0.45;
    g.fillStyle = light ? `rgba(230,222,214,${rand() * 0.13})` : `rgba(38,30,28,${rand() * 0.15})`;
    const w = 3 + rand() * 40;
    g.fillRect(rand() * PIXELS - w / 2, rand() * PIXELS, w, 2 + rand() * 12);
  }
  for (let j = 0; j < WINDOWS; j++) {
    // A course of stone under each floor
    g.fillStyle = 'rgba(24,18,17,0.5)';
    g.fillRect(0, (j + 1) * cell - 5, PIXELS, 5);
    g.fillStyle = 'rgba(236,226,216,0.35)';
    g.fillRect(0, (j + 1) * cell - 9, PIXELS, 4);
    for (let i = 0; i < WINDOWS; i++) {
      const x = i * cell + cell * 0.29;
      const y = j * cell + cell * 0.17;
      const w = cell * 0.42;
      const h = cell * 0.56;
      // Soot and rain run down from the sill
      for (let s = 0; s < 9; s++) {
        g.fillStyle = `rgba(26,20,19,${0.05 + rand() * 0.12})`;
        g.fillRect(x + rand() * w, y + h, 2 + rand() * 9, cell * (0.12 + rand() * 0.3));
      }
      g.fillStyle = 'rgba(232,222,212,0.55)';
      g.fillRect(x - 7, y - 7, w + 14, h + 12);
      g.fillStyle = 'rgba(30,24,22,0.75)';
      g.fillRect(x - 9, y + h + 5, w + 18, 4);
      const roll = rand();
      if (roll < 0.13) {
        g.fillStyle = '#6e6660';
        g.fillRect(x, y, w, h);
        for (let b = 0; b < 6; b++) {
          g.fillStyle = `rgba(20,16,15,${0.25 + rand() * 0.3})`;
          g.fillRect(x, y + (b * h) / 6, w, 2);
        }
        continue;
      }
      g.clearRect(x, y, w, h);
      if (roll < 0.36) {
        for (let b = 0; b < 3; b++) {
          g.save();
          g.translate(x + w / 2, y + h * (0.2 + b * 0.3));
          g.rotate((rand() - 0.5) * 0.35);
          g.fillStyle = b % 2 ? '#4c3d34' : '#5b4a3e';
          g.fillRect(-w * 0.55, -7, w * 1.1, 14);
          g.restore();
        }
      } else {
        g.fillStyle = '#3a302b';
        g.fillRect(x + w / 2 - 2, y, 4, h);
        g.fillRect(x, y + h * 0.4, w, 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Triangles of one tile that share a material. */
class Part {
  private readonly pos: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  public quad(p: number[][], uv: number[][], c: THREE.Color, dark = 1): void {
    const first = this.pos.length / 3;
    const [a, b, d] = [p[0], p[1], p[3]];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.normal.push(n[0] / len, n[1] / len, n[2] / len);
      this.uv.push(uv[i][0], uv[i][1]);
      this.color.push(c.r * dark, c.g * dark, c.b * dark);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  public mesh(material: THREE.Material): THREE.Mesh | null {
    if (this.index.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geo.setIndex(this.index);
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return mesh;
  }
}

interface Tile {
  walls: Part;
  ruins: Part;
  stone: Part;
}

/** Draws one house in its own axes: z away from the Obelisk, x along the street. */
class HouseBuilder {
  private readonly cos: number;
  private readonly sin: number;
  private readonly c: THREE.Color;

  constructor(private readonly h: House, private readonly base: number, private readonly tile: Tile, private readonly rand: () => number) {
    this.cos = Math.cos(h.angle);
    this.sin = Math.sin(h.angle);
    this.c = COLORS[Math.floor(h.tone * COLORS.length) % COLORS.length].clone().multiplyScalar(1.35 + rand() * 0.75);
  }

  private at(x: number, y: number, z: number): number[] {
    return [this.h.x + z * this.cos + x * this.sin, this.base + y, this.h.z + z * this.sin - x * this.cos];
  }

  /** The four sides as [from, to] corners, seen from outside left to right. */
  private sides(w: number, d: number, ox = 0, oz = 0): number[][][] {
    const p = [[ox - w, oz - d], [ox + w, oz - d], [ox + w, oz + d], [ox - w, oz + d]];
    return [0, 1, 2, 3].map((i) => [p[i], p[(i + 1) % 4]]);
  }

  /** Walls with whole windows only. */
  private walls(w: number, d: number, from: number, to: number, ox = 0, oz = 0): void {
    const floors = Math.max(1, Math.round((to - Math.max(0, from)) / FLOOR));
    const shift = Math.floor(this.rand() * WINDOWS) / WINDOWS;
    for (const [a, b] of this.sides(w, d, ox, oz)) {
      const cols = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / WINDOW_WIDTH)) / WINDOWS + shift;
      const low = Math.min(0, from) / FLOOR / WINDOWS;
      const high = floors / WINDOWS;
      this.tile.walls.quad(
        [this.at(a[0], from, a[1]), this.at(a[0], to, a[1]), this.at(b[0], to, b[1]), this.at(b[0], from, b[1])],
        [[shift, low], [shift, high], [cols, high], [cols, low]],
        this.c
      );
    }
  }

  private box(w: number, d: number, from: number, to: number, ox = 0, oz = 0, dark = 0.8): void {
    const { stone } = this.tile;
    for (const [a, b] of this.sides(w, d, ox, oz)) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) / 6;
      stone.quad([this.at(a[0], from, a[1]), this.at(a[0], to, a[1]), this.at(b[0], to, b[1]), this.at(b[0], from, b[1])], [[0, from / 6], [0, to / 6], [len, to / 6], [len, from / 6]], this.c, dark);
    }
    this.top(w, d, to, ox, oz, dark);
  }

  private top(w: number, d: number, y: number, ox = 0, oz = 0, dark = 0.7): void {
    this.tile.stone.quad(
      [this.at(ox - w, y, oz - d), this.at(ox - w, y, oz + d), this.at(ox + w, y, oz + d), this.at(ox + w, y, oz - d)],
      [[0, 0], [0, d / 3], [w / 3, d / 3], [w / 3, 0]], this.c, dark
    );
  }

  /** Four slopes from the eaves to a ridge along x. `ridge` 0 makes a spire. */
  private roof(w: number, d: number, y: number, rise: number, ridge: number, ox = 0, oz = 0): void {
    const { stone } = this.tile;
    const l = this.at(ox - ridge, y + rise, oz);
    const r = this.at(ox + ridge, y + rise, oz);
    const p = [this.at(ox - w, y, oz - d), this.at(ox + w, y, oz - d), this.at(ox + w, y, oz + d), this.at(ox - w, y, oz + d)];
    const uv = [[0, 0], [0.4, 2], [0.8, 2], [1.4, 0]];
    stone.quad([p[0], l, r, p[1]], uv, this.c, 0.5);
    stone.quad([p[1], r, r, p[2]], uv, this.c, 0.55);
    stone.quad([p[2], r, l, p[3]], uv, this.c, 0.5);
    stone.quad([p[3], l, l, p[0]], uv, this.c, 0.55);
  }

  /** Stone around plain walls: a base, pillars at the corners and between groups of windows, and a ledge. */
  private trim(w: number, d: number, top: number): void {
    const { stone } = this.tile;
    this.box(w + 0.22, d + 0.22, -SUNK, FLOOR * 0.32, 0, 0, 0.62);
    const ledge = Math.round((top / FLOOR) * 0.3) * FLOOR;
    if (ledge > 0) this.box(w + 0.32, d + 0.32, ledge - 0.3, ledge + 0.15, 0, 0, 0.85);
    const bay = WINDOW_WIDTH * (2 + Math.floor(this.rand() * 3));
    for (const [a, b] of this.sides(w, d)) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const count = Math.max(1, Math.round(len / bay));
      for (let i = 0; i <= count; i++) {
        const t = Math.max(0.55, Math.min(len - 0.55, (i / count) * len));
        // Outwards is to the right of the way from a to b
        const p = (along: number, y: number, out: number): number[] => this.at(a[0] + ux * (t + along) + uz * out, y, a[1] + uz * (t + along) - ux * out);
        const uv = [[0, 0], [0, top / 6], [0.18, top / 6], [0.18, 0]];
        stone.quad([p(-0.5, 0, 0.3), p(-0.5, top, 0.3), p(0.5, top, 0.3), p(0.5, 0, 0.3)], uv, this.c, 0.78);
        stone.quad([p(-0.5, 0, 0), p(-0.5, top, 0), p(-0.5, top, 0.3), p(-0.5, 0, 0.3)], uv, this.c, 0.5);
        stone.quad([p(0.5, 0, 0.3), p(0.5, top, 0.3), p(0.5, top, 0), p(0.5, 0, 0)], uv, this.c, 0.5);
      }
    }
  }

  private clutter(w: number, d: number, y: number): void {
    for (let k = Math.floor(this.rand() * 3); k > 0; k--) {
      const [cx, cz] = [(this.rand() - 0.5) * w * 1.3, (this.rand() - 0.5) * d * 1.3];
      const s = 0.6 + this.rand() * 1.5;
      this.box(s, s * (0.6 + this.rand() * 0.8), y - 0.2, y + 1.4 + this.rand() * 3.4, cx, cz, 0.62);
    }
  }

  public build(): void {
    const { halfWidth: w, halfDepth: d, height, style } = this.h;
    if (style === 'ruin') return this.ruin();
    if (style === 'ribbed') return this.ribbed(w, d, height);
    if (style === 'tower') return this.tower();
    const tall = Math.round(height / FLOOR) * FLOOR;
    if (style === 'setback') {
      const first = Math.max(2, Math.round((tall / FLOOR) * (0.45 + this.rand() * 0.2))) * FLOOR;
      this.walls(w, d, -SUNK, first);
      this.trim(w, d, first);
      this.box(w + 0.35, d + 0.35, first, first + 0.7);
      this.walls(w * 0.72, d * 0.72, first + 0.7, tall);
      this.box(w * 0.72 + 0.35, d * 0.72 + 0.35, tall, tall + 0.7);
      this.clutter(w * 0.6, d * 0.6, tall + 0.7);
      return;
    }
    this.walls(w, d, -SUNK, tall);
    this.trim(w, d, tall);
    this.box(w + 0.4, d + 0.4, tall, tall + 0.8);
    if (style === 'gable') this.roof(w, d, tall + 0.8, d * (0.7 + this.rand() * 0.5), this.rand() < 0.3 ? 0 : Math.max(0, w - d * 0.7));
    else this.clutter(w * 0.8, d * 0.8, tall + 0.8);
  }

  /** Blind walls and buttresses, like the inside of an organ. The buttresses start above everyone's head. */
  private ribbed(w: number, d: number, height: number, from = -SUNK): void {
    this.box(w, d, from, height, 0, 0, 0.72);
    for (const [a, b] of this.sides(w, d)) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ribs = Math.max(2, Math.round(len / 3.6));
      for (let i = 0; i <= ribs; i++) {
        const t = i / ribs;
        const out = height * (0.95 + this.rand() * 0.14);
        this.box(0.55, 0.55, from < 0 ? 4.5 : from, from < 0 ? out : from + (out - from), lerp(a[0], b[0], t), lerp(a[1], b[1], t), 0.62);
      }
    }
  }

  private tower(): void {
    const { halfWidth: w, halfDepth: d, height } = this.h;
    this.ribbed(w, d, height * 0.42);
    let y = height * 0.42;
    let k = 0.78;
    for (const share of [0.28, 0.18]) {
      this.walls(w * k, d * k, y, y + height * share);
      y += height * share;
      this.box(w * k + 0.6, d * k + 0.6, y, y + 1.4);
      y += 1.4;
      k *= 0.72;
    }
    this.roof(w * k, d * k, y, height * 0.2, 0);
  }

  /** A burned-out shell: jagged walls with the sky in their windows, and a heap of floors inside. */
  private ruin(): void {
    const { halfWidth: w, halfDepth: d, height } = this.h;
    const floors = Math.max(2, Math.round((height * 0.72) / FLOOR));
    const shift = Math.floor(this.rand() * WINDOWS);
    const seed = Math.floor(this.h.tone * 1e6);
    let at = 0;
    for (const [a, b] of this.sides(w, d)) {
      const cols = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / WINDOW_WIDTH));
      // Half a window at a time, so the edge breaks through windows too
      const steps = cols * 2;
      const broken = (i: number): number => {
        const wave = 0.5 + 0.5 * Math.sin((at + i) * 0.33 + this.h.tone * 40);
        return Math.max(1.3, floors * (0.42 + 0.58 * wave) - hash2D(at + i, seed, 2612) * 1.3) * FLOOR;
      };
      for (let i = 0; i < steps; i++) {
        const [t0, t1] = [i / steps, (i + 1) / steps];
        const p0 = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)];
        const p1 = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)];
        const [y0, y1] = [broken(i), broken(i + 1)];
        const [u0, u1] = [(shift + i / 2) / WINDOWS, (shift + (i + 1) / 2) / WINDOWS];
        const v = (y: number): number => y / FLOOR / WINDOWS;
        this.tile.ruins.quad([this.at(p0[0], -SUNK, p0[1]), this.at(p0[0], y0, p0[1]), this.at(p1[0], y1, p1[1]), this.at(p1[0], -SUNK, p1[1])], [[u0, v(-SUNK)], [u0, v(y0)], [u1, v(y1)], [u1, v(-SUNK)]], this.c, 0.85);
      }
      at += steps;
    }
    this.box(w - 0.4, d - 0.4, 0, FLOOR * 1.1, 0, 0, 0.22);
    this.box(w * 0.55, d * 0.6, FLOOR, FLOOR * (1.5 + this.rand()), (this.rand() - 0.5) * w * 0.6, 0, 0.3);
  }
}

/** The houses of the dead city, their colliders, and the rubble at the feet of its ruins. */
export class CityMeshes {
  private wallMat: THREE.MeshStandardMaterial | null = null;
  private ruinMat: THREE.MeshStandardMaterial | null = null;
  private readonly stoneMat: THREE.MeshStandardMaterial;

  constructor(stone: THREE.MeshStandardMaterial) {
    this.stoneMat = stone.clone();
    this.stoneMat.color.set('#ffffff');
    this.stoneMat.vertexColors = true;
    // Wet highlights would sparkle on all these edges
    this.stoneMat.roughnessMap = null;
    this.stoneMat.roughness = 1;
    this.stoneMat.metalness = 0;
    this.stoneMat.normalScale.setScalar(0.5);
    patchMaterialWithSharedFog(this.stoneMat);
  }

  /** The picture is only painted once a city is built. */
  private paint(): void {
    if (this.wallMat) return;
    const map = facadeTexture();
    this.wallMat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.94, metalness: 0 });
    this.ruinMat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.96, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
    patchMaterialWithSharedFog(this.wallMat);
    patchMaterialWithSharedFog(this.ruinMat);
  }

  public build(houses: readonly House[], sampler: WorldSampler, heightAt: (x: number, z: number) => number, collisions: CollisionWorld): THREE.Group {
    this.paint();
    const group = new THREE.Group();
    const rand = mulberry32(sampler.seedNum + 2621);
    const tiles = new Map<string, Tile>();
    const spots: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const ruins = houses.filter((h) => h.style === 'ruin').length;
    for (const h of houses) {
      const [ux, uz] = [Math.cos(h.angle), Math.sin(h.angle)];
      const base = placeHouse(h, heightAt, collisions);
      const key = `${Math.floor(h.x / TILE)},${Math.floor(h.z / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = { walls: new Part(), ruins: new Part(), stone: new Part() }));
      new HouseBuilder(h, base, tile, rand).build();
      if (h.style !== 'ruin') continue;
      for (let k = Math.ceil(C.rubble / Math.max(1, ruins)); k > 0; k--) {
        const side = rand() * Math.PI * 2;
        const [c, s] = [Math.cos(side), Math.sin(side)];
        const t = Math.min(h.halfWidth / Math.max(1e-3, Math.abs(c)), h.halfDepth / Math.max(1e-3, Math.abs(s))) + rand() ** 2 * 4;
        const x = h.x + uz * -c * t + ux * s * t;
        const z = h.z + ux * c * t + uz * s * t;
        const size = 0.25 + rand() ** 2 * 0.75;
        dummy.position.set(x, heightAt(x, z) + size * 0.05, z);
        dummy.rotation.set(rand() * 7, rand() * 7, rand() * 7);
        dummy.scale.set(size, size * (0.4 + rand() * 0.4), size * (0.6 + rand() * 0.6));
        dummy.updateMatrix();
        spots.push(dummy.matrix.clone());
      }
    }
    for (const t of tiles.values()) {
      for (const mesh of [t.walls.mesh(this.wallMat!), t.ruins.mesh(this.ruinMat!), t.stone.mesh(this.stoneMat)]) if (mesh) group.add(mesh);
    }
    const stone = new THREE.BoxGeometry(1, 1, 1);
    const paint = new Float32Array(stone.attributes.position.count * 3).fill(0.42);
    stone.setAttribute('color', new THREE.BufferAttribute(paint, 3));
    const rubble = new THREE.InstancedMesh(stone, this.stoneMat, spots.length);
    spots.forEach((m, i) => rubble.setMatrixAt(i, m));
    rubble.receiveShadow = true;
    group.add(rubble);
    return group;
  }
}
