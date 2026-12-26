import { BiomeId, BiomeWeights, PlaceId, TerrainSample, WorldParams } from './types';
import { Simplex2D, hashSeed, hash2D, lerp, smoothstep } from './noise';
import { ObeliskPathLayout } from './obeliskPath';
import { BattleLinePOI } from './pois/battleLine';
import { BombedTemplePOI } from './pois/bombedTemple';
import { CrashedAirshipPOI } from './pois/crashedAirship';
import { HangingTreePOI } from './pois/hangingTree';
import { MegaStatuesPOI } from './pois/megaStatues';
import { PoiAllocator } from './pois/poiAllocator';
import { RadarArrayPOI } from './pois/radarArray';
import { findGravesSlot, RoadsideGraves } from './pois/roadsideGraves';
import { TrainDepotPOI } from './pois/trainDepot';
import { Landform, PLACES, Place, PoiId, Trunk } from './places';
import { RockMass } from './rockMass';
import { RockWalls, type Walls } from './rockWalls';
import { Routes } from './routes';
import { GRAVES } from './terrainConfig';

export interface TerrainPad {
  x: number;
  z: number;
  innerRadius: number;
  outerRadius: number;
  height: number;
}

/** Heights of the terrain mesh's own vertices, row by row along z. */
export interface HeightGrid {
  origin: number;
  spacing: number;
  size: number;
  heights: Float32Array;
}

export class WorldSampler {
  public readonly seedNum: number;
  public readonly place: Place;
  /** The big shape of this place, if it has one. */
  public land: Landform | null = null;
  public layout: ObeliskPathLayout | null = null;
  public megaStatues: MegaStatuesPOI | null = null;
  public radarArray: RadarArrayPOI | null = null;
  public battleLine: BattleLinePOI | null = null;
  public crashedAirship: CrashedAirshipPOI | null = null;
  public bombedTemple: BombedTemplePOI | null = null;
  public hangingTree: HangingTreePOI | null = null;
  public trainDepot: TrainDepotPOI | null = null;
  /** The first stop, beside the road. No POI: it does not count towards waking the Obelisk. */
  public graves: RoadsideGraves | null = null;
  public walls: Walls | null = null;
  /** The way through, on maps where rock fills the land. */
  public routes: Routes | null = null;
  private pads: TerrainPad[] = [];
  private forest: Trunk[] | null = null;
  private breachY = 0;
  private heightGrid: HeightGrid | null = null;
  private elevationNoise: Simplex2D;
  private detailNoise: Simplex2D;
  private biomeNoiseA: Simplex2D;
  private biomeNoiseB: Simplex2D;
  private riverNoise: Simplex2D;
  private warpNoise: Simplex2D;
  private trenchNoise: Simplex2D;

  constructor(seed: string, place: PlaceId) {
    this.place = PLACES[place];
    this.seedNum = hashSeed(seed || 'faith-breachers');
    this.elevationNoise = new Simplex2D(this.seedNum + 101);
    this.detailNoise = new Simplex2D(this.seedNum + 202);
    this.biomeNoiseA = new Simplex2D(this.seedNum + 303);
    this.biomeNoiseB = new Simplex2D(this.seedNum + 404);
    this.riverNoise = new Simplex2D(this.seedNum + 505);
    this.warpNoise = new Simplex2D(this.seedNum + 606);
    this.trenchNoise = new Simplex2D(this.seedNum + 808);
  }

  public getBiomes(x: number, z: number): BiomeWeights {
    if (this.land) return this.land.at(x, z).biomes;
    // Domain warp biome boundaries for organic transitions
    const wx = x + this.warpNoise.fbm(x * 0.004, z * 0.004, 2) * 45;
    const wz = z + this.warpNoise.fbm(x * 0.004 + 19.3, z * 0.004 - 7.1, 2) * 45;

    // Two macro axes: desolation/ash vs tundra, and jagged/war-torn vs flat
    // Scaled for the ~920m playable battlefield so each biome & POI has room to breathe
    const a = this.biomeNoiseA.fbm(wx * 0.0029, wz * 0.0029, 3); // -1..1
    const b = this.biomeNoiseB.fbm(wx * 0.0029 + 41.7, wz * 0.0029 - 23.5, 3); // -1..1

    // Soft weights in 2D biome space
    let tundra = smoothstep(-0.35, 0.35, -a) * smoothstep(-0.35, 0.35, -b);
    let burned = smoothstep(-0.35, 0.35, a) * smoothstep(-0.35, 0.35, -b);
    let spikes = smoothstep(-0.3, 0.4, a) * smoothstep(-0.3, 0.4, b);
    let trenches = smoothstep(-0.35, 0.35, -a) * smoothstep(-0.35, 0.35, b);

    // Ensure non-zero sum and normalize
    const sum = tundra + burned + spikes + trenches + 1e-5;
    tundra /= sum;
    burned /= sum;
    spikes /= sum;
    trenches /= sum;

    let dominant: BiomeId = 'tundra';
    let best = tundra;
    if (burned > best) {
      best = burned;
      dominant = 'burned';
    }
    if (spikes > best) {
      best = spikes;
      dominant = 'spikes';
    }
    if (trenches > best) {
      dominant = 'trenches';
    }

    return { tundra, burned, spikes, trenches, dominant };
  }

  /** Every POI on this map. */
  public get pois(): Array<{ center: { x: number; z: number }; groundY: number; isInside(x: number, z: number, margin?: number): boolean }> {
    return [
      this.megaStatues, this.radarArray, this.battleLine, this.crashedAirship,
      this.bombedTemple, this.hangingTree, this.trainDepot,
    ].filter((p) => p !== null);
  }

  /** Middle of the breach's sill, and the flat direction it faces. */
  public get breach(): { x: number; y: number; z: number; dirX: number; dirZ: number } | null {
    const { layout, megaStatues: mega } = this;
    if (!layout) return null;
    // With the statues, the breach stands at the back of their canyon
    const x = mega ? mega.center.x - mega.forward.x * 12 : layout.spawnPos.x;
    const z = mega ? mega.center.z - mega.forward.z * 12 : layout.spawnPos.z;
    const dx = layout.obeliskPos.x - x;
    const dz = layout.obeliskPos.z - z;
    const len = Math.hypot(dx, dz) || 1;
    return { x, y: this.breachY, z, dirX: dx / len, dirZ: dz / len };
  }

  public clearPads(): void {
    this.pads = [];
  }

  public addPad(pad: TerrainPad): void {
    this.pads.push(pad);
  }

  public initLayout(params: WorldParams): ObeliskPathLayout {
    this.clearPads();
    this.walls = null;
    this.routes = null;
    this.heightGrid = null;
    this.forest = null;
    const place = this.place;
    const has = (id: PoiId): boolean => place.pois.includes(id);
    this.land = place.createLand?.(this.seedNum, params, place.terrain) ?? null;
    this.layout = new ObeliskPathLayout((x, z, p) => this.sample(x, z, p, false), params, this.land);

    // Flatten a wide, elevated final-stand plateau around the colossal Obelisk
    const obsBase = this.sample(this.layout.obeliskPos.x, this.layout.obeliskPos.z, params, false);
    const obsPadHeight = obsBase.height + 16.0;
    this.addPad({
      x: this.layout.obeliskPos.x,
      z: this.layout.obeliskPos.z,
      innerRadius: 40.0,
      outerRadius: 90.0,
      height: obsPadHeight,
    });

    // Elevated level overlook pad at player spawn so the sightline to the Obelisk clears midground hills
    const spBase = this.sample(this.layout.spawnPos.x, this.layout.spawnPos.z, params, false);
    let maxSightlineBump = 0;
    for (let i = 1; i <= 6; i++) {
      const t = i * 0.1;
      const sx = this.layout.spawnPos.x + this.layout.sightlineDir.x * this.layout.sightlineLen * t;
      const sz = this.layout.spawnPos.z + this.layout.sightlineDir.z * this.layout.sightlineLen * t;
      const sh = this.sample(sx, sz, params, false).height;
      // Check if hill rises above the straight line from spawn -> obelisk lower body
      const lineY = lerp(spBase.height, obsPadHeight + 12.0, t);
      if (sh > lineY) {
        maxSightlineBump = Math.max(maxSightlineBump, sh - lineY);
      }
    }
    const spPadHeight = Math.max(spBase.height, params.waterLevel + 0.8) + Math.min(6.5, maxSightlineBump * 0.85);
    this.breachY = spPadHeight;
    this.addPad({
      x: this.layout.spawnPos.x,
      z: this.layout.spawnPos.z,
      innerRadius: 7.5,
      outerRadius: has('megaStatues') ? 18.0 : 24.0,
      height: spPadHeight,
    });

    // Compute smooth graded road elevation profile from spawn -> obelisk plateau
    this.layout.computeGradedProfile(
      (x, z, p) => this.sample(x, z, p, false),
      params,
      spPadHeight,
      obsPadHeight,
      place.terrain.roadAboveWater
    );

    // Central angular-sector allocator supporting 5+ widely separated Hero POIs
    const poiAllocator = new PoiAllocator(
      this.layout,
      (x, z, p) => this.sample(x, z, p, false),
      params,
      this.seedNum,
      this.land
    );

    // Place Mega Statues processional canyon at player spawn, framing the road and Obelisk straight ahead
    this.megaStatues = null;
    if (has('megaStatues')) {
      const spawnSlot = {
        center: { x: this.layout.spawnPos.x, z: this.layout.spawnPos.z },
        roadLink: {
          x: this.layout.spawnPos.x + this.layout.sightlineDir.x * 56,
          z: this.layout.spawnPos.z + this.layout.sightlineDir.z * 56,
        },
        groundY: spPadHeight,
      };
      this.megaStatues = new MegaStatuesPOI(spawnSlot);
      this.addPad({
        x: this.megaStatues.center.x,
        z: this.megaStatues.center.z,
        innerRadius: 36.0,
        outerRadius: 62.0,
        height: spPadHeight,
      });
    }

    // Place Hero POI: Radar Dish Array
    this.radarArray = null;
    if (has('radarArray')) {
      const radarSlot = poiAllocator.claimSlot('radarArray', 42, 210, 180, 120, 220);
      this.radarArray = new RadarArrayPOI(radarSlot);
      this.addPad({
        x: this.radarArray.center.x,
        z: this.radarArray.center.z,
        innerRadius: 42.0,
        outerRadius: 68.0,
        height: this.radarArray.groundY,
      });
    }

    // Place Hero POI #3: Defeated WWI Battle Line facing the Obelisk (with Gustav Gun)
    this.battleLine = null;
    if (has('battleLine')) {
      const battleSlot = poiAllocator.claimSlot('battleLine', 64, 210, 180, 120, 220);
      this.battleLine = new BattleLinePOI(battleSlot, this.layout.obeliskPos);
      this.addPad({
        x: this.battleLine.center.x,
        z: this.battleLine.center.z,
        innerRadius: 62.0,
        outerRadius: 94.0,
        height: this.battleLine.groundY,
      });
    }

    // Place Hero POI #4: Crashed Zeppelin Airship
    this.crashedAirship = null;
    if (has('crashedAirship')) {
      const airshipSlot = poiAllocator.claimSlot('crashedAirship', 56, 210, 180, 120, 220);
      this.crashedAirship = new CrashedAirshipPOI(airshipSlot);
      this.addPad({
        x: this.crashedAirship.center.x,
        z: this.crashedAirship.center.z,
        innerRadius: 46.0,
        outerRadius: 74.0,
        height: this.crashedAirship.groundY,
      });
    }

    // Place Hero POI #5: Enterable Bombed-Out Temple / Sanctum
    this.bombedTemple = null;
    if (has('bombedTemple')) {
      const templeSlot = poiAllocator.claimSlot('bombedTemple', 38, 200, 175, 115, 205);
      this.bombedTemple = new BombedTemplePOI(templeSlot);
      this.addPad({
        x: this.bombedTemple.center.x,
        z: this.bombedTemple.center.z,
        innerRadius: 34.0,
        outerRadius: 58.0,
        height: this.bombedTemple.groundY,
      });
    }

    // Place Hero POI #6: The Hanging Tree & Impaled Field
    this.hangingTree = null;
    if (has('hangingTree')) {
      const hangingSlot = poiAllocator.claimSlot('hangingTree', 38, 195, 175, 110, 195);
      this.hangingTree = new HangingTreePOI(hangingSlot);
      this.addPad({
        x: this.hangingTree.center.x,
        z: this.hangingTree.center.z,
        innerRadius: 34.0,
        outerRadius: 58.0,
        height: this.hangingTree.groundY,
      });
    }

    // Place Hero POI #7: Abandoned Train Depot physically linked by railway track to the Gustav Gun
    this.trainDepot = null;
    if (has('trainDepot') && this.battleLine) {
      this.trainDepot = new TrainDepotPOI(
        this.battleLine,
        (x, z, p) => this.sample(x, z, p, false),
        params
      );
      this.addPad({
        x: this.trainDepot.center.x,
        z: this.trainDepot.center.z,
        innerRadius: 42.0,
        outerRadius: 68.0,
        height: this.trainDepot.groundY,
      });
    }

    this.placeGraves(params);

    const { land } = this;
    const free = this.buildKeepOpen(this.layout);
    land?.placeProws(this.layout, free);
    if (land?.rock) {
      this.walls = new RockMass(this.seedNum, land, free, place.terrain, params.wallHeight);
      this.routes = new Routes(this.walls, land);
    } else {
      this.walls = new RockWalls(
        this.seedNum,
        params.wallCoverage * place.walls,
        params.wallHeight,
        land ? (x, z) => Math.min(free(x, z), land.keepOpen(x, z)) : free,
        place.terrain,
        land?.prows
      );
    }
    land?.finish?.(this.walls, free, this);

    this.layout.computeBridges((x, z, p) => this.sample(x, z, p, true).height, params);
    return this.layout;
  }

  /** On every map. Last, so it can keep clear of everything else, and before the walls, which keep clear of it. */
  private placeGraves(params: WorldParams): void {
    this.graves = null;
    const slot = findGravesSlot(
      this.layout!, params,
      (x, z) => this.sample(x, z, params),
      (x, z, room) => this.pois.some((p) => p.isInside(x, z, room + 12) || Math.hypot(p.center.x - x, p.center.z - z) < GRAVES.fromPois)
    );
    if (!slot) return;
    this.graves = new RoadsideGraves(slot);
    this.addPad({ x: slot.center.x, z: slot.center.z, innerRadius: GRAVES.radius + 1, outerRadius: GRAVES.radius + GRAVES.slope, height: slot.groundY });
  }

  /** The trees of a place that is a forest. Placed on first use, so maps that are thrown out never pay for it. */
  public get trunks(): readonly Trunk[] {
    if (!this.forest) this.forest = this.layout && this.land?.placeTrunks ? this.land.placeTrunks(this.buildKeepOpen(this.layout)) : [];
    return this.forest;
  }

  /** Everything rock walls must leave open: road, spur trails, railway, POIs, spawn, Obelisk and the view to it. */
  private buildKeepOpen(layout: ObeliskPathLayout): (x: number, z: number) => number {
    const pois = [
      this.megaStatues, this.radarArray, this.battleLine, this.crashedAirship,
      this.bombedTemple, this.hangingTree, this.trainDepot,
    ].filter((p) => p !== null);
    const spurs = pois.flatMap((p) => ('roadLink' in p ? [{ from: p.center, to: p.roadLink }] : []));
    const { graves } = this;
    if (graves) spurs.push({ from: graves.center, to: graves.roadLink });
    if (this.battleLine && this.trainDepot) spurs.push({ from: this.battleLine.center, to: this.trainDepot.center });
    const TERRAIN = this.place.terrain;
    const ob = layout.obeliskPos;
    const sp = layout.spawnPos;
    const dir = layout.sightlineDir;

    return (x, z) => {
      let open = Math.min(
        Math.hypot(x - ob.x, z - ob.z) - TERRAIN.obeliskClear,
        Math.hypot(x - sp.x, z - sp.z) - TERRAIN.spawnClear,
        layout.getPathInfo(x, z).dist - TERRAIN.roadLane
      );
      const along = (x - sp.x) * dir.x + (z - sp.z) * dir.z;
      if (along > 0 && along < layout.sightlineLen) {
        const side = Math.abs((x - sp.x) * dir.z - (z - sp.z) * dir.x);
        // Same taper as ObeliskPathLayout.isInSpawnSightline
        open = Math.min(open, side - 8.5 - (along / layout.sightlineLen) * 11.5 - TERRAIN.sightlineMargin);
      }
      for (const p of pois) {
        if (p.isInside(x, z, TERRAIN.poiMargin)) return -1;
      }
      if (graves) open = Math.min(open, Math.hypot(x - graves.center.x, z - graves.center.z) - GRAVES.radius - GRAVES.margin);
      for (const { from, to } of spurs) {
        const vx = to.x - from.x;
        const vz = to.z - from.z;
        const t = Math.max(0, Math.min(1, ((x - from.x) * vx + (z - from.z) * vz) / (vx * vx + vz * vz || 1)));
        open = Math.min(open, Math.hypot(x - from.x - vx * t, z - from.z - vz * t) - TERRAIN.spurLane);
      }
      if (this.trainDepot && this.trainDepot.getTrackFactor(x, z) > 0) return -1;
      return open;
    };
  }

  /** Height of the roof above (x, z), or Infinity under the sky. */
  public roofHeight(x: number, z: number, params: WorldParams): number {
    return this.land?.roof && this.walls ? params.waterLevel + this.land.roof(x, z, this.walls.distance(x, z)) : Infinity;
  }

  /** ChunkManager hands over the mesh heights once the terrain is built. */
  public setHeightGrid(grid: HeightGrid): void {
    this.heightGrid = grid;
  }

  /**
   * Height of the ground exactly as drawn, read off the mesh triangles. Use this for anything that stands on,
   * hits or moves over the terrain: `sample()` can differ by half a meter at sharp edges and costs far more.
   */
  public groundHeight(x: number, z: number, params: WorldParams): number {
    const g = this.heightGrid;
    if (g) {
      const gx = (x - g.origin) / g.spacing;
      const gz = (z - g.origin) / g.spacing;
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      if (ix >= 0 && iz >= 0 && ix < g.size - 1 && iz < g.size - 1) {
        const fx = gx - ix;
        const fz = gz - iz;
        const i = iz * g.size + ix;
        const h10 = g.heights[i + 1];
        const h01 = g.heights[i + g.size];
        // PlaneGeometry splits each cell along the (1,0)-(0,1) diagonal
        if (fx + fz <= 1) {
          const h00 = g.heights[i];
          return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
        }
        const h11 = g.heights[i + g.size + 1];
        return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
      }
    }
    return this.sample(x, z, params).height;
  }

  public sample(x: number, z: number, params: WorldParams, applyLayout = true): TerrainSample {
    const land = this.land ? this.land.at(x, z) : null;
    const biomes = land ? land.biomes : this.getBiomes(x, z);
    const pathInfo = applyLayout && this.layout ? this.layout.getPathInfo(x, z) : null;
    const spurFactor = applyLayout && this.megaStatues ? this.megaStatues.getSpurPathFactor(x, z) : 0;
    const radarSpur = applyLayout && this.radarArray ? this.radarArray.getSpurPathFactor(x, z) : 0;
    const battleSpur = applyLayout && this.battleLine ? this.battleLine.getSpurPathFactor(x, z) : 0;
    const airshipSpur = applyLayout && this.crashedAirship ? this.crashedAirship.getSpurPathFactor(x, z) : 0;
    const templeSpur = applyLayout && this.bombedTemple ? this.bombedTemple.getSpurPathFactor(x, z) : 0;
    const treeSpur = applyLayout && this.hangingTree ? this.hangingTree.getSpurPathFactor(x, z) : 0;
    const gravesSpur = applyLayout && this.graves ? this.graves.getSpurPathFactor(x, z) : 0;
    const railTrack = applyLayout && this.trainDepot ? this.trainDepot.getTrackFactor(x, z) : 0;
    const pathFactor = Math.max(
      pathInfo ? pathInfo.pathFactor : 0,
      spurFactor,
      radarSpur,
      battleSpur,
      airshipSpur,
      templeSpur,
      treeSpur,
      gravesSpur
    );
    const arenaFactor = applyLayout && this.layout ? this.layout.getArenaFactor(x, z) : 0;
    const poiClear =
      applyLayout &&
      ((this.megaStatues && this.megaStatues.isInside(x, z, 10)) ||
        (this.radarArray && this.radarArray.isInside(x, z, 10)) ||
        (this.battleLine && this.battleLine.isInside(x, z, 12)) ||
        (this.crashedAirship && this.crashedAirship.isInside(x, z, 10)) ||
        (this.bombedTemple && this.bombedTemple.isInside(x, z, 10)) ||
        (this.hangingTree && this.hangingTree.isInside(x, z, 10)) ||
        (this.graves && this.graves.isInside(x, z, 6)) ||
        (this.trainDepot && this.trainDepot.isInside(x, z, 12)) ||
        railTrack > 0.2)
        ? 1.0
        : 0;
    const pathClearWide = applyLayout && pathInfo ? 1.0 - smoothstep(6.0, 16.0, pathInfo.dist) : 0;
    const clearFactor = Math.max(pathFactor, arenaFactor, poiClear);
    const trenchClear = Math.max(arenaFactor, pathClearWide, poiClear);

    // Calm, wide swells. The drama comes from the rock walls, not from bumps underfoot
    const T = this.place.terrain;
    const swell = this.elevationNoise.fbm(x * T.swellFrequency, z * T.swellFrequency, 2) * T.swellHeight * params.groundRelief;
    const detail = this.detailNoise.fbm(x * 0.035, z * 0.035, 2) * T.detailHeight;
    let height: number;
    let riverMask: number;
    if (land) {
      height = land.height + (swell + detail) * land.swell;
      riverMask = land.river;
    } else {
      const base = T.baseLift + 1.9 * biomes.tundra + 3.2 * biomes.burned + 4.2 * biomes.spikes + 2.3 * biomes.trenches;
      height = base + swell * (1 + biomes.spikes * 0.6) + detail;

      // Winding creeks and shallows with banks gentle enough to run down
      const rWarpX = x + this.warpNoise.fbm(x * 0.006, z * 0.006, 2) * 32;
      const rWarpZ = z + this.warpNoise.fbm(x * 0.006 + 52.1, z * 0.006 + 11.4, 2) * 32;
      const rVal = Math.abs(this.riverNoise.fbm(rWarpX * 0.0042, rWarpZ * 0.0042, 3));
      const riverStrength = 1.0 - biomes.spikes * 0.85;
      riverMask = smoothstep(0.1, 0.02, rVal) * riverStrength;
      const bank = smoothstep(T.riverBankOuter, T.riverBankInner, rVal) * riverStrength;
      if (bank > 0.001) height = lerp(height, Math.min(height, params.waterLevel - T.riverDepth), bank);
    }

    // Trenches and craters stay together on real battlefields instead of scarring the whole map
    const battlefield = smoothstep(T.battlefieldFrom, T.battlefieldTo, biomes.trenches);
    let trenchFactor = land?.trench ?? 0;
    const trenchWeight = land?.trench !== undefined ? 0 : battlefield * params.warScars * (1.0 - trenchClear);
    if (trenchWeight > 0.05) {
      // Quantized / jagged warp for WWI-style fire-bay zigzags
      const tx = x + Math.sin(z * 0.09) * 3.5 + this.trenchNoise.noise(x * 0.02, z * 0.02) * 6.0;
      const tz = z + Math.cos(x * 0.09) * 3.5;
      const tVal = Math.abs(this.trenchNoise.noise(tx * T.trenchSpacing, tz * T.trenchSpacing));
      const cut = smoothstep(T.trenchOuter, T.trenchInner, tVal);
      const lip = smoothstep(T.trenchOuter * 2, T.trenchOuter, tVal) * (1.0 - cut);
      trenchFactor = cut * trenchWeight;
      height += (lip * 0.35 - cut * T.trenchDepth) * trenchWeight;
    }

    // Shell craters (grid-jittered deterministic craters, suppressed on walkable path, shoulders & obelisk arena)
    let craterFactor = 0;
    const craterWeight =
      Math.min(1, battlefield + smoothstep(0.7, 0.95, biomes.burned) * 0.6) *
      params.warScars *
      (1.0 - Math.max(clearFactor, pathClearWide * 0.9, Math.min(1, (land?.trench ?? 0) * 6)));
    if (craterWeight > 0.05) {
      const cellSize = 18;
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox;
          const gz = cz + oz;
          const h1 = hash2D(gx, gz, this.seedNum + 911);
          if (h1 < T.craterChance) {
            const size = h1 / T.craterChance;
            const h2 = hash2D(gx + 17, gz - 31, this.seedNum + 912);
            const h3 = hash2D(gx - 43, gz + 29, this.seedNum + 913);
            const radius = T.craterMinRadius + size * T.craterRadiusRange;
            const dx = x - (gx + 0.2 + h2 * 0.6) * cellSize;
            const dz = z - (gz + 0.2 + h3 * 0.6) * cellSize;
            const t = Math.sqrt(dx * dx + dz * dz) / radius;
            if (t < 1.0) {
              const bowl = (1.0 - t * t) * (1.0 - t * t);
              height -= bowl * (T.craterMinDepth + size * T.craterDepthRange) * craterWeight;
              craterFactor = Math.max(craterFactor, (1.0 - t) * craterWeight);
            } else if (t < 1.35) {
              height += Math.sin(((t - 1.0) / 0.35) * Math.PI) * 0.2 * craterWeight;
            }
          }
        }
      }
    }

    // Grade the walkable path naturally along the ground and spiral hillside with subtle shoulders
    // Preserve river channels underneath so bridges still span real water
    if (applyLayout && this.layout && pathInfo && pathInfo.dist < 9.0) {
      const gradedY = this.layout.getGradedHeight(pathInfo.t);
      if (gradedY !== null) {
        const gradeBlend = (1.0 - smoothstep(3.2, 8.8, pathInfo.dist)) * (1.0 - riverMask * 0.96);
        height = lerp(height, gradedY, gradeBlend);
      }
    }

    // Apply generalized terrain flattening pads so every prop/structure sits flush on ground
    if (applyLayout && this.pads.length > 0) {
      for (const pad of this.pads) {
        const dx = x - pad.x;
        const dz = z - pad.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < pad.outerRadius) {
          // A pad never dams the river of a place built around one
          const blend = (1.0 - smoothstep(pad.innerRadius, pad.outerRadius, d)) * (land ? 1 - land.river : 1);
          height = lerp(height, pad.height, blend);
          if (blend > 0.5) {
            riverMask = lerp(riverMask, 0, (blend - 0.5) * 2.0);
          }
        }
      }
    }

    let wallDistance = 60;
    if (applyLayout && this.walls) {
      wallDistance = this.walls.distance(x, z);
      if (wallDistance < T.wallTalusWidth) {
        height += this.walls.height(x, z, wallDistance);
        riverMask *= smoothstep(-2, 4, wallDistance);
      }
    }

    return {
      height,
      riverFactor: riverMask,
      craterFactor: Math.min(1, craterFactor),
      trenchFactor: Math.min(1, trenchFactor),
      pathFactor,
      wallDistance,
      biomes,
    };
  }

  /** Search outward in a spiral within the playable zone for a target biome */
  public findBiomeLocation(target: BiomeId, _originX = 0, _originZ = 0): { x: number; z: number } {
    let bestLoc = { x: 0, z: 0 };
    let bestScore = -1;
    for (let r = 25; r <= 390; r += 25) {
      const steps = 20;
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        if (this.walls && this.walls.distance(x, z) < 8) continue;
        const b = this.getBiomes(x, z);
        if (b[target] > 0.62) {
          return { x, z };
        }
        if (b[target] > bestScore) {
          bestScore = b[target];
          bestLoc = { x, z };
        }
      }
    }
    return bestLoc;
  }
}
