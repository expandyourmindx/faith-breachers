import * as THREE from 'three';
import { WorldSampler } from '../world/biomes';
import { CollisionWorld } from '../world/collision';
import { PoiCrate } from '../world/poiCrate';
import { PowerIcons } from '../world/powerIcons';
import type { MachineSpot, StatMachine } from '../world/statMachine';
import type { StatMachines } from '../world/statMachines';
import { Souls } from '../world/souls';
import { SupplyDrop } from '../world/supplyDrop';
import { patchMaterialWithSharedFog } from '../world/sharedFog';
import { WorldParams } from '../world/types';
import { GameplayConfig, scaleByTime } from './gameConfig';
import type { Loadout } from './loadout';
import { dealPowers, PowerId, PowerOffer } from './powers';
import { RunState } from './runState';
import { POI_MACHINES } from './slots';
import { rollWeapon, WEAPONS, WeaponDrop } from './weapons';

/** Six POIs, and the Roadside Graves. */
export const MAX_SITES = 7;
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
/** The stat machine of a POI: meters from its crate, clear of the crate's [E] and well inside the ring. */
const MACHINE_FROM = 10.5;
const MACHINE_TO = 21;
/** Meters it may stand above or below the crate, and power icons too. */
const MACHINE_RISE = 2.5;
const ICON_RISE = 1.8;
/** Power icons float this high once they can be run through, and rise and fall by this much. */
const ICON_CHEST = 1.7;
const ICON_BOB = 0.12;
/** Kept free between an icon up high and a roof. */
const ICON_ROOF = 3.5;

const TMP = new THREE.Vector3();

export interface Site {
  crate: PoiCrate;
  name: string;
  /** Beside the road: a gun early on. No POI, and no power. */
  road: boolean;
  active: boolean;
  progress: number;
  waveSent: boolean;
  /** On their way into the crate. It opens once the last one is in. */
  soulsOut: number;
  /** Captured: the ring is over, whatever is left in the crate. */
  done: boolean;
  drop: WeaponDrop | null;
  /** Null in the graves, whose machine always runs, and where there is no room for one. */
  machine: StatMachine | null;
  /** The two powers to run through once it is captured, or empty places. */
  offer: PowerOffer;
  /** One of them has been taken. */
  offerTaken: boolean;
  /** Where they come down, and how far down they are, 0 to 1. */
  readonly iconSpots: [THREE.Vector3, THREE.Vector3];
  iconDown: number;
  /** Nobody stood in it since it came down. So a power is never taken by accident, by whoever happens to be there. */
  readonly iconArmed: [boolean, boolean];
  /** Meters up while the crate is closed. */
  iconHigh: number;
}

type SpotTest = (x: number, z: number, clear: number, tilt: number, openSky: boolean) => number | null;

/** POI capture rings, weapon crates and the guns inside them. */
export class PoiCaptureSystem {
  /** The crate in reach, if it holds a gun. */
  public nearCrate: Site | null = null;
  /** The ring the player is standing in, or has started and is still close to, for the HUD bar. */
  public activeSite: Site | null = null;
  public inRing = false;
  /** Pilgrim's Compass: how many rarities better the first crate of the run is. */
  public firstCrateBetter = 0;
  public onWave?: (count: number) => void;
  /** `slot`: its place in `sites`. */
  public onCaptured?: (drop: WeaponDrop, site: Site, slot: number) => void;
  /** The player ran through a power: a new one, or one of theirs that is to evolve. `other` is the one left behind. */
  public onPower?: (id: PowerId, evolve: boolean, other: PowerId | null, poi: string) => void;
  /** Old Soldier brings a power of its own: this many more than `powerMax`. */
  public extraPowers = 0;
  /** A soul leaves the body at `at`. */
  public onSoulRise?: (x: number, y: number, z: number) => void;
  /** A soul goes into a crate that is this full, 0 to 1. */
  public onSoulTaken?: (at: THREE.Vector3, fill: number) => void;

  public readonly sites: Site[] = [];
  /** Brings the crates and machines down at the start of a run. */
  public readonly supply: SupplyDrop;
  private readonly souls: Souls;
  private readonly icons: PowerIcons;
  /** The offers of all POIs on this map, for dealing, and the loadout they were dealt for. */
  private offers: PowerOffer[] = [];
  private dealtFor = -1;
  private readonly displays = new Map<string, THREE.Group>();
  private readonly run: RunState;
  private readonly cfg: GameplayConfig;

  constructor(scene: THREE.Scene, run: RunState, cfg: GameplayConfig, private readonly loadout: Loadout, private readonly machines: StatMachines) {
    this.run = run;
    this.cfg = cfg;
    for (let i = 0; i < MAX_SITES; i++) {
      const crate = new PoiCrate();
      scene.add(crate.group);
      this.sites.push({ crate, name: '', road: false, active: false, progress: 0, waveSent: false, soulsOut: 0, done: false, drop: null, machine: null, offer: [null, null], offerTaken: false, iconSpots: [new THREE.Vector3(), new THREE.Vector3()], iconDown: 0, iconArmed: [false, false], iconHigh: 0 });
    }
    this.icons = new PowerIcons(scene);
    this.souls = new Souls(scene);
    this.supply = new SupplyDrop(scene, cfg);
    this.souls.onArrive = (i) => {
      const s = this.sites[i];
      s.soulsOut--;
      s.crate.takeSoul();
      this.onSoulTaken?.(s.crate.mouth, s.progress);
    };
    run.on('phase:change', ({ to }) => {
      if (to !== 'reliquary') return;
      this.reset();
      this.holdSupply();
    });
  }

  /** Crates and machines are not there until the player crosses the breach. */
  private holdSupply(): void {
    this.supply.hold(this.sites.flatMap((s) => [s.crate, s.road ? this.machines.graves : s.machine]));
  }

  /** Paints the powers. Call before the warm-up frame. */
  public drawIcons(): Promise<void> {
    return this.icons.draw();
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
      s.offer[0] = s.offer[1] = null;
      s.offerTaken = false;
      s.iconDown = 0;
      s.iconArmed[0] = s.iconArmed[1] = false;
      s.crate.close();
    }
    this.machines.reset();
    this.dealtFor = -1;
    for (const d of this.displays.values()) d.visible = false;
  }

  /** Call after every terrain rebuild: rebuilding clears `collisions`, so the crates must re-register. */
  public rebuild(
    sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld, poiGroups: THREE.Object3D[]
  ): void {
    const { graves } = sampler;
    this.machines.clear(graves && { ...graves.machine, y: graves.groundY }, collisions);
    const test = this.spotTest(sampler, params, collisions, poiGroups);
    const kinds = Math.abs(Math.floor(sampler.seedNum)) % POI_MACHINES.length;
    let placed = 0;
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
      site.active = site.crate.active = Boolean(entry?.poi);
      site.machine = null;
      site.crate.group.visible = site.active;
      if (!entry?.poi) return;
      site.name = entry.name;
      const c = entry.poi.center;
      const spot = this.findSpot(c.x, c.z, entry.search, sampler, test)
        ?? { x: c.x, y: Math.max(sampler.groundHeight(c.x, c.z, params), params.waterLevel), z: c.z };
      site.crate.place(spot.x, spot.y, spot.z, Math.atan2(c.x - spot.x, c.z - spot.z) + Math.PI, this.cfg.poiRing, (x, z) =>
        Math.max(sampler.groundHeight(x, z, params), params.waterLevel)
      );
      collisions.addCircle(spot.x, spot.z, PoiCrate.COLLIDER_RADIUS, spot.y + PoiCrate.COLLIDER_HEIGHT);
      // Every kind comes up as often as the others
      const def = POI_MACHINES[(kinds + placed++) % POI_MACHINES.length];
      site.machine = this.machines.placeAtPoi(i, this.findMachineSpot(site, sampler, test), def, collisions);
      if (!site.machine) console.warn(`[World] No room for a stat machine at ${site.name}`);
      this.placeIcons(site, sampler, params, test);
    });
    this.offers = this.sites.filter((s) => s.active && !s.road).map((s) => s.offer);
    this.dealtFor = -1;
    this.placeRoadCrate(this.sites[pois.length], sampler, params, collisions);
    // Rebuilt in the middle of a run by a dev panel: they are down already
    this.holdSupply();
    if (this.run.isLive && this.run.phase !== 'reliquary') this.supply.finish();
  }

  /** In the Roadside Graves, which keep its spot free. */
  private placeRoadCrate(site: Site, sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld): void {
    const { graves } = sampler;
    site.name = 'Roadside Graves';
    site.road = true;
    site.active = site.crate.active = site.crate.group.visible = graves !== null;
    if (!graves) {
      console.warn('[World] No room for the Roadside Graves');
      return;
    }
    const { x, z } = graves.crate;
    const y = sampler.groundHeight(x, z, params);
    site.crate.place(x, y, z, graves.yaw, this.cfg.roadCrateRing, (px, pz) => Math.max(sampler.groundHeight(px, pz, params), params.waterLevel));
    collisions.addCircle(x, z, PoiCrate.COLLIDER_RADIUS, y + PoiCrate.COLLIDER_HEIGHT);
  }

  private ringOf(s: Site): number {
    return s.road ? this.cfg.roadCrateRing : this.cfg.poiRing;
  }

  /** Tells the ground level at a spot if it is open, level, dry and, with `openSky`, has nothing above it. Else null. */
  private spotTest(sampler: WorldSampler, params: WorldParams, collisions: CollisionWorld, poiGroups: THREE.Object3D[]): SpotTest {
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
    return (x, z, clear, tilt, openSky) => {
      if (!collisions.isAreaClear(x, z, clear)) return null;
      const y = heightAt(x, z);
      if (y < params.waterLevel + 0.4) return null;
      let lo = y;
      let hi = y;
      for (const [ox, oz] of [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]]) {
        const h = heightAt(x + ox, z + oz);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      return hi - lo <= tilt && !(openSky && covered(x, hi, z)) ? lo : null;
    };
  }

  /** Where the machine of a POI stands: behind its crate as seen by whoever comes from the breach, facing the crate. */
  private findMachineSpot(site: Site, sampler: WorldSampler, test: SpotTest): MachineSpot | null {
    const { x: cx, y: cy, z: cz } = site.crate.position;
    const from = sampler.breach ?? { x: 0, z: 0 };
    const behind = Math.atan2(cz - from.z, cx - from.x);
    for (const pass of [{ clear: 2.4, front: 2, tilt: MAX_TILT, sky: true }, { clear: 1.8, front: 1.3, tilt: 1, sky: true }, { clear: 1.7, front: 1.1, tilt: 1.1, sky: false }]) {
      for (let r = MACHINE_FROM; r <= MACHINE_TO; r += 1.75) {
        for (let k = 0; k < 24; k++) {
          const a = behind + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
          const dx = Math.cos(a);
          const dz = Math.sin(a);
          const x = cx + dx * r;
          const z = cz + dz * r;
          if (sampler.walls && sampler.walls.distance(x, z) < pass.clear) continue;
          // Room to stand before it, then its own
          if (test(x - dx * 3, z - dz * 3, pass.front, 2, false) === null) continue;
          const y = test(x, z, pass.clear, pass.tilt, pass.sky);
          if (y !== null && Math.abs(y - cy) <= MACHINE_RISE) return { x, y, z, yaw: Math.atan2(-dx, -dz) };
        }
      }
    }
    return null;
  }

  /** Where the two powers come down: on opposite sides of the crate, with a way through both. */
  private placeIcons(site: Site, sampler: WorldSampler, params: WorldParams, test: SpotTest): void {
    const { x: cx, y: cy, z: cz } = site.crate.position;
    const from = site.machine?.position ?? sampler.breach ?? { x: 0, z: 0 };
    const across = Math.atan2(cz - from.z, cx - from.x) + Math.PI / 2;
    const { powerIconAside: aside, powerIconReach: reach } = this.cfg;
    const at = (a: number, r: number, clear: number, sky: boolean): THREE.Vector3 | null => {
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (sampler.walls && sampler.walls.distance(x, z) < clear) return null;
      const y = test(x, z, clear, 1.6, sky);
      return y !== null && Math.abs(y - cy) <= ICON_RISE ? new THREE.Vector3(x, y, z) : null;
    };
    const find = (): [THREE.Vector3, THREE.Vector3] => {
      for (const [clear, sky] of [[reach, true], [1.1, true], [0.9, false]] as const) {
        for (const r of [aside, aside * 1.3, aside * 0.8]) {
          for (let k = 0; k < 7; k++) {
            const a = across + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 9);
            const one = at(a, r, clear, sky);
            // Not always exactly opposite, but never so close that running through one could take the other
            for (const turn of [0, 0.5, -0.5, 1, -1]) {
              const two = one && at(a + Math.PI + turn, r, clear, sky);
              if (one && two) return [one, two];
            }
          }
        }
      }
      console.warn(`[World] No room for the powers at ${site.name}`);
      return [1, -1].map((s) => new THREE.Vector3(cx + Math.cos(across) * aside * s, cy, cz + Math.sin(across) * aside * s)) as [THREE.Vector3, THREE.Vector3];
    };
    const [a, b] = find();
    site.iconSpots[0].copy(a);
    site.iconSpots[1].copy(b);
    site.iconHigh = Math.max(ICON_CHEST + 2, Math.min(this.cfg.powerIconHigh, sampler.roofHeight(cx, cz, params) - cy - ICON_ROOF));
  }

  /** Spirals out from the center to the first open, level, dry spot with clear sky above it, or null. */
  private findSpot(cx: number, cz: number, maxR: number, sampler: WorldSampler, test: SpotTest): { x: number; y: number; z: number } | null {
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
          const y = test(x, z, clear, MAX_TILT, true);
          if (y !== null) return { x, y, z };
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

  /** A crate has been opened in this run. */
  public get anyOpened(): boolean {
    return this.sites.some((s) => s.done);
  }

  /** The closest crate still closed, or null. */
  public nearestClosed(p: THREE.Vector3): Site | null {
    let best: Site | null = null;
    let bestD = Infinity;
    for (const s of this.sites) {
      if (!s.active || s.done || !s.crate.landed) continue;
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
    this.supply.finish();
    const best = this.nearestClosed(p);
    if (best) this.capture(best);
    return best ? best.crate.position : null;
  }

  private capture(site: Site): void {
    const first = !this.sites.some((s) => s.done);
    site.progress = 1;
    site.done = true;
    site.drop = rollWeapon(this.cfg, Math.random, first ? this.firstCrateBetter : 0, site.road ? this.cfg.starterWeaponId : '');
    site.crate.openWith(site.drop.rarity.color);
    if (site.machine) this.machines.switchOn(site.machine);
    this.run.crateOpened(site.name, site.road, site.crate.position, this.cfg);
    this.onCaptured?.(site.drop, site, this.sites.indexOf(site));
  }

  /** An enemy that dies inside a ring, or anywhere while the player stands in one, charges its crate. Its soul flies in, and the last one opens it. */
  public addKill(x: number, y: number, z: number): void {
    const { run, cfg } = this;
    if (run.phase === 'holdout') return;
    const from = this.inRing ? this.activeSite : null;
    for (let i = 0; i < this.sites.length; i++) {
      const s = this.sites[i];
      if (!s.active || !s.crate.landed || s.done || s.progress >= 1) continue;
      // Whoever shoots outward from inside the ring must see it fill, or they never learn what it wants
      if (from ? s !== from : Math.hypot(s.crate.position.x - x, s.crate.position.z - z) > this.ringOf(s)) continue;
      s.progress = Math.min(1, s.progress + 1 / (s.road ? cfg.roadCrateKills : scaleByTime(cfg, run.hordeSec, cfg.poiKillsMin, cfg.poiKillsMax)));
      s.crate.flashRing();
      if (this.souls.send(x, y, z, s.crate.mouth, i)) {
        s.soulsOut++;
        this.onSoulRise?.(x, y, z);
      }
      return;
    }
  }

  public update(dt: number, elapsed: number, camera: THREE.Camera, fog: THREE.FogExp2 | null): void {
    const p = camera.position;
    const { cfg, run } = this;
    const outdoors = run.isLive && run.phase !== 'reliquary';
    this.nearCrate = null;
    this.activeSite = null;
    this.inRing = false;
    let nearD = cfg.crateInteractRadius;
    this.supply.update(dt, fog);
    this.souls.update(dt, cfg.soulRiseSec, cfg.soulFlySec);

    for (const s of this.sites) {
      if (!s.active || !s.crate.landed) continue;
      const d = Math.hypot(s.crate.position.x - p.x, s.crate.position.z - p.z);
      const ring = this.ringOf(s);
      const inside = outdoors && d <= ring;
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
    this.updateIcons(dt, elapsed, camera, fog, outdoors);
  }

  /** The powers over each POI: side by side up high until it is captured, then down where the player can run through one. */
  private updateIcons(dt: number, elapsed: number, camera: THREE.Camera, fog: THREE.FogExp2 | null, outdoors: boolean): void {
    const { cfg, loadout, icons } = this;
    if (this.dealtFor !== loadout.version) {
      this.dealtFor = loadout.version;
      dealPowers(this.offers, loadout.powers, loadout.evolved, cfg.powerMax + this.extraPowers);
    }
    const p = camera.position;
    // The camera's own right
    const { elements } = camera.matrixWorld;
    for (let i = 0; i < this.sites.length - 1; i++) {
      const s = this.sites[i];
      if (s.done && s.iconDown === 0) {
        // Each comes down on the side it was seen on
        const [a, b] = s.iconSpots;
        if ((b.x - a.x) * elements[0] + (b.z - a.z) * elements[2] < 0) TMP.copy(a), a.copy(b), b.copy(TMP);
      }
      if (s.done) s.iconDown = Math.min(1, s.iconDown + dt / cfg.powerIconDropSec);
      for (let k = 0; k < 2; k++) {
        const id = s.active && s.crate.landed && !s.offerTaken ? s.offer[k] : null;
        if (!id) {
          icons.hide(i * 2 + k);
          continue;
        }
        const t = s.iconDown * s.iconDown * (3 - 2 * s.iconDown);
        const size = cfg.powerIconSize * (cfg.powerIconHighScale + (1 - cfg.powerIconHighScale) * t);
        const c = s.crate.position;
        const spot = s.iconSpots[k];
        const alone = !s.offer[1 - k];
        const aside = alone ? 0 : (k * 2 - 1) * size * 0.6;
        const x = c.x + elements[0] * aside;
        const z = c.z + elements[2] * aside;
        icons.show(
          i * 2 + k, id, loadout.powers[id],
          x + (spot.x - x) * t, c.y + s.iconHigh + (spot.y + ICON_CHEST - c.y - s.iconHigh) * t + Math.sin(elapsed * 1.8 + k * 2) * ICON_BOB, z + (spot.z - z) * t, size
        );
        if (s.iconDown < 1 || !outdoors) continue;
        const near = Math.hypot(spot.x - p.x, spot.z - p.z) <= cfg.powerIconReach;
        if (!near) s.iconArmed[k] = true;
        else if (s.iconArmed[k]) {
          s.offerTaken = true;
          this.onPower?.(id, loadout.powers[id], s.offer[1 - k], s.name);
          icons.hide(i * 2);
          icons.hide(i * 2 + 1);
          break;
        }
      }
    }
    icons.commit(fog);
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
