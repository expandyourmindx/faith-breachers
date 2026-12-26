import * as THREE from 'three';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { PoiCrate } from '../world/poiCrate';
import { Souls } from '../world/souls';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';
import { GameplayConfig, scaleByTime } from './gameConfig';
import { RunState } from './runState';
import { rollWeapon, WEAPONS, WeaponDrop } from './weapons';

/** Six POIs, and the crate on the road. */
const MAX_SITES = 7;
/** The crate on the road: how far from its spot it may end up, and how far from rock it stays. Meters. */
const ROAD_SEARCH = 30;
const ROAD_WALL_ROOM = 5;
/** How much of the crate's surroundings must be clear, best first. */
const CLEARANCE_PASSES = [6, 4.5, 3, 2.2];
/** Meters the ground may rise or fall across the crate. */
const MAX_TILT = 0.7;
/** Points around the crate that must have open sky, up to this many meters. */
const SKY_PROBES = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]];
const SKY_HEIGHT = 80;
/** Hovering guns are shown at this length, so a pistol reads as clearly as a long gun. */
const DISPLAY_LENGTH = 2.3;
/** Only one gun of each kind is ever drawn: on the nearest crate holding it, inside this range. */
const DISPLAY_RANGE = 90;

interface Site {
  crate: PoiCrate;
  name: string;
  /** On the road: a gun early on. No POI, and too close by to evolve a power at. */
  road: boolean;
  active: boolean;
  progress: number;
  waveSent: boolean;
  /** On their way into the crate. It opens once the last one is in. */
  soulsOut: number;
  /** Captured: the ring is over, whatever is left in the crate. */
  done: boolean;
  drop: WeaponDrop | null;
  /** The gun it opened with. While that is still inside, the crate can evolve a power instead. */
  prize: WeaponDrop | null;
}

/** POI capture rings, weapon crates and the guns inside them. */
export class PoiCaptureSystem {
  /** The crate in reach, if it holds a gun. */
  public nearCrate: Site | null = null;
  /** The ring the player is standing in, or has started and is still close to, for the HUD bar. */
  public activeSite: Site | null = null;
  public inRing = false;
  /** Standing where a crate has already been opened: its name, for the HUD. */
  public doneHere: string | null = null;
  /** Pilgrim's Compass: how many rarities better the first crate of the run is. */
  public firstCrateBetter = 0;
  public onWave?: (count: number) => void;
  public onCaptured?: (drop: WeaponDrop) => void;
  /** A soul leaves the body at `at`. */
  public onSoulRise?: (x: number, y: number, z: number) => void;
  /** A soul goes into a crate that is this full, 0 to 1. */
  public onSoulTaken?: (at: THREE.Vector3, fill: number) => void;

  private readonly sites: Site[] = [];
  private readonly souls: Souls;
  private readonly displays = new Map<string, THREE.Group>();
  private readonly run: RunState;
  private readonly cfg: GameplayConfig;

  constructor(scene: THREE.Scene, run: RunState, cfg: GameplayConfig) {
    this.run = run;
    this.cfg = cfg;
    for (let i = 0; i < MAX_SITES; i++) {
      const crate = new PoiCrate();
      scene.add(crate.group);
      this.sites.push({ crate, name: '', road: false, active: false, progress: 0, waveSent: false, soulsOut: 0, done: false, drop: null, prize: null });
    }
    this.souls = new Souls(scene);
    this.souls.onArrive = (i) => {
      const s = this.sites[i];
      s.soulsOut--;
      s.crate.takeSoul();
      this.onSoulTaken?.(s.crate.mouth, s.progress);
    };
    run.on('phase:change', ({ to }) => {
      if (to === 'reliquary') this.reset();
    });
  }

  /** Adds the floating copies of the weapon models. Call before the warm-up frame. */
  public addDisplays(scene: THREE.Scene, getModel: (id: string) => THREE.Group | null): void {
    for (const def of WEAPONS) {
      const source = getModel(def.id);
      if (!source || this.displays.has(def.id)) continue;
      const model = source.clone(true);
      model.visible = true;
      model.position.set(0, 0, 0);
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const holder = new THREE.Group();
      holder.name = `WeaponDisplay_${def.id}`;
      model.scale.multiplyScalar(DISPLAY_LENGTH / Math.max(size.x, size.y, size.z));
      // Own materials: sharing them with the arms pass would make three.js re-resolve programs every frame
      const mats = new Map<THREE.Material, THREE.Material>();
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        let mat = mats.get(src) as THREE.MeshStandardMaterial | undefined;
        if (!mat) {
          mat = src.clone();
          // Lifts the gun out of the dusk without adding a light
          mat.emissive.set('#ffffff');
          mat.emissiveMap = mat.map;
          mat.emissiveIntensity = 0.35;
          patchMaterialWithSharedFog(mat);
          mats.set(src, mat);
        }
        mesh.material = mat;
      });
      holder.add(model);
      holder.visible = false;
      scene.add(holder);
      this.displays.set(def.id, holder);
    }
  }

  private reset(): void {
    this.nearCrate = null;
    this.activeSite = null;
    this.inRing = false;
    this.souls.clear();
    for (const s of this.sites) {
      s.progress = 0;
      s.soulsOut = 0;
      s.waveSent = false;
      s.done = false;
      s.drop = null;
      s.prize = null;
      s.crate.close();
    }
    for (const d of this.displays.values()) d.visible = false;
  }

  /** Call after every terrain rebuild: rebuilding clears `collisions`, so the crates must re-register. */
  public rebuild(
    sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld, poiGroups: THREE.Object3D[]
  ): void {
    for (const g of poiGroups) g.updateMatrixWorld(true);
    // Every POI except the Mega Statues, where the run starts
    const pois = [
      { name: 'Radar Array', poi: sampler.radarArray, search: 40 },
      { name: 'Battle Line', poi: sampler.battleLine, search: 58 },
      { name: 'Crashed Airship', poi: sampler.crashedAirship, search: 50 },
      { name: 'Bombed Temple', poi: sampler.bombedTemple, search: 36 },
      { name: 'Hanging Tree', poi: sampler.hangingTree, search: 36 },
      { name: 'Train Depot', poi: sampler.trainDepot, search: 42 },
    ];
    this.run.poisOnMap = pois.filter((p) => p.poi).length;
    this.sites.forEach((site, i) => {
      const entry = pois[i];
      site.active = Boolean(entry?.poi);
      site.crate.group.visible = site.active;
      if (!entry?.poi) return;
      site.name = entry.name;
      const c = entry.poi.center;
      const spot = this.findSpot(c.x, c.z, entry.search, sampler, params, collisions, poiGroups)
        ?? { x: c.x, y: Math.max(sampler.groundHeight(c.x, c.z, params), params.waterLevel), z: c.z };
      site.crate.place(spot.x, spot.y, spot.z, Math.atan2(c.x - spot.x, c.z - spot.z) + Math.PI, this.cfg.poiRing, (x, z) =>
        Math.max(sampler.groundHeight(x, z, params), params.waterLevel)
      );
      collisions.addCircle(spot.x, spot.z, PoiCrate.COLLIDER_RADIUS, spot.y + PoiCrate.COLLIDER_HEIGHT);
    });
    this.placeRoadCrate(this.sites[pois.length], sampler, params, collisions, poiGroups);
  }

  /** After the others: its ring must not touch theirs. */
  private placeRoadCrate(
    site: Site, sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld, poiGroups: THREE.Object3D[]
  ): void {
    const { cfg } = this;
    site.name = 'Supply Crate';
    site.road = true;
    site.active = false;
    site.crate.group.visible = false;
    if (!sampler.layout) return;
    const rings = cfg.poiRing + cfg.roadCrateRing;
    const fits = (x: number, z: number): boolean =>
      (sampler.walls?.distance(x, z) ?? Infinity) > ROAD_WALL_ROOM &&
      !((sampler.land?.trench?.(x, z) ?? 0) > 0) &&
      !this.sites.some((s) => s.active && Math.hypot(s.crate.position.x - x, s.crate.position.z - z) < rings);
    // Where the road offers nothing, a little further along it
    for (let d = cfg.roadCrateDist; d < cfg.roadCrateDist + 80; d += 20) {
      const at = sampler.layout.samplePathAtDist(d);
      const spot = this.findSpot(at.x, at.z, ROAD_SEARCH, sampler, params, collisions, poiGroups, fits);
      if (!spot) continue;
      site.active = true;
      site.crate.group.visible = true;
      site.crate.place(spot.x, spot.y, spot.z, Math.atan2(-at.dirX, -at.dirZ), cfg.roadCrateRing, (x, z) =>
        Math.max(sampler.groundHeight(x, z, params), params.waterLevel)
      );
      collisions.addCircle(spot.x, spot.z, PoiCrate.COLLIDER_RADIUS, spot.y + PoiCrate.COLLIDER_HEIGHT);
      return;
    }
    console.warn('[World] No room for the crate on the road');
  }

  private ringOf(s: Site): number {
    return s.road ? this.cfg.roadCrateRing : this.cfg.poiRing;
  }

  /** Spirals out from the center to the first open, level, dry spot with clear sky above it, or null. */
  private findSpot(
    cx: number, cz: number, maxR: number, sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld,
    poiGroups: THREE.Object3D[], fits?: (x: number, z: number) => boolean
  ): { x: number; y: number; z: number } | null {
    const heightAt = (x: number, z: number): number => sampler.groundHeight(x, z, params);
    // Not everything solid has a collider (the airship's hull, for one), so look down through the real meshes too
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const from = new THREE.Vector3();
    const covered = (x: number, y: number, z: number): boolean =>
      SKY_PROBES.some(([ox, oz]) => {
        ray.set(from.set(x + ox, y + SKY_HEIGHT, z + oz), down);
        ray.far = SKY_HEIGHT - MAX_TILT;
        return ray.intersectObjects(poiGroups, true).length > 0;
      });
    // Start on the side facing the Obelisk, the way the player is headed
    const ob = sampler.layout?.obeliskPos ?? { x: 0, z: 0 };
    const facing = Math.atan2(ob.z - cz, ob.x - cx);
    for (const clear of CLEARANCE_PASSES) {
      for (let r = 0; r <= maxR; r += 2) {
        const n = Math.max(1, Math.round((r * Math.PI * 2) / 3));
        for (let k = 0; k < n; k++) {
          const a = facing + (k / n) * Math.PI * 2;
          const x = cx + Math.cos(a) * r;
          const z = cz + Math.sin(a) * r;
          if (!collisions.isAreaClear(x, z, clear) || (fits && !fits(x, z))) continue;
          const y = heightAt(x, z);
          if (y < params.waterLevel + 0.4) continue;
          let lo = y;
          let hi = y;
          for (const [ox, oz] of [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]]) {
            const h = heightAt(x + ox, z + oz);
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
          if (hi - lo <= MAX_TILT && !covered(x, hi, z)) return { x, y: lo, z };
        }
      }
    }
    return null;
  }

  /** Swaps the gun in the crate for the one passed in. Returns the new gun, or null if none is in reach. */
  public swap(held: WeaponDrop): WeaponDrop | null {
    const site = this.nearCrate;
    if (!site?.drop) return null;
    const taken = site.drop;
    site.drop = held;
    site.crate.setColor(held.rarity.color);
    return taken;
  }

  /** The crate in reach still has its prize: take the gun, or evolve a power. */
  public get canEvolve(): boolean {
    const s = this.nearCrate;
    return s !== null && !s.road && s.drop !== null && s.drop === s.prize;
  }

  /** Uses the crate in reach up for an evolution. */
  public spend(): void {
    const s = this.nearCrate;
    if (!s) return;
    s.drop = null;
    s.prize = null;
    s.crate.spend();
    this.nearCrate = null;
  }

  /** A crate has been opened in this run. */
  public get anyOpened(): boolean {
    return this.sites.some((s) => s.done);
  }

  /** The closest crate still closed, or null. */
  public nearestClosed(p: THREE.Vector3): Site | null {
    let best: Site | null = null;
    let bestD = Infinity;
    for (const s of this.sites) {
      if (!s.active || s.done) continue;
      const d = Math.hypot(s.crate.position.x - p.x, s.crate.position.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  /** Dev Mode: opens the closest closed crate and returns where it is. */
  public openNearest(p: THREE.Vector3): THREE.Vector3 | null {
    const best = this.nearestClosed(p);
    if (best) this.capture(best);
    return best ? best.crate.position : null;
  }

  private capture(site: Site): void {
    const first = !this.sites.some((s) => s.done);
    site.progress = 1;
    site.done = true;
    site.drop = site.prize = rollWeapon(this.cfg, Math.random, first ? this.firstCrateBetter : 0, site.road ? this.cfg.starterWeaponId : '');
    site.crate.openWith(site.drop.rarity.color);
    this.run.crateOpened(site.name, site.road, site.crate.position, this.cfg);
    this.onCaptured?.(site.drop);
  }

  /** An enemy that dies inside a ring charges its crate. Its soul flies in, and the last one opens it. */
  public addKill(x: number, y: number, z: number): void {
    const { run, cfg } = this;
    if (run.phase === 'holdout') return;
    for (let i = 0; i < this.sites.length; i++) {
      const s = this.sites[i];
      if (!s.active || s.done || s.progress >= 1 || Math.hypot(s.crate.position.x - x, s.crate.position.z - z) > this.ringOf(s)) continue;
      s.progress = Math.min(1, s.progress + 1 / (s.road ? cfg.roadCrateKills : scaleByTime(cfg, run.hordeSec, cfg.poiKillsMin, cfg.poiKillsMax)));
      s.crate.flashRing();
      if (this.souls.send(x, y, z, s.crate.mouth, i)) {
        s.soulsOut++;
        this.onSoulRise?.(x, y, z);
      }
      return;
    }
  }

  public update(dt: number, elapsed: number, p: THREE.Vector3): void {
    const { cfg, run } = this;
    const outdoors = run.isLive && run.phase !== 'reliquary';
    this.nearCrate = null;
    this.activeSite = null;
    this.inRing = false;
    this.doneHere = null;
    let nearD = cfg.crateInteractRadius;
    this.souls.update(dt, cfg.soulRiseSec, cfg.soulFlySec);

    for (const s of this.sites) {
      if (!s.active) continue;
      const d = Math.hypot(s.crate.position.x - p.x, s.crate.position.z - p.z);
      const ring = this.ringOf(s);
      const inside = outdoors && d <= ring;
      if (inside && s.done) this.doneHere = s.name;
      // The Obelisk holdout is its own fight; no ring nearby should distract from it
      if (!s.done && outdoors && run.phase !== 'holdout') {
        if (inside && !s.waveSent) {
          s.waveSent = true;
          this.onWave?.(s.road ? cfg.roadCrateWave : Math.round(scaleByTime(cfg, run.hordeSec, cfg.poiWaveMin, cfg.poiWaveMax)));
        }
        if (inside) s.progress = Math.min(1, s.progress + dt / cfg.poiIdleSec);
        if (inside || (s.progress > 0 && d < ring * 1.6)) {
          this.activeSite = s;
          this.inRing = inside;
        }
        if (s.progress >= 1 && s.soulsOut <= 0) {
          this.capture(s);
          this.activeSite = null;
        }
      }
      if (s.drop && outdoors && d <= nearD) {
        nearD = d;
        this.nearCrate = s;
      }
      s.crate.update(dt, elapsed, ring, s.progress, inside, cfg.crateShake, cfg.crateGlow);
    }
    this.updateDisplays(elapsed, p);
  }

  private updateDisplays(elapsed: number, p: THREE.Vector3): void {
    for (const [id, holder] of this.displays) {
      let best: Site | null = null;
      let bestD = DISPLAY_RANGE;
      for (const s of this.sites) {
        if (!s.active || s.drop?.def.id !== id) continue;
        const d = Math.hypot(s.crate.position.x - p.x, s.crate.position.z - p.z);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      holder.visible = best !== null;
      if (!best) continue;
      holder.position.copy(best.crate.weaponPos);
      holder.position.y += Math.sin(elapsed * 1.6) * 0.1;
      holder.rotation.y = elapsed * 0.7;
    }
  }
}
