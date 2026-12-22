import * as THREE from 'three';
import { GameplayConfig } from '../game/gameConfig';
import { WorldSampler } from './biomes';
import { WorldParams } from './types';

/** Technical limit. The tunable merge limit `shardMergeAt` stays below it. */
const CAPACITY = 600;

const FLOAT_HEIGHT = 1.25;
const POP_SEC = 0.35; // hops out of the body before it can be pulled in
const COLLECT_DIST = 1.3;
const CHEST_DROP = 0.7; // shards aim this far below the eyes
/** Seconds without a pickup before the rising pitch starts over. */
const STREAK_SEC = 0.9;

/** Looks by value. Colors stay under the bloom threshold, so nothing here glows. */
const TIERS = [
  { from: 0, size: 0.8, color: new THREE.Color(0.2, 0.52, 0.34) },
  { from: 4, size: 1.2, color: new THREE.Color(0.13, 0.32, 0.66) },
  { from: 15, size: 1.65, color: new THREE.Color(0.62, 0.4, 0.07) },
];

interface Shard {
  x: number;
  y: number;
  z: number;
  value: number;
  phase: number;
  age: number;
  /** Player it is flying to, or -1. Once pulled it always arrives. */
  player: number;
  speed: number;
}

/** A long eight-sided splinter. Faces get their own brightness, since the material is unlit. */
function createShardGeometry(): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(1, 0);
  geo.scale(0.2, 0.52, 0.2);
  const n = geo.getAttribute('position').count;
  const shade = [1, 0.62, 0.82, 0.48, 0.7, 0.42, 0.9, 0.55];
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.fill(shade[Math.floor(i / 3) % shade.length], i * 3, i * 3 + 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** XP left where enemies die. It floats, never expires, and flies to a player who comes close enough. */
export class XpShards {
  /** Pickup radius of a player, upgrades included. */
  public radiusOf: (player: number) => number = () => this.cfg.shardPickupRadius;
  /** `streak` counts pickups in quick succession. */
  public onCollect?: (player: number, value: number, streak: number) => void;

  private shards: Shard[] = [];
  private readonly spare: Shard[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly behind: THREE.InstancedMesh;
  private readonly cfg: GameplayConfig;
  private streak = 0;
  private sinceCollect = 0;

  constructor(scene: THREE.Scene, cfg: GameplayConfig) {
    this.cfg = cfg;
    const geo = createShardGeometry();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }), CAPACITY);
    this.mesh.name = 'XpShards';
    this.mesh.setColorAt(0, TIERS[0].color);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);

    // The same shards again, faint, only where something stands in front: a crowd never hides them completely
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, depthFunc: THREE.GreaterDepth,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vShardDist;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvShardDist = -mvPosition.z;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShardDist;')
        .replace('#include <opaque_fragment>', 'diffuseColor.a *= 1.0 - smoothstep(18.0, 34.0, vShardDist);\n#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => 'fb-shard-behind-v1';
    this.behind = new THREE.InstancedMesh(geo, mat, CAPACITY);
    this.behind.instanceMatrix = this.mesh.instanceMatrix;
    this.behind.instanceColor = this.mesh.instanceColor;
    this.behind.renderOrder = 5;
    for (const m of [this.mesh, this.behind]) {
      m.frustumCulled = false;
      scene.add(m);
    }
    this.draw();
  }

  public get count(): number {
    return this.shards.length;
  }

  public clear(): void {
    this.spare.push(...this.shards);
    this.shards.length = 0;
    this.streak = 0;
    this.draw();
  }

  public drop(x: number, z: number, value: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams): void {
    if (value <= 0) return;
    if (this.shards.length >= Math.min(CAPACITY, this.cfg.shardMergeAt)) this.mergeFarthest(players);
    const s = this.spare.pop() ?? ({} as Shard);
    s.x = x;
    s.z = z;
    s.y = Math.max(sampler.groundHeight(x, z, params), params.waterLevel) + FLOAT_HEIGHT;
    s.value = value;
    s.phase = Math.random() * Math.PI * 2;
    s.age = 0;
    s.player = -1;
    s.speed = 0;
    this.shards.push(s);
  }

  /** Dev Mode: everything on the ground flies to the player. */
  public pullAll(player: number): void {
    for (const s of this.shards) if (s.player < 0) s.player = player;
  }

  /** Makes room by folding the shard farthest from everyone into its nearest neighbour. No XP is lost. */
  private mergeFarthest(players: readonly THREE.Vector3[]): void {
    let far = -1;
    let farD = -1;
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (s.player >= 0) continue;
      let d = Infinity;
      for (const p of players) d = Math.min(d, (p.x - s.x) ** 2 + (p.z - s.z) ** 2);
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far < 0) return;
    const a = this.shards[far];
    let near: Shard | null = null;
    let nearD = Infinity;
    for (const s of this.shards) {
      if (s === a || s.player >= 0) continue;
      const d = (s.x - a.x) ** 2 + (s.z - a.z) ** 2;
      if (d < nearD) {
        nearD = d;
        near = s;
      }
    }
    if (!near) return;
    near.value += a.value;
    this.remove(far);
  }

  private remove(i: number): void {
    this.spare.push(this.shards[i]);
    const last = this.shards.pop()!;
    if (i < this.shards.length) this.shards[i] = last;
  }

  public update(dt: number, players: readonly THREE.Vector3[]): void {
    const { cfg, shards } = this;
    this.sinceCollect += dt;
    if (this.sinceCollect > STREAK_SEC) this.streak = 0;
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.age += dt;
      if (s.player < 0) {
        if (s.age < POP_SEC) continue;
        for (let p = 0; p < players.length; p++) {
          const r = this.radiusOf(p);
          if ((players[p].x - s.x) ** 2 + (players[p].z - s.z) ** 2 < r * r) {
            s.player = p;
            break;
          }
        }
        continue;
      }
      const p = players[s.player];
      const dx = p.x - s.x;
      const dy = p.y - CHEST_DROP - s.y;
      const dz = p.z - s.z;
      const d = Math.hypot(dx, dy, dz);
      s.speed = Math.min(cfg.shardPullSpeed, s.speed + cfg.shardPullSpeed * 2.5 * dt);
      const step = s.speed * dt;
      if (d <= Math.max(COLLECT_DIST, step)) {
        const { value, player } = s;
        this.remove(i);
        this.streak++;
        this.sinceCollect = 0;
        this.onCollect?.(player, value, this.streak);
        continue;
      }
      s.x += (dx / d) * step;
      s.y += (dy / d) * step;
      s.z += (dz / d) * step;
    }
    this.draw();
  }

  private draw(): void {
    const { shards, mesh } = this;
    const m = mesh.instanceMatrix.array as Float32Array;
    const color = mesh.instanceColor!.array as Float32Array;
    // One zero-size shard is always drawn, to keep the shaders warm
    if (shards.length === 0) m.fill(0, 0, 15);
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i];
      let tier = TIERS[0];
      for (const t of TIERS) if (s.value >= t.from) tier = t;
      const pop = Math.min(1, s.age / POP_SEC);
      const size = tier.size * pop;
      const spin = s.phase + s.age * 1.9;
      const c = Math.cos(spin) * size;
      const n = Math.sin(spin) * size;
      const o = i * 16;
      m[o] = c;
      m[o + 1] = 0;
      m[o + 2] = -n;
      m[o + 3] = 0;
      m[o + 4] = 0;
      m[o + 5] = size;
      m[o + 6] = 0;
      m[o + 7] = 0;
      m[o + 8] = n;
      m[o + 9] = 0;
      m[o + 10] = c;
      m[o + 11] = 0;
      m[o + 12] = s.x;
      m[o + 13] = s.y + Math.sin(s.phase + s.age * 2.3) * 0.12 + Math.sin(pop * Math.PI) * 0.9;
      m[o + 14] = s.z;
      m[o + 15] = 1;
      tier.color.toArray(color, i * 3);
    }
    const count = Math.max(1, shards.length);
    mesh.count = count;
    this.behind.count = count;
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}
