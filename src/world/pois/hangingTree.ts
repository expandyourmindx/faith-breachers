import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { SharedPropAssets } from '../props';
import { deadFigure, POSES, rag } from './deadFigures';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, V } from './poiKit';
import { RoadsidePoi } from './roadsidePoi';

interface Hanged {
  pivot: THREE.Group;
  phase: number;
  amp: number;
}

const BARK = '#a58d7f';
const TWIG = '#8a766a';
const STONE = '#a89c94';
/** Forks after a main bough. */
const FORKS = 4;
const HANGED = 8;
/** Feet of the hanged above the ground, at least. */
const HANG_CLEAR = 3.4;
const PIKES = 26;

/**
 * The Hanging Tree (`Hanging Tree.jpg`, `Men Impailed By Spikes.jpg`): a vast dead crown over a mound of roots that
 * the dead are still crawling out of, a pool of blood, two ruined abbeys behind it and a field of the impaled.
 */
export class HangingTreePOI extends RoadsidePoi {
  public readonly clearRadius = 38;
  protected readonly trailEnd = 22;

  private hanged: Hanged[] = [];
  private light: THREE.PointLight | null = null;

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 961);
    const materials = new PoiMaterials(assets);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);

    const boughs = this.growTree(kit, random);
    this.buildMound(kit, random);
    collisions?.addCircle(this.center.x, this.center.z, 4.6, this.groundY + 12);
    this.hangDead(root, materials, boughs, random);
    this.buildPool(kit, random);
    this.buildPikes(kit, random);

    for (const [x, z, yaw, side] of [[-25, -15, 0.38, -1], [25.5, -13.5, -0.44, 1]] as const) {
      kit.at({ x, z, ry: yaw }, () => buildAbbey(kit, side, random));
      const solid = (lx: number, lz: number, w: number, d: number, top: number): void => {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = toWorld(x + lx * c + lz * s, z - lx * s + lz * c);
        collisions?.addBox(at.x, at.z, w, d, this.yaw + yaw, this.groundY + top);
      };
      solid(0, 0, ABBEY.width + 3, 2.2, ABBEY.eaves);
      solid(side * (ABBEY.width / 2), -ABBEY.nave / 2, 1.6, ABBEY.nave, 6);
    }
    // Broken paving heaved up out of the ground
    for (let i = 0; i < 34; i++) {
      const a = random() * Math.PI * 2;
      const r = 14 + random() * 21;
      kit.box('stone', STONE, Math.sin(a) * r, 0.05, Math.cos(a) * r, 1.4 + random() * 2.4, 0.3, 1 + random() * 1.8, { ry: random() * 3, rx: (random() - 0.5) * 0.5, rz: (random() - 0.5) * 0.4 });
    }

    kit.build(materials, root);

    // Down among the roots, so the mound and the dead on it are lit from below
    const light = new THREE.PointLight(new THREE.Color('#e0452c'), 30, 40, 1.3);
    light.position.set(1.5, 3.2, 10.5);
    root.add(light);
    this.light = light;
    return root;
  }

  /** Grows the trunk and the crown. Returns points along the great boughs that a rope could hang from. */
  private growTree(kit: PoiKit, random: Random): THREE.Vector3[] {
    const ropes: THREE.Vector3[] = [];
    const trunk = [V(0, -0.5, 0), V(0.3, 4, 0.1), V(-0.2, 8, 0.3), V(0.2, 12.2, 0)];
    kit.tube('wood', BARK, trunk, [3.1, 2.1, 1.75, 1.9], 12, 0.22, random);
    // Strands wound around it
    for (let i = 0; i < 9; i++) {
      const start = (i / 9) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 6; k++) {
        const y = -0.3 + k * 2.15;
        const r = 2.75 - Math.min(1, y / 5) * 1.05 + random() * 0.25;
        const a = start + k * 0.24;
        pts.push(V(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      kit.tube('wood', BARK, pts, [0.85, 0.72, 0.6, 0.52, 0.5, 0.45, 0.32], 6, 0.3, random);
    }

    const grow = (from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, fork: number): void => {
      const steps = fork === 0 ? 6 : fork < 3 ? 4 : 2;
      const pts = [from];
      const radii = [radius];
      const way = dir.clone().normalize();
      const wild = fork === 0 ? 0.3 : 0.5;
      for (let k = 1; k <= steps; k++) {
        way.add(V((random() - 0.5) * wild, (random() - 0.5) * wild + 0.07, (random() - 0.5) * wild)).normalize();
        pts.push(pts[k - 1].clone().addScaledVector(way, length / steps));
        radii.push(radius * (1 - (k / steps) * 0.68));
      }
      kit.tube('wood', fork < 3 ? BARK : TWIG, pts, radii, [8, 6, 5, 3, 3][fork], fork < 2 ? 0.25 : 0, random);
      if (fork < 2) for (let k = 2; k < pts.length; k++) ropes.push(pts[k]);
      if (fork === FORKS) return;
      const children = [7, 5, 4, 3][fork];
      for (let c = 0; c < children; c++) {
        const t = c === children - 1 ? 1 : 0.28 + ((c + random() * 0.6) / children) * 0.75;
        const k = Math.min(steps - 1, Math.floor(t * steps));
        const at = pts[k].clone().lerp(pts[k + 1], Math.min(1, t * steps - k));
        const line = pts[k + 1].clone().sub(pts[k]).normalize();
        const around = V(random() - 0.5, random() - 0.35, random() - 0.5).addScaledVector(line, 0.2).normalize();
        const open = c === children - 1 ? 0.35 : 0.85 + random() * 0.35;
        grow(at, line.multiplyScalar(1).addScaledVector(around, open), length * (0.5 + random() * 0.16), radius * (1 - t * 0.68) * (c === children - 1 ? 0.95 : 0.62), fork + 1);
      }
    };
    // Low boughs reach far out, high ones up: together a fan
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996 + 0.4;
      const steep = i / 8;
      grow(
        V(0, 8.6 + steep * 3.4, 0),
        V(Math.cos(a), 0.32 + steep * steep * 2.6, Math.sin(a)),
        13.5 - steep * 1.5, 1.05 - steep * 0.25, 0
      );
    }
    return ropes;
  }

  /** The heap of roots, and the dead caught in it and in the trunk. */
  private buildMound(kit: PoiKit, random: Random): void {
    const heap = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const pos = heap.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const r = 5.4 + Math.sin(a * 5) * 0.5 + Math.sin(a * 3 + 1) * 0.6;
      pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) * 2.7 - 0.2, pos.getZ(i) * r);
    }
    heap.computeVertexNormals();
    kit.geo('wood', '#7d6a60', heap);

    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + random() * 0.2;
      const reach = 6.5 + random() * 5;
      const high = 2.6 + random() * 2.4;
      const pts: THREE.Vector3[] = [];
      const radii: number[] = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const bend = a + Math.sin(t * 5 + i) * 0.16;
        const r = 1.6 + (reach - 1.6) * t;
        pts.push(V(Math.cos(bend) * r, high * (1 - t) ** 1.6 + Math.sin(t * 9 + i * 2) * 0.22 * (1 - t) + 0.12, Math.sin(bend) * r));
        radii.push(0.72 * (1 - t) + 0.1);
      }
      kit.tube('wood', BARK, pts, radii, 6, 0.3, random);
    }

    // Reaching out of the roots
    for (let i = 0; i < 13; i++) {
      const a = Math.PI / 2 + (i - 6) * 0.42 + (random() - 0.5) * 0.2;
      const r = 3.3 + random() * 2.4;
      kit.at({ x: Math.cos(a) * r, y: 2.9 - r * 0.36, z: Math.sin(a) * r, ry: Math.PI / 2 - a, rx: 0.2 + random() * 0.5, scale: 1.35 }, () => deadFigure(kit, POSES.trapped, random));
    }
    // Out of the trunk itself
    for (let i = 0; i < 11; i++) {
      const a = Math.PI / 2 + (i - 5) * 0.53;
      const y = 4.6 + ((i * 3) % 11) * 0.72;
      kit.at({ x: Math.cos(a) * 1.6, y, z: Math.sin(a) * 1.6, ry: Math.PI / 2 - a, rx: 0.1 + random() * 0.4, rz: (random() - 0.5) * 0.7, scale: 1.25 }, () => deadFigure(kit, POSES.trapped, random));
    }
    // And away from it, through the blood
    for (let i = 0; i < 11; i++) {
      const a = Math.PI / 2 + (i - 5) * 0.36 + (random() - 0.5) * 0.25;
      const r = 7.4 + random() * 4.6;
      kit.at({ x: Math.cos(a) * r, y: 0.02, z: Math.sin(a) * r, ry: Math.PI / 2 - a + (random() - 0.5) * 0.9, scale: 1.3 }, () => deadFigure(kit, POSES.crawling, random));
    }
  }

  private hangDead(root: THREE.Group, materials: PoiMaterials, boughs: THREE.Vector3[], random: Random): void {
    this.hanged = [];
    const taken: THREE.Vector3[] = [];
    // The boughs to the front and the sides first, where they are seen from the trail
    const spots = boughs
      .filter((p) => p.y > 9.5 && p.y < 19 && Math.hypot(p.x, p.z) > 5.5)
      .sort((a, b) => b.z + Math.abs(b.x) * 0.8 - a.z - Math.abs(a.x) * 0.8);
    for (const p of spots) {
      if (taken.length >= HANGED) break;
      if (taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3.6)) continue;
      taken.push(p);
      const scale = 1.45;
      const rope = Math.min(p.y - HANG_CLEAR - 1.8 * scale, 3.2 + random() * 3.6);
      const body = new PoiKit();
      body.beam('cloth', '#6b5a48', V(0, 0, 0), V(0, -rope, 0), 0.07);
      body.at({ y: -rope, ry: random() * 6.28, scale }, () => deadFigure(body, POSES.hanged, random));
      const pivot = body.build(materials);
      pivot.position.copy(p);
      root.add(pivot);
      this.hanged.push({ pivot, phase: taken.length * 1.35, amp: 0.045 + random() * 0.04 });
    }
  }

  private buildPool(kit: PoiKit, random: Random): void {
    const shape: THREE.Vector3[] = [];
    const phase = random() * 6;
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      const r = 10.8 + Math.sin(a * 3 + phase) * 1.8 + Math.sin(a * 7 + phase * 2) * 0.9 + Math.sin(a * 13) * 0.4;
      shape.push(V(Math.cos(a) * r, 0.06, Math.sin(a) * r + 3));
    }
    for (let i = 0; i < shape.length; i++) kit.tri('blood', '#4a0504', V(0, 0.06, 3), shape[(i + 1) % shape.length], shape[i]);
  }

  private buildPikes(kit: PoiKit, random: Random): void {
    for (let i = 0; i < PIKES; i++) {
      const a = i * 2.39996;
      const r = 17 + Math.sqrt(i / PIKES) * 18;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      // Keep the way in open, and the abbeys' walls free
      if (z > 0 && Math.abs(x) < 6) continue;
      if (z < -8 && Math.abs(x) > 15) continue;
      const height = 5.8 + random() * 4.6;
      kit.at({ x, y: -0.3, z, ry: random() * 6.28, rx: (random() - 0.5) * 0.16, rz: (random() - 0.5) * 0.16 }, () => {
        kit.tube('wood', '#6b594e', [V(0, 0, 0), V(0, height, 0)], [0.1, 0.05], 5);
        kit.tube('metal', '#8a817c', [V(0, height, 0), V(0, height + 0.25, 0), V(0, height + 0.95, 0)], [0.05, 0.09, 0.005], 4);
        if (i % 6 === 5) {
          // A banner instead of a man
          rag(kit, '#5a1712', V(0.05, height - 0.1, 0), V(1.15, height - 0.35, 0.1), 2.8, random, 0.35);
          kit.beam('wood', '#6b594e', V(-0.1, height - 0.05, 0), V(1.2, height - 0.32, 0.1), 0.06);
          return;
        }
        kit.at({ y: height - 1.1 - random() * 0.6, scale: 1.4 }, () => deadFigure(kit, POSES.impaled, random, random() < 0.7));
      });
    }
  }

  public update(elapsed: number): void {
    for (const h of this.hanged) {
      h.pivot.rotation.z = Math.sin(elapsed * 0.85 + h.phase) * h.amp;
      h.pivot.rotation.x = Math.cos(elapsed * 0.6 + h.phase) * h.amp * 0.55;
    }
    if (this.light) this.light.intensity = 30 * (0.86 + Math.sin(elapsed * 4.5) * 0.08 + Math.sin(elapsed * 11) * 0.04);
  }
}

const ABBEY = { width: 14, eaves: 12, peak: 19.5, nave: 15 };

/** A pointed opening, as a hole in a wall. */
function lancet(x: number, y: number, width: number, height: number): THREE.Path {
  const w = width / 2;
  const hole = new THREE.Path();
  hole.moveTo(x - w, y);
  hole.lineTo(x + w, y);
  hole.lineTo(x + w, y + height - w * 1.7);
  hole.quadraticCurveTo(x + w * 0.9, y + height - w * 0.5, x, y + height);
  hole.quadraticCurveTo(x - w * 0.9, y + height - w * 0.5, x - w, y + height - w * 1.7);
  hole.closePath();
  return hole;
}

/** The front of a ruined abbey facing +z, with one wall of its nave still standing on the `side` away from the tree. */
function buildAbbey(kit: PoiKit, side: number, random: Random): void {
  const { width, eaves, peak, nave } = ABBEY;
  const w = width / 2;
  const front = new THREE.Shape();
  // The half towards the tree has come down
  front.moveTo(-side * w, -0.6);
  front.lineTo(-side * w, 7.6);
  front.lineTo(-side * (w - 0.9), 8.1);
  front.lineTo(-side * (w - 1.2), 9.9);
  front.lineTo(-side * (w - 2.4), 10.6);
  front.lineTo(-side * (w - 2.7), 13.2);
  front.lineTo(-side * (w - 4), 14.3);
  front.lineTo(-side * (w - 4.4), 16.6);
  front.lineTo(-side * 1.2, 18);
  front.lineTo(0, peak);
  front.lineTo(side * w, eaves);
  front.lineTo(side * w, -0.6);
  front.closePath();
  for (const x of [-3.9, 0, 3.9]) {
    front.holes.push(lancet(x, 0.9, 1.7, x === 0 ? 4.6 : 3.7));
    front.holes.push(lancet(x, 6.3, 1.9, x === 0 ? 6.6 : (x < 0) === (side > 0) ? 3.4 : 5.2));
  }
  front.holes.push(lancet(-1.25, 13.8, 0.8, 2.2), lancet(1.25, 13.8, 0.8, 2.2), lancet(0, 14.6, 0.8, 3));
  kit.slab('stone', STONE, front, 1.3);

  // Tracery, string courses and the coping of the gable
  for (const x of [-3.9, 0, 3.9]) {
    kit.beam('stone', STONE, V(x, 6.3, 0), V(x, x === 0 ? 12.4 : 9.4, 0), 0.2);
    kit.beam('stone', STONE, V(x - 0.9, 8.6, 0), V(x + 0.9, 8.6, 0), 0.16);
  }
  kit.box('stone', '#c0b4aa', side * 0.4, 5.75, 0, width - 1, 0.35, 1.8);
  kit.box('stone', '#c0b4aa', side * 1.6, 13.3, 0, width - 6.6, 0.3, 1.7);
  kit.beam('stone', '#c0b4aa', V(side * (w + 0.2), eaves + 0.1, 0), V(0, peak + 0.2, 0), 1.7, 0.4);

  // Buttress towers with their pinnacles, one of them broken
  for (const s of [-1, 1]) {
    const whole = s === side;
    const top = whole ? eaves + 1.4 : 6.8;
    const x = s * (w + 0.6);
    kit.box('stone', STONE, x, top / 2 - 0.4, 0, 2.1, top + 0.8, 2.6);
    kit.box('stone', '#c0b4aa', x, 5.75, 0, 2.5, 0.35, 3);
    if (!whole) {
      kit.chunk('stone', STONE, x, top + 0.3, 0.3, 0.9, random);
      continue;
    }
    for (const [ox, oz] of [[-0.7, -0.9], [0.7, -0.9], [-0.7, 0.9], [0.7, 0.9]]) kit.tube('stone', STONE, [V(x + ox, top, oz), V(x + ox, top + 1.1, oz), V(x + ox, top + 2.6, oz)], [0.3, 0.26, 0.02], 4);
    kit.tube('stone', STONE, [V(x, top, 0), V(x, top + 1.9, 0), V(x, top + 5.6, 0)], [0.95, 0.8, 0.03], 8);
  }

  // What stands of the nave, lower and lower towards the back
  const wall = new THREE.Shape();
  wall.moveTo(0, -0.6);
  wall.lineTo(0, eaves - 1);
  let z = 0;
  let y = eaves - 1;
  while (z < nave - 1.6) {
    z += 0.9 + random() * 1.5;
    wall.lineTo(z, y);
    y = Math.max(1.4, (eaves - 1) * (1 - (z / nave) ** 1.4) + random() * 2.2);
    wall.lineTo(z, y);
  }
  wall.lineTo(nave, y);
  wall.lineTo(nave, -0.6);
  wall.closePath();
  for (const [at, h] of [[2.8, 6.2], [6.6, 4.6]]) wall.holes.push(lancet(at, 1.8, 1.7, h));
  kit.at({ x: side * w, ry: Math.PI / 2 }, () => kit.slab('stone', STONE, wall, 1.1));
  for (const at of [4.7, 8.6]) kit.box('stone', STONE, side * (w + 1), 2.2, -at, 1.5, 5.6, 1.1);
  for (let i = 0; i < 16; i++) kit.chunk('stone', STONE, -side * (w - 1 - random() * 7) * (i % 3 ? 1 : -0.4), 0.15, -1.5 - random() * 11, 0.4 + random() * 0.9, random);
}
