import * as THREE from 'three';
import { audioBus } from '../audio/events';
import { contactDamage, HOST_TYPES, HostTypeId, hostTypeIndex } from '../game/enemyTypes';
import { GameplayConfig } from '../game/gameConfig';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { GROUND } from '../world/front';
import { WorldParams } from '../world/types';
import { Gate, Gates } from './gates';
import { HOST_HEIGHT, HostMesh, LYING_LENGTH } from './hostModel';
import { ShotTargets } from './shotTargets';

/** Technical limits, not balance: the most Hosts that can walk, and the most cloth left lying around. */
export const MAX_HOSTS = 500;
const MAX_CLOTH = 120;
const CAPACITY = MAX_HOSTS + MAX_CLOTH;

const RISE_SEC = 1.1; // new Hosts stand up out of their own cloth
const FALL_SEC = 0.5;
const CLOTH_SEC = 9;
const SINK_SEC = 1.5;
const STAGGER_SEC = 0.28;
/** Knocked over: how fast they drop, how flat they lie, how fast the shock spreads (m/s), how soon the slide stops. */
const KNOCK_FALL_SEC = 0.28;
const KNOCK_FALL = 0.88;
/** From this far over it counts as lying down: it no longer turns, and bullets hit it along its length. */
const LYING = 0.4;
const LYING_TOP = 0.5;
/** How dark the cloth of the dead gets. */
const DEAD_SHADE = 0.5;
const SHOCK_SPEED = 32;
const SLIDE_DRAG = 4;
/** Share of its speed that a thrown Host passes on to the one it hits. */
const BOWL_KEEP = 0.7;
const PLAYER_RADIUS = 1;
const TOUCH_REACH = 0.3;
const TOUCH_HEIGHT = 3;
const WALL_GAP = 2.2;
const WALL_FOLLOW_GAP = 5;
const WALL_CHECK_FRAMES = 30;
const SPAWN_TRIES = 10;
/** Where rock fills the land, most spots are inside it. */
const MAZE_SPAWN_TRIES = 28;
/** Longest way to the player a spawn spot may have there, times the farthest spawn distance. */
const MAX_DETOUR = 1.9;
/** Radians to either side of a front that its groups may appear in. */
const FRONT_SPREAD = 0.3;
/** Degrees off a direction at which a gate still serves it. */
const GATE_ARC = 50 * (Math.PI / 180);
/** Radians a direction may be off the middle of the view when it is rolled to lie ahead. */
const AHEAD_JITTER = 0.3;
/** Running faster than this, in m/s, nobody new comes from behind: they would only be outrun. */
const RUNNING = 6;
/** Room around a gate's middle, the most its ground may rise from one end to the other, and the lowest roof over it. */
const GATE_CLEAR = 2.5;
const GATE_SLOPE = 3;
const GATE_ROOF = 5;
/** They start this far behind the gate, spread over so much, and walk straight until this far in front of it. */
const GATE_BEHIND = 1.2;
const GATE_RAGGED = 0.8;
const GATE_OUT = 2.5;
/** Nothing opens hidden right behind the Obelisk: this far to either side of the line through it. */
const OBELISK_HIDES = 18;
/** Cosine of half the view, a little wider than the screen. */
const VIEW_COS = 0.5;
/** Seconds until another try after the view offered no open ground. */
const VIEW_RETRY_SEC = 0.25;
/** Once the view has been blocked for `hostViewWait`, the angle opens this fast. Radians per second. */
const VIEW_OPENS = 0.5;
/** Groups still owed that may rise in one frame. */
const OWED_PER_FRAME = 3;
/** Hosts that one Tough stands for in a pack. */
const TOUGH_WORTH = 4;
/** Well inside the view, for `nearestAhead`. */
const AHEAD_COS = 0.85;
const SIGHT_STEPS = 8;
const SIDESTEP_SEC = 0.7;
/** Checked this often for progress. Stuck far from the player: it drifts through props until it is free. */
/** Farther from the player than this, a Host that is stuck in a trench climbs out of it. */
const CLIMB_OUT_DIST = 16;
const STUCK_SEC = 2.5;
const STUCK_DIST = 1.2;
const UNSTUCK_SEC = 2;
const QUEUE_STRENGTH = 4;
const QUEUE_RANGE = 22;
/** Have a Little Faith. Converts look for someone to fight this often, in frames, and wait this close to their player. */
const PREY_FRAMES = 20;
const FOLLOW_DIST = 6;
/** How far past touching a blow still lands: the crowd keeps a little distance. */
const FIGHT_REACH = 0.6;
/** Follow Me: burning robes, the gap across which fire still jumps, and flames per second. */
const FIRE_TINT = [3.4, 1.15, 0.3] as const;
const FIRE_GAP = 0.5;
const FIRE_FLAMES = 18;
/** Their robes and how far they lean into it, against 1 for the rest. */
const FAITH_TINT = [1.0, 2.5, 5.2] as const;
const FAITH_LEAN = 2.6;
const MOAN_SEC = 2.6;
const MOAN_DIST = 40;
const GRID_SIZE = 1024;
const GRID_MASK = GRID_SIZE - 1;
const MAX_RADIUS = Math.max(...HOST_TYPES.map((t) => t.radius));

interface Host {
  type: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  /** Small differences in pace and build, so nobody marches in step. */
  pace: number;
  size: number;
  hp: number;
  alive: boolean;
  /** How far from standing: 1 is on the ground, 0 is up. New Hosts start at 1, as a heap of cloth. */
  fall: number;
  /** The part of `fall` that is a body knocked over, not cloth, which way it lies, and the ground's slope that way. */
  lie: number;
  lieX: number;
  lieZ: number;
  lieSlope: number;
  stagger: number;
  /** Knocked over: seconds until the shock arrives, seconds left on the ground, and the slide in m/s. */
  shockIn: number;
  down: number;
  slideX: number;
  /** Thrown so hard that it knocks over whoever it hits, for this many seconds. 0 if not. */
  bowl: number;
  slideZ: number;
  clothTime: number;
  sideX: number;
  sideZ: number;
  sideTime: number;
  /** Which way round it goes, and how often it has bumped lately: each bump makes it commit for longer. */
  sideSign: number;
  bumps: number;
  bumpAge: number;
  markX: number;
  markZ: number;
  markTime: number;
  drift: number;
  /** 0-1: how deep it stands in water, out of `hostWadeDepth`. */
  wade: number;
  /** Squared distance to the nearest player. */
  distSq: number;
  wall: number;
  /** The last wall it went around, so a glimpse through a gap does not turn it back. */
  lastWall: number;
  wallSide: number;
  shot: number;
  /** The player it fights for (Have a Little Faith), or -1, and the seconds it has left. */
  faith: number;
  faithLeft: number;
  /** Seconds until it can land, and take, the next blow. */
  hitWait: number;
  hurtWait: number;
  prey: Host | null;
  /** On fire (Follow Me, evolved): seconds left, whose fire, and how many more bodies it can jump on. */
  fire: number;
  fireOwner: number;
  fireJumps: number;
  /** Seconds until fire can hurt it again. */
  fireWait: number;
  /** Meters still to go straight out of its gate, and which way. */
  emerge: number;
  outX: number;
  outZ: number;
  /** Left behind, and now in line at a gate: no longer in the field. */
  out: boolean;
}

/** Burning ground. */
export interface FireArea {
  touches(x: number, y: number, z: number, radius: number): boolean;
}

const hash = (cx: number, cz: number): number => ((cx * 73856093) ^ (cz * 19349663)) & GRID_MASK;

/**
 * The horde: robed walkers that go straight for the nearest player and hurt by touch.
 * All of them share one draw call and one behaviour. What differs is in `HOST_TYPES`.
 */
export class HostSystem implements ShotTargets {
  public readonly model = new HostMesh(CAPACITY);
  public lastCpuMs = 0;
  public alive = 0;
  /** From the timeline, set every frame. Health applies to new spawns only. */
  public damageMult = 1;
  public healthMult = 1;
  /** Share of the groups made of each variant. */
  public quickShare = 0;
  public toughShare = 0;
  /** Whether the run is far enough along for big packs. */
  public bigPacks = false;
  /** Where they step out, while `hostGates` is on. */
  public readonly gates: Gates<Host>;
  /** The stat machines that run and the way their fronts face, and the Obelisk. Nobody appears right at them. */
  public machines: ReadonlyArray<{ readonly x: number; readonly z: number; readonly frontX: number; readonly frontZ: number }> = [];
  public obelisk: { readonly x: number; readonly z: number } | null = null;
  /** The open exit: no gate stands inside the ring around it. */
  public exit: { readonly x: number; readonly z: number } | null = null;
  /** While a player runs for the exit: the way there, as an angle. The horde comes from ahead and from both sides of it. */
  public chaseAngle: number | null = null;
  /** No POI is captured yet: they come from where the player looks, and creep while they are close and out of view. */
  public opening = false;
  /** Where each player looks, flat and unit length, for where the horde may rise. */
  public readonly facings: Array<{ readonly x: number; readonly z: number }> = [];
  public onKilled?: (x: number, y: number, z: number, type: HostTypeId) => void;
  /** Contact with a player, at most once per `contactInterval`. */
  public onContact?: (player: number, damage: number) => void;
  /** During `onContact`: the way to each Host touching that player, flat and unit length. x and z take turns. */
  public readonly contactFrom: number[] = [];
  /** Someone died of what `player`'s powers left behind, rather than of a shot or a blow of theirs. */
  public onPowerKill?: (player: number, power: 'haveFaith' | 'followMe') => void;
  /** Somebody on fire gives off a flame. */
  public onFlame?: (x: number, y: number, z: number) => void;
  /** Have a Little Faith, evolved, per player: whoever kills a convert becomes one. */
  public readonly faithSpreads: boolean[] = [];

  private hosts: Host[] = [];
  /** Heaps waiting for reuse, so a run stops allocating once it has seen its largest crowd. */
  private readonly spare: Host[] = [];
  private cloth = 0;
  private frame = 0;
  private moanTimer = 0;
  private spawnBudget = 0;
  private nextGroup = 0;
  private nextBig = false;
  /** Seconds until the next big pack may come. */
  private bigTimer = 0;
  private nextType = 0;
  /** The directions groups come from right now, as angles around the player. */
  private readonly fronts: number[] = [];
  private frontTimer = 0;
  /** The two directions they come from while a player stands at the stat machine. */
  private readonly sides = [0, 0];
  private atMachine = false;
  /** The directions are those of a chase. */
  private chasing = false;
  private returnWait = 0;
  /** Seconds until a gate may be heard at full volume again. */
  private tearWait = 0;
  private collisions: CollisionWorld | null = null;
  /** Of a wave that found no room in view: they rise as soon as there is some. */
  private owed = 0;
  private viewRetry = 0;
  /** Seconds the view has offered no open ground. */
  private viewBlocked = 0;

  public traced: Host | null = null;
  /** Where the last one hit by `hitNearest` stood. */
  public readonly struckAt = { x: 0, y: 0, z: 0 };
  private readonly rayFrom = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  /** Everyone who fights for a player, collected every frame. */
  private readonly converts: Host[] = [];
  private burning = false;
  /** Hosts on fire, per player. */
  private readonly fireCount: number[] = [];
  private readonly cfg: GameplayConfig;
  private readonly contactTimers: number[] = [];
  private readonly lastX: number[] = [];
  private readonly lastZ: number[] = [];
  private readonly headX: number[] = [];
  private readonly headZ: number[] = [];
  private readonly gridHead = new Int32Array(GRID_SIZE);
  private readonly gridNext = new Int32Array(CAPACITY);
  private readonly spot = { x: 0, z: 0 };
  private readonly returnSpot = { x: 0, z: 0, uses: 0, age: 0 };
  private readonly pushed = { x: 0, z: 0, nx: 0, nz: 0 };
  private readonly tint = new THREE.Color();

  constructor(scene: THREE.Scene, cfg: GameplayConfig) {
    this.cfg = cfg;
    this.gates = new Gates(cfg);
    scene.add(this.model.mesh);
    this.rollGroup();
  }

  /** Meters from the closest Host still in the horde to its nearest player, or Infinity. */
  public get nearest(): number {
    // The list is sorted nearest first
    for (const h of this.hosts) if (h.alive && h.faith < 0) return Math.sqrt(h.distSq);
    return Infinity;
  }

  /** The same for the closest one in front of someone at `p` looking along `facing`. */
  public nearestAhead(p: THREE.Vector3, facing: { readonly x: number; readonly z: number }): number {
    for (const h of this.hosts) {
      if (!h.alive || h.faith >= 0) continue;
      const dx = h.x - p.x;
      const dz = h.z - p.z;
      const d = Math.hypot(dx, dz);
      if (dx * facing.x + dz * facing.z > d * AHEAD_COS) return d;
    }
    return Infinity;
  }

  public clear(): void {
    for (const h of this.hosts) this.spare.push(h);
    this.dropWaiting();
    this.hosts.length = 0;
    this.converts.length = 0;
    this.gates.clear();
    this.returnWait = 0;
    this.tearWait = 0;
    this.atMachine = false;
    this.chasing = false;
    this.chaseAngle = null;
    this.opening = false;
    this.exit = null;
    this.alive = 0;
    this.cloth = 0;
    this.spawnBudget = 0;
    this.owed = 0;
    this.viewRetry = 0;
    this.viewBlocked = 0;
    this.returnSpot.uses = 0;
    this.frontTimer = 0;
    this.bigPacks = false;
    this.bigTimer = 0;
    this.rollGroup();
    this.contactTimers.length = 0;
    this.lastX.length = 0;
    this.model.commit(0, 0);
  }

  /** Whoever is still in line is gone. */
  private dropWaiting(): void {
    for (const g of this.gates.list) {
      for (const h of g.queue) this.spare.push(h);
      this.alive -= g.queue.length;
      g.queue.length = 0;
    }
    for (const h of this.gates.stranded) this.spare.push(h);
    this.alive -= this.gates.stranded.length;
    this.gates.stranded.length = 0;
  }

  public killAll(): void {
    this.dropWaiting();
    for (const h of this.hosts) if (h.alive) this.kill(h);
  }

  // --- Spawning ---

  /** Picks what the next group is made of. */
  private rollGroup(): void {
    const c = this.cfg;
    const r = Math.random();
    const quick = this.quickShare;
    const tough = this.toughShare;
    this.nextType = hostTypeIndex(r < quick ? 'quick' : r < quick + tough ? 'tough' : 'host');
    this.nextBig = this.bigPacks && this.bigTimer <= 0;
    if (this.nextBig) this.bigTimer = c.packBigEvery * (0.75 + Math.random() * 0.5);
    this.nextGroup = this.nextBig ? this.between(c.packBigMin, c.packBigMax) : this.rollSize();
    if (HOST_TYPES[this.nextType].id !== 'tough') return;
    // A Tough is worth several Hosts. Rounded by chance, or small packs would bring more of them than their share
    const toughs = Math.floor(this.nextGroup / TOUGH_WORTH + Math.random());
    if (toughs > 0) this.nextGroup = toughs;
    else this.nextType = hostTypeIndex('host');
  }

  /** Small or medium. */
  private rollSize(): number {
    const c = this.cfg;
    return Math.random() < c.packMediumShare ? this.between(c.packMediumMin, c.packMediumMax) : this.between(c.packSmallMin, c.packSmallMax);
  }

  /** A whole number from `a` to `b`, both included. */
  private between(a: number, b: number): number {
    const lo = Math.max(1, Math.round(Math.min(a, b)));
    return lo + Math.floor(Math.random() * (Math.round(Math.max(a, b)) - lo + 1));
  }

  /** Steady stream of groups at `rate` Hosts per second while fewer than `cap` are up. */
  public stream(dt: number, rate: number, cap: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams): void {
    this.frontTimer = this.chasing === (this.chaseAngle !== null) ? this.frontTimer - dt : 0;
    this.bigTimer -= dt;
    this.viewRetry -= dt;
    if (this.viewRetry > 0) return;
    for (let i = 0; i < OWED_PER_FRAME && this.owed > 0; i++) {
      const n = Math.min(this.owed, this.nextGroup);
      if (!this.spawnGroup(this.nextType, n, players, sampler, params, this.nextBig)) return;
      this.owed = this.alive >= MAX_HOSTS ? 0 : this.owed - n;
      this.rollGroup();
    }
    const room = Math.min(cap, MAX_HOSTS) - this.alive;
    if (rate <= 0 || room <= 0) return;
    this.spawnBudget += dt * rate;
    if (this.spawnBudget < this.nextGroup) return;
    // A big pack on a full field would go far past the limit
    const n = Math.min(this.nextGroup, Math.max(room, this.cfg.packMediumMax));
    if (!this.spawnGroup(this.nextType, n, players, sampler, params, this.nextBig)) return;
    this.spawnBudget -= n;
    this.rollGroup();
  }

  /** `count` walkers at once, in groups. Those the view has no room for follow with `stream`. */
  public spawnWave(count: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams): void {
    while (count > 0) {
      this.rollGroup();
      const n = Math.min(count, this.nextGroup);
      if (!this.spawnGroup(this.nextType, n, players, sampler, params, this.nextBig)) {
        this.owed += count;
        return;
      }
      count -= n;
    }
  }

  /** Dev Mode: a crowd standing in front of the player. `type` null mixes all of them. */
  public spawnCrowd(count: number, type: HostTypeId | null, from: THREE.Vector3, dir: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    const base = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < count; i++) {
      const r = Math.random();
      const t = type ?? (r < 0.72 ? 'host' : r < 0.88 ? 'quick' : 'tough');
      const a = base + (Math.random() - 0.5) * 1.5;
      const d = 16 + Math.sqrt(Math.random()) * 42;
      this.add(hostTypeIndex(t), from.x + Math.sin(a) * d, from.z + Math.cos(a) * d, sampler, params);
    }
  }

  /** False if there was no open ground for it. */
  private spawnGroup(type: number, count: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams, big: boolean): boolean {
    if (this.frontTimer <= 0) this.rollFronts();
    const player = Math.floor(Math.random() * players.length);
    const front = this.rollDirection(player, big);
    if (this.cfg.hostGates) {
      const gate = this.gateFor(player, front, players[player], sampler, params);
      if (!gate) {
        this.blockView();
        return false;
      }
      const before = gate.queue.length;
      for (let i = 0; i < count && this.alive < MAX_HOSTS; i++) {
        gate.queue.push(this.make(type));
        this.alive++;
      }
      this.gates.joined(gate, gate.queue.length - before);
      return true;
    }
    const spot = this.pickSpot(players[player], player, front, FRONT_SPREAD, sampler, params);
    if (!spot) {
      this.blockView();
      return false;
    }
    const spread = HOST_TYPES[type].radius * this.cfg.hostSpacing * 1.6 * Math.sqrt(count);
    const { x, z } = spot;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * spread;
      this.add(type, x + Math.cos(a) * d, z + Math.sin(a) * d, sampler, params);
    }
    return true;
  }

  /** Which way from the player the next group comes. */
  private rollDirection(player: number, big: boolean): number {
    // At the machine: from the left and the right, never behind the player's back or behind the machine
    if (this.atMachine) return this.sides[Math.random() < 0.5 ? 0 : 1];
    if (big && !this.chasing) return this.frontAhead(player);
    const vx = this.headX[player] ?? 0;
    const vz = this.headZ[player] ?? 0;
    const speed = Math.hypot(vx, vz);
    let pick = this.fronts[0];
    let n = 0;
    for (const a of this.fronts) {
      if (speed > RUNNING && Math.cos(a) * vx + Math.sin(a) * vz < -0.3 * speed) continue;
      if (Math.random() * ++n < 1) pick = a;
    }
    return pick;
  }

  /** The gate that serves this direction: one already open, else a new one. Null if there is neither right now. */
  private gateFor(player: number, angle: number, p: THREE.Vector3, sampler: WorldSampler, params: WorldParams): Gate<Host> | null {
    const view = this.cfg.hostSpawnInView ? this.facings[player] : undefined;
    const middle = view ? Math.atan2(view.z, view.x) : angle;
    const arc = view ? this.cfg.hostViewDeg * (Math.PI / 180) : GATE_ARC;
    const open = this.gates.find(p, middle, arc);
    if (open) return open;
    // Too many open already: any will do, except where the direction is a promise
    if (this.gates.full) return view || this.atMachine ? null : this.gates.find(p, middle, Math.PI);
    const spot = this.pickSpot(p, player, angle, FRONT_SPREAD, sampler, params);
    if (!spot) return null;
    const { x, z } = spot;
    const y = Math.max(sampler.groundHeight(x, z, params), params.waterLevel);
    const room = sampler.walls ? 2 * (sampler.walls.distance(x, z) - 1) : Infinity;
    return this.gates.tear(x, y - 0.4, z, p, room, sampler.roofHeight(x, z, params) - y);
  }

  /** Whether a gate can stand at (x, z): level open ground, clear of the stat machine and the Obelisk. */
  private gateFits(x: number, z: number, p: THREE.Vector3, sampler: WorldSampler, params: WorldParams): boolean {
    const { machines, obelisk, exit, cfg } = this;
    if (exit && Math.hypot(x - exit.x, z - exit.z) < cfg.holdRadius) return false;
    for (const m of machines) if (Math.hypot(x - m.x, z - m.z) < cfg.gateMachineRadius) return false;
    if (obelisk) {
      if (Math.hypot(x - obelisk.x, z - obelisk.z) < cfg.gateObeliskRadius) return false;
      const dx = x - p.x;
      const dz = z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const along = ((obelisk.x - p.x) * dx + (obelisk.z - p.z) * dz) / len;
      const aside = Math.abs((obelisk.x - p.x) * dz - (obelisk.z - p.z) * dx) / len;
      if (along > OBELISK_HIDES && along < len && aside < OBELISK_HIDES) return false;
    }
    if (sampler.land?.footing && sampler.land.footing(x, z) !== GROUND) return false;
    if (this.collisions && !this.collisions.isAreaClear(x, z, GATE_CLEAR)) return false;
    const y = sampler.groundHeight(x, z, params);
    if (sampler.roofHeight(x, z, params) - Math.max(y, params.waterLevel) < GATE_ROOF) return false;
    const d = Math.hypot(p.x - x, p.z - z) || 1;
    const ax = ((p.z - z) / d) * cfg.gateWidthMin * 0.5;
    const az = (-(p.x - x) / d) * cfg.gateWidthMin * 0.5;
    return Math.abs(sampler.groundHeight(x + ax, z + az, params) - sampler.groundHeight(x - ax, z - az, params)) < GATE_SLOPE;
  }

  /** Opens and closes the gates and lets everyone in line step out. */
  private runGates(dt: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams): void {
    this.watchMachine(players);
    this.gates.update(dt, players);
    this.bringBack(dt, players, sampler, params);
    for (const g of this.gates.list) {
      if (!g.live || g.closing || g.open < 1 || g.queue.length === 0) continue;
      g.rowWait -= dt;
      if (g.rowWait <= 0) this.stepOut(g, sampler, params);
    }
    this.soundGates(dt, players);
  }

  /** Whoever walks up to the stat machine has the horde come from both sides from then on. */
  private watchMachine(players: readonly THREE.Vector3[]): void {
    const { machines, cfg } = this;
    let by: THREE.Vector3 | null = null;
    let look = 0;
    if (!cfg.hostSpawnInView) {
      for (const m of machines) {
        for (const p of players) {
          if (Math.hypot(p.x - m.x, p.z - m.z) >= cfg.gateMachineNear) continue;
          by = p;
          look = Math.atan2(-m.frontZ, -m.frontX);
        }
      }
    }
    if (by && !this.atMachine) {
      const side = cfg.gateMachineSideDeg * (Math.PI / 180);
      this.sides[0] = look - side;
      this.sides[1] = look + side;
      this.gates.keepOnly(by, this.sides, GATE_ARC, true);
    }
    this.atMachine = by !== null;
  }

  /** Those left behind, and those whose gate had to close, get in line at another, a group at a time. */
  private bringBack(dt: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams): void {
    const { stranded } = this.gates;
    this.returnWait -= dt;
    if (stranded.length === 0 || this.returnWait > 0) return;
    if (this.fronts.length === 0) this.rollFronts();
    const player = Math.floor(Math.random() * players.length);
    const ahead = Math.hypot(this.headX[player], this.headZ[player]) > 2 && !this.atMachine && this.chaseAngle === null;
    const angle = ahead ? Math.atan2(this.headZ[player], this.headX[player]) : this.rollDirection(player, false);
    const gate = this.gateFor(player, angle, players[player], sampler, params);
    if (!gate) {
      this.blockView();
      this.returnWait = VIEW_RETRY_SEC;
      return;
    }
    // Many at once share the gates rather than wait for each other
    const n = Math.min(stranded.length, Math.max(this.rollSize(), Math.ceil(stranded.length / 3)));
    for (let i = 0; i < n; i++) gate.queue.push(stranded.pop()!);
    this.gates.joined(gate, n);
  }

  /** The next row walks out, as many side by side as fit. */
  private stepOut(g: Gate<Host>, sampler: WorldSampler, params: WorldParams): void {
    const def = HOST_TYPES[g.queue[0].type];
    const gap = def.radius * 2 * this.cfg.hostSpacing;
    const row = Math.min(g.queue.length, 1 + Math.floor(Math.max(0, g.width - def.radius * 2) / gap));
    for (let i = 0; i < row && this.hosts.length < CAPACITY; i++) {
      const h = g.queue.shift()!;
      const side = (i - (row - 1) / 2) * gap;
      const back = GATE_BEHIND + Math.random() * GATE_RAGGED;
      this.stand(h, g.x + g.nz * side - g.nx * back, g.z - g.nx * side - g.nz * back, sampler, params);
      h.fall = 0;
      h.emerge = back + GATE_OUT;
      h.outX = g.nx;
      h.outZ = g.nz;
      h.yaw = Math.atan2(g.nx, g.nz);
    }
    g.rowWait = gap / this.cfg[def.speed];
  }

  /**
   * One gate at a time is heard at full volume, the others that open meanwhile more quietly, but none is silent. Those
   * behind the player go first: they cannot be seen.
   */
  private soundGates(dt: number, players: readonly THREE.Vector3[]): void {
    this.tearWait -= dt;
    let loud: Gate<Host> | null = null;
    let least = Infinity;
    if (this.tearWait <= 0) {
      for (const g of this.gates.list) {
        if (!g.news) continue;
        const f = this.facings[0];
        const dx = g.x - players[0].x;
        const dz = g.z - players[0].z;
        const d = Math.hypot(dx, dz) || 1;
        const rank = d + (f && (dx * f.x + dz * f.z) / d > VIEW_COS ? 1000 : 0);
        if (rank >= least) continue;
        least = rank;
        loud = g;
      }
      if (loud) this.tearWait = this.cfg.gateTearGap;
    }
    for (const g of this.gates.list) {
      if (!g.news) continue;
      g.news = false;
      audioBus.emit(g === loud ? 'gate:tear' : 'gate:tear_quiet', { position: { x: g.x, y: g.y + 4, z: g.z } });
    }
  }

  private blockView(): void {
    this.viewRetry = VIEW_RETRY_SEC;
    this.viewBlocked += VIEW_RETRY_SEC;
  }

  /** The direction closest to where the player looks. */
  private frontAhead(player: number): number {
    const f = this.facings[player];
    let best = this.fronts[0];
    if (!f) return best;
    let bestDot = -Infinity;
    for (const a of this.fronts) {
      const dot = Math.cos(a) * f.x + Math.sin(a) * f.z;
      if (dot <= bestDot) continue;
      bestDot = dot;
      best = a;
    }
    return best;
  }

  /** New directions for the groups: spread over the circle, except for one open side. */
  private rollFronts(): void {
    const { hostFronts, hostFrontGapDeg, hostFrontSec, chaseSideDeg, chaseFrontSec } = this.cfg;
    this.chasing = this.chaseAngle !== null;
    if (this.chaseAngle !== null) {
      const side = chaseSideDeg * (Math.PI / 180);
      this.fronts.length = 0;
      this.fronts.push(this.chaseAngle, this.chaseAngle - side, this.chaseAngle + side);
      this.frontTimer = chaseFrontSec;
      this.keepFronts();
      return;
    }
    if (this.opening && this.facings[0]) {
      const look = Math.atan2(this.facings[0].z, this.facings[0].x);
      const side = this.cfg.openingSideDeg * (Math.PI / 180);
      this.fronts.length = 0;
      this.fronts.push(look - side, look + side);
      this.frontTimer = this.cfg.openingFrontSec;
      this.keepFronts();
      return;
    }
    const n = Math.max(1, Math.round(hostFronts));
    const arc = Math.PI * 2 - Math.max(0, Math.min(300, hostFrontGapDeg)) * (Math.PI / 180);
    // The middle one lies about where the player looks, which leaves the open side behind them
    const f = this.facings[0];
    const ahead = f ? Math.atan2(f.z, f.x) + (Math.random() * 2 - 1) * AHEAD_JITTER : Math.random() * Math.PI * 2;
    const start = n === 1 ? ahead : ahead - (arc * Math.floor(n / 2)) / (n - 1);
    this.fronts.length = 0;
    for (let i = 0; i < n; i++) this.fronts.push(start + (n === 1 ? 0 : (arc * i) / (n - 1)));
    this.frontTimer = hostFrontSec * (0.75 + Math.random() * 0.5);
    this.keepFronts();
  }

  /** Gates off the new directions close. */
  private keepFronts(): void {
    if (this.lastX.length > 0 && !this.atMachine) {
      this.spot.x = this.lastX[0];
      this.spot.z = this.lastZ[0];
      this.gates.keepOnly(this.spot, this.fronts, GATE_ARC, false);
    }
  }

  /** True if the player could see something rise at (x, z): in view, with no rock or hill in between. */
  private inSight(p: THREE.Vector3, player: number, x: number, z: number, sampler: WorldSampler, params: WorldParams): boolean {
    const f = this.facings[player];
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    if (f && dx * f.x + dz * f.z < d * VIEW_COS) return false;
    if (sampler.walls && sampler.walls.blocker(p.x, p.z, x, z, 0) >= 0) return false;
    const top = sampler.groundHeight(x, z, params) + HOST_HEIGHT;
    for (let i = 1; i < SIGHT_STEPS; i++) {
      const k = i / SIGHT_STEPS;
      if (sampler.groundHeight(p.x + dx * k, p.z + dz * k, params) > p.y + (top - p.y) * k) return false;
    }
    return true;
  }

  /**
   * Open ground on the spawn ring, out of sight or far away. With `hostSpawnInView` always ahead of where the player
   * looks, or null if nothing is open there. Someone who keeps staring at a wall gets them from further and further
   * around it, or that would stop the horde. Otherwise within `spread` radians of `angle`, or more if nothing is open there,
   * and null if nothing is at all. The returned object is reused.
   */
  private pickSpot(p: THREE.Vector3, player: number, angle: number, spread: number, sampler: WorldSampler, params: WorldParams): { x: number; z: number } | null {
    const { hostSpawnMin, hostSpawnMax, hostSpawnSeen, hostViewDeg, hostViewDepth } = this.cfg;
    const view = this.cfg.hostSpawnInView ? this.facings[player] : undefined;
    const middle = view ? Math.atan2(view.z, view.x) : angle;
    const inView = hostViewDeg * (Math.PI / 180);
    const half = Math.min(Math.PI, inView + Math.max(0, this.viewBlocked - this.cfg.hostViewWait) * VIEW_OPENS);
    const tries = sampler.routes ? MAZE_SPAWN_TRIES : SPAWN_TRIES;
    for (let i = 0; i < tries; i++) {
      // Without a view to keep to it widens with every failed try, or a wall straight ahead would leave no choice
      const a = middle + (Math.random() * 2 - 1) * (view ? half : Math.min(Math.PI, spread * (1 + i * 0.35) + this.viewBlocked * VIEW_OPENS));
      let d = hostSpawnMin + Math.random() * (hostSpawnMax - hostSpawnMin);
      this.spot.x = p.x + Math.cos(a) * d;
      this.spot.z = p.z + Math.sin(a) * d;
      if (d < hostSpawnSeen && this.inSight(p, player, this.spot.x, this.spot.z, sampler, params)) {
        d = hostSpawnSeen + (view ? Math.random() * hostViewDepth : 0);
        this.spot.x = p.x + Math.cos(a) * d;
        this.spot.z = p.z + Math.sin(a) * d;
      }
      if (this.cfg.hostGates && !this.gateFits(this.spot.x, this.spot.z, p, sampler, params)) continue;
      if (!sampler.walls) return this.spot;
      if (sampler.walls.distance(this.spot.x, this.spot.z) <= WALL_GAP * 2) continue;
      // In a maze, next door can be a long way round
      if (!sampler.routes || sampler.routes.length(player, p.x, p.z, this.spot.x, this.spot.z) < hostSpawnMax * MAX_DETOUR) {
        if (!view || Math.abs(a - middle) <= inView) this.viewBlocked = 0;
        return this.spot;
      }
    }
    return null;
  }

  private add(type: number, x: number, z: number, sampler: WorldSampler, params: WorldParams): void {
    if (this.alive >= MAX_HOSTS || this.hosts.length >= CAPACITY) return;
    if (sampler.walls && sampler.walls.distance(x, z) < WALL_GAP) return;
    this.stand(this.make(type), x, z, sampler, params);
    this.alive++;
  }

  /** Puts one into the field, at rest. */
  private stand(h: Host, x: number, z: number, sampler: WorldSampler, params: WorldParams): void {
    h.x = h.markX = x;
    h.z = h.markZ = z;
    h.y = Math.max(sampler.groundHeight(x, z, params), params.waterLevel);
    h.out = false;
    h.lie = 0;
    h.lieSlope = 0;
    h.shockIn = 0;
    h.down = 0;
    h.slideX = 0;
    h.slideZ = 0;
    h.drift = 0;
    h.wall = -1;
    h.lastWall = -1;
    h.sideTime = 0;
    h.bumps = 0;
    this.hosts.push(h);
  }

  /** A new one, not in the field yet. */
  private make(type: number): Host {
    const h = this.spare.pop() ?? ({} as Host);
    h.type = type;
    h.yaw = Math.random() * Math.PI * 2;
    h.phase = Math.random() * 100;
    h.pace = 0.88 + Math.random() * 0.24;
    h.size = 0.93 + Math.random() * 0.14;
    h.hp = this.cfg[HOST_TYPES[type].health] * this.healthMult;
    h.alive = true;
    h.fall = 1;
    h.lie = 0;
    h.lieX = 0;
    h.lieZ = 1;
    h.lieSlope = 0;
    h.stagger = 0;
    h.shockIn = 0;
    h.down = 0;
    h.slideX = 0;
    h.slideZ = 0;
    h.bowl = 0;
    h.clothTime = 0;
    h.sideX = 0;
    h.sideZ = 0;
    h.sideTime = 0;
    h.sideSign = 1;
    h.bumps = 0;
    h.bumpAge = 0;
    h.markTime = Math.random() * STUCK_SEC;
    h.drift = 0;
    h.wade = 0;
    h.distSq = 0;
    h.wall = -1;
    h.lastWall = -1;
    h.wallSide = 1;
    h.shot = 0;
    h.faith = -1;
    h.faithLeft = 0;
    h.hitWait = 0;
    h.hurtWait = 0;
    h.prey = null;
    h.fire = 0;
    h.fireWait = 0;
    h.emerge = 0;
    h.out = false;
    return h;
  }

  // --- Being shot ---

  public trace(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, shot: number, width: number): number {
    this.traced = null;
    const flat = dir.x * dir.x + dir.z * dir.z;
    if (flat < 1e-6) return Infinity;
    let best = maxDist;
    for (const h of this.hosts) {
      if (!h.alive || h.shot === shot) continue;
      const def = HOST_TYPES[h.type];
      const r = def.radius * 1.1 + width;
      // Lying down it is as long as it was tall: one shape at the middle, one at each end, up to its raised head
      const lying = h.lie > LYING;
      const top = HOST_HEIGHT * def.height * h.size * (lying ? LYING_TOP : 1 - h.fall * 0.85);
      const reach = lying ? Math.max(0, (HOST_HEIGHT * LYING_LENGTH * def.height * h.size) / 2 - def.radius) : 0;
      for (let end = lying ? -1 : 0; end <= (lying ? 1 : 0); end++) {
        const rx = origin.x - h.x - h.lieX * reach * end;
        const rz = origin.z - h.z - h.lieZ * reach * end;
        const b = rx * dir.x + rz * dir.z;
        const disc = b * b - flat * (rx * rx + rz * rz - r * r);
        if (disc < 0) continue;
        const root = Math.sqrt(disc);
        const out = (-b + root) / flat;
        if (out < 0) continue;
        const t = Math.max(0, (-b - root) / flat);
        if (t >= best) continue;
        const base = h.y + h.lieSlope * reach * end;
        const y0 = origin.y + dir.y * t - base;
        const y1 = origin.y + dir.y * out - base;
        if (Math.max(y0, y1) < 0 || Math.min(y0, y1) > top) continue;
        best = t;
        this.traced = h;
      }
    }
    return this.traced ? best : Infinity;
  }

  public strike(damage: number, shot: number): number {
    const h = this.traced;
    if (!h) return -1;
    h.shot = shot;
    h.hp -= damage;
    h.stagger = 1;
    if (h.hp > 0) {
      audioBus.emit('enemy:hit', { position: { x: h.x, y: h.y + 1.5, z: h.z } });
      return -1;
    }
    this.kill(h);
    return -h.hp;
  }

  /** Health one of this type has when it appears now. */
  public healthOf(type: number): number {
    return this.cfg[HOST_TYPES[type].health] * this.healthMult;
  }

  /**
   * Damages the closest one within `radius` that is not marked with `shot` yet, never one standing exactly at (x, z)
   * and never one that changed sides. `inSight`: nothing solid may be in between. Leaves its place in `struckAt`.
   * Returns 1 if that killed it, 0 if not, and -1 if there was nobody.
   */
  public hitNearest(x: number, y: number, z: number, radius: number, damage: number, shot: number, inSight: boolean): number {
    let best: Host | null = null;
    let bestSq = radius * radius;
    for (const h of this.hosts) {
      if (!h.alive || h.shot === shot || h.faith >= 0) continue;
      const dSq = (h.x - x) ** 2 + (h.z - z) ** 2;
      if (dSq >= bestSq || dSq === 0 || (inSight && this.blocked(x, y, z, h))) continue;
      best = h;
      bestSq = dSq;
    }
    if (!best) return -1;
    this.struckAt.x = best.x;
    this.struckAt.y = best.y;
    this.struckAt.z = best.z;
    this.traced = best;
    return this.strike(damage, shot) >= 0 ? 1 : 0;
  }

  /** Something solid stands between a body at (x, y, z) and this Host. */
  private blocked(x: number, y: number, z: number, h: Host): boolean {
    if (!this.collisions) return false;
    this.rayFrom.set(x, y + 1.3, z);
    this.rayDir.set(h.x - x, h.y - y, h.z - z);
    const d = this.rayDir.length();
    return this.collisions.raycast(this.rayFrom, this.rayDir.divideScalar(d), d) !== null;
  }

  /** Damages everyone within `radius`. Returns the kills. */
  public hitArea(x: number, z: number, radius: number, damage: number): number {
    let kills = 0;
    for (const h of this.hosts) {
      if (!h.alive) continue;
      const r = radius + HOST_TYPES[h.type].radius;
      if ((h.x - x) ** 2 + (h.z - z) ** 2 > r * r) continue;
      h.hp -= damage;
      h.stagger = 1;
      if (h.hp > 0) continue;
      this.kill(h);
      kills++;
    }
    return kills;
  }

  /** Pushes back everyone within `range` and at least `cone` (cosine) towards (dx, dz). Returns how many. */
  public shove(x: number, z: number, dx: number, dz: number, cone: number, range: number, push: number): number {
    let count = 0;
    for (const h of this.hosts) {
      if (!h.alive) continue;
      const hx = h.x - x;
      const hz = h.z - z;
      const d = Math.hypot(hx, hz) || 1e-3;
      if (d > range + HOST_TYPES[h.type].radius || hx * dx + hz * dz < d * cone) continue;
      h.slideX = (hx / d) * push;
      h.slideZ = (hz / d) * push;
      h.stagger = 1;
      count++;
    }
    return count;
  }

  /** Whether at least `count` Hosts stand within `radius` of (x, z). */
  public crowdAt(x: number, z: number, radius: number, count: number): boolean {
    let left = count;
    for (const h of this.hosts) {
      if (h.alive && h.faith < 0 && (h.x - x) ** 2 + (h.z - z) ** 2 < radius * radius && --left <= 0) return true;
    }
    return false;
  }

  /**
   * Have a Little Faith: those within `range` and `cone` (cosine) towards (dx, dz) change sides, nearest first, for as
   * long as `player` has fewer than `faithMax`. Returns how many.
   */
  public recruit(player: number, x: number, z: number, dx: number, dz: number, cone: number, range: number): number {
    let room = this.cfg.faithMax;
    for (const h of this.hosts) if (h.alive && h.faith === player) room--;
    let count = 0;
    // The list is sorted nearest first
    for (const h of this.hosts) {
      if (count >= room) break;
      if (!h.alive || h.faith >= 0) continue;
      const hx = h.x - x;
      const hz = h.z - z;
      const d = Math.hypot(hx, hz) || 1e-3;
      if (d > range + HOST_TYPES[h.type].radius || hx * dx + hz * dz < d * cone) continue;
      this.convert(h, player);
      count++;
    }
    return count;
  }

  /**
   * Follow Me: burns everyone in `area` who has not burned lately. Returns the kills. With `spreads` they keep running
   * instead, light those they touch, and take the damage once they burn out.
   */
  public burn(player: number, area: FireArea, spreads: boolean): number {
    const { cfg } = this;
    let kills = 0;
    for (const h of this.hosts) {
      if (!h.alive || h.fire > 0 || h.fireWait > 0 || !area.touches(h.x, h.y, h.z, HOST_TYPES[h.type].radius)) continue;
      if (spreads) {
        this.ignite(h, player, cfg.followJumps);
        continue;
      }
      h.fireWait = cfg.followAgain;
      h.hp -= cfg.followDamage;
      h.stagger = 1;
      if (h.hp > 0) continue;
      this.kill(h);
      kills++;
    }
    return kills;
  }

  private ignite(h: Host, player: number, jumps: number): void {
    h.fire = this.cfg.followSpreadSec;
    h.fireOwner = player;
    h.fireJumps = jumps;
    this.burning = true;
  }

  /** Burning Hosts light those they touch, as long as fewer than `followSpreadMax` burn for that player. */
  private spreadFire(dt: number): void {
    const { cfg, hosts } = this;
    this.burning = false;
    this.fireCount.fill(0);
    for (const h of hosts) if (h.alive && h.fire > 0) this.fireCount[h.fireOwner] = (this.fireCount[h.fireOwner] ?? 0) + 1;
    for (const h of hosts) {
      if (!h.alive || h.fire <= 0) continue;
      this.burning = true;
      if (Math.random() < FIRE_FLAMES * dt) this.onFlame?.(h.x, h.y + HOST_HEIGHT * HOST_TYPES[h.type].height * (0.3 + Math.random() * 0.6), h.z);
      h.fire -= dt;
      if (h.fire <= 0) {
        h.fire = 0;
        h.fireWait = cfg.followAgain;
        h.hp -= cfg.followDamage;
        h.stagger = 1;
        if (h.hp <= 0) {
          this.kill(h);
          this.onPowerKill?.(h.fireOwner, 'followMe');
        }
        continue;
      }
      if (h.fireJumps <= 0) continue;
      const reach = HOST_TYPES[h.type].radius;
      for (const o of hosts) {
        if (this.fireCount[h.fireOwner] >= cfg.followSpreadMax) break;
        if (!o.alive || o.fire > 0 || o.fireWait > 0) continue;
        const r = (reach + HOST_TYPES[o.type].radius) * cfg.hostSpacing + FIRE_GAP;
        if ((o.x - h.x) ** 2 + (o.z - h.z) ** 2 > r * r || Math.abs(o.y - h.y) > HOST_HEIGHT) continue;
        this.ignite(o, h.fireOwner, h.fireJumps - 1);
        this.fireCount[h.fireOwner]++;
      }
    }
  }

  private convert(h: Host, player: number): void {
    h.faith = player;
    h.faithLeft = this.cfg.faithSec;
    h.hp = this.cfg[HOST_TYPES[h.type].health] * this.healthMult;
    h.hitWait = 0;
    h.hurtWait = 0;
    h.prey = null;
    h.wall = -1;
    audioBus.emit('power:faith', { position: { x: h.x, y: h.y + 1.5, z: h.z } });
  }

  /** The nearest Host still in the horde that `h` can go after. */
  private findPrey(h: Host): Host | null {
    let best: Host | null = null;
    let bestD = this.cfg.faithSeek ** 2;
    for (const o of this.hosts) {
      if (!o.alive || o.faith >= 0) continue;
      const d = (o.x - h.x) ** 2 + (o.z - h.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** The convert that draws `h` away from the player, if one is near enough. */
  private nearestConvert(h: Host): Host | null {
    let best: Host | null = null;
    let bestD = this.cfg.faithLure ** 2;
    for (const o of this.converts) {
      const d = (o.x - h.x) ** 2 + (o.z - h.z) ** 2;
      if (o.alive && d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** Converts and the horde trade blows. The horde hurts them the way it hurts a player: by touch, more the more there are. */
  private fight(dt: number): void {
    const { cfg, converts } = this;
    // Those won over in here join next frame
    for (let i = 0, n = converts.length; i < n; i++) {
      const h = converts[i];
      h.hitWait -= dt;
      h.hurtWait -= dt;
      if (!h.alive || (h.hitWait > 0 && h.hurtWait > 0)) continue;
      const def = HOST_TYPES[h.type];
      let touching = 0;
      let strongest = 0;
      let foe: Host | null = null;
      let foeD = Infinity;
      for (const o of this.hosts) {
        if (!o.alive || o.faith >= 0 || o.down > 0 || o.fall > 0.5) continue;
        const reach = (def.radius + HOST_TYPES[o.type].radius) * cfg.hostSpacing + FIGHT_REACH;
        const d = (o.x - h.x) ** 2 + (o.z - h.z) ** 2;
        if (d > reach * reach) continue;
        touching++;
        strongest = Math.max(strongest, cfg[HOST_TYPES[o.type].damage]);
        if (d < foeD) {
          foeD = d;
          foe = o;
        }
      }
      if (!foe) continue;
      const player = h.faith;
      if (h.hurtWait <= 0) {
        h.hurtWait = cfg.contactInterval;
        h.hp -= contactDamage(cfg, strongest * this.damageMult, touching) * cfg.faithHurt;
        h.stagger = 0.6;
        if (h.hp <= 0) {
          this.kill(h);
          this.onPowerKill?.(player, 'haveFaith');
          if (this.faithSpreads[player]) this.convert(foe, player);
          continue;
        }
      }
      if (h.hitWait <= 0 && h.down <= 0 && h.fall <= 0.5) {
        h.hitWait = cfg.faithHitSec;
        foe.hp -= cfg.faithDamage;
        foe.stagger = 1;
        if (foe.hp <= 0) {
          this.kill(foe);
          this.onPowerKill?.(player, 'haveFaith');
        }
      }
    }
  }

  /**
   * Knocks over everyone within `radius`, spreading outwards. They do no harm until they are back up. Returns how many.
   * `onlyStanding` leaves those already down alone, for calls repeated every frame.
   * `bowl`: those thrown knock over whoever they hit, for that many seconds.
   */
  public knockDown(x: number, z: number, radius: number, push: number, seconds: number, onlyStanding = false, bowl = 0): number {
    let count = 0;
    if (radius <= 0 || seconds <= 0) return count;
    for (const h of this.hosts) {
      if (!h.alive || (onlyStanding && h.down > 0)) continue;
      const dx = h.x - x;
      const dz = h.z - z;
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d > radius) continue;
      const v = push * (1 - (d / radius) * 0.6);
      h.slideX = (dx / d) * v;
      h.slideZ = (dz / d) * v;
      h.shockIn = Math.max(1e-3, d / SHOCK_SPEED);
      h.bowl = bowl;
      h.down = seconds * (0.85 + Math.random() * 0.3);
      count++;
    }
    return count;
  }

  private kill(h: Host): void {
    h.alive = false;
    // From here on `fall` is only the cloth. A body on the ground goes flat where it lies
    h.fall = Math.max(0, h.fall - h.lie);
    h.clothTime = 0;
    this.alive--;
    this.cloth++;
    this.onKilled?.(h.x, h.y, h.z, HOST_TYPES[h.type].id);
  }

  // --- Every frame ---

  public update(dt: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld): void {
    const t0 = performance.now();
    this.frame++;
    this.collisions = collisions;
    this.trackPlayers(dt, players);
    this.runGates(dt, players, sampler, params);
    this.buildGrid();
    this.returnSpot.age += dt;
    const touching = this.walk(dt, players, sampler, params, collisions);
    if (this.converts.length > 0) this.fight(dt);
    if (this.burning) this.spreadFire(dt);
    if (touching) this.touch(players);
    this.moan(dt, players);
    this.draw(dt);
    this.lastCpuMs = performance.now() - t0;
  }

  private trackPlayers(dt: number, players: readonly THREE.Vector3[]): void {
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (this.lastX.length <= i) {
        this.lastX[i] = p.x;
        this.lastZ[i] = p.z;
        this.headX[i] = 0;
        this.headZ[i] = 0;
        this.contactTimers[i] = 0;
      }
      this.contactTimers[i] -= dt;
      const k = 1 - Math.exp(-2 * dt);
      const inv = dt > 0 ? 1 / dt : 0;
      this.headX[i] += ((p.x - this.lastX[i]) * inv - this.headX[i]) * k;
      this.headZ[i] += ((p.z - this.lastZ[i]) * inv - this.headZ[i]) * k;
      this.lastX[i] = p.x;
      this.lastZ[i] = p.z;
    }
  }

  private cellSize(): number {
    return Math.max(1, MAX_RADIUS * 2 * this.cfg.hostSpacing);
  }

  private buildGrid(): void {
    const inv = 1 / this.cellSize();
    this.gridHead.fill(-1);
    this.converts.length = 0;
    for (let i = 0; i < this.hosts.length; i++) {
      const h = this.hosts[i];
      if (!h.alive) continue;
      const cell = hash(Math.floor(h.x * inv), Math.floor(h.z * inv));
      this.gridNext[i] = this.gridHead[cell];
      this.gridHead[cell] = i;
      if (h.faith >= 0) this.converts.push(h);
    }
  }

  private nearestPlayer(h: Host, players: readonly THREE.Vector3[]): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < players.length; i++) {
      const d = (players[i].x - h.x) ** 2 + (players[i].z - h.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Too far behind to matter: comes back ahead of the player, a group at a time. */
  private recycle(h: Host, player: number, p: THREE.Vector3, sampler: WorldSampler, params: WorldParams): void {
    if (this.cfg.hostGates) {
      // `draw` takes it out of the field. Fire has to burn out first
      if (h.fire > 0) return;
      h.out = true;
      this.gates.stranded.push(h);
      return;
    }
    const r = this.returnSpot;
    if (r.uses <= 0 || r.age > 2) {
      const moving = Math.hypot(this.headX[player], this.headZ[player]) > 2;
      if (this.viewRetry > 0) return;
      const s = this.pickSpot(p, player, moving ? Math.atan2(this.headZ[player], this.headX[player]) : 0, moving ? 1.1 : Math.PI, sampler, params);
      // Nowhere to come back to yet: it keeps walking
      if (!s) {
        this.blockView();
        return;
      }
      r.x = s.x;
      r.z = s.z;
      r.uses = this.rollSize();
      r.age = 0;
    }
    r.uses--;
    h.x = r.x + (Math.random() - 0.5) * 7;
    h.z = r.z + (Math.random() - 0.5) * 7;
    h.fall = 1;
    h.lie = 0;
    h.lieSlope = 0;
    h.shockIn = 0;
    h.down = 0;
    h.wall = -1;
    h.lastWall = -1;
    h.sideTime = 0;
    h.bumps = 0;
  }

  /** Moves everyone. Returns true if anyone is close enough to a player to matter for contact. */
  private walk(dt: number, players: readonly THREE.Vector3[], sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld): boolean {
    const { cfg, hosts, pushed } = this;
    const inv = 1 / this.cellSize();
    const leashSq = cfg.hostRecycleDistance ** 2;
    const turn = 1 - Math.exp(-5 * dt);
    const settle = 1 - Math.exp(-14 * dt);
    let close = false;

    for (let i = 0; i < hosts.length; i++) {
      const h = hosts[i];
      if (h.stagger > 0) h.stagger = Math.max(0, h.stagger - dt / STAGGER_SEC);
      if (!h.alive) {
        h.fall = Math.min(1, h.fall + dt / FALL_SEC);
        // Too much cloth about: it all sinks sooner
        h.clothTime += this.cloth > MAX_CLOTH ? dt * 8 : dt;
        const near = players[this.nearestPlayer(h, players)];
        h.distSq = (near.x - h.x) ** 2 + (near.z - h.z) ** 2;
        continue;
      }
      if (h.fireWait > 0) h.fireWait -= dt;
      if (h.shockIn > 0) h.shockIn -= dt;
      const fromX = h.x;
      const fromZ = h.z;
      const down = h.down > 0 && h.shockIn <= 0;
      if (down) {
        h.down -= dt;
        if (h.fall < KNOCK_FALL) h.fall = Math.min(KNOCK_FALL, h.fall + dt / KNOCK_FALL_SEC);
        // Over the way it was thrown. One already on the ground stays as it lies
        const push = Math.hypot(h.slideX, h.slideZ);
        if (h.lie === 0) {
          h.lieX = push > 0 ? h.slideX / push : -Math.sin(h.yaw);
          h.lieZ = push > 0 ? h.slideZ / push : -Math.cos(h.yaw);
        }
        h.lie = Math.min(KNOCK_FALL, h.lie + dt / KNOCK_FALL_SEC);
        h.markTime = 0;
        h.markX = h.x;
        h.markZ = h.z;
      } else if (h.fall > 0) {
        h.fall = Math.max(0, h.fall - dt / RISE_SEC);
        h.lie = Math.min(h.fall, Math.max(0, h.lie - dt / RISE_SEC));
      }
      // Thrown or shoved
      if (h.shockIn <= 0 && (h.slideX !== 0 || h.slideZ !== 0)) {
        h.x += h.slideX * dt;
        h.z += h.slideZ * dt;
        const keep = Math.exp(-SLIDE_DRAG * dt);
        const stopped = Math.abs(h.slideX) + Math.abs(h.slideZ) < 0.2;
        h.slideX = stopped ? 0 : h.slideX * keep;
        h.slideZ = stopped ? 0 : h.slideZ * keep;
        if (stopped) h.bowl = 0;
      }

      if (h.faith >= 0) {
        h.faithLeft -= dt;
        if (h.faithLeft <= 0) {
          this.kill(h);
          this.onPowerKill?.(h.faith, 'haveFaith');
          continue;
        }
      }

      const def = HOST_TYPES[h.type];
      const pi = this.nearestPlayer(h, players);
      const p = players[pi];
      let dx = p.x - h.x;
      let dz = p.z - h.z;
      if (h.faith < 0 && dx * dx + dz * dz > leashSq) {
        this.recycle(h, pi, p, sampler, params);
        if (h.out) continue;
        dx = p.x - h.x;
        dz = p.z - h.z;
      }
      const dist = Math.hypot(dx, dz) || 1e-3;
      h.distSq = dist * dist;
      if (h.emerge > 0) {
        // Straight out of the gate, whatever is around
        if (!down) {
          const step = cfg[def.speed] * h.pace * dt;
          h.x += h.outX * step;
          h.z += h.outZ * step;
          h.y = Math.max(sampler.groundHeight(h.x, h.z, params), params.waterLevel - cfg.hostWadeDepth);
          h.emerge -= step;
          continue;
        }
        h.emerge = 0;
      }
      let dirX = dx / dist;
      let dirZ = dz / dist;

      // Have a Little Faith: converts go after the horde, and the horde near them goes after them instead of the player
      let pace = 1;
      let bait: Host | null = null;
      if (h.faith >= 0) {
        if (!h.prey || !h.prey.alive || h.prey.faith >= 0 || (this.frame + i) % PREY_FRAMES === 0) h.prey = this.findPrey(h);
        bait = h.prey;
        pace = !bait && dist < FOLLOW_DIST ? 0 : cfg.faithSpeed;
      } else if (this.converts.length > 0) bait = this.nearestConvert(h);
      if (bait) {
        const bx = bait.x - h.x;
        const bz = bait.z - h.z;
        const bd = Math.hypot(bx, bz) || 1e-3;
        dirX = bx / bd;
        dirZ = bz / bd;
      }

      // Someone who stopped to look at something gets the time to notice them
      if (this.opening && h.faith < 0 && dist < cfg.openingUnseenRange) {
        const f = this.facings[pi];
        if (f && -(dx * f.x + dz * f.z) < dist * VIEW_COS) pace *= cfg.openingUnseenPace;
      }

      // Around rock walls, keeping to one side until the way is clear
      if (sampler.walls && !bait) {
        if ((this.frame + i) % WALL_CHECK_FRAMES === 0) {
          const wall = sampler.routes?.climbs(h.x, h.z, p.x, p.z) ? 0 : sampler.walls.blocker(h.x, h.z, p.x, p.z, WALL_GAP);
          h.wall = wall;
          if (wall >= 0 && wall !== h.lastWall) {
            h.lastWall = wall;
            h.wallSide = sampler.walls.shorterSide(wall, h.x, h.z, p.x, p.z);
          }
        }
        const along = h.wall < 0 ? null : sampler.routes ? sampler.routes.toward(pi, p.x, p.z, h.x, h.z) : sampler.walls.alongWall(h.wall, h.wallSide, h.x, h.z, WALL_FOLLOW_GAP);
        if (along) {
          const l = Math.hypot(along.x, along.z) || 1;
          dirX = along.x / l;
          dirZ = along.z / l;
        }
      }
      // Around a building or tree it just walked into
      h.bumpAge += dt;
      if (h.bumpAge > 5) h.bumps = 0;
      if (h.sideTime > 0) {
        h.sideTime -= dt;
        dirX = h.sideX;
        dirZ = h.sideZ;
      }

      // Elbow room: this is what makes a crowd of figures instead of one pale lump.
      // Whoever has someone right in front waits, so the ones behind queue up rather than squeeze in
      let sepX = 0;
      let sepZ = 0;
      let blocked = 0;
      const cx = Math.floor(h.x * inv);
      const cz = Math.floor(h.z * inv);
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let j = this.gridHead[hash(cx + ox, cz + oz)]; j !== -1; j = this.gridNext[j]) {
            if (j === i) continue;
            const o = hosts[j];
            const ex = h.x - o.x + (h.phase - o.phase) * 1e-4;
            const ez = h.z - o.z;
            const room = (def.radius + HOST_TYPES[o.type].radius) * cfg.hostSpacing;
            const dSq = ex * ex + ez * ez;
            if (dSq >= room * room || dSq < 1e-12) continue;
            const d = Math.sqrt(dSq);
            // Skittles: only those ahead of it go down, thrown on with what is left of the speed
            if (h.bowl > 0 && h.shockIn <= 0 && o.alive && o.down <= 0 && -(ex * h.slideX + ez * h.slideZ) > 0) {
              o.down = h.bowl * (0.85 + Math.random() * 0.3);
              o.shockIn = 0;
              o.slideX = h.slideX * BOWL_KEEP;
              o.slideZ = h.slideZ * BOWL_KEEP;
              o.bowl = h.bowl;
            }
            const squeeze = 1 - d / room;
            sepX += (ex / d) * squeeze;
            sepZ += (ez / d) * squeeze;
            if (-(ex * dirX + ez * dirZ) > d * 0.35) blocked = Math.max(blocked, squeeze);
          }
        }
      }

      const speed = cfg[def.speed] * h.pace * pace * (down || h.fall > 0.5 ? 0 : 1 - h.fall) * (1 - h.stagger * 0.8) * (1 - h.wade * cfg.hostWadeSlow);
      // Far from the player they always keep shuffling, so one that is stuck never holds up a whole group
      const queue = Math.min(dist < QUEUE_RANGE ? 1 : 0.5, blocked * QUEUE_STRENGTH);
      const step = speed * (1 - queue) * dt;
      h.x += dirX * step;
      h.z += dirZ * step;
      const sepLen = Math.hypot(sepX, sepZ);
      if (sepLen > 1e-4 && !down) {
        const move = (Math.min(1, sepLen * 2) * cfg[def.speed] * dt) / sepLen;
        h.x += sepX * move;
        h.z += sepZ * move;
      }

      h.markTime += dt;
      if (h.markTime > STUCK_SEC) {
        if (dist > 10 && Math.hypot(h.x - h.markX, h.z - h.markZ) < STUCK_DIST) h.drift = UNSTUCK_SEC;
        h.markX = h.x;
        h.markZ = h.z;
        h.markTime = 0;
      }
      if (h.drift > 0) {
        h.drift -= dt;
        h.sideTime = 0;
      } else if (collisions.pushOut(h.x, h.z, def.radius, h.y + 0.6, pushed)) {
        h.x = pushed.x;
        h.z = pushed.z;
        const into = -(dirX * pushed.nx + dirZ * pushed.nz);
        if (into > 0.55) {
          // Along the face, first on the side already leaning towards the player, then sticking to that side
          if (h.bumps === 0) h.sideSign = dirX * -pushed.nz + dirZ * pushed.nx >= 0 ? 1 : -1;
          h.sideX = -pushed.nz * h.sideSign;
          h.sideZ = pushed.nx * h.sideSign;
          h.bumps++;
          h.bumpAge = 0;
          h.sideTime = SIDESTEP_SEC * Math.min(5, h.bumps);
        }
      }
      if (sampler.walls) {
        const d = sampler.walls.distance(h.x, h.z);
        if (d < WALL_GAP * 0.6) {
          const n = sampler.walls.away(h.x, h.z);
          h.x += n.x * (WALL_GAP * 0.6 - d);
          h.z += n.z * (WALL_GAP * 0.6 - d);
          // Wedged in a gully: out to open ground first
          const open = sampler.walls.toOpenGround(h.x, h.z);
          h.sideX = open.x;
          h.sideZ = open.z;
          h.sideTime = SIDESTEP_SEC;
        }
      }

      // Along the wall of a trench, never up. One wedged in a corner far from the player gets out after all
      if (sampler.routes && !(h.drift > 0 && dist > CLIMB_OUT_DIST) && !sampler.routes.canStep(fromX, fromZ, h.x, h.z)) {
        const to = sampler.routes.slide(fromX, fromZ, h.x, h.z);
        h.x = to.x;
        h.z = to.z;
      }

      // Never inside the player's body, or the view fills with cloth
      dx = p.x - h.x;
      dz = p.z - h.z;
      const now = Math.hypot(dx, dz) || 1e-3;
      const min = def.radius + PLAYER_RADIUS;
      if (!down && now < min && Math.abs(p.y - 1.5 - h.y) < TOUCH_HEIGHT) {
        h.x -= (dx / now) * (min - now);
        h.z -= (dz / now) * (min - now);
      }
      if (now < min + TOUCH_REACH) close = true;

      // They wade, up to their hips. Whoever is on the ground floats
      const bed = sampler.groundHeight(h.x, h.z, params);
      const depth = Math.max(0, Math.min(cfg.hostWadeDepth, params.waterLevel - bed));
      h.wade = depth / cfg.hostWadeDepth;
      const ground = Math.max(bed, params.waterLevel - depth * (1 - h.fall));
      h.y += (ground - h.y) * (Math.abs(ground - h.y) > 3 ? 1 : settle);
      if (h.lie > 0) {
        const slope = sampler.groundHeight(h.x + h.lieX, h.z + h.lieZ, params) - sampler.groundHeight(h.x - h.lieX, h.z - h.lieZ, params);
        h.lieSlope += (Math.max(-1, Math.min(1, slope / 2)) - h.lieSlope) * settle;
      }
      // Turning on the ground would roll it like a log
      if (down || h.lie > LYING) continue;
      const want = Math.atan2(dirX, dirZ);
      h.yaw += Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw)) * turn;
    }
    return close;
  }

  /** Now and then one of those nearby is heard, more often the more there are. */
  private moan(dt: number, players: readonly THREE.Vector3[]): void {
    this.moanTimer -= dt;
    if (this.moanTimer > 0 || this.hosts.length === 0) return;
    this.moanTimer = MOAN_SEC * (0.5 + Math.random()) / (1 + this.alive / 60);
    // The list is sorted nearest first. While the player is still learning, the closest one out of view is the one to hear
    const h = (this.opening ? this.nearestUnseen(players) : null) ?? this.hosts[Math.floor(Math.random() * Math.min(12, this.hosts.length))];
    if (!h.alive || h.distSq > MOAN_DIST * MOAN_DIST || players.length === 0) return;
    audioBus.emit('enemy:moan', { position: { x: h.x, y: h.y + 2, z: h.z } });
  }

  /** The closest one within `openingUnseenRange` that the first player cannot see. */
  private nearestUnseen(players: readonly THREE.Vector3[]): Host | null {
    const f = this.facings[0];
    if (!f || players.length === 0) return null;
    for (const h of this.hosts) {
      if (h.distSq > this.cfg.openingUnseenRange ** 2) return null;
      if (!h.alive || h.faith >= 0) continue;
      if ((h.x - players[0].x) * f.x + (h.z - players[0].z) * f.z < Math.sqrt(h.distSq) * VIEW_COS) return h;
    }
    return null;
  }

  private touch(players: readonly THREE.Vector3[]): void {
    for (let i = 0; i < players.length; i++) {
      if (this.contactTimers[i] > 0) continue;
      const p = players[i];
      let count = 0;
      let strongest = 0;
      this.contactFrom.length = 0;
      for (const h of this.hosts) {
        if (!h.alive || h.faith >= 0 || h.fall > 0.5 || h.down > 0) continue;
        const def = HOST_TYPES[h.type];
        const reach = def.radius + PLAYER_RADIUS + TOUCH_REACH;
        const dx = p.x - h.x;
        const dz = p.z - h.z;
        if (dx * dx + dz * dz > reach * reach || Math.abs(p.y - 1.5 - h.y) > TOUCH_HEIGHT) continue;
        count++;
        strongest = Math.max(strongest, this.cfg[def.damage]);
        const d = Math.hypot(dx, dz) || 1;
        this.contactFrom.push(-dx / d, -dz / d);
      }
      if (count === 0) continue;
      this.contactTimers[i] = this.cfg.contactInterval;
      this.onContact?.(i, contactDamage(this.cfg, strongest * this.damageMult, count));
    }
  }

  /** Nearest first, so the robes in front hide the ones behind instead of being painted over them. Barely changes per frame. */
  private sortByDistance(): void {
    const { hosts } = this;
    for (let i = 1; i < hosts.length; i++) {
      const h = hosts[i];
      let j = i - 1;
      while (j >= 0 && hosts[j].distSq > h.distSq) {
        hosts[j + 1] = hosts[j];
        j--;
      }
      hosts[j + 1] = h;
    }
  }

  private draw(dt: number): void {
    this.sortByDistance();
    const { hosts, model } = this;
    const m = model.mesh.instanceMatrix.array as Float32Array;
    const motion = model.motion.array as Float32Array;
    const lie = model.lie.array as Float32Array;
    const color = model.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    for (let i = 0; i < hosts.length; i++) {
      const h = hosts[i];
      if (h.out) continue;
      // Old cloth sinks into the mud
      if (!h.alive && h.clothTime > CLOTH_SEC + SINK_SEC) {
        this.cloth--;
        this.spare.push(h);
        continue;
      }
      hosts[n] = h;
      const def = HOST_TYPES[h.type];
      const sw = def.width * h.size;
      const sh = def.height * h.size;
      const sin = Math.sin(h.yaw);
      const cos = Math.cos(h.yaw);
      const sink = h.alive ? 0 : Math.max(0, (h.clothTime - CLOTH_SEC) / SINK_SEC) * 0.4 * sh;
      const o = n * 16;
      m[o] = cos * sw;
      m[o + 1] = 0;
      m[o + 2] = -sin * sw;
      m[o + 3] = 0;
      m[o + 4] = 0;
      m[o + 5] = sh;
      m[o + 6] = 0;
      m[o + 7] = 0;
      m[o + 8] = sin * sw;
      m[o + 9] = 0;
      m[o + 10] = cos * sw;
      m[o + 11] = 0;
      m[o + 12] = h.x;
      m[o + 13] = h.y - sink;
      m[o + 14] = h.z;
      m[o + 15] = 1;
      const a = n * 4;
      motion[a] = h.phase;
      motion[a + 1] = h.alive ? Math.max(0, h.fall - h.lie) : h.fall;
      motion[a + 2] = h.stagger;
      motion[a + 3] = h.faith >= 0 ? FAITH_LEAN : 1;
      const l = n * 3;
      const over = h.lie / KNOCK_FALL;
      lie[l] = (cos * h.lieX - sin * h.lieZ) * over;
      lie[l + 1] = (sin * h.lieX + cos * h.lieZ) * over;
      lie[l + 2] = (h.lieSlope * sw) / sh;
      const shade = (0.82 + (h.phase % 1) * 0.36) * (h.alive ? 1 : 1 - (1 - DEAD_SHADE) * h.fall);
      const tint = h.fire > 0 && h.alive ? FIRE_TINT : h.faith >= 0 ? FAITH_TINT : def.tint;
      this.tint.setRGB(tint[0] * shade, tint[1] * shade, tint[2] * shade).toArray(color, n * 3);
      n++;
    }
    hosts.length = n;
    model.commit(n, dt);
  }
}
