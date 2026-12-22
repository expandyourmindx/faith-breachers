import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { audioBus } from '../audio/events';
import { WorldSampler } from '../world/biomes';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';

export type EnemyState = 'patrol' | 'alarm' | 'hunt' | 'attack' | 'recover';

export interface ThroneAngelConfig {
  // Health & Combat
  maxHealth: number;
  damage: number; // Damage dealt to player on ram
  // Horde AI
  patrolSpeed: number;
  noticeRange: number;
  alarmSpreadSpeed: number;
  stareTime: number;
  huntSpeedMult: number; // Multiplier of player walk speed (default 1.12x)
  huntMultMin: number; // Slowest wheel multiplier (default 1.05x)
  huntMultMax: number; // Fastest wheel multiplier (default 1.25x)
  turnRate: number; // Max steering turn rate in rad/s (momentum / wide corners)
  spacing: number;
  // Ring spin multipliers & blending
  spinIdle: number;
  spinHunt: number;
  spinAttack: number;
  transitionSpeed: number;
}

export const DEFAULT_THRONE_ANGEL_CONFIG: ThroneAngelConfig = {
  maxHealth: 25,
  damage: 14,
  patrolSpeed: 2.2,
  noticeRange: 38,
  alarmSpreadSpeed: 42,
  stareTime: 1.5,
  huntSpeedMult: 1.12,
  huntMultMin: 1.05,
  huntMultMax: 1.25,
  turnRate: 2.1,
  spacing: 2.8,
  spinIdle: 0.65,
  spinHunt: 1.85,
  spinAttack: 3.1,
  transitionSpeed: 6.5,
};

const MAX_ENEMIES = 300;
const MAX_DEAD_RING_SETS = 48; // Ring buffer of 48 dead enemies (192 fallen rings) sharing the same 8 InstancedMeshes
const MAX_INSTANCES = MAX_ENEMIES + MAX_DEAD_RING_SETS;
const GRID_BUCKETS = 1024;
const GRID_MASK = GRID_BUCKETS - 1;
const MODEL_SCALE = 0.11;
const HOVER_HEIGHT = 2.6;
const HIT_RADIUS = 1.45;
const RAM_HIT_RADIUS = 2.15;
const RING_CTRL_NAMES = ['Ctrl_1', 'Ctrl_2', 'Ctrl_3', 'Ctrl_4'] as const;

interface QuatTrack {
  times: Float32Array;
  values: Float32Array;
  duration: number;
  startTime: number;
}

interface Vec3Track {
  times: Float32Array;
  values: Float32Array;
  duration: number;
  startTime: number;
  avgY: number;
}

interface RingMeshPair {
  ringInst: THREE.InstancedMesh;
  eyeInst: THREE.InstancedMesh | null;
}

interface EnemyInstance {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  baseHover: number;
  phase: number;
  state: EnemyState;
  currentMult: number;
  hp: number;
  alive: boolean;
  hitFlashTimer: number;
  // Patrol orbit around a POI or Obelisk
  patrolCenterX: number;
  patrolCenterZ: number;
  patrolRadius: number;
  patrolAngle: number;
  patrolDir: number;
  // Horde individuality
  speedMult: number;
  headingX: number;
  headingZ: number;
  // Attack (ram & roll-through)
  ramDirX: number;
  ramDirZ: number;
  ramTimer: number;
  recoverTimer: number;
  ramDidHit: boolean;
  // Last composed ring orientations (used when detaching rings on death)
  lastRingQuats: THREE.Quaternion[];
}

interface FallingRing {
  ringIndex: number; // 0..3
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  quat: THREE.Quaternion;
  angAxis: THREE.Vector3;
  angSpeed: number;
  groundY: number;
  settled: boolean;
  bounces: number;
}

function sampleQuatTrack(track: QuatTrack, phase: number, out: THREE.Quaternion): void {
  const { times, values, duration, startTime } = track;
  const n = times.length;
  if (n === 0) {
    out.identity();
    return;
  }
  if (n === 1 || duration <= 0.0001) {
    out.set(values[0], values[1], values[2], values[3]);
    return;
  }

  let t = phase % duration;
  if (t < 0) t += duration;
  const target = startTime + t;

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= target) lo = mid;
    else hi = mid;
  }

  const t0 = times[lo];
  const t1 = times[hi];
  const alpha = t1 > t0 ? (target - t0) / (t1 - t0) : 0;

  const i0 = lo * 4;
  const i1 = hi * 4;
  let ax = values[i0];
  let ay = values[i0 + 1];
  let az = values[i0 + 2];
  let aw = values[i0 + 3];
  let bx = values[i1];
  let by = values[i1 + 1];
  let bz = values[i1 + 2];
  let bw = values[i1 + 3];

  if (ax * bx + ay * by + az * bz + aw * bw < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  const rx = ax + (bx - ax) * alpha;
  const ry = ay + (by - ay) * alpha;
  const rz = az + (bz - az) * alpha;
  const rw = aw + (bw - aw) * alpha;
  const invLen = 1 / Math.max(1e-8, Math.hypot(rx, ry, rz, rw));
  out.set(rx * invLen, ry * invLen, rz * invLen, rw * invLen);
}

function sampleBobY(track: Vec3Track | null, phase: number): number {
  if (!track || track.times.length === 0) return 0;
  const { times, values, duration, startTime, avgY } = track;
  const n = times.length;
  if (n === 1 || duration <= 0.0001) return values[1] - avgY;

  let t = phase % duration;
  if (t < 0) t += duration;
  const target = startTime + t;

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= target) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo];
  const t1 = times[hi];
  const alpha = t1 > t0 ? (target - t0) / (t1 - t0) : 0;
  const y0 = values[lo * 3 + 1];
  const y1 = values[hi * 3 + 1];
  return (y0 + (y1 - y0) * alpha) - avgY;
}

/**
 * Fixes white sparkling on the metal bands (`standardSurface2`) WITHOUT altering
 * the model, colors, or shiny gold eyelids (`standardSurface3`):
 * - Raises minimum roughness in the fragment shader
 * - Softens normal-map intensity smoothly with distance from camera
 */
function patchAntiSparkleMetalBand(mat: THREE.MeshStandardMaterial): void {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vBandCamDist;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _abWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _abWp = instanceMatrix * _abWp;
        #endif
        _abWp = modelMatrix * _abWp;
        vBandCamDist = distance(_abWp.xyz, cameraPosition);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vBandCamDist;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = max(roughnessFactor, 0.56);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_OBJECTSPACE
          normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          #ifdef FLIP_SIDED
            normal = - normal;
          #endif
          #ifdef DOUBLE_SIDED
            normal = normal * faceDirection;
          #endif
          normal = normalize( normalMatrix * normal );
        #elif defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          float _nFade = mix(1.0, 0.12, smoothstep(10.0, 52.0, vBandCamDist));
          mapN.xy *= normalScale * _nFade;
          normal = normalize( tbn * mapN );
        #elif defined( USE_BUMPMAP )
          normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
        #endif`
      );
  };

  mat.customProgramCacheKey = () => `${prevKey}|band-antisparkle-v1`;
  mat.needsUpdate = true;
}

/**
 * Instanced Throne Angel Horde System:
 * - Zero skeletons, zero AnimationMixers, 8 draw calls total (rings + eyes + fallen ring debris)
 * - Metal band anti-sparkle fix (roughness floor + distance normal fade); gold eyelids stay shiny
 * - Patrol around POIs/Obelisk -> Alarm (stare + outward wave) -> Permanent Horde Hunt -> Ram & Roll-Through
 * - Death detaches all 4 rings so they tumble, bounce, and settle on the ground
 */
export class ThroneAngelSystem {
  public readonly group = new THREE.Group();
  public readonly config: ThroneAngelConfig;

  private ringPairs: RingMeshPair[] = [];
  private ringTracks: QuatTrack[] = [];
  private bobTrack: Vec3Track | null = null;
  private loopDuration = 8.285;
  private enemies: EnemyInstance[] = [];
  private fallingRings: FallingRing[] = [];
  private loaded = false;
  private loadPromise: Promise<void> | null = null;

  // Horde alarm state
  private alarmActive = false;
  private hordeHunting = false;
  private alarmOrigin = new THREE.Vector3();
  private alarmWaveRadius = 0;
  private alarmStareTimer = 0;
  private spawnAccum = 0;
  private patrolAudioAccum = 0;

  // Reusable zero-GC spatial hash grid for O(N) separation checks at 300 enemies
  private readonly gridHead = new Int32Array(GRID_BUCKETS);
  private readonly gridNext = new Int32Array(MAX_ENEMIES);
  public lastCpuMs = 0;
  public settledRingsCount = 0;

  // Scratch math (zero per-frame allocations)
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpParentQuat = new THREE.Quaternion();
  private readonly tmpDeltaQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpHitVec = new THREE.Vector3();
  private readonly tmpRingColor = new THREE.Color();
  private readonly tmpEyeColor = new THREE.Color();

  private readonly ringNormalCol = new THREE.Color(1, 1, 1);
  private readonly ringDeadCol = new THREE.Color(0.55, 0.52, 0.5);
  private readonly eyeDimCol = new THREE.Color(0.42, 0.4, 0.36);
  private readonly eyeAlarmCol = new THREE.Color(2.0, 1.75, 1.2);
  private readonly eyeHuntCol = new THREE.Color(1.3, 1.18, 0.96);
  private readonly hitFlashCol = new THREE.Color(2.4, 0.42, 0.22);

  private pendingSpawn?: { center: THREE.Vector3; forward: THREE.Vector3; sampler: WorldSampler; params: WorldParams; count: number; forceHunt: boolean };

  public onStatsChange?: (alive: number, total: number, hordeState: string) => void;
  /** Set every frame from the wave director. Health applies to new spawns only. */
  public hpMult = 1;
  public damageMult = 1;
  public spawnRate = 0; // per second, while hunting
  public maxActive = 0; // patrols don't count
  public leashDistance = Infinity;
  private readonly shotResult = { hits: 0, kills: 0 };

  public get hunting(): boolean {
    return this.hordeHunting;
  }

  public onPlayerHit?: (damage: number, knockDirX: number, knockDirZ: number) => void;

  constructor(scene: THREE.Scene, config: Partial<ThroneAngelConfig> = {}) {
    this.config = { ...DEFAULT_THRONE_ANGEL_CONFIG, ...config };
    scene.add(this.group);
  }

  public load(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    const loader = new GLTFLoader();
    this.loadPromise = loader
      .loadAsync('/biblically_accurate_throne_angel.glb')
      .then((gltf) => {
        const root = gltf.scene;
        root.updateMatrixWorld(true);

        const clip = gltf.animations[0];
        if (clip) {
          this.ringTracks = RING_CTRL_NAMES.map((ctrlName) => {
            const track = clip.tracks.find(
              (tr) => tr.name.startsWith(`${ctrlName}.`) && tr.name.endsWith('.quaternion')
            );
            if (!track || track.times.length === 0) {
              return { times: new Float32Array([0]), values: new Float32Array([0, 0, 0, 1]), duration: 1, startTime: 0 };
            }
            const times = new Float32Array(track.times);
            const values = new Float32Array(track.values);
            const startTime = times[0];
            const duration = Math.max(0.01, times[times.length - 1] - startTime);
            return { times, values, duration, startTime };
          });

          const maxDur = Math.max(...this.ringTracks.map((t) => t.duration));
          if (maxDur > 0.1) this.loopDuration = maxDur;

          const masterPosTrack = clip.tracks.find(
            (tr) => tr.name.startsWith('Ctrl_Master.') && tr.name.endsWith('.position')
          );
          if (masterPosTrack && masterPosTrack.times.length > 0) {
            const times = new Float32Array(masterPosTrack.times);
            const values = new Float32Array(masterPosTrack.values);
            let sumY = 0;
            for (let i = 0; i < times.length; i++) sumY += values[i * 3 + 1];
            const avgY = sumY / times.length;
            const startTime = times[0];
            const duration = Math.max(0.01, times[times.length - 1] - startTime);
            this.bobTrack = { times, values, duration, startTime, avgY };
          }
        }

        const invCtrlMat = new THREE.Matrix4();
        const relMat = new THREE.Matrix4();

        for (let i = 0; i < RING_CTRL_NAMES.length; i++) {
          const ctrlName = RING_CTRL_NAMES[i];
          const ctrlNode = root.getObjectByName(ctrlName);
          if (!ctrlNode) continue;
          invCtrlMat.copy(ctrlNode.matrixWorld).invert();

          let ringInst: THREE.InstancedMesh | null = null;
          let eyeInst: THREE.InstancedMesh | null = null;

          ctrlNode.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            const geo = child.geometry.clone();
            relMat.multiplyMatrices(invCtrlMat, child.matrixWorld);
            geo.applyMatrix4(relMat);

            const isRingBand = child.name.toLowerCase().includes('ring');
            const srcMat = Array.isArray(child.material) ? child.material[0] : child.material;
            const mat = srcMat.clone();
            if (mat instanceof THREE.MeshStandardMaterial) {
              patchMaterialWithSharedFog(mat);
              if (isRingBand) {
                patchAntiSparkleMetalBand(mat);
              }
            }

            const inst = new THREE.InstancedMesh(geo, mat, MAX_INSTANCES);
            inst.count = 0;
            inst.castShadow = false;
            inst.receiveShadow = true;
            inst.frustumCulled = false;
            for (let k = 0; k < MAX_INSTANCES; k++) {
              inst.setColorAt(k, this.ringNormalCol);
            }
            this.group.add(inst);

            if (isRingBand) ringInst = inst;
            else eyeInst = inst;
          });

          if (ringInst) {
            this.ringPairs.push({ ringInst, eyeInst });
          }
        }

        this.loaded = true;
        console.info(
          `[ThroneAngel] Loaded instanced horde rig (${this.ringPairs.length} rings, ${this.group.children.length} draw calls max, anti-sparkle on bands)`
        );

        if (this.pendingSpawn) {
          const p = this.pendingSpawn;
          this.pendingSpawn = undefined;
          this.spawnTestSquad(p.center, p.forward, p.sampler, p.params, p.count, p.forceHunt);
        }
      })
      .catch((err) => {
        console.error('[ThroneAngel] Failed to load enemy model:', err);
      });
    return this.loadPromise;
  }

  private getPatrolCenters(sampler: WorldSampler): Array<{ x: number; z: number; radius: number }> {
    const centers: Array<{ x: number; z: number; radius: number }> = [];
    if (sampler.layout) {
      centers.push({ x: sampler.layout.obeliskPos.x, z: sampler.layout.obeliskPos.z, radius: 52 });
    }
    const pois = [
      sampler.megaStatues?.center,
      sampler.radarArray?.center,
      sampler.battleLine?.center,
      sampler.crashedAirship?.center,
      sampler.bombedTemple?.center,
      sampler.hangingTree?.center,
      sampler.trainDepot?.center,
    ];
    for (const c of pois) {
      if (c) centers.push({ x: c.x, z: c.z, radius: 34 });
    }
    if (centers.length === 0) centers.push({ x: 0, z: 0, radius: 40 });
    return centers;
  }

  public spawnTestSquad(
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    sampler: WorldSampler,
    params: WorldParams,
    count = 8,
    forceHunt = false
  ): void {
    if (!this.loaded) {
      this.pendingSpawn = {
        center: playerPos.clone(),
        forward: playerForward.clone(),
        sampler,
        params,
        count,
        forceHunt,
      };
      return;
    }

    const fwdLen = Math.max(0.001, Math.hypot(playerForward.x, playerForward.z));
    const nx = playerForward.x / fwdLen;
    const nz = playerForward.z / fwdLen;
    const rx = -nz;
    const rz = nx;

    this.enemies = [];
    this.fallingRings = [];
    this.alarmActive = false;
    this.hordeHunting = forceHunt;
    this.alarmWaveRadius = 0;
    this.alarmStareTimer = 0;
    this.spawnAccum = 0;

    const safeCount = Math.min(count, MAX_ENEMIES);
    const startState: EnemyState = forceHunt ? 'hunt' : 'patrol';
    const startMult = forceHunt ? this.config.spinHunt : this.config.spinIdle;

    for (let i = 0; i < safeCount; i++) {
      // Test spawns always appear at least 60m away from any direction, then join the pack
      const ringIdx = Math.floor(i / 10);
      const angle = forceHunt
        ? Math.random() * Math.PI * 2
        : ((i % 10) - 4.5) * 0.24;
      const dist = forceHunt ? 62 + ringIdx * 5 + Math.random() * 14 : 62 + ringIdx * 6 + (i % 2) * 5;
      const wx = forceHunt
        ? playerPos.x + Math.cos(angle) * dist
        : playerPos.x + nx * dist + rx * Math.sin(angle) * dist * 0.45;
      const wz = forceHunt
        ? playerPos.z + Math.sin(angle) * dist
        : playerPos.z + nz * dist + rz * Math.sin(angle) * dist * 0.45;
      const groundY = Math.max(sampler.sample(wx, wz, params).height, params.waterLevel);

      const e = this.createEnemy(wx, groundY + HOVER_HEIGHT, wz, wx, wz, 14, i, startState, startMult);
      const hDx = playerPos.x - wx;
      const hDz = playerPos.z - wz;
      const hLen = Math.max(0.001, Math.hypot(hDx, hDz));
      e.headingX = hDx / hLen;
      e.headingZ = hDz / hLen;
      this.enemies.push(e);
    }

    if (forceHunt) {
      audioBus.emit('enemy:hunt_start', {
        position: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
        count: this.enemies.length,
      });
    }
    this.notifyStats();
  }

  /** Spawns patrol squads orbiting around POIs and the Obelisk. */
  public spawnWorldPatrols(sampler: WorldSampler, params: WorldParams): void {
    if (!this.loaded) return;
    this.enemies = [];
    this.fallingRings = [];
    this.alarmActive = false;
    this.hordeHunting = false;
    this.alarmWaveRadius = 0;
    this.alarmStareTimer = 0;

    const centers = this.getPatrolCenters(sampler);
    let idx = 0;
    for (let c = 0; c < centers.length && idx < MAX_ENEMIES; c++) {
      const ctr = centers[c];
      const groupSize = Math.min(4, MAX_ENEMIES - idx);
      for (let g = 0; g < groupSize; g++) {
        const ang = (g / groupSize) * Math.PI * 2 + c * 0.7;
        const rad = ctr.radius + (g % 2) * 5;
        const wx = ctr.x + Math.cos(ang) * rad;
        const wz = ctr.z + Math.sin(ang) * rad;
        const groundY = Math.max(sampler.sample(wx, wz, params).height, params.waterLevel);
        const e = this.createEnemy(wx, groundY + HOVER_HEIGHT, wz, ctr.x, ctr.z, rad, idx, 'patrol', this.config.spinIdle);
        e.patrolAngle = ang;
        e.patrolDir = c % 2 === 0 ? 1 : -1;
        this.enemies.push(e);
        idx++;
      }
    }
    this.notifyStats();
  }

  private createEnemy(
    x: number,
    y: number,
    z: number,
    patrolCenterX: number,
    patrolCenterZ: number,
    patrolRadius: number,
    index: number,
    state: EnemyState,
    currentMult: number
  ): EnemyInstance {
    const phaseOffset = ((index * 0.61803398875 + Math.random() * 0.35) % 1) * this.loopDuration;
    const minM = Math.min(this.config.huntMultMin, this.config.huntMultMax);
    const maxM = Math.max(this.config.huntMultMin, this.config.huntMultMax);
    // Stored as ratio relative to huntSpeedMult, clamped inside [minM, maxM]
    const roll = Math.random();
    const chosenMult = minM + roll * (maxM - minM);
    const speedRatio = chosenMult / Math.max(0.1, this.config.huntSpeedMult);
    return {
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      yaw: 0,
      baseHover: y,
      phase: phaseOffset,
      state,
      currentMult,
      hp: this.config.maxHealth * this.hpMult,
      alive: true,
      hitFlashTimer: 0,
      patrolCenterX,
      patrolCenterZ,
      patrolRadius,
      patrolAngle: Math.random() * Math.PI * 2,
      patrolDir: Math.random() < 0.5 ? 1 : -1,
      speedMult: speedRatio,
      headingX: 0,
      headingZ: 1,
      ramDirX: 0,
      ramDirZ: 1,
      ramTimer: 0,
      recoverTimer: 0,
      ramDidHit: false,
      lastRingQuats: [
        new THREE.Quaternion(),
        new THREE.Quaternion(),
        new THREE.Quaternion(),
        new THREE.Quaternion(),
      ],
    };
  }

  /** Spawns one wheel already hunting, 62-80m out from the player. */
  private spawnHunter(playerPos: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    // The update loop only visits the first MAX_ENEMIES slots, so recycle dead ones before they fill it
    if (this.enemies.length >= MAX_ENEMIES) this.enemies = this.enemies.filter((e) => e.alive);
    if (this.enemies.length >= MAX_ENEMIES) return;
    const ang = Math.random() * Math.PI * 2;
    const dist = 62 + Math.random() * 18;
    const wx = playerPos.x + Math.cos(ang) * dist;
    const wz = playerPos.z + Math.sin(ang) * dist;
    const gy = Math.max(sampler.sample(wx, wz, params).height, params.waterLevel);
    const spawned = this.createEnemy(wx, gy + HOVER_HEIGHT, wz, wx, wz, 20, Math.floor(Math.random() * 400), 'hunt', this.config.spinHunt);
    const hDx = playerPos.x - wx;
    const hDz = playerPos.z - wz;
    const hLen = Math.max(0.001, Math.hypot(hDx, hDz));
    spawned.headingX = hDx / hLen;
    spawned.headingZ = hDz / hLen;
    this.enemies.push(spawned);
  }

  /**
   * Drops `count` hunters around the player and sends every enemy within the leash distance after them.
   * Used by the Obelisk holdout and the POI rings. Far-off patrols stay at their posts.
   */
  public startWave(playerPos: THREE.Vector3, sampler: WorldSampler, params: WorldParams, count: number): void {
    this.alarmActive = false;
    this.hordeHunting = true;
    for (const e of this.enemies) {
      if (!e.alive || e.state === 'hunt' || e.state === 'attack' || e.state === 'recover') continue;
      if (Math.hypot(playerPos.x - e.x, playerPos.z - e.z) <= this.leashDistance) this.sendHunting(e, playerPos);
      else e.state = 'patrol';
    }
    for (let i = 0; i < count; i++) this.spawnHunter(playerPos, sampler, params);
    audioBus.emit('enemy:hunt_start', {
      position: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
      count,
    });
    this.notifyStats();
  }

  private sendHunting(e: EnemyInstance, playerPos: THREE.Vector3): void {
    e.state = 'hunt';
    const dx = playerPos.x - e.x;
    const dz = playerPos.z - e.z;
    const dLen = Math.max(0.001, Math.hypot(dx, dz));
    e.headingX = dx / dLen;
    e.headingZ = dz / dLen;
  }

  public clear(): void {
    this.spawnAccum = 0;
    this.enemies = [];
    this.fallingRings = [];
    this.alarmActive = false;
    this.hordeHunting = false;
    for (const pair of this.ringPairs) {
      pair.ringInst.count = 0;
      if (pair.eyeInst) pair.eyeInst.count = 0;
    }
    this.notifyStats();
  }

  /** Kills every alive enemy immediately (detaching their rings to fall on the ground). */
  public killAll(sampler: WorldSampler, params: WorldParams): void {
    let killed = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.alive = false;
      e.hp = 0;
      this.spawnDeathRings(e, sampler, params);
      killed++;
    }
    if (killed > 0) this.notifyStats();
  }

  public applyMaxHealthToAlive(): void {
    for (const e of this.enemies) {
      if (e.alive) {
        e.hp = Math.min(e.hp, this.config.maxHealth * this.hpMult);
      }
    }
  }

  /** Shooting triggers the alarm wave if the horde isn't already hunting. */
  public notifyPlayerShot(playerPos: THREE.Vector3): void {
    if (this.hordeHunting || this.alarmActive) return;
    let closest: EnemyInstance | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (!e.alive || e.state !== 'patrol') continue;
      const d = Math.hypot(e.x - playerPos.x, e.z - playerPos.z);
      if (d < bestDist) {
        bestDist = d;
        closest = e;
      }
    }
    if (closest) {
      this.triggerAlarm(closest, 'gunshot', bestDist);
    }
  }

  private triggerAlarm(firstEnemy: EnemyInstance, cause: 'sight' | 'gunshot', distance: number): void {
    this.alarmActive = true;
    this.alarmOrigin.set(firstEnemy.x, firstEnemy.y, firstEnemy.z);
    this.alarmWaveRadius = 1.0;
    this.alarmStareTimer = Math.max(0.2, this.config.stareTime);
    firstEnemy.state = 'alarm';
    firstEnemy.currentMult = 0; // Stops dead!
    audioBus.emit('enemy:sighting', {
      position: { x: firstEnemy.x, y: firstEnemy.y, z: firstEnemy.z },
      cause,
      distance,
    });
    this.notifyStats();
  }

  /**
   * Damages the enemies along a shot, nearest first. Each one after the first needs a point of
   * `pierce` and takes `falloff` times the damage of the one before. The result object is reused.
   */
  public shoot(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDist: number,
    damage: number,
    pierce: number,
    falloff: number,
    sampler: WorldSampler,
    params: WorldParams
  ): Readonly<{ hits: number; kills: number }> {
    const result = this.shotResult;
    result.hits = 0;
    result.kills = 0;
    let minT = 0.05;
    for (let shot = 0; shot <= pierce; shot++) {
      let bestT = maxDist;
      let best: EnemyInstance | null = null;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive) continue;
        this.tmpHitVec.set(e.x - origin.x, e.y - origin.y, e.z - origin.z);
        const proj = this.tmpHitVec.dot(direction);
        if (proj < 0) continue;
        const distSq = this.tmpHitVec.lengthSq() - proj * proj;
        if (distSq > HIT_RADIUS * HIT_RADIUS) continue;
        const t = proj - Math.sqrt(HIT_RADIUS * HIT_RADIUS - distSq);
        if (t > minT && t < bestT) {
          bestT = t;
          best = e;
        }
      }
      if (!best) break;
      minT = bestT;
      result.hits++;
      best.hp -= damage;
      best.hitFlashTimer = 0.14;
      damage *= falloff;
      if (best.hp <= 0) {
        best.alive = false;
        result.kills++;
        this.spawnDeathRings(best, sampler, params);
        this.notifyStats();
      } else if (!this.hordeHunting && !this.alarmActive) {
        this.triggerAlarm(best, 'sight', bestT);
      }
    }
    return result;
  }

  private spawnDeathRings(e: EnemyInstance, sampler: WorldSampler, params: WorldParams): void {
    const maxFalling = MAX_DEAD_RING_SETS * 4;
    const groundY = Math.max(sampler.sample(e.x, e.z, params).height, params.waterLevel);

    for (let r = 0; r < 4; r++) {
      if (this.fallingRings.length >= maxFalling) {
        this.fallingRings.shift();
      }
      const ang = (r / 4) * Math.PI * 2 + Math.random() * 0.9;
      const spreadSpeed = 2.6 + Math.random() * 2.4;
      this.fallingRings.push({
        ringIndex: r,
        x: e.x + Math.cos(ang) * 0.35,
        y: e.y + (r - 1.5) * 0.18,
        z: e.z + Math.sin(ang) * 0.35,
        vx: Math.cos(ang) * spreadSpeed,
        vy: 3.4 + Math.random() * 2.6,
        vz: Math.sin(ang) * spreadSpeed,
        quat: e.lastRingQuats[r].clone(),
        angAxis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        angSpeed: 3.5 + Math.random() * 4.5,
        groundY: groundY + 0.18,
        settled: false,
        bounces: 0,
      });
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    sampler: WorldSampler,
    params: WorldParams,
    playerWalkSpeed = 13.5
  ): void {
    if (!this.loaded || this.ringPairs.length === 0) return;

    const tCpuStart = performance.now();
    const blendAlpha = 1 - Math.exp(-Math.max(0.1, this.config.transitionSpeed) * dt);
    const minM = Math.min(this.config.huntMultMin, this.config.huntMultMax);
    const maxM = Math.max(this.config.huntMultMin, this.config.huntMultMax);
    const baseHuntSpeed = playerWalkSpeed * this.config.huntSpeedMult;
    let aliveCount = 0;
    let patrolCount = 0;
    let patrolSumX = 0;
    let patrolSumZ = 0;

    // 1. Continuous spawning while hunting. The wave director sets the rate and cap from the player's level.
    if (this.hordeHunting && this.spawnRate > 0) {
      const spawnCap = Math.min(MAX_ENEMIES, this.maxActive);
      let active = 0;
      for (const e of this.enemies) if (e.alive && e.state !== 'patrol') active++;
      if (active < spawnCap) {
        this.spawnAccum += dt * this.spawnRate;
        while (this.spawnAccum >= 1 && active < spawnCap) {
          this.spawnAccum -= 1;
          this.spawnHunter(playerPos, sampler, params);
          active++;
          this.notifyStats();
        }
      }
    }

    // 2. Check patrol sighting. Once the hunt is on, patrols join it directly as the player reaches them
    if (!this.alarmActive) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive || e.state !== 'patrol') continue;
        const dist = Math.hypot(playerPos.x - e.x, playerPos.z - e.z);
        if (dist <= this.config.noticeRange) {
          if (this.hordeHunting) {
            this.sendHunting(e, playerPos);
            continue;
          }
          this.triggerAlarm(e, 'sight', dist);
          break;
        }
      }
    }

    // 3. Propagate outward alarm wave
    if (this.alarmActive) {
      this.alarmWaveRadius += Math.max(5, this.config.alarmSpreadSpeed) * dt;
      let newlyAlarmed = 0;
      let totalAlarmed = 0;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive) continue;
        if (e.state === 'alarm') {
          totalAlarmed++;
          continue;
        }
        const dWave = Math.hypot(e.x - this.alarmOrigin.x, e.z - this.alarmOrigin.z);
        if (dWave <= this.alarmWaveRadius) {
          e.state = 'alarm';
          e.currentMult = 0; // Stops dead!
          newlyAlarmed++;
          totalAlarmed++;
        }
      }
      if (newlyAlarmed > 0) {
        audioBus.emit('enemy:alarm_spread', {
          position: { x: this.alarmOrigin.x, y: this.alarmOrigin.y, z: this.alarmOrigin.z },
          waveRadius: this.alarmWaveRadius,
          alarmedCount: totalAlarmed,
        });
      }

      this.alarmStareTimer -= dt;
      if (this.alarmStareTimer <= 0) {
        this.alarmActive = false;
        this.hordeHunting = true;
        let count = 0;
        // Only those the alarm reached: the rest of the map keeps guarding its POIs
        for (const e of this.enemies) {
          if (!e.alive || e.state !== 'alarm') continue;
          this.sendHunting(e, playerPos);
          count++;
        }
        audioBus.emit('enemy:hunt_start', {
          position: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
          count,
        });
        this.notifyStats();
      }
    }

    // 4. Rebuild zero-GC spatial hash grid for O(N) separation checks
    const sepR = Math.max(1.0, this.config.spacing);
    const sepRSq = sepR * sepR;
    const invCell = 1 / sepR;
    this.gridHead.fill(-1);
    const eCount = Math.min(this.enemies.length, MAX_ENEMIES);
    for (let i = 0; i < eCount; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      const cx = Math.floor(e.x * invCell);
      const cz = Math.floor(e.z * invCell);
      const h = ((cx * 73856093) ^ (cz * 19349663)) & GRID_MASK;
      this.gridNext[i] = this.gridHead[h];
      this.gridHead[h] = i;
    }

    // 5. Update alive enemies & write instanced matrices
    for (let i = 0; i < eCount; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      // Left far behind: rejoin on the spawn ring, so outrunning the horde never empties the map
      if (e.state === 'hunt' && Math.hypot(playerPos.x - e.x, playerPos.z - e.z) > this.leashDistance) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 62 + Math.random() * 18;
        e.x = playerPos.x + Math.cos(ang) * dist;
        e.z = playerPos.z + Math.sin(ang) * dist;
        e.baseHover = Math.max(sampler.sample(e.x, e.z, params).height, params.waterLevel) + HOVER_HEIGHT;
        this.sendHunting(e, playerPos);
      }

      const toPX = playerPos.x - e.x;
      const toPZ = playerPos.z - e.z;
      const distP = Math.max(0.001, Math.hypot(toPX, toPZ));

      let targetMult = this.config.spinIdle;
      const clampedMult = Math.max(minM, Math.min(maxM, this.config.huntSpeedMult * e.speedMult));
      const enemyHuntSpeed = playerWalkSpeed * clampedMult;

      if (e.state === 'patrol') {
        targetMult = this.config.spinIdle;
        const angularSpeed = this.config.patrolSpeed / Math.max(6, e.patrolRadius);
        e.patrolAngle += e.patrolDir * angularSpeed * dt;
        const tx = e.patrolCenterX + Math.cos(e.patrolAngle) * e.patrolRadius;
        const tz = e.patrolCenterZ + Math.sin(e.patrolAngle) * e.patrolRadius;
        const dx = tx - e.x;
        const dz = tz - e.z;
        const dLen = Math.max(0.001, Math.hypot(dx, dz));
        const moveStep = Math.min(dLen, this.config.patrolSpeed * dt);
        e.x += (dx / dLen) * moveStep;
        e.z += (dz / dLen) * moveStep;
        e.yaw = Math.atan2(dx, dz);
        patrolCount++;
        patrolSumX += e.x;
        patrolSumZ += e.z;
      } else if (e.state === 'alarm') {
        // Frozen dead, staring at player with eyes wide!
        targetMult = 0.0;
        e.currentMult = 0.0;
        e.yaw = Math.atan2(toPX, toPZ);
      } else if (e.state === 'hunt') {
        targetMult = this.config.spinHunt * clampedMult;
        // Zombies-style train: steer straight at player (no flank/surround offset)
        let steerX = toPX / distP;
        let steerZ = toPZ / distP;

        // Light anti-overlap separation only, so they form a tight readable train
        let sepX = 0;
        let sepZ = 0;
        const cx0 = Math.floor(e.x * invCell);
        const cz0 = Math.floor(e.z * invCell);
        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            const h = (((cx0 + ox) * 73856093) ^ ((cz0 + oz) * 19349663)) & GRID_MASK;
            let j = this.gridHead[h];
            while (j !== -1) {
              if (j !== i) {
                const o = this.enemies[j];
                const dx = e.x - o.x;
                const dz = e.z - o.z;
                const dSq = dx * dx + dz * dz;
                if (dSq > 0.0001 && dSq < sepRSq) {
                  const invD = 1 / Math.sqrt(dSq);
                  const push = (sepR - 1 / invD) / sepR;
                  sepX += dx * invD * push;
                  sepZ += dz * invD * push;
                }
              }
              j = this.gridNext[j];
            }
          }
        }
        steerX += sepX * 0.9;
        steerZ += sepZ * 0.9;
        const sLen = Math.max(0.001, Math.hypot(steerX, steerZ));
        const desiredX = steerX / sLen;
        const desiredZ = steerZ / sLen;

        // Momentum & wide turning circle: cap heading rotation to turnRate * dt
        const curAng = Math.atan2(e.headingX, e.headingZ);
        const desAng = Math.atan2(desiredX, desiredZ);
        let dAng = desAng - curAng;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        const maxTurn = Math.max(0.1, this.config.turnRate) * dt;
        const nextAng = curAng + Math.max(-maxTurn, Math.min(maxTurn, dAng));
        e.headingX = Math.sin(nextAng);
        e.headingZ = Math.cos(nextAng);

        e.vx = e.headingX * enemyHuntSpeed;
        e.vz = e.headingZ * enemyHuntSpeed;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.yaw = nextAng;

        // Initiate ram & roll-through when close
        if (distP < 9.5) {
          e.state = 'attack';
          e.ramDirX = e.headingX;
          e.ramDirZ = e.headingZ;
          e.ramTimer = 0.72;
          e.ramDidHit = false;
        }
      } else if (e.state === 'attack') {
        targetMult = this.config.spinAttack * clampedMult;
        const ramSpeed = enemyHuntSpeed * 1.18;
        e.x += e.ramDirX * ramSpeed * dt;
        e.z += e.ramDirZ * ramSpeed * dt;
        e.yaw = Math.atan2(e.ramDirX, e.ramDirZ);
        e.ramTimer -= dt;

        // Ram collision with player
        if (!e.ramDidHit && distP <= RAM_HIT_RADIUS && Math.abs(playerPos.y - e.y) < 3.0) {
          e.ramDidHit = true;
          this.onPlayerHit?.(this.config.damage * this.damageMult, e.ramDirX, e.ramDirZ);
        }

        if (e.ramTimer <= 0) {
          e.state = 'recover';
          e.recoverTimer = 0.45;
          e.headingX = e.ramDirX;
          e.headingZ = e.ramDirZ;
        }
      } else if (e.state === 'recover') {
        targetMult = this.config.spinIdle;
        // Carry momentum forward before swinging back into the train
        e.x += e.headingX * baseHuntSpeed * 0.5 * dt;
        e.z += e.headingZ * baseHuntSpeed * 0.5 * dt;
        e.yaw = Math.atan2(e.headingX, e.headingZ);
        e.recoverTimer -= dt;
        if (e.recoverTimer <= 0) {
          e.state = 'hunt';
        }
      }

      // Ground-following hover height
      const gY = Math.max(sampler.sample(e.x, e.z, params).height, params.waterLevel);
      e.baseHover += (gY + HOVER_HEIGHT - e.baseHover) * Math.min(1, dt * 4.5);

      if (e.state !== 'alarm') {
        e.currentMult += (targetMult - e.currentMult) * blendAlpha;
        e.phase = (e.phase + dt * e.currentMult) % this.loopDuration;
        if (e.phase < 0) e.phase += this.loopDuration;
      }

      const bobY = sampleBobY(this.bobTrack, e.phase) * MODEL_SCALE;
      e.y = e.baseHover + bobY;

      if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);

      this.tmpParentQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, e.yaw);
      this.tmpPos.set(e.x, e.y, e.z);
      const isAlarm = e.state === 'alarm';

      if (e.hitFlashTimer > 0) {
        this.tmpRingColor.copy(this.hitFlashCol);
        this.tmpEyeColor.copy(this.hitFlashCol);
      } else if (isAlarm) {
        this.tmpRingColor.copy(this.ringNormalCol);
        this.tmpEyeColor.copy(this.eyeAlarmCol);
      } else if (e.state === 'patrol') {
        this.tmpRingColor.copy(this.ringNormalCol);
        this.tmpEyeColor.copy(this.eyeDimCol);
      } else {
        this.tmpRingColor.copy(this.ringNormalCol);
        this.tmpEyeColor.copy(this.eyeHuntCol);
      }

      for (let r = 0; r < this.ringPairs.length; r++) {
        const pair = this.ringPairs[r];
        const track = this.ringTracks[r];
        if (track) sampleQuatTrack(track, e.phase, this.tmpQuat);
        else this.tmpQuat.identity();
        this.tmpQuat.premultiply(this.tmpParentQuat);
        e.lastRingQuats[r].copy(this.tmpQuat);

        this.tmpScale.setScalar(MODEL_SCALE);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        pair.ringInst.setMatrixAt(aliveCount, this.tmpMat);
        pair.ringInst.setColorAt(aliveCount, this.tmpRingColor);

        if (pair.eyeInst) {
          // Slight "eyes wide" pulse during Alarm stare
          if (isAlarm) {
            this.tmpScale.setScalar(MODEL_SCALE * 1.045);
            this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
          }
          pair.eyeInst.setMatrixAt(aliveCount, this.tmpMat);
          pair.eyeInst.setColorAt(aliveCount, this.tmpEyeColor);
        }
      }
      aliveCount++;
    }

    // Periodic patrol audio event
    if (patrolCount > 0) {
      this.patrolAudioAccum += dt;
      if (this.patrolAudioAccum >= 6.0) {
        this.patrolAudioAccum = 0;
        audioBus.emit('enemy:patrol', {
          position: { x: patrolSumX / patrolCount, y: HOVER_HEIGHT, z: patrolSumZ / patrolCount },
          count: patrolCount,
        });
      }
    }

    // 5. Update dying/fallen rings (shared InstancedMeshes — 0 extra draw calls!)
    const ringWriteCounts = [aliveCount, aliveCount, aliveCount, aliveCount];
    for (let i = 0; i < this.fallingRings.length; i++) {
      const fr = this.fallingRings[i];
      if (!fr.settled) {
        fr.vy -= 18.0 * dt;
        fr.x += fr.vx * dt;
        fr.y += fr.vy * dt;
        fr.z += fr.vz * dt;
        this.tmpDeltaQuat.setFromAxisAngle(fr.angAxis, fr.angSpeed * dt);
        fr.quat.premultiply(this.tmpDeltaQuat);

        if (fr.y <= fr.groundY) {
          fr.y = fr.groundY;
          if (fr.bounces < 1 && Math.abs(fr.vy) > 1.8) {
            fr.vy = -fr.vy * 0.28;
            fr.vx *= 0.48;
            fr.vz *= 0.48;
            fr.angSpeed *= 0.45;
            fr.bounces++;
          } else {
            fr.vx = 0;
            fr.vy = 0;
            fr.vz = 0;
            fr.angSpeed = 0;
            fr.settled = true;
          }
        }
      }

      const rIdx = fr.ringIndex;
      const writeIdx = ringWriteCounts[rIdx];
      if (writeIdx < MAX_INSTANCES && this.ringPairs[rIdx]) {
        const pair = this.ringPairs[rIdx];
        this.tmpPos.set(fr.x, fr.y, fr.z);
        this.tmpScale.setScalar(MODEL_SCALE);
        this.tmpMat.compose(this.tmpPos, fr.quat, this.tmpScale);
        pair.ringInst.setMatrixAt(writeIdx, this.tmpMat);
        pair.ringInst.setColorAt(writeIdx, this.ringDeadCol);
        if (pair.eyeInst) {
          pair.eyeInst.setMatrixAt(writeIdx, this.tmpMat);
          pair.eyeInst.setColorAt(writeIdx, this.eyeDimCol);
        }
        ringWriteCounts[rIdx]++;
      }
    }

    for (let r = 0; r < this.ringPairs.length; r++) {
      const pair = this.ringPairs[r];
      pair.ringInst.count = ringWriteCounts[r];
      pair.ringInst.instanceMatrix.needsUpdate = true;
      if (pair.ringInst.instanceColor) pair.ringInst.instanceColor.needsUpdate = true;
      if (pair.eyeInst) {
        pair.eyeInst.count = ringWriteCounts[r];
        pair.eyeInst.instanceMatrix.needsUpdate = true;
        if (pair.eyeInst.instanceColor) pair.eyeInst.instanceColor.needsUpdate = true;
      }
    }

    this.settledRingsCount = this.fallingRings.length;
    const cpuMs = performance.now() - tCpuStart;
    this.lastCpuMs = this.lastCpuMs === 0 ? cpuMs : this.lastCpuMs * 0.85 + cpuMs * 0.15;
  }

  public getHordeStateLabel(): string {
    if (this.hordeHunting) return 'HUNTING';
    if (this.alarmActive) return 'ALARM!';
    return this.enemies.some((e) => e.alive) ? 'PATROL' : 'IDLE';
  }

  /** Returns up to `maxCount` nearest alive wheels for pooled wheel-hum audio loops. */
  public getNearestAudioSources(
    playerPos: THREE.Vector3,
    maxCount: number
  ): Array<{ x: number; y: number; z: number; spinSpeed: number; distSq: number }> {
    const out: Array<{ x: number; y: number; z: number; spinSpeed: number; distSq: number }> = [];
    if (maxCount <= 0) return out;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      const dx = e.x - playerPos.x;
      const dz = e.z - playerPos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 95 * 95) continue;
      out.push({ x: e.x, y: e.y, z: e.z, spinSpeed: e.currentMult, distSq });
    }
    out.sort((a, b) => a.distSq - b.distSq);
    if (out.length > maxCount) out.length = maxCount;
    return out;
  }

  public getStats(): { alive: number; total: number; hordeState: string } {
    let alive = 0;
    for (const e of this.enemies) if (e.alive) alive++;
    return { alive, total: this.enemies.length, hordeState: this.getHordeStateLabel() };
  }

  private notifyStats(): void {
    const s = this.getStats();
    this.onStatsChange?.(s.alive, s.total, s.hordeState);
  }
}
