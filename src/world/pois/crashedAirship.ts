import * as THREE from 'three';
import { CollisionWorld } from '../collision';
import { SharedPropAssets } from '../props';
import { localToWorld, PoiKit, PoiMaterials, Random, seeded, SmokeColumn, V } from './poiKit';
import { RoadsidePoi } from './roadsidePoi';

const BONE = '#8b817c';
const DARK = '#4d4644';
/** Doped canvas, no two panels quite alike. */
const SKIN = ['#4a413b', '#524842', '#423934', '#4d433d'];
const BURNT = '#241e1b';

/** The ship lies across the trail. Rings of its frame are this far apart, with this many corners. */
const RING_GAP = 4.6;
const CORNERS = 16;
const RADIUS = 10.5;
/** Nose and break of the front half, along x. It lies on the ground with its keel crushed. */
const NOSE_X = -45;
const BREAK_X = 7;
const AXIS_Y = 6.4;
/** The tail half broke off here and stands on its stump. */
const TAIL = { x: 12, y: 5.5, length: 39, rise: 0.5, turn: -0.32 };
/** Below this height over the ground a girder would be in the way, so the fire has taken it. */
const HEADROOM = 2.7;

/**
 * The Crashed Airship: a zeppelin that broke its back and burned out. Its front half is a cage of ribs you can fight
 * inside of, and the tail stands up against the sky with the skin still on it.
 */
export class CrashedAirshipPOI extends RoadsidePoi {
  public readonly clearRadius = 56;
  protected readonly trailEnd = 28;

  private fires: Array<{ light: THREE.PointLight; phase: number }> = [];
  private smoke: SmokeColumn | null = null;

  public buildGroup(assets: SharedPropAssets, seed: number, collisions?: CollisionWorld): THREE.Group {
    const root = new THREE.Group();
    root.position.set(this.center.x, this.groundY, this.center.z);
    root.rotation.y = this.yaw;
    const random = seeded(seed + 419);
    const materials = new PoiMaterials(assets);
    const kit = new PoiKit();
    const toWorld = localToWorld(this.center, this.yaw);
    const circle = (x: number, z: number, r: number, top: number): void => {
      const w = toWorld(x, z);
      collisions?.addCircle(w.x, w.z, r, this.groundY + top);
    };

    this.buildBow(kit, random, circle);
    kit.at({ x: TAIL.x, y: TAIL.y, ry: TAIL.turn, rz: TAIL.rise }, () => this.buildTail(kit, random));
    // The tail's stump rests in the ground
    for (const [x, z] of [[10.5, -6.5], [10.5, 6.5], [15, -5.2], [15.5, 5.6]]) circle(x, z, 1.1, 9);

    // Control car, torn off and dug in beside the bow
    kit.at({ x: -20, y: 1.1, z: 15.5, ry: 1.25, rx: 0.1, rz: -0.16 }, () => buildGondola(kit, random));
    const g = toWorld(-20, 15.5);
    collisions?.addBox(g.x, g.z, 3.4, 9.6, this.yaw + 1.25, this.groundY + 3.6);
    // Engines thrown clear
    for (const [x, z, turn] of [[4, 19, 0.6], [22, 14, 2.2], [-34, -15, 1.1]]) {
      kit.at({ x, y: 0.9, z, ry: turn, rx: 0.2 }, () => buildEngine(kit));
      circle(x, z, 1.3, 2.2);
    }
    this.buildDebris(kit, random);
    kit.build(materials, root);

    this.fires = [];
    const sources = [V(-7, 0.6, 1.5), V(9.5, 0.8, -2)];
    for (const [i, p] of sources.entries()) {
      const light = new THREE.PointLight(new THREE.Color('#ff6a2a'), 46, 44, 1.35);
      light.position.set(p.x, 2.4, p.z);
      root.add(light);
      this.fires.push({ light, phase: i * 2.1 });
    }
    this.smoke = new SmokeColumn([V(-7, 1, 1.5), V(9.5, 1, -2), V(12, 7, 0)], 16, 38, 2.1);
    root.add(this.smoke.mesh);
    return root;
  }

  /** The front half: rings and girders on the ground, open at both sides, a bit of skin left along its back. */
  private buildBow(kit: PoiKit, random: Random, solid: (x: number, z: number, r: number, top: number) => void): void {
    const rings: THREE.Vector3[][] = [];
    const n = Math.round((BREAK_X - NOSE_X) / RING_GAP);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = NOSE_X + t * (BREAK_X - NOSE_X);
      const r = RADIUS * Math.sqrt(Math.max(0.03, 1 - (1 - t) ** 2.3));
      // The weight has pressed it flat and out of true
      const squash = 0.86 + Math.sin(i * 1.7) * 0.05;
      const lean = Math.sin(i * 0.9) * 0.5;
      const axis = Math.min(AXIS_Y, r * 0.75);
      rings.push(Array.from({ length: CORNERS }, (_, k) => {
        const a = (k / CORNERS) * Math.PI * 2 + Math.PI / CORNERS;
        return V(x + Math.sin(a) * lean * 0.5 + (random() - 0.5) * 0.25, axis + Math.sin(a) * r * squash, Math.cos(a) * r * 1.06 + lean);
      }));
    }
    const free = (p: THREE.Vector3): boolean => p.y > HEADROOM;
    rings.forEach((ring, i) => {
      const heavy = i % 2 === 0;
      for (let k = 0; k < CORNERS; k++) {
        const a = ring[k];
        const b = ring[(k + 1) % CORNERS];
        if (a.y < -1.2 && b.y < -1.2) continue;
        // The last rings are torn off at the top
        if (i >= n - 1 && k > 3 && k < 6 + (n - i)) continue;
        girder(kit, a, b, heavy ? 0.9 : 0.55, heavy);
        // Where a rib comes down to the ground
        if ((a.y > 0) !== (b.y > 0)) {
          const t = a.y / (a.y - b.y);
          solid(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.5, 6);
        }
      }
    });
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < CORNERS; k++) {
        const a = rings[i][k];
        const b = rings[i + 1][k];
        if (!free(a) || !free(b)) continue;
        if (random() < 0.93) kit.beam('metal', BONE, a, b, 0.22);
        const c = rings[i + 1][(k + 1) % CORNERS];
        const d = rings[i][(k + 1) % CORNERS];
        if (!free(c) || !free(d)) continue;
        if (random() < 0.6) kit.wire([a, c]);
        if (random() < 0.6) kit.wire([b, d]);
        // Skin clings to the back and the nose
        const up = (a.y + c.y) / 2 / (AXIS_Y * 2.4);
        const nose = i < 3;
        if (random() < (nose ? 0.85 : up > 0.8 ? 0.42 : 0.12)) skin(kit, a, b, c, d, nose ? 0.1 : 0.45, random);
      }
    }
    // Keel walkway along the floor, buckled
    for (let i = 1; i < n; i++) {
      if (random() < 0.2) continue;
      const x = NOSE_X + (i + 0.5) * RING_GAP;
      kit.box('metal', DARK, x, 0.08, (random() - 0.5) * 0.7, RING_GAP * 0.9, 0.12, 1.3, { ry: (random() - 0.5) * 0.2, rz: (random() - 0.5) * 0.05 });
    }
    // Collapsed girders hang down inside
    for (let i = 0; i < 7; i++) {
      const ring = rings[3 + Math.floor(random() * (n - 4))];
      const from = ring[3 + Math.floor(random() * 3)];
      girder(kit, from, from.clone().add(V((random() - 0.5) * 7, -2 - random() * 4, (random() - 0.5) * 5)), 0.5, false);
    }
  }

  /** The rear half along +x, from the break to the tail cone, with its four great fins. */
  private buildTail(kit: PoiKit, random: Random): void {
    const n = 9;
    const rings = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const r = RADIUS * 0.96 * Math.sqrt(Math.max(0.012, 1 - t ** 2.1));
      return Array.from({ length: CORNERS }, (_, k) => {
        const a = (k / CORNERS) * Math.PI * 2 + Math.PI / CORNERS;
        return V(t * TAIL.length, Math.sin(a) * r, Math.cos(a) * r);
      });
    });
    rings.forEach((ring, i) => {
      for (let k = 0; k < CORNERS; k++) {
        if (i === 0 && random() < 0.35) continue;
        girder(kit, ring[k], ring[(k + 1) % CORNERS], i < 3 ? 0.8 : 0.4, i < 3);
      }
    });
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < CORNERS; k++) {
        const [a, b, c, d] = [rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % CORNERS], rings[i][(k + 1) % CORNERS]];
        kit.beam('metal', BONE, a, b, 0.2);
        // Burned up to here, whole from there on
        if (random() < i * 0.2 - 0.05) skin(kit, a, b, c, d, i < 4 ? 0.5 : 0.04, random);
        else if (random() < 0.5) kit.wire([a, c]);
      }
    }
    // Girders snapped at the break point every which way
    for (let k = 0; k < CORNERS; k++) girder(kit, rings[0][k], rings[0][k].clone().add(V(-2 - random() * 3, (random() - 0.5) * 2.4, (random() - 0.5) * 2.4)), 0.4, false);

    for (let f = 0; f < 4; f++) {
      kit.at({ rx: (f * Math.PI) / 2 }, () => {
        // Outline of one fin above the hull, in x and y
        const outline = [V(18.5, 7.2, 0), V(25, 14.6, 0), V(33.5, 16.8, 0), V(38.5, 16.2, 0), V(38.5, 1.8, 0)];
        const foot = [V(18.5, 7.2, 0), V(24, 6.4, 0), V(30, 5, 0), V(35, 3.2, 0), V(38.5, 1.4, 0)];
        for (let i = 0; i < outline.length - 1; i++) kit.beam('metal', BONE, outline[i], outline[i + 1], 0.34);
        for (let i = 1; i < 4; i++) kit.beam('metal', BONE, outline[i], foot[i], 0.24);
        for (const h of [0.35, 0.7]) kit.beam('metal', BONE, foot[1].clone().lerp(outline[1], h), foot[3].clone().lerp(outline[3], h), 0.2);
        for (let i = 0; i < 4; i++) {
          for (const [lo, hi] of [[0, 0.35], [0.35, 0.7], [0.7, 1]]) {
            if (random() < 0.24) continue;
            const p = (j: number, h: number): THREE.Vector3 => foot[j].clone().lerp(outline[j], h).setZ(0.05);
            skin(kit, p(i, lo), p(i + 1, lo), p(i + 1, hi), p(i, hi), 0.1, random);
          }
        }
        // Rudder, hanging loose from its hinge
        kit.at({ x: 38.7, ry: f % 2 ? 0.45 : -0.3 }, () => {
          skin(kit, V(0, 3, 0), V(3.4, 4, 0), V(3.4, 13.5, 0), V(0, 15.6, 0), 0, random);
          kit.beam('metal', BONE, V(3.4, 4, 0), V(3.4, 13.5, 0), 0.2);
        });
      });
    }
  }

  private buildDebris(kit: PoiKit, random: Random): void {
    // Scorched earth where it came down
    const burn: THREE.Vector3[] = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const wobble = 1 + Math.sin(a * 5) * 0.08 + Math.sin(a * 9 + 1) * 0.07;
      burn.push(V(-14 + Math.cos(a) * 33 * wobble, 0.05, Math.sin(a) * 14 * wobble));
    }
    for (let i = 0; i < burn.length; i++) kit.tri('mud', '#3f3733', V(-14, 0.05, 0), burn[(i + 1) % burn.length], burn[i]);
    // Embers in the ash
    for (let i = 0; i < 46; i++) {
      const [cx, cz] = i % 2 ? [-7, 1.5] : [9.5, -2];
      const a = random() * 6.28;
      const r = Math.sqrt(random()) * 3.4;
      kit.chunk(i % 4 ? 'mud' : 'glow', i % 4 ? '#2a2320' : '#b8471a', cx + Math.cos(a) * r, 0.04, cz + Math.sin(a) * r, 0.14 + random() * 0.4, random, 0.4);
    }
    // Girders and torn sheets flung across the field
    for (let i = 0; i < 26; i++) {
      const a = random() * 6.28;
      const r = 17 + random() * 24;
      const p = V(Math.cos(a) * r * 1.15, 0.15, Math.sin(a) * r);
      const turn = random() * 6.28;
      if (i % 3) girder(kit, p, p.clone().add(V(Math.cos(turn) * (2 + random() * 5), random() * 0.7, Math.sin(turn) * (2 + random() * 5))), 0.45, false);
      else {
        const s = 1.2 + random() * 1.8;
        kit.at({ x: p.x, y: 0.1, z: p.z, ry: turn, rx: (random() - 0.5) * 0.3 }, () => skin(kit, V(-s, 0, -s), V(s, 0.25, -s), V(s, 0, s), V(-s, 0.35, s), 0.6, random));
      }
    }
  }

  public update(elapsed: number): void {
    for (const f of this.fires) f.light.intensity = 46 * (0.78 + Math.sin(elapsed * 7.2 + f.phase) * 0.13 + Math.sin(elapsed * 13.8) * 0.07);
    this.smoke?.update(elapsed);
  }
}

/** A flat girder from a to b: two rails, and a zigzag between them if it is seen up close. */
function girder(kit: PoiKit, a: THREE.Vector3, b: THREE.Vector3, width: number, braced: boolean): void {
  const dir = b.clone().sub(a).normalize();
  const side = (Math.abs(dir.x) > 0.8 ? V(0, 1, 0) : V(1, 0, 0)).addScaledVector(dir, -(Math.abs(dir.x) > 0.8 ? dir.y : dir.x)).normalize().multiplyScalar(width / 2);
  const p = (end: THREE.Vector3, s: number): THREE.Vector3 => end.clone().addScaledVector(side, s);
  if (!braced) {
    kit.beam('metal', BONE, a, b, 0.22);
    return;
  }
  kit.beam('metal', BONE, p(a, -1), p(b, -1), 0.17);
  kit.beam('metal', BONE, p(a, 1), p(b, 1), 0.17);
  const n = Math.max(2, Math.round(a.distanceTo(b) / 1.3));
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1;
    kit.beam('metal', DARK, p(a.clone().lerp(b, i / n), s), p(a.clone().lerp(b, (i + 1) / n), -s), 0.09);
  }
}

/** A sheet of the hull between four corners. `torn` (0-1) eats into its edges and chars it. */
function skin(kit: PoiKit, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, torn: number, random: Random): void {
  const tint = random() < torn ? BURNT : SKIN[Math.floor(random() * SKIN.length)];
  if (torn < 0.15) {
    kit.quad('cloth', tint, a, b, c, d);
    return;
  }
  const mid = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);
  const rim = [a, b, c, d].flatMap((p, i, all) => {
    const next = all[(i + 1) % 4];
    return [p.clone().lerp(mid, random() * torn), p.clone().lerp(next, 0.35 + random() * 0.3).lerp(mid, random() * torn * 1.2)];
  });
  for (let i = 0; i < rim.length; i++) kit.tri('cloth', tint, mid, rim[i], rim[(i + 1) % rim.length]);
}

function buildGondola(kit: PoiKit, random: Random): void {
  kit.box('metal', DARK, 0, 0.5, 0, 2.7, 1.5, 9);
  kit.box('metal', BONE, 0, 2.8, 0, 2.9, 0.18, 9.3);
  for (const s of [-1, 1]) {
    for (let z = -4.3; z <= 4.31; z += 1.23) {
      kit.beam('metal', BONE, V(s * 1.3, 1.2, z), V(s * 1.3, 2.8, z), 0.12);
      if (z < 4 && random() < 0.35) kit.quad('cloth', SKIN[0], V(s * 1.3, 1.2, z), V(s * 1.3, 1.2, z + 1.23), V(s * 1.3, 2.75, z + 1.23), V(s * 1.3, 2.75, z));
    }
    for (const z of [-3, 3]) kit.beam('metal', DARK, V(s * 1.2, 2.8, z), V(s * 1.6, 4.4 + random(), z + (random() - 0.5) * 2), 0.14);
  }
  for (const z of [-4.5, 4.5]) kit.box('metal', DARK, 0, 1.6, z, 2.6, 2.2, 0.14);
}

function buildEngine(kit: PoiKit): void {
  kit.tube('metal', DARK, [V(0, 0, -1.9), V(0, 0, -1.2), V(0, 0, 1.2), V(0, 0, 1.8)], [0.4, 0.95, 0.95, 0.5], 12);
  kit.tube('metal', BONE, [V(0, 0, 1.8), V(0, 0, 2.2)], [0.26, 0.18], 8);
  for (const a of [0.5, 0.5 + Math.PI]) kit.at({ z: 2, rz: a }, () => kit.box('wood', '#8a7462', 1.25, 0, 0, 2.5, 0.34, 0.1, { rx: 0.5 }));
  for (const s of [-1, 1]) kit.beam('metal', BONE, V(s * 0.8, 0.4, 0), V(s * 1.5, 1.7, -0.5), 0.13);
}
