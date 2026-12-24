import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { audioBus } from '../audio/events';
import { ShotTargets } from './shotTargets';
import { WorldSampler } from '../world/biomes';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';
import { RamFlares } from './ramFlare';

export type EnemyState = 'patrol' | 'alarm' | 'hunt' | 'windup' | 'attack' | 'recover' | 'returned';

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
  // Ram: wind up, lunge in a straight line, sit stunned
  standoff: number; // wheels waiting for their turn circle the player at this distance
  ramRange: number;
  windupTime: number;
  ramLock: number; // the last part of the wind-up: aim is fixed, so dodging now makes it miss
  ramSpeed: number; // m/s
  ramLead: number; // 0 aims at the player, 1 exactly where they are heading
  ramOvershoot: number; // meters past the target
  stunTime: number;
  // Ring spin multipliers & blending
  spinIdle: number;
  spinHunt: number;
  spinAttack: number;
  transitionSpeed: number;
}

export const DEFAULT_THRONE_ANGEL_CONFIG: ThroneAngelConfig = {
  maxHealth: 25,
  damage: 10,
  patrolSpeed: 2.2,
  noticeRange: 38,
  alarmSpreadSpeed: 42,
  stareTime: 1.5,
  huntSpeedMult: 1.2,
  huntMultMin: 1.1,
  huntMultMax: 1.3,
  turnRate: 2.1,
  spacing: 2.8,
  standoff: 12,
  ramRange: 17,
  windupTime: 0.8,
  ramLock: 0.38,
  ramSpeed: 34,
  ramLead: 0.95,
  ramOvershoot: 7,
  stunTime: 1.1,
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
const RAM_HIT_HEIGHT = 3;
/** A lunge never lasts longer than this, however far ahead it has to aim. */
const RAM_MAX_SEC = 1;
/** Turn rate while winding up, in rad/s: the wheel keeps facing the player until it goes. */
const WINDUP_TURN = 7;
/** Seconds a wheel waits after being stunned before it may ram again. */
const RAM_REST_SEC = 0.8;
/** Wheels the player cannot see only ram when none in view is up to this many meters further away. */
const BEHIND_PENALTY = 12;
/** Player speeds above this are teleports, not something to aim at. */
const MAX_TRACKED_SPEED = 60;
/** Sharpest circle it can read, in rad/s. */
const MAX_TRACKED_TURN = 2.5;
const FORWARD = new THREE.Vector3(0, 0, 1);
const RING_CTRL_NAMES = ['Ctrl_1', 'Ctrl_2', 'Ctrl_3', 'Ctrl_4'] as const;
/** Rings a dead wheel drops. */
export const RINGS_PER_WHEEL = RING_CTRL_NAMES.length;
/** Players rings can spin around. */
const MAX_ORBIT_OWNERS = 4;
/** How quickly a picked-up ring flies to its place beside the player, per second. */
const ORBIT_PULL = 10;
const ORBIT_TUMBLE = 6;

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
  ramLocked: boolean;
  ramDuration: number;
  ramRest: number;
  returnSpeed: number;
  /** Trips left through the horde, and seconds in which walls do not stop it. */
  returnPasses: number;
  returnFree: number;
  /** 1 or -1: which way it circles while waiting for its turn. */
  orbitDir: number;
  /** Rock wall it is going around (-1 for none), and which way: 1 or -1. */
  wall: number;
  wallSide: number;
  /** The last bullet that hit it, so one bullet never hits twice. */
  shot: number;
  wallBlocked: boolean;
  wallClearChecks: number;
  /** Seconds spent rubbing against rock, then the time left backing off from it. */
  wallContact: number;
  wallBackOff: number;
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
  /** The player it spins around (Wheel of the Ophanim), or -1. */
  orbit: number;
  /** Already picked up once, so it can never be picked up again. */
  spent: boolean;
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

/** How close a wheel's center gets to a rock wall, and where it starts to steer along one. */
const WALL_BODY_GAP = 2.2;
const WALL_FOLLOW_GAP = 9;
const SPAWN_TRIES = 10;
/** Each wheel looks for a clear line to the player once per this many frames. */
const WALL_CHECK_FRAMES = 12;
const WALL_FORGET_CHECKS = 10;
const WALL_WEDGED_TIME = 0.5;
const WALL_BACK_OFF_TIME = 0.9;

/**
 * Instanced Throne Angel Horde System:
 * - Zero skeletons, zero AnimationMixers, 8 draw calls total (rings + eyes + fallen ring debris)
 * - Metal band anti-sparkle fix (roughness floor + distance normal fade); gold eyelids stay shiny
 * - Patrol around POIs/Obelisk -> Alarm (stare + outward wave) -> Permanent Horde Hunt -> Ram & Roll-Through
 * - Death detaches all 4 rings so they tumble, bounce, and settle on the ground
 */
export class ThroneAngelSystem implements ShotTargets {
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
  private readonly flares = new RamFlares();
  private frame = 0;
  private readonly spot = { x: 0, z: 0 };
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
  private readonly ringSpentCol = new THREE.Color(0.26, 0.25, 0.24);
  /** Per player: where its rings spin, as x, y, z, radius, angle and size. Set by `setOrbit`. */
  private readonly orbitCenters = new Float32Array(MAX_ORBIT_OWNERS * 6);
  private readonly orbitTotals = new Int32Array(MAX_ORBIT_OWNERS);
  private readonly orbitSeen = new Int32Array(MAX_ORBIT_OWNERS);
  private readonly eyeDimCol = new THREE.Color(0.42, 0.4, 0.36);
  private readonly eyeAlarmCol = new THREE.Color(2.0, 1.75, 1.2);
  private readonly eyeHuntCol = new THREE.Color(1.3, 1.18, 0.96);
  private readonly eyeRamCol = new THREE.Color(9, 6.5, 3.2);
  private readonly ringRamCol = new THREE.Color(3.4, 2.1, 1.1);
  private readonly hitFlashCol = new THREE.Color(2.4, 0.42, 0.22);

  private pendingSpawn?: { center: THREE.Vector3; forward: THREE.Vector3; sampler: WorldSampler; params: WorldParams; count: number; forceHunt: boolean };

  public onStatsChange?: (alive: number, total: number, hordeState: string) => void;
  /** Set every frame from the wave director. Health never scales: a wheel always takes the same number of shots. */
  public damageMult = 1;
  public spawnRate = 0; // per second, while hunting
  public maxActive = 0; // patrols don't count
  public leashDistance = Infinity;
  /** How many wheels may ram at once, and the least time between two of them starting. */
  public ramSlots = 2;
  public ramInterval = 1.5;
  /** Where the player looks, flat and unit length. Set every frame. */
  public readonly playerFacing = { x: 0, z: -1 };
  /** Called for each wheel the player's shots kill. */
  public onKilled?: (x: number, y: number, z: number) => void;
  /** A wheel knocked back by the player reached the end of its flight. */
  public onReturnEnd?: () => void;
  private ramCooldown = 0;
  private playerVX = 0;
  private playerVZ = 0;
  /** rad/s: how the player's path curves. */
  private playerTurn = 0;
  private lastPX = 0;
  private lastPZ = 0;
  private traced: EnemyInstance | null = null;

  public get hunting(): boolean {
    return this.hordeHunting;
  }

  public onPlayerHit?: (damage: number, knockDirX: number, knockDirZ: number) => void;

  constructor(scene: THREE.Scene, config: Partial<ThroneAngelConfig> = {}) {
    this.config = { ...DEFAULT_THRONE_ANGEL_CONFIG, ...config };
    scene.add(this.group);
    this.group.add(this.flares.mesh);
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
      const groundY = Math.max(sampler.groundHeight(wx, wz, params), params.waterLevel);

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
        const groundY = Math.max(sampler.groundHeight(wx, wz, params), params.waterLevel);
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
      hp: this.config.maxHealth,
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
      ramLocked: false,
      ramDuration: 0,
      ramRest: 0,
      returnSpeed: 0,
      returnPasses: 0,
      returnFree: 0,
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      wall: -1,
      wallSide: 1,
      shot: 0,
      wallBlocked: false,
      wallClearChecks: 0,
      wallContact: 0,
      wallBackOff: 0,
      lastRingQuats: [
        new THREE.Quaternion(),
        new THREE.Quaternion(),
        new THREE.Quaternion(),
        new THREE.Quaternion(),
      ],
    };
  }

  /** A random point 62-80m from the player that is not inside a rock wall. The returned object is reused. */
  private pickSpawnSpot(playerPos: THREE.Vector3, sampler: WorldSampler): { x: number; z: number } {
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 62 + Math.random() * 18;
      this.spot.x = playerPos.x + Math.cos(ang) * dist;
      this.spot.z = playerPos.z + Math.sin(ang) * dist;
      if (!sampler.walls || sampler.walls.distance(this.spot.x, this.spot.z) > WALL_BODY_GAP) break;
    }
    return this.spot;
  }

  /** Never lets a wheel roll into solid rock, whatever state it is in. True while it is touching. */
  private keepOutOfWalls(e: EnemyInstance, sampler: WorldSampler): boolean {
    if (!sampler.walls) return false;
    const d = sampler.walls.distance(e.x, e.z);
    if (d >= WALL_BODY_GAP) return false;
    const n = sampler.walls.away(e.x, e.z);
    e.x += n.x * (WALL_BODY_GAP - d);
    e.z += n.z * (WALL_BODY_GAP - d);
    return true;
  }

  /**
   * Fixes the direction and length of the lunge, aimed at where the player is heading, curve included.
   * Running straight or in circles gets hit; changing course after the lock does not.
   */
  private lockRam(e: EnemyInstance, toPX: number, toPZ: number): void {
    const { ramSpeed, ramLead, ramOvershoot } = this.config;
    let aimX = toPX;
    let aimZ = toPZ;
    for (let i = 0; i < 3; i++) {
      const t = (e.ramTimer + Math.min(RAM_MAX_SEC, Math.hypot(aimX, aimZ) / ramSpeed)) * ramLead;
      const bend = this.playerTurn * t * 0.5;
      const c = Math.cos(bend);
      const s = Math.sin(bend);
      aimX = toPX + (this.playerVX * c - this.playerVZ * s) * t;
      aimZ = toPZ + (this.playerVX * s + this.playerVZ * c) * t;
    }
    const len = Math.max(0.001, Math.hypot(aimX, aimZ));
    e.ramLocked = true;
    e.ramDirX = aimX / len;
    e.ramDirZ = aimZ / len;
    e.ramDuration = Math.min(RAM_MAX_SEC, (len + ramOvershoot) / ramSpeed);
  }

  private stun(e: EnemyInstance): void {
    e.state = 'recover';
    e.recoverTimer = this.config.stunTime;
  }

  /** Spawns one wheel already hunting, 62-80m out from the player. */
  private spawnHunter(playerPos: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    // The update loop only visits the first MAX_ENEMIES slots, so recycle dead ones before they fill it
    if (this.enemies.length >= MAX_ENEMIES) this.enemies = this.enemies.filter((e) => e.alive);
    if (this.enemies.length >= MAX_ENEMIES) return;
    const { x: wx, z: wz } = this.pickSpawnSpot(playerPos, sampler);
    const gy = Math.max(sampler.groundHeight(wx, wz, params), params.waterLevel);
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
      if (!e.alive || e.state === 'hunt' || e.state === 'windup' || e.state === 'attack' || e.state === 'recover' || e.state === 'returned') continue;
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
        e.hp = Math.min(e.hp, this.config.maxHealth);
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

  public trace(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, shot: number, width: number): number {
    this.traced = null;
    let best = maxDist;
    const r = HIT_RADIUS + width;
    for (const e of this.enemies) {
      if (!e.alive || e.shot === shot) continue;
      this.tmpHitVec.set(e.x - origin.x, e.y - origin.y, e.z - origin.z);
      const proj = this.tmpHitVec.dot(dir);
      if (proj < 0) continue;
      const distSq = this.tmpHitVec.lengthSq() - proj * proj;
      if (distSq > r * r) continue;
      const t = Math.max(0, proj - Math.sqrt(r * r - distSq));
      if (t < best) {
        best = t;
        this.traced = e;
      }
    }
    return this.traced ? best : Infinity;
  }

  public strike(damage: number, shot: number, sampler: WorldSampler, params: WorldParams): number {
    const e = this.traced;
    if (!e) return -1;
    e.shot = shot;
    e.hp -= damage;
    e.hitFlashTimer = 0.14;
    if (e.hp > 0) {
      audioBus.emit('enemy:hit', { position: { x: e.x, y: e.y, z: e.z } });
      if (!this.hordeHunting && !this.alarmActive) this.triggerAlarm(e, 'sight', 0);
      return -1;
    }
    this.shatter(e, sampler, params);
    return -e.hp;
  }

  /** Killed by the player. */
  private shatter(e: EnemyInstance, sampler: WorldSampler, params: WorldParams): void {
    e.alive = false;
    this.onKilled?.(e.x, e.y, e.z);
    this.spawnDeathRings(e, sampler, params);
    this.notifyStats();
  }

  /** Damages every wheel within `radius`. Returns the kills. */
  public hitArea(x: number, z: number, radius: number, damage: number, sampler: WorldSampler, params: WorldParams): number {
    let kills = 0;
    for (const e of this.enemies) {
      if (!e.alive || (e.x - x) ** 2 + (e.z - z) ** 2 > (radius + HIT_RADIUS) ** 2) continue;
      e.hp -= damage;
      e.hitFlashTimer = 0.14;
      if (e.hp > 0) continue;
      this.shatter(e, sampler, params);
      kills++;
    }
    return kills;
  }

  /**
   * Return to Sender: a wheel in mid-ram within `reach`, at least `cone` (cosine) towards (dx, dz), is sent flying
   * along (dx, dz) and shatters at the end of its last pass. Between passes it turns back to the player. True if one was caught.
   */
  public returnRam(from: THREE.Vector3, dx: number, dz: number, cone: number, reach: number, speed: number, distance: number, passes: number): boolean {
    for (const e of this.enemies) {
      if (!e.alive || e.state !== 'attack' || e.ramDidHit) continue;
      const ex = e.x - from.x;
      const ez = e.z - from.z;
      const d = Math.hypot(ex, ez);
      if (d > reach || ex * dx + ez * dz < d * cone || Math.abs(from.y - e.y) > RAM_HIT_HEIGHT) continue;
      e.state = 'returned';
      e.headingX = dx;
      e.headingZ = dz;
      e.returnSpeed = speed;
      e.returnPasses = passes;
      e.returnFree = 0;
      e.ramTimer = distance / Math.max(1, speed);
      return true;
    }
    return false;
  }

  public forEachReturned(visit: (x: number, z: number) => void): void {
    for (const e of this.enemies) if (e.alive && e.state === 'returned') visit(e.x, e.z);
  }

  /** Dev Mode: shoots the wheel nearest to `from` dead, with everything that follows from it. */
  public killNearest(from: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    let bestD = Infinity;
    this.traced = null;
    for (const e of this.enemies) {
      const d = (e.x - from.x) ** 2 + (e.z - from.z) ** 2;
      if (!e.alive || d >= bestD) continue;
      bestD = d;
      this.traced = e;
    }
    this.strike(1e9, -1, sampler, params);
  }

  /** Where `owner`'s rings spin: around (x, y, z) at `radius`, the first one at `angle`, `scale` times their size. Call every frame. */
  public setOrbit(owner: number, x: number, y: number, z: number, radius: number, angle: number, scale: number): void {
    const o = owner * 6;
    this.orbitCenters[o] = x;
    this.orbitCenters[o + 1] = y;
    this.orbitCenters[o + 2] = z;
    this.orbitCenters[o + 3] = radius;
    this.orbitCenters[o + 4] = angle;
    this.orbitCenters[o + 5] = scale;
  }

  /**
   * Picks up every fallen ring within `radius` of (x, z) that nobody has had yet. Up to `room` of them start
   * spinning around `owner`; the rest are used up. Returns how many were picked up.
   */
  public claimRings(owner: number, x: number, z: number, radius: number, room: number): number {
    let claimed = 0;
    for (const fr of this.fallingRings) {
      if (fr.orbit >= 0 || fr.spent || (fr.x - x) ** 2 + (fr.z - z) ** 2 > radius * radius) continue;
      fr.spent = true;
      claimed++;
      if (room <= 0) continue;
      room--;
      fr.orbit = owner;
      fr.settled = false;
      fr.angSpeed = ORBIT_TUMBLE;
    }
    return claimed;
  }

  public orbitCount(owner: number): number {
    let n = 0;
    for (const fr of this.fallingRings) if (fr.orbit === owner) n++;
    return n;
  }

  public forEachOrbiting(owner: number, visit: (x: number, z: number) => void): void {
    for (const fr of this.fallingRings) if (fr.orbit === owner) visit(fr.x, fr.z);
  }

  /** `owner`'s rings drop to the ground for good. */
  public releaseRings(owner: number, sampler: WorldSampler, params: WorldParams): void {
    for (const fr of this.fallingRings) {
      if (fr.orbit !== owner) continue;
      fr.orbit = -1;
      fr.groundY = Math.max(sampler.groundHeight(fr.x, fr.z, params), params.waterLevel) + 0.18;
      fr.vx *= 0.3;
      fr.vz *= 0.3;
      fr.vy = 2;
      fr.bounces = 0;
    }
  }

  private spawnDeathRings(e: EnemyInstance, sampler: WorldSampler, params: WorldParams): void {
    const maxFalling = MAX_DEAD_RING_SETS * 4;
    const groundY = Math.max(sampler.groundHeight(e.x, e.z, params), params.waterLevel);

    for (let r = 0; r < 4; r++) {
      if (this.fallingRings.length >= maxFalling) {
        // Never take back a ring that spins around a player
        const oldest = this.fallingRings.findIndex((fr) => fr.orbit < 0);
        if (oldest < 0) return;
        this.fallingRings.splice(oldest, 1);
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
        orbit: -1,
        spent: false,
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
    this.frame++;
    const blendAlpha = 1 - Math.exp(-Math.max(0.1, this.config.transitionSpeed) * dt);
    const minM = Math.min(this.config.huntMultMin, this.config.huntMultMax);
    const maxM = Math.max(this.config.huntMultMin, this.config.huntMultMax);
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

    // Track how the player moves, so lunges can aim ahead
    if (dt > 0) {
      let vx = (playerPos.x - this.lastPX) / dt;
      let vz = (playerPos.z - this.lastPZ) / dt;
      if (Math.hypot(vx, vz) > MAX_TRACKED_SPEED) vx = vz = 0;
      const k = 1 - Math.exp(-14 * dt);
      const oldVX = this.playerVX;
      const oldVZ = this.playerVZ;
      this.playerVX += (vx - oldVX) * k;
      this.playerVZ += (vz - oldVZ) * k;
      const speedSq = this.playerVX * this.playerVX + this.playerVZ * this.playerVZ;
      const turn = speedSq > 9 ? (oldVX * this.playerVZ - oldVZ * this.playerVX) / (speedSq * dt) : 0;
      this.playerTurn += (Math.max(-MAX_TRACKED_TURN, Math.min(MAX_TRACKED_TURN, turn)) - this.playerTurn) * (1 - Math.exp(-7 * dt));
      this.lastPX = playerPos.x;
      this.lastPZ = playerPos.z;
    }
    this.ramCooldown -= dt;
    let ramming = 0;
    for (const e of this.enemies) if (e.alive && (e.state === 'windup' || e.state === 'attack')) ramming++;
    const mayRam = dt > 0 && ramming < this.ramSlots && this.ramCooldown <= 0;
    let nextRam: EnemyInstance | null = null;
    let nextRamScore = Infinity;
    this.flares.begin();

    // 5. Update alive enemies & write instanced matrices
    for (let i = 0; i < eCount; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      // Left far behind: rejoin on the spawn ring, so outrunning the horde never empties the map
      if (e.state === 'hunt' && Math.hypot(playerPos.x - e.x, playerPos.z - e.z) > this.leashDistance) {
        const spot = this.pickSpawnSpot(playerPos, sampler);
        e.x = spot.x;
        e.z = spot.z;
        e.wall = -1;
        e.wallBlocked = false;
        e.baseHover = Math.max(sampler.groundHeight(e.x, e.z, params), params.waterLevel) + HOVER_HEIGHT;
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
        // Straight at the player from afar. Up close it circles, waiting for its turn to ram
        let steerX = toPX / distP;
        let steerZ = toPZ / distP;
        if (distP < this.config.standoff * 1.5) {
          const pull = Math.max(-1.4, Math.min(1.4, (distP - this.config.standoff) / (this.config.standoff * 0.35)));
          const ox = steerX * pull - steerZ * e.orbitDir;
          const oz = steerZ * pull + steerX * e.orbitDir;
          const oLen = Math.hypot(ox, oz) || 1;
          steerX = ox / oLen;
          steerZ = oz / oLen;
        }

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
        let desiredX = steerX / sLen;
        let desiredZ = steerZ / sLen;

        // A rock wall between it and the player: follow the face around, keeping to one side until the way is clear
        if (sampler.walls) {
          const walls = sampler.walls;
          if ((this.frame + i) % WALL_CHECK_FRAMES === 0) {
            const wall = walls.blocker(e.x, e.z, playerPos.x, playerPos.z, WALL_BODY_GAP - 0.4);
            if (wall < 0) {
              e.wallBlocked = false;
              // A glimpse through a gap is not a reason to change direction
              if (e.wall >= 0 && ++e.wallClearChecks > WALL_FORGET_CHECKS) e.wall = -1;
            } else {
              e.wallBlocked = true;
              e.wallClearChecks = 0;
              if (wall !== e.wall) {
                e.wall = wall;
                e.wallSide = walls.shorterSide(wall, e.x, e.z, playerPos.x, playerPos.z);
              }
            }
          }
          const along = e.wallBlocked ? walls.alongWall(e.wall, e.wallSide, e.x, e.z, WALL_FOLLOW_GAP) : null;
          if (e.wallBackOff > 0) {
            // Wedged in a gully: out to open ground first, then back to the chase
            e.wallBackOff -= dt;
            const open = walls.toOpenGround(e.x, e.z);
            desiredX = open.x + desiredX * 0.3;
            desiredZ = open.z + desiredZ * 0.3;
          } else if (along) {
            desiredX = along.x;
            desiredZ = along.z;
          }
        }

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

        e.ramRest -= dt;
        if (mayRam && e.ramRest <= 0 && !e.wallBlocked && distP < this.config.ramRange) {
          const seen = -(toPX * this.playerFacing.x + toPZ * this.playerFacing.z) / distP > 0.4;
          const score = distP + (seen ? 0 : BEHIND_PENALTY);
          if (score < nextRamScore) {
            nextRamScore = score;
            nextRam = e;
          }
        }
      } else if (e.state === 'windup') {
        targetMult = this.config.spinAttack * 1.6;
        e.ramTimer -= dt;
        if (!e.ramLocked && e.ramTimer <= this.config.ramLock) this.lockRam(e, toPX, toPZ);
        let dAng = (e.ramLocked ? Math.atan2(e.ramDirX, e.ramDirZ) : Math.atan2(toPX, toPZ)) - e.yaw;
        dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
        e.yaw += Math.max(-WINDUP_TURN * dt, Math.min(WINDUP_TURN * dt, dAng));
        e.headingX = Math.sin(e.yaw);
        e.headingZ = Math.cos(e.yaw);
        // Slows to a crawl, but does not let a runner walk out of reach
        if (!e.ramLocked && distP > this.config.standoff * 0.6) {
          e.x += e.headingX * enemyHuntSpeed * 0.4 * dt;
          e.z += e.headingZ * enemyHuntSpeed * 0.4 * dt;
        }
        if (e.ramTimer <= 0) {
          e.state = 'attack';
          e.ramTimer = e.ramDuration;
          e.ramDidHit = false;
          e.headingX = e.ramDirX;
          e.headingZ = e.ramDirZ;
          audioBus.emit('enemy:lunge', { position: { x: e.x, y: e.y, z: e.z } });
        }
      } else if (e.state === 'attack') {
        targetMult = this.config.spinAttack * 1.6;
        e.x += e.ramDirX * this.config.ramSpeed * dt;
        e.z += e.ramDirZ * this.config.ramSpeed * dt;
        e.yaw = Math.atan2(e.ramDirX, e.ramDirZ);
        e.ramTimer -= dt;

        // Ram collision with player
        if (!e.ramDidHit && distP <= RAM_HIT_RADIUS && Math.abs(playerPos.y - e.y) < RAM_HIT_HEIGHT) {
          e.ramDidHit = true;
          this.onPlayerHit?.(this.config.damage * this.damageMult, e.ramDirX, e.ramDirZ);
        }
        if (e.ramTimer <= 0) this.stun(e);
      } else if (e.state === 'recover') {
        // Spent: skids to a stop and wobbles, wide open
        targetMult = this.config.spinIdle * 0.3;
        const left = Math.max(0, e.recoverTimer / Math.max(0.01, this.config.stunTime));
        e.x += e.headingX * this.config.ramSpeed * 0.3 * left * left * left * dt;
        e.z += e.headingZ * this.config.ramSpeed * 0.3 * left * left * left * dt;
        e.recoverTimer -= dt;
        if (e.recoverTimer <= 0) {
          e.state = 'hunt';
          e.ramRest = RAM_REST_SEC;
        }
      }

      if (e.state === 'returned') {
        targetMult = this.config.spinAttack * 2.5;
        e.x += e.headingX * e.returnSpeed * dt;
        e.z += e.headingZ * e.returnSpeed * dt;
        e.yaw = Math.atan2(e.headingX, e.headingZ);
        e.ramTimer -= dt;
        e.returnFree -= dt;
      }

      const atWall = this.keepOutOfWalls(e, sampler);
      if (e.state === 'returned' && ((atWall && e.returnFree <= 0) || e.ramTimer <= 0)) {
        if (--e.returnPasses > 0) {
          const bx = playerPos.x - e.x;
          const bz = playerPos.z - e.z;
          const bd = Math.hypot(bx, bz) || 1;
          e.headingX = bx / bd;
          e.headingZ = bz / bd;
          e.ramTimer = bd / Math.max(1, e.returnSpeed);
              e.returnFree = 0.3;
        } else {
          this.shatter(e, sampler, params);
          this.onReturnEnd?.();
          continue;
        }
      }
      if (atWall) {
        // Baited into a wall: the lunge ends right there
        if (e.state === 'attack') this.stun(e);
        e.wallContact += dt;
        if (e.wallContact > WALL_WEDGED_TIME) {
          e.wallContact = 0;
          e.wallBackOff = WALL_BACK_OFF_TIME;
        }
      } else {
        e.wallContact = Math.max(0, e.wallContact - dt);
      }

      // Ground-following hover height
      const gY = Math.max(sampler.groundHeight(e.x, e.z, params), params.waterLevel);
      e.baseHover += (gY + HOVER_HEIGHT - e.baseHover) * Math.min(1, dt * 4.5);

      if (e.state !== 'alarm') {
        e.currentMult += (targetMult - e.currentMult) * blendAlpha;
        e.phase = (e.phase + dt * e.currentMult) % this.loopDuration;
        if (e.phase < 0) e.phase += this.loopDuration;
      }

      const bobY = sampleBobY(this.bobTrack, e.phase) * MODEL_SCALE;
      // 0..0.5 while winding up, then a jump to 1 the moment the aim locks; and how stunned
      const charge =
        e.state === 'attack' || (e.state === 'windup' && e.ramLocked)
          ? 1
          : e.state === 'windup'
            ? 0.5 * (1 - Math.max(0, e.ramTimer) / Math.max(0.01, this.config.windupTime))
            : 0;
      const stunned = e.state === 'recover' ? Math.min(1, e.recoverTimer * 4) : 0;
      e.y = e.baseHover + bobY - stunned * 0.7;

      if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);

      this.tmpParentQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, e.yaw);
      if (e.state === 'windup' || e.state === 'attack') {
        const locked = e.state === 'attack' || e.ramLocked;
        const lock = e.state === 'windup' && locked ? Math.max(0, e.ramTimer / Math.max(0.01, this.config.ramLock)) : 0;
        this.flares.add(e.x, e.y, e.z, charge * 2, locked, lock * lock);
      }
      if (stunned > 0) {
        this.tmpDeltaQuat.setFromAxisAngle(FORWARD, Math.sin(e.recoverTimer * 11) * 0.45 * stunned);
        this.tmpParentQuat.multiply(this.tmpDeltaQuat);
      }
      this.tmpPos.set(e.x, e.y, e.z);
      const isAlarm = e.state === 'alarm';

      if (e.hitFlashTimer > 0) {
        this.tmpRingColor.copy(this.hitFlashCol);
        this.tmpEyeColor.copy(this.hitFlashCol);
      } else if (isAlarm) {
        this.tmpRingColor.copy(this.ringNormalCol);
        this.tmpEyeColor.copy(this.eyeAlarmCol);
      } else if (charge > 0) {
        // Glows while aiming, flashes white-hot when the aim locks: the cue to dodge
        this.tmpRingColor.copy(this.ringNormalCol).lerp(this.ringRamCol, charge);
        this.tmpEyeColor.copy(this.eyeHuntCol).lerp(this.eyeRamCol, Math.min(1, charge * 1.6));
      } else if (e.state === 'patrol' || stunned > 0) {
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

        this.tmpScale.setScalar(MODEL_SCALE * (1 + charge * 0.16));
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
    this.flares.end();
    if (nextRam) {
      const e = nextRam as EnemyInstance;
      e.state = 'windup';
      e.ramTimer = this.config.windupTime;
      e.ramLocked = false;
      this.ramCooldown = this.ramInterval;
      audioBus.emit('enemy:windup', { position: { x: e.x, y: e.y, z: e.z } });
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
    this.orbitTotals.fill(0);
    this.orbitSeen.fill(0);
    for (let i = 0; i < this.fallingRings.length; i++) {
      const owner = this.fallingRings[i].orbit;
      if (owner >= 0) this.orbitTotals[owner]++;
    }
    const pull = Math.min(1, ORBIT_PULL * dt);
    for (let i = 0; i < this.fallingRings.length; i++) {
      const fr = this.fallingRings[i];
      if (fr.orbit >= 0) {
        // Evenly spaced around the player, flying in from wherever it lay
        const o = fr.orbit * 6;
        const a = this.orbitCenters[o + 4] + (this.orbitSeen[fr.orbit]++ / this.orbitTotals[fr.orbit]) * Math.PI * 2;
        const r = this.orbitCenters[o + 3];
        const tx = this.orbitCenters[o] + Math.cos(a) * r;
        const tz = this.orbitCenters[o + 2] + Math.sin(a) * r;
        // Kept as velocity, so a released ring flies off the way it was going
        fr.vx = ((tx - fr.x) * pull) / Math.max(dt, 1e-4);
        fr.vz = ((tz - fr.z) * pull) / Math.max(dt, 1e-4);
        fr.x += (tx - fr.x) * pull;
        fr.y += (this.orbitCenters[o + 1] - fr.y) * pull;
        fr.z += (tz - fr.z) * pull;
        this.tmpDeltaQuat.setFromAxisAngle(fr.angAxis, fr.angSpeed * dt);
        fr.quat.premultiply(this.tmpDeltaQuat);
      } else if (!fr.settled) {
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
        this.tmpScale.setScalar(fr.orbit >= 0 ? MODEL_SCALE * this.orbitCenters[fr.orbit * 6 + 5] : MODEL_SCALE);
        this.tmpMat.compose(this.tmpPos, fr.quat, this.tmpScale);
        const spinning = fr.orbit >= 0;
        pair.ringInst.setMatrixAt(writeIdx, this.tmpMat);
        pair.ringInst.setColorAt(writeIdx, spinning ? this.ringNormalCol : fr.spent ? this.ringSpentCol : this.ringDeadCol);
        if (pair.eyeInst) {
          pair.eyeInst.setMatrixAt(writeIdx, this.tmpMat);
          pair.eyeInst.setColorAt(writeIdx, spinning ? this.eyeHuntCol : this.eyeDimCol);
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
