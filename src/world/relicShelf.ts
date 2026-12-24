import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RELIC_RARITIES, RELICS, RelicCounts, RelicDef, RelicId, RelicRarity } from '../game/relics';

/*
 * A player's relic shelf: a stone case against a cell wall with a niche for every relic, one row per rarity,
 * Common at the bottom and Legendary on top. Built in its own space: x out from the wall, y up from the floor,
 * z along the wall. The models are stand-ins until the relics get real ones.
 */

const COLS = 4;
const ROWS = RELIC_RARITIES.length;
const COL_W = 1.3;
const ROW_H = 0.9;
/** Height of the bottom shelf above the floor. */
const BASE_Y = 0.3;
const DEPTH = 0.55;
const BOARD = 0.08;
/** Copies drawn side by side in a niche; more than this still shows this many. */
const SHOWN_COPIES = 3;
const COPY_GAP = 0.36;
/** How far from the case the player can reach a niche, in meters. */
const REACH = 3.2;
const FRESH_SPIN = 0.9;

const WIDTH = COLS * COL_W;
const Z0 = -WIDTH * 0.5;

/** Plaque metals, by rarity: iron, silver, violet enamel, gold. Kept dull enough to read without reflections. */
const PLAQUE: Record<RelicRarity, THREE.MeshStandardMaterialParameters> = {
  common: { color: '#5a5751', metalness: 0.5, roughness: 0.7 },
  rare: { color: '#b9bcc4', metalness: 0.55, roughness: 0.35 },
  epic: { color: '#5b3a8c', metalness: 0.1, roughness: 0.35 },
  legendary: { color: '#c9a14a', metalness: 0.6, roughness: 0.35 },
};

/** A stand-in model for each built relic, about a hand's length, standing on the niche floor. */
function relicModel(id: RelicId): { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } | null {
  const gold = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#d4ad55', metalness: 0.6, roughness: 0.35 });
  switch (id) {
    case 'seraphFeather': {
      const vane = new THREE.SphereGeometry(1, 12, 8).scale(0.055, 0.22, 0.012).translate(0, 0.3, 0);
      const quill = new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6).translate(0, 0.06, 0);
      const geo = mergeGeometries([vane, quill]).rotateZ(0.3);
      return { geo, mat: new THREE.MeshStandardMaterial({ color: '#ebe6dc', roughness: 0.8 }) };
    }
    case 'severedHalo':
      return { geo: new THREE.TorusGeometry(0.15, 0.022, 10, 36).rotateY(Math.PI / 2).translate(0, 0.19, 0), mat: gold() };
    case 'lastTrumpet': {
      const profile = [[0.014, 0], [0.014, 0.3], [0.022, 0.34], [0.05, 0.38], [0.1, 0.42]].map(([r, y]) => new THREE.Vector2(r, y));
      const geo = new THREE.LatheGeometry(profile, 16).translate(0, -0.21, 0).rotateX(Math.PI / 2).translate(0, 0.11, 0);
      return { geo, mat: new THREE.MeshStandardMaterial({ color: '#b88a3a', metalness: 0.55, roughness: 0.4 }) };
    }
    case 'bloodiedGrail': {
      const profile = [[0.001, 0], [0.08, 0], [0.08, 0.015], [0.022, 0.035], [0.016, 0.15], [0.035, 0.17], [0.078, 0.22], [0.082, 0.32]].map(([r, y]) => new THREE.Vector2(r, y));
      return { geo: new THREE.LatheGeometry(profile, 18), mat: gold() };
    }
    case 'ophanim': {
      const a = new THREE.TorusGeometry(0.14, 0.018, 8, 32);
      const b = new THREE.TorusGeometry(0.14, 0.018, 8, 32).rotateY(Math.PI / 2);
      return { geo: mergeGeometries([a, b]).translate(0, 0.17, 0), mat: new THREE.MeshStandardMaterial({ color: '#6a6a70', metalness: 0.5, roughness: 0.5 }) };
    }
    case 'pocketTestament': {
      const book = new THREE.BoxGeometry(0.05, 0.22, 0.16).translate(0, 0.11, 0);
      const crossV = new THREE.BoxGeometry(0.012, 0.11, 0.018).translate(0.028, 0.12, 0);
      const crossH = new THREE.BoxGeometry(0.012, 0.018, 0.07).translate(0.028, 0.14, 0);
      return { geo: mergeGeometries([book, crossV, crossH]), mat: new THREE.MeshStandardMaterial({ color: '#5a3527', roughness: 0.85 }) };
    }
    case 'quartermasterTag': {
      const tag = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 20).rotateZ(Math.PI / 2).translate(0, 0.075, 0);
      const loop = new THREE.TorusGeometry(0.05, 0.005, 6, 20).rotateY(Math.PI / 2).translate(0, 0.19, 0);
      return { geo: mergeGeometries([tag, loop]), mat: new THREE.MeshStandardMaterial({ color: '#8d8a82', metalness: 0.55, roughness: 0.45 }) };
    }
    case 'tallowCandle': {
      const dish = new THREE.CylinderGeometry(0.09, 0.07, 0.02, 18).translate(0, 0.01, 0);
      const wax = new THREE.CylinderGeometry(0.032, 0.038, 0.18, 12).translate(0, 0.11, 0);
      const wick = new THREE.CylinderGeometry(0.004, 0.004, 0.03, 5).translate(0, 0.215, 0);
      return { geo: mergeGeometries([dish, wax, wick]), mat: new THREE.MeshStandardMaterial({ color: '#d9c9a0', roughness: 0.75 }) };
    }
    case 'gasMaskFilter': {
      const can = new THREE.CylinderGeometry(0.085, 0.085, 0.13, 20).translate(0, 0.065, 0);
      const lip = new THREE.TorusGeometry(0.085, 0.008, 6, 24).rotateX(Math.PI / 2).translate(0, 0.1, 0);
      const neck = new THREE.CylinderGeometry(0.035, 0.035, 0.04, 14).translate(0, 0.15, 0);
      return { geo: mergeGeometries([can, lip, neck]), mat: new THREE.MeshStandardMaterial({ color: '#59604a', metalness: 0.3, roughness: 0.6 }) };
    }
    case 'pilgrimCompass': {
      const body = new THREE.CylinderGeometry(0.09, 0.09, 0.03, 24).translate(0, 0.015, 0);
      const lid = new THREE.CylinderGeometry(0.09, 0.09, 0.012, 24).rotateZ(Math.PI / 2 - 0.25).translate(-0.1, 0.11, 0);
      return { geo: mergeGeometries([body, lid]), mat: new THREE.MeshStandardMaterial({ color: '#a8803f', metalness: 0.55, roughness: 0.4 }) };
    }
    case 'trenchRosary': {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        parts.push(new THREE.SphereGeometry(0.013, 6, 5).translate(0, 0.22 + Math.cos(a) * 0.09, Math.sin(a) * 0.09));
      }
      parts.push(new THREE.BoxGeometry(0.012, 0.11, 0.016).translate(0, 0.07, 0), new THREE.BoxGeometry(0.012, 0.016, 0.06).translate(0, 0.085, 0));
      return { geo: mergeGeometries(parts), mat: new THREE.MeshStandardMaterial({ color: '#cdbb97', roughness: 0.6 }) };
    }
    default:
      return null;
  }
}

interface Niche {
  def: RelicDef;
  copies: THREE.Mesh[];
}

export class RelicShelf {
  public readonly group = new THREE.Group();
  private readonly niches: Niche[] = [];
  private freshNiche = -1;
  private readonly invMatrix = new THREE.Matrix4();
  private readonly localEye = new THREE.Vector3();
  private readonly localDir = new THREE.Vector3();
  private promptKey = -1;
  private promptText: string | null = null;

  constructor(frameMat: THREE.Material) {
    this.group.name = 'RelicShelf';
    // The stone case: a plinth, a back panel, a board under each row and a divider between columns
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
      parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    };
    const height = ROWS * ROW_H;
    box(DEPTH, BASE_Y, WIDTH + BOARD, DEPTH * 0.5, BASE_Y * 0.5, 0);
    box(0.1, height + BOARD, WIDTH + BOARD, 0.05, BASE_Y + height * 0.5, 0);
    for (let r = 0; r <= ROWS; r++) box(DEPTH, BOARD, WIDTH + BOARD, DEPTH * 0.5, BASE_Y + r * ROW_H, 0);
    for (let c = 0; c <= COLS; c++) box(DEPTH, height, BOARD, DEPTH * 0.5, BASE_Y + height * 0.5, Z0 + c * COL_W);
    const frame = new THREE.Mesh(mergeGeometries(parts), frameMat);
    this.group.add(frame);
    for (const g of parts) g.dispose();

    RELIC_RARITIES.forEach((rarity, row) => {
      const defs = RELICS.filter((r) => r.rarity === rarity.id);
      const plaques: THREE.BufferGeometry[] = [];
      defs.slice(0, COLS).forEach((def, col) => {
        const zMid = Z0 + (col + 0.5) * COL_W;
        const yFloor = BASE_Y + row * ROW_H + BOARD * 0.5;
        plaques.push(new THREE.BoxGeometry(0.03, 0.11, 0.5).translate(DEPTH + 0.015, yFloor - BOARD * 0.5, zMid));
        const model = relicModel(def.id);
        const copies: THREE.Mesh[] = [];
        if (model) {
          for (let k = 0; k < SHOWN_COPIES; k++) {
            const mesh = new THREE.Mesh(model.geo, model.mat);
            mesh.position.set(DEPTH * 0.5, yFloor, zMid + (k - (SHOWN_COPIES - 1) * 0.5) * COPY_GAP);
            mesh.visible = false;
            // Untextured: kept out of shadow maps, so no depth shader is compiled for it mid-run
            mesh.userData.noShadow = true;
            this.group.add(mesh);
            copies.push(mesh);
          }
        }
        this.niches.push({ def, copies });
      });
      const plaqueMesh = new THREE.Mesh(mergeGeometries(plaques), new THREE.MeshStandardMaterial(PLAQUE[rarity.id]));
      plaqueMesh.userData.noShadow = true;
      this.group.add(plaqueMesh);
      for (const g of plaques) g.dispose();
    });
  }

  /** Stands the shelf against a wall at `x`, `z` in the HQ's space, turned `turn` radians from facing +x. */
  public place(x: number, floorY: number, z: number, turn: number): void {
    this.group.position.set(x, floorY, z);
    this.group.rotation.y = turn;
  }

  /** The relic in niche `index`. */
  public relicAt(index: number): RelicDef {
    return this.niches[index].def;
  }

  /** Shows the shelf as it stands: copies left after the chosen ones are taken, and the fresh relic turning. */
  public sync(counts: RelicCounts, chosen: readonly RelicId[], fresh: RelicId | null): void {
    this.freshNiche = -1;
    this.niches.forEach((n, i) => {
      const left = counts[n.def.id] - (chosen.includes(n.def.id) ? 1 : 0);
      n.copies.forEach((m, k) => {
        m.visible = k < left;
        m.rotation.y = 0;
      });
      if (n.def.id === fresh && left > 0) this.freshNiche = i;
    });
    this.promptKey = -1;
  }

  public update(dt: number): void {
    if (this.freshNiche < 0) return;
    for (const m of this.niches[this.freshNiche].copies) m.rotation.y += dt * FRESH_SPIN;
  }

  /** The niche the player looks at from `eye` along `dir` (world space), within reach, or -1. */
  public pick(eye: THREE.Vector3, dir: THREE.Vector3): number {
    if (!this.group.parent?.visible) return -1;
    this.invMatrix.copy(this.group.matrixWorld).invert();
    const p = this.localEye.copy(eye).applyMatrix4(this.invMatrix);
    const d = this.localDir.copy(dir).transformDirection(this.invMatrix);
    if (d.x >= -1e-3) return -1;
    const t = (DEPTH - p.x) / d.x;
    if (t < 0 || t > REACH) return -1;
    const col = Math.floor((p.z + d.z * t - Z0) / COL_W);
    const row = Math.floor((p.y + d.y * t - BASE_Y) / ROW_H);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return -1;
    const index = row * COLS + col;
    return index < this.niches.length ? index : -1;
  }

  /** What `[E]` does at niche `index`, or null if nothing. Only rebuilt when it changes. */
  public prompt(index: number, counts: RelicCounts, chosen: readonly RelicId[], slots: number): string | null {
    const def = this.niches[index].def;
    const owned = counts[def.id];
    const state = chosen.includes(def.id) ? 1 : chosen.length >= slots ? 2 : 0;
    const key = index * 100000 + Math.min(owned, 9999) * 10 + state;
    if (key === this.promptKey) return this.promptText;
    this.promptKey = key;
    const rarity = RELIC_RARITIES.find((r) => r.id === def.rarity)!.name;
    if (owned <= 0) this.promptText = `${def.name} · ${rarity} · not found yet`;
    else if (state === 1) this.promptText = `Put back ${def.name}`;
    else this.promptText = `Take ${def.name}${state === 2 ? ' instead' : ''} · ${rarity} ×${owned}`;
    return this.promptText;
  }
}

/** The case's footprint against its wall, for a collider: depth out from the wall and width along it. */
export const SHELF_DEPTH = DEPTH;
export const SHELF_WIDTH = WIDTH;
