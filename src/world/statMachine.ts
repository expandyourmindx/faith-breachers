import * as THREE from 'three';
import { MachineDef, MACHINES, MachineId, SLOT_SIZES, SlotLever, SlotSize } from '../game/slots';
import { UPGRADES } from '../game/upgrades';
import { iconImage } from '../ui/buildIcons';
import type { CollisionWorld } from './collision';
import { PoiKit, V } from './pois/poiKit';
import { patchMaterialWithSharedFog } from './sharedFog';

const FONT = 'Anton, Impact, sans-serif';
const IRON = '#c2b8ae';
const IRON_DARK = '#8f8680';
const WOOD = '#a8968a';
const STONE = '#9a9088';

/** Meters, in the machine's own space: it faces +z. */
const REEL = { radius: 0.31, width: 0.42, gap: 0.5, y: 1.72, z: 0.2 };
const LEVER = { x: 1.3, y: 1.25, z: 0.1, length: 0.85, swing: 1.5 };
const SIGN = { x: 0.44, y: 1.02, z: 0.47, w: 0.82, h: 0.27 };
/** The board on the roof: what this machine pays. */
const BOARD = { y: 3.3, z: 0.3, w: 2.5, h: 0.68 };
const HEAT = { y: 2.2, z: 0.46, w: 1.5 };
/** Jackpot chance at which the bar above the reels is full. */
const HEAT_FULL = 0.4;

/** What is on the eight faces of a reel, by `SLOT_SIZES`. */
const FACES: readonly SlotSize[] = ['small', 'medium', 'small', 'large', 'jackpot', 'medium', 'small', 'medium'];
const FACE_ANGLE = (Math.PI * 2) / FACES.length;
/** Bulbs around the front, and what flies out with a prize. */
const BULB_Z = 0.5;
const COINS: Record<SlotSize, number> = { small: 5, medium: 12, large: 26, jackpot: 48 };
const MAX_COINS = 48;
const COIN_SEC = 1.3;
/** Seconds the lights celebrate a prize. */
const PARTY_SEC: Record<SlotSize, number> = { small: 0.35, medium: 0.6, large: 1.3, jackpot: 3 };
/** How bright what is painted on it is: waiting for XP, ready for a pull, celebrating. */
const PAINT_GLOW = { off: 0.03, idle: 0.22, ready: 0.5, party: 0.95 };
const CELL = 128;
/** Farther away than this only its cabinet is drawn. Meters. */
const SHOWN_WITHIN = 130;
const LEVER_COLORS: Record<SlotLever, string> = { offense: '#ff6a4a', survival: '#7fd77a' };
/** Full turns of the first reel, and seconds as shares of the whole spin at which each one stops. */
const TURNS = 2;
const STOPS = [0.55, 0.78, 1];

/** The parts of a stat machine that never move, for the POI it stands at: a grave-keeper's shrine with three reels. */
export function buildMachineCabinet(kit: PoiKit): void {
  kit.box('stone', STONE, 0, 0.06, 0, 2.7, 0.3, 1.5);
  kit.box('stone', STONE, 0, 0.28, -0.03, 2.2, 0.2, 1.1);
  kit.box('metal', IRON_DARK, 0, 1.36, 0, 1.75, 2.05, 0.8);
  // Corner posts and bands
  for (const s of [-1, 1]) {
    kit.box('metal', IRON, s * 0.9, 1.38, 0.38, 0.12, 2.1, 0.12);
    kit.box('metal', IRON, s * 0.9, 1.38, -0.38, 0.12, 2.1, 0.12);
    // Bearings of the levers
    kit.box('metal', IRON, s * 1.12, LEVER.y, LEVER.z, 0.46, 0.3, 0.34);
  }
  for (const y of [0.45, 0.8, 1.27, 2.1, 2.36]) kit.box('metal', IRON, 0, y, 0.42, 1.8, 0.07, 0.1);
  // Around the reels
  for (const x of [-0.8, -0.25, 0.25, 0.8]) kit.box('metal', IRON, x, REEL.y - 0.02, 0.44, x * x > 0.1 ? 0.14 : 0.07, 0.84, 0.14);
  // Offering bowl
  kit.box('metal', IRON, 0, 0.58, 0.55, 0.8, 0.06, 0.4);
  for (const s of [-1, 1]) kit.box('metal', IRON, s * 0.4, 0.65, 0.55, 0.05, 0.16, 0.4);
  kit.box('metal', IRON, 0, 0.65, 0.75, 0.84, 0.16, 0.05);
  // A small roof and the three-barred cross on it
  for (const s of [-1, 1]) kit.box('wood', WOOD, s * 0.55, 2.68, 0, 1.36, 0.1, 1.2, { rz: -s * 0.52 });
  kit.tri('metal', IRON_DARK, V(-0.88, 2.38, 0.4), V(0.88, 2.38, 0.4), V(0, 2.9, 0.4));
  kit.box('wood', WOOD, 0, 3.6, 0, 0.13, 1.5, 0.13);
  kit.box('wood', WOOD, 0, 3.72, 0.02, 0.95, 0.12, 0.12);
  kit.box('wood', WOOD, 0, 4.02, 0.02, 0.5, 0.11, 0.11);
  kit.box('wood', WOOD, 0, 3.32, 0.02, 0.62, 0.11, 0.11, { rz: -0.5 });
}

/**
 * The moving parts of a stat machine: reels, levers, and what is painted on it. Made once and moved to where each map
 * has its cabinet, so its shaders are warm. One at a POI stays dark until that is captured. It only shows a pull: `SlotLuck` decides what it pays.
 */
export class StatMachine {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  /** Where its sounds come from. */
  public readonly mouth = new THREE.Vector3();
  /** It stands on this map, and it runs. */
  public active = false;
  public on = false;
  public def: MachineDef = MACHINES[0];
  /** It has come down. Until then it hangs `offset` from its place, or is not there at all. */
  public landed = true;
  public readonly offset = new THREE.Vector3();
  public hidden = false;
  /** It moved: its cabinet has to follow. */
  public onMove?: () => void;

  private readonly reels: THREE.Mesh[] = [];
  private readonly levers: Record<SlotLever, THREE.Group>;
  private readonly heat: THREE.Mesh;
  private readonly from = [0, 0, 0];
  private readonly to = [0, 0, 0];
  private spinSec = 0;
  private spinAt = 0;
  private pulled: SlotLever = 'offense';
  private readonly bulbs: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh;
  /** Position, velocity and age of each coin. */
  private readonly coinState = Array.from({ length: MAX_COINS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: COIN_SEC }));
  private nextCoin = 0;
  /** Seconds until the last coin is gone. */
  private coinsFor = 0;
  private readonly halo: THREE.MeshBasicMaterial;
  private readonly lit: THREE.MeshStandardMaterial[] = [];
  private chase = 0;
  private party = 0;
  private partySize: SlotSize = 'small';
  private readonly boardMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, private readonly paint: MachinePaint) {
    this.group.name = 'StatMachine';
    this.group.visible = false;
    const reelGeo = reelGeometry();
    const reelMat = painted(paint.reels);
    for (let i = 0; i < 3; i++) {
      const reel = new THREE.Mesh(reelGeo, reelMat);
      reel.position.set((i - 1) * REEL.gap, REEL.y, REEL.z);
      this.reels.push(reel);
      this.group.add(reel);
    }
    const signMat = painted(paint.signs);
    // As the player sees it: attack on the left, survival on the right
    for (const [i, s] of [-1, 1].entries()) {
      const g = new THREE.PlaneGeometry(SIGN.w, SIGN.h);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, (uv.getY(k) + 1 - i) / 2);
      const sign = new THREE.Mesh(g, signMat);
      sign.position.set(s * SIGN.x, SIGN.y, SIGN.z);
      this.group.add(sign);
    }
    const iron = new THREE.MeshStandardMaterial({ color: '#57524f', roughness: 0.6, metalness: 0.4, flatShading: true });
    const red = new THREE.MeshStandardMaterial({ color: '#8f3c24', emissive: '#7a1c08', roughness: 0.6, flatShading: true });
    const green = new THREE.MeshStandardMaterial({ color: '#5a7d50', emissive: '#1f5a1a', roughness: 0.6, flatShading: true });
    const amber = new THREE.MeshStandardMaterial({ color: '#a87c38', emissive: '#c07a18', roughness: 0.7 });
    for (const m of [iron, red, green, amber]) patchMaterialWithSharedFog(m);
    const lever = (side: number, knob: THREE.Material): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * LEVER.x, LEVER.y, LEVER.z);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, LEVER.length, 6).translate(0, LEVER.length / 2, 0), iron);
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1).translate(0, LEVER.length, 0), knob);
      g.add(rod, ball);
      this.group.add(g);
      return g;
    };
    this.levers = { offense: lever(-1, red), survival: lever(1, green) };
    this.heat = new THREE.Mesh(new THREE.BoxGeometry(HEAT.w, 0.08, 0.04).translate(HEAT.w / 2, 0, 0), amber);
    this.heat.position.set(-HEAT.w / 2, HEAT.y, HEAT.z);
    this.group.add(this.heat);
    this.boardMat = painted(paint.boards.any);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), this.boardMat);
    board.position.set(0, BOARD.y, BOARD.z + 0.05);
    const back = new THREE.Mesh(new THREE.BoxGeometry(BOARD.w + 0.12, BOARD.h + 0.12, 0.08), iron);
    back.position.set(0, BOARD.y, BOARD.z);
    this.group.add(board, back);
    this.lit.push(reelMat, signMat, this.boardMat);

    const spots = bulbSpots();
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    patchMaterialWithSharedFog(bulbMat as unknown as THREE.MeshStandardMaterial);
    this.bulbs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.052, 1), bulbMat, spots.length);
    spots.forEach(([x, y], i) => {
      this.bulbs.setMatrixAt(i, M.makeTranslation(x, y, BULB_Z));
      this.bulbs.setColorAt(i, BULB_ON);
    });
    const coinMat = new THREE.MeshStandardMaterial({ color: '#d9a63a', emissive: '#8a5a12', roughness: 0.4, metalness: 0.3, flatShading: true });
    patchMaterialWithSharedFog(coinMat);
    this.coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.075, 0.022, 8), coinMat, MAX_COINS);
    // A soft shine around the front and on the ground before it. No light of its own: the ember lights come here
    this.halo = new THREE.MeshBasicMaterial({ map: shineTexture(), color: '#ff9a3c', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const shine = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), this.halo);
    shine.position.set(0, 1.75, 0.62);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 5).rotateX(-Math.PI / 2), this.halo);
    ground.position.set(0, 0.24, 2);
    for (const m of [shine, ground]) m.renderOrder = 21;
    for (const m of [this.bulbs, this.coins]) m.frustumCulled = false;
    this.group.add(this.bulbs, this.coins, shine, ground);
    scene.add(this.group);
    this.reset();
  }

  /** Call after every terrain rebuild, which clears `collisions`. Null: this map has none. */
  public place(at: MachineSpot | null, def: MachineDef, collisions: CollisionWorld): void {
    this.def = def;
    this.boardMat.map = this.boardMat.emissiveMap = this.paint.boards[def.id];
    this.active = this.group.visible = at !== null;
    if (!at) return;
    this.position.set(at.x, at.y, at.z);
    this.mouth.set(at.x, at.y + REEL.y, at.z);
    this.offset.setScalar(0);
    this.group.position.copy(this.position);
    this.group.rotation.y = at.yaw;
    collisions.addBox(at.x, at.z, 2.9, 1.2, at.yaw, at.y + 2.6);
  }

  /** On its way down, `offset` from where it will stand. Null: not there yet. */
  public hang(offset: THREE.Vector3 | null): void {
    this.hidden = offset === null;
    this.landed = offset !== null && offset.y === 0;
    if (offset) this.offset.copy(offset);
    this.group.position.copy(this.position).add(this.offset);
    this.group.visible = this.active && !this.hidden;
    this.onMove?.();
  }

  /** `on`: it runs from the start. */
  public reset(on = false): void {
    this.on = on;
    this.spinSec = 0;
    this.reels.forEach((r, i) => {
      this.from[i] = this.to[i] = r.rotation.x = i * 2 * FACE_ANGLE;
    });
    this.levers.offense.rotation.x = this.levers.survival.rotation.x = 0;
    this.setHeat(0);
    this.party = 0;
    for (const c of this.coinState) c.age = COIN_SEC;
    this.moveCoins(0);
  }

  /** `chance` of a jackpot, 0 to 1. */
  public setHeat(chance: number): void {
    this.heat.scale.x = Math.max(0.02, Math.min(1, chance / HEAT_FULL));
  }

  /** Close enough to pull, from any side and wherever the player looks. */
  public inReach(eye: THREE.Vector3, reach: number): boolean {
    return this.active && this.on && this.landed && Math.hypot(this.position.x - eye.x, this.position.z - eye.z) <= reach;
  }

  public get spinning(): boolean {
    return this.spinSec > 0;
  }

  /** All three reels stop on `size` after `seconds`. */
  public spin(lever: SlotLever, size: SlotSize, seconds: number): void {
    this.pulled = lever;
    this.spinSec = Math.max(0.05, seconds);
    this.spinAt = 0;
    for (let i = 0; i < 3; i++) {
      const faces = FACES.flatMap((f, k) => (f === size ? [k] : []));
      const face = faces[(i + SLOT_SIZES.indexOf(size)) % faces.length];
      this.from[i] = this.reels[i].rotation.x % (Math.PI * 2);
      this.to[i] = face * FACE_ANGLE + (TURNS + i) * Math.PI * 2;
    }
  }

  /** Lights and coins for a prize. */
  public celebrate(size: SlotSize): void {
    this.party = PARTY_SEC[size];
    this.partySize = size;
    this.coinsFor = COIN_SEC + 0.1;
    for (let i = 0; i < COINS[size]; i++) {
      const c = this.coinState[this.nextCoin];
      this.nextCoin = (this.nextCoin + 1) % MAX_COINS;
      const wild = size === 'jackpot' ? 1.5 : 1;
      c.p.set((Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 0.4, 0.55);
      c.v.set((Math.random() - 0.5) * 3 * wild, (2 + Math.random() * 2.5) * wild, (1 + Math.random() * 2) * wild);
      c.age = 0;
    }
  }

  /** Bulbs, glow and coins, every frame. `ready`: the player can pay for a pull, which makes it livelier. */
  public shine(dt: number, ready: boolean, eye: THREE.Vector3): void {
    if (!this.active) return;
    this.group.visible = !this.hidden && Math.hypot(this.position.x - eye.x, this.position.z - eye.z) < SHOWN_WITHIN;
    if (!this.group.visible) return;
    this.party = Math.max(0, this.party - dt);
    const party = this.party > 0;
    this.chase += dt * (this.spinning ? 26 : party ? 12 : ready ? 7 : 2.5);
    const step = Math.floor(this.chase);
    const jackpot = party && this.partySize === 'jackpot';
    for (let i = 0; i < this.bulbs.count; i++) {
      const on = party ? (step + (jackpot ? i : 0)) % 2 === 0 : (i + step) % 3 === 0;
      COLOR.copy(on ? (jackpot ? JACKPOT[(i + step) % JACKPOT.length] : BULB_ON) : BULB_OFF);
      if (!this.on) COLOR.copy(BULB_DEAD);
      else if (!ready && !party && !this.spinning) COLOR.multiplyScalar(0.6);
      this.bulbs.setColorAt(i, COLOR);
    }
    this.bulbs.instanceColor!.needsUpdate = true;
    const glow = !this.on ? PAINT_GLOW.off : party ? PAINT_GLOW.party : ready || this.spinning ? PAINT_GLOW.ready : PAINT_GLOW.idle;
    const ease = Math.min(1, dt * 12);
    for (const m of this.lit) m.emissiveIntensity += (glow - m.emissiveIntensity) * ease;
    this.halo.opacity += ((!this.on ? 0 : jackpot ? 0.6 : party ? 0.42 : ready ? 0.24 : 0.12) - this.halo.opacity) * ease;
    if (this.coinsFor > 0) {
      this.coinsFor -= dt;
      this.moveCoins(dt);
    }
  }

  private moveCoins(dt: number): void {
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coinState[i];
      if (c.age < COIN_SEC) {
        c.age += dt;
        c.v.y -= 11 * dt;
        c.p.addScaledVector(c.v, dt);
        if (c.p.y < 0.1 && c.v.y < 0) {
          c.p.y = 0.1;
          c.v.multiplyScalar(0.45);
          c.v.y *= -1;
        }
      }
      const size = c.age < COIN_SEC ? Math.min(1, (COIN_SEC - c.age) * 4) : 0;
      Q.setFromEuler(E.set(c.age * 9 + i, i, c.age * 6));
      this.coins.setMatrixAt(i, M.compose(c.p, Q, SCALE.setScalar(size)));
    }
    this.coins.instanceMatrix.needsUpdate = true;
  }

  /** Ends a spin now. True if there was one. */
  public stop(): boolean {
    return this.spinSec > 0 && this.update(this.spinSec);
  }

  /** True on the frame the last reel stops. */
  public update(dt: number): boolean {
    if (this.spinSec <= 0) return false;
    this.spinAt += dt;
    const t = this.spinAt / this.spinSec;
    for (let i = 0; i < 3; i++) {
      const k = 1 - Math.min(1, t / STOPS[i]);
      this.reels[i].rotation.x = this.from[i] + (this.to[i] - this.from[i]) * (1 - k * k);
    }
    // Down fast, back up slowly
    this.levers[this.pulled].rotation.x = LEVER.swing * (t < 0.25 ? Math.sin((t / 0.25) * Math.PI * 0.5) : Math.max(0, 1 - (t - 0.25) / 0.75));
    if (t < 1) return false;
    this.levers[this.pulled].rotation.x = 0;
    this.spinSec = 0;
    return true;
  }
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const SCALE = new THREE.Vector3();
const COLOR = new THREE.Color();
const BULB_ON = new THREE.Color('#ffd98a');
const BULB_DEAD = new THREE.Color('#1c1612');
const BULB_OFF = new THREE.Color('#5a2c10');
const JACKPOT = ['#fff2c0', '#ff5a36', '#ffc03a', '#7be08a'].map((c) => new THREE.Color(c));

/** Up one side, over the gable and down the other. */
function bulbSpots(): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const line = (ax: number, ay: number, bx: number, by: number, n: number): void => {
    for (let i = 0; i < n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  };
  line(-0.9, 0.5, -0.9, 2.3, 8);
  line(-0.98, 2.4, 0, 2.95, 6);
  line(0, 2.95, 0.98, 2.4, 6);
  line(0.9, 2.3, 0.9, 0.3, 9);
  return out;
}

function shineTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(128, 128);
  const c = (tex.image as HTMLCanvasElement).getContext('2d')!;
  const g = c.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return tex;
}

export interface MachineSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** What is painted on the machines, shared by all of them. */
export class MachinePaint {
  public readonly reels = canvasTexture(CELL * FACES.length, CELL);
  public readonly signs = canvasTexture(CELL * 6, CELL * 2);
  public readonly boards = Object.fromEntries(MACHINES.map((m) => [m.id, canvasTexture(640, 174)])) as Record<MachineId, THREE.CanvasTexture>;

  /** Call once the font is there. */
  public async draw(): Promise<void> {
    paintReel(this.reels.image as HTMLCanvasElement);
    paintSigns(this.signs.image as HTMLCanvasElement);
    await Promise.all(MACHINES.map((m) => paintBoard(this.boards[m.id].image as HTMLCanvasElement, m)));
    for (const t of [this.reels, this.signs, ...Object.values(this.boards)]) t.needsUpdate = true;
  }
}

/** The stats a machine pays as icons: attack on the left in red, survival on the right in green, like its levers. */
async function paintBoard(canvas: HTMLCanvasElement, def: MachineDef): Promise<void> {
  const c = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  c.fillStyle = '#17110e';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#5d4a30';
  c.fillRect(w / 2 - 3, 24, 6, h - 48);
  for (const [side, lever] of (['offense', 'survival'] as const).entries()) {
    const pays = UPGRADES.filter((u) => u.kind === lever && def.upgrades.includes(u.id));
    // Smaller where it pays everything
    const size = pays.length > 3 ? 74 : 124;
    const perRow = pays.length > 3 ? 3 : 2;
    const icons = await Promise.all(pays.map((u) => iconImage(u.id, LEVER_COLORS[lever], size)));
    icons.forEach((img, i) => {
      const row = Math.floor(i / perRow);
      const rows = Math.ceil(icons.length / perRow);
      const inRow = Math.min(perRow, icons.length - row * perRow);
      const x = w * (0.25 + 0.5 * side) + ((i % perRow) - (inRow - 1) / 2) * (size + 18);
      const y = h / 2 + (row - (rows - 1) / 2) * (size + 6);
      c.drawImage(img, x - size / 2, y - size / 2, size, size);
    });
  }
}

function canvasTexture(w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Lit from inside, in its own colors. */
function painted(map: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: PAINT_GLOW.idle, roughness: 0.85 });
  patchMaterialWithSharedFog(mat);
  return mat;
}

/** An eight-sided drum around x. Turned by `FACE_ANGLE` times k, face k looks along +z. */
function reelGeometry(): THREE.BufferGeometry {
  const n = FACES.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const w = REEL.width / 2;
  for (let i = 0; i < n; i++) {
    const p = (a: number): [number, number] => [Math.sin(a) * REEL.radius, Math.cos(a) * REEL.radius];
    const [y0, z0] = p((i - 0.5) * FACE_ANGLE);
    const [y1, z1] = p((i + 0.5) * FACE_ANGLE);
    pos.push(-w, y0, z0, w, y0, z0, w, y1, z1, -w, y0, z0, w, y1, z1, -w, y1, z1);
    const [u0, u1] = [i / n, (i + 1) / n];
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

const STROKES: Record<Exclude<SlotSize, 'jackpot'>, number> = { small: 1, medium: 2, large: 3 };

/** One, two or three strokes, and a burst for the jackpot. */
function paintReel(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d')!;
  FACES.forEach((face, i) => {
    c.save();
    c.translate(i * CELL, 0);
    c.fillStyle = face === 'jackpot' ? '#7a2415' : '#8a7d66';
    c.fillRect(0, 0, CELL, CELL);
    c.fillStyle = 'rgba(20,14,10,0.55)';
    c.fillRect(0, 0, CELL, 4);
    c.fillRect(0, CELL - 4, CELL, 4);
    if (face === 'jackpot') {
      c.fillStyle = '#e6d3a6';
      c.translate(64, 64);
      c.beginPath();
      for (let k = 0; k < 16; k++) {
        const r = k % 2 ? 19 : k % 4 ? 38 : 50;
        c.lineTo(Math.cos((k * Math.PI) / 8) * r, Math.sin((k * Math.PI) / 8) * r);
      }
      c.fill();
    } else {
      const n = STROKES[face];
      c.fillStyle = '#1d1512';
      for (let k = 0; k < n; k++) c.fillRect(64 + (k - (n - 1) / 2) * 30 - 8, 24, 16, 80);
    }
    c.restore();
  });
}

function paintSigns(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d')!;
  const [w, h] = [canvas.width, canvas.height / 2];
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [i, [text, back]] of ([['Q  ATTACK', '#6e2a19'], ['E  SURVIVAL', '#37502f']] as const).entries()) {
    c.fillStyle = back;
    c.fillRect(0, i * h, w, h);
    c.strokeStyle = '#171210';
    c.lineWidth = 12;
    c.strokeRect(6, i * h + 6, w - 12, h - 12);
    c.fillStyle = '#b8a98c';
    // The board is wider than its canvas: this keeps the letters' shape
    c.font = `${h * 0.7}px ${FONT}`;
    c.fillText(text, w / 2, i * h + h * 0.54, w * 0.84);
  }
}
