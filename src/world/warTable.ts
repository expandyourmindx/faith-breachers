import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WorldSampler } from './biomes';
import { PLAYABLE_RADIUS, WorldParams } from './types';

/*
 * The war table in the nave: a wooden table under a caged lamp, carrying this run's battlefield carved in
 * miniature from the real terrain, with the Obelisk, every POI and the breach marked. Built once per world,
 * in the HQ's space, turned so that the breach's direction in the room is the same direction on the map.
 * `group` stands on the floor; the map lies on the table's top.
 */

/** The table's size: width (x), height and length (z), in meters. */
export const TABLE_SIZE = [2.7, 0.95, 4.6] as const;
/** Height of the caged lamp above the floor; the light in it hangs a little lower. */
export const TABLE_LAMP_HEIGHT = 4.9;
const TABLE_MODEL = '/models/hq/wooden_table.glb';
const LAMP_MODEL = '/models/hq/caged_hanging_light/caged_hanging_light_1k.gltf';
const LAMP_LENGTH = 1.3;

/** Meters across the carved map. */
const MAP_SIZE = 2.3;
/** Vertices along each side. */
const GRID = 96;
/** How much taller the relief is drawn than true scale. The rock walls are tall enough as they are. */
const RELIEF = 1;
/** World meters from the map's middle to its edge: the playable circle and a little more. */
const WORLD_HALF = PLAYABLE_RADIUS * 1.06;
const SCALE = MAP_SIZE / (WORLD_HALF * 2);
const BASE = 0.05;

const EARTH = new THREE.Color('#6f5b44');
const ROCK = new THREE.Color('#77736c');
const ROAD = new THREE.Color('#b3a37f');
const WATER = new THREE.Color('#3d4c57');
const OUTSIDE = new THREE.Color('#2a221c');
const CHAR = new THREE.Color('#2b2521');
/** Meters a tree darkens on the map: about one grid step. */
const TREE_CELL = 7;
/** Where a cave is cut open, in meters above the water. */
const CUT = 26;

export class WarTable {
  public readonly group = new THREE.Group();
  /** The carved map, on the table's top. */
  private readonly map = new THREE.Group();
  private terrain: THREE.Mesh | null = null;
  private readonly pins: THREE.Mesh[] = [];
  private readonly terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  private readonly brass = new THREE.MeshStandardMaterial({ color: '#b88a3a', metalness: 0.55, roughness: 0.4 });
  private readonly obsidian = new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.5 });
  private readonly red = new THREE.MeshStandardMaterial({ color: '#8c1f1a', roughness: 0.6 });

  constructor() {
    this.group.name = 'WarTable';
    this.map.position.y = TABLE_SIZE[1];
    this.group.add(this.map);
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(MAP_SIZE + 0.12, BASE, MAP_SIZE + 0.12),
      new THREE.MeshStandardMaterial({ color: '#3b2a1e', roughness: 0.85 })
    );
    base.position.y = BASE * 0.5;
    this.map.add(base);
  }

  /** Loads the table and the lamp over it. Both are credited in CREDITS.md. */
  public async loadFurniture(): Promise<void> {
    const loader = new GLTFLoader();
    const [table, lamp] = await Promise.all([
      loader.loadAsync(TABLE_MODEL).catch(() => null),
      loader.loadAsync(LAMP_MODEL).catch(() => null),
    ]);
    if (table) this.group.add(fit(table.scene, (s) => new THREE.Vector3(TABLE_SIZE[0] / s.x, TABLE_SIZE[1] / s.y, TABLE_SIZE[2] / s.z)));
    if (lamp) {
      const l = fit(lamp.scene, (s) => new THREE.Vector3().setScalar(LAMP_LENGTH / Math.max(s.x, s.z)));
      l.position.y = TABLE_LAMP_HEIGHT;
      l.rotation.y = Math.PI / 2;
      this.group.add(l);
    }
  }

  /**
   * Carves the map from `sampler`. `right` and `forward` are the HQ's axes in world XZ, so the map turns with it;
   * `breach` is where the HQ opens onto the battlefield.
   */
  public build(sampler: WorldSampler, params: WorldParams, right: THREE.Vector2, forward: THREE.Vector2, breach: THREE.Vector3): void {
    const toWorld = (u: number, v: number): { x: number; z: number } => ({
      x: right.x * u + forward.x * v,
      z: right.y * u + forward.y * v,
    });
    const floor = params.waterLevel;
    const geo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, GRID, GRID).rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    // A forest shows as dark stipple
    const wooded = new Set<number>();
    const cellOf = (x: number, z: number): number => Math.floor(x / TREE_CELL) * 4096 + Math.floor(z / TREE_CELL);
    for (const t of sampler.trunks) if (t.kind !== 'fallen' && t.height > 6) wooded.add(cellOf(t.x, t.z));
    for (let i = 0; i < pos.count; i++) {
      // Map x is the HQ's right, map z its forward: towards the breach
      const u = pos.getX(i) / SCALE;
      const v = pos.getZ(i) / SCALE;
      let y = 0;
      if (u * u + v * v > PLAYABLE_RADIUS * PLAYABLE_RADIUS) {
        c.copy(OUTSIDE);
      } else {
        const w = toWorld(u, v);
        const h = sampler.groundHeight(w.x, w.z, params);
        const s = sampler.sample(w.x, w.z, params);
        // Of a cave it shows the floor plan: its columns go up through the roof
        y = Math.min(sampler.land?.roof ? CUT : Infinity, Math.max(0, h - floor)) * SCALE * RELIEF + 0.004;
        if (h < floor + 0.2) c.copy(WATER);
        else if (s.wallDistance < 1) c.copy(ROCK);
        else c.copy(EARTH).lerp(ROAD, Math.min(1, s.pathFactor * 1.4));
        if (wooded.has(cellOf(w.x, w.z))) c.lerp(CHAR, 0.75);
      }
      pos.setY(i, y + BASE);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    if (this.terrain) {
      this.terrain.geometry.dispose();
      this.terrain.geometry = geo;
    } else {
      this.terrain = new THREE.Mesh(geo, this.terrainMat);
      this.map.add(this.terrain);
    }

    for (const p of this.pins) {
      this.map.remove(p);
      p.geometry.dispose();
    }
    this.pins.length = 0;
    const toMap = (wx: number, wz: number): { x: number; z: number } => ({
      x: (wx * right.x + wz * right.y) * SCALE,
      z: (wx * forward.x + wz * forward.y) * SCALE,
    });
    const heightAt = (wx: number, wz: number): number => Math.max(0, sampler.groundHeight(wx, wz, params) - floor) * SCALE * RELIEF + BASE;
    const pin = (geo: THREE.BufferGeometry, mat: THREE.Material, wx: number, wz: number): void => {
      const m = new THREE.Mesh(geo, mat);
      const p = toMap(wx, wz);
      m.position.set(p.x, heightAt(wx, wz), p.z);
      this.map.add(m);
      this.pins.push(m);
    };
    if (sampler.layout) {
      const o = sampler.layout.obeliskPos;
      pin(new THREE.ConeGeometry(0.018, 0.2, 4).translate(0, 0.1, 0), this.obsidian, o.x, o.z);
    }
    const pois = [sampler.megaStatues, sampler.radarArray, sampler.battleLine, sampler.crashedAirship, sampler.bombedTemple, sampler.hangingTree, sampler.trainDepot];
    for (const poi of pois) {
      if (!poi) continue;
      pin(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 6).translate(0, 0.035, 0), this.brass, poi.center.x, poi.center.z);
      pin(new THREE.SphereGeometry(0.012, 8, 6).translate(0, 0.075, 0), this.brass, poi.center.x, poi.center.z);
    }
    pin(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6).translate(0, 0.045, 0), this.brass, breach.x, breach.z);
    pin(new THREE.BoxGeometry(0.004, 0.025, 0.04).translate(0, 0.08, 0.02), this.red, breach.x, breach.z);
  }
}

/** Wraps a model so it stands on y = 0, centred on its footprint, scaled by `scaleFor(its size)`. */
function fit(scene: THREE.Object3D, scaleFor: (size: THREE.Vector3) => THREE.Vector3): THREE.Object3D {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const centre = box.getCenter(new THREE.Vector3());
  scene.position.x -= centre.x;
  scene.position.y -= box.min.y;
  scene.position.z -= centre.z;
  const holder = new THREE.Group();
  holder.scale.copy(scaleFor(box.getSize(new THREE.Vector3())));
  holder.add(scene);
  return holder;
}
