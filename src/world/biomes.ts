import { BiomeId, BiomeWeights, TerrainSample, WorldParams } from './types';
import { Simplex2D, hashSeed, hash2D, lerp, smoothstep } from './noise';
import { ObeliskPathLayout } from './obeliskPath';
import { BattleLinePOI } from './pois/battleLine';
import { BombedTemplePOI } from './pois/bombedTemple';
import { CrashedAirshipPOI } from './pois/crashedAirship';
import { HangingTreePOI } from './pois/hangingTree';
import { MegaStatuesPOI } from './pois/megaStatues';
import { PoiAllocator } from './pois/poiAllocator';
import { RadarArrayPOI } from './pois/radarArray';
import { TrainDepotPOI } from './pois/trainDepot';

export interface TerrainPad {
  x: number;
  z: number;
  innerRadius: number;
  outerRadius: number;
  height: number;
}

export class WorldSampler {
  public readonly seedNum: number;
  public layout: ObeliskPathLayout | null = null;
  public megaStatues: MegaStatuesPOI | null = null;
  public radarArray: RadarArrayPOI | null = null;
  public battleLine: BattleLinePOI | null = null;
  public crashedAirship: CrashedAirshipPOI | null = null;
  public bombedTemple: BombedTemplePOI | null = null;
  public hangingTree: HangingTreePOI | null = null;
  public trainDepot: TrainDepotPOI | null = null;
  private pads: TerrainPad[] = [];
  private elevationNoise: Simplex2D;
  private detailNoise: Simplex2D;
  private biomeNoiseA: Simplex2D;
  private biomeNoiseB: Simplex2D;
  private riverNoise: Simplex2D;
  private warpNoise: Simplex2D;
  private ridgeNoise: Simplex2D;
  private trenchNoise: Simplex2D;

  constructor(seed: string) {
    this.seedNum = hashSeed(seed || 'faith-breachers');
    this.elevationNoise = new Simplex2D(this.seedNum + 101);
    this.detailNoise = new Simplex2D(this.seedNum + 202);
    this.biomeNoiseA = new Simplex2D(this.seedNum + 303);
    this.biomeNoiseB = new Simplex2D(this.seedNum + 404);
    this.riverNoise = new Simplex2D(this.seedNum + 505);
    this.warpNoise = new Simplex2D(this.seedNum + 606);
    this.ridgeNoise = new Simplex2D(this.seedNum + 707);
    this.trenchNoise = new Simplex2D(this.seedNum + 808);
  }

  public getBiomes(x: number, z: number): BiomeWeights {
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

  public clearPads(): void {
    this.pads = [];
  }

  public addPad(pad: TerrainPad): void {
    this.pads.push(pad);
  }

  public initLayout(params: WorldParams): ObeliskPathLayout {
    this.clearPads();
    this.layout = new ObeliskPathLayout((x, z, p) => this.sample(x, z, p, false), params);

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
    this.addPad({
      x: this.layout.spawnPos.x,
      z: this.layout.spawnPos.z,
      innerRadius: 7.5,
      outerRadius: 18.0,
      height: spPadHeight,
    });

    // Compute smooth graded road elevation profile from spawn -> obelisk plateau
    this.layout.computeGradedProfile(
      (x, z, p) => this.sample(x, z, p, false),
      params,
      spPadHeight,
      obsPadHeight
    );

    // Central angular-sector allocator supporting 5+ widely separated Hero POIs
    const poiAllocator = new PoiAllocator(
      this.layout,
      (x, z, p) => this.sample(x, z, p, false),
      params,
      this.seedNum
    );

    // Place Mega Statues processional canyon at player spawn, framing the road and Obelisk straight ahead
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

    // Place Hero POI: Radar Dish Array
    const radarSlot = poiAllocator.claimSlot(42, 210, 180, 120, 220);
    this.radarArray = new RadarArrayPOI(radarSlot);
    this.addPad({
      x: this.radarArray.center.x,
      z: this.radarArray.center.z,
      innerRadius: 42.0,
      outerRadius: 68.0,
      height: this.radarArray.groundY,
    });

    // Place Hero POI #3: Defeated WWI Battle Line facing the Obelisk (with Gustav Gun)
    const battleSlot = poiAllocator.claimSlot(64, 210, 180, 120, 220);
    this.battleLine = new BattleLinePOI(battleSlot, this.layout.obeliskPos);
    this.addPad({
      x: this.battleLine.center.x,
      z: this.battleLine.center.z,
      innerRadius: 62.0,
      outerRadius: 94.0,
      height: this.battleLine.groundY,
    });

    // Place Hero POI #4: Crashed Zeppelin Airship
    const airshipSlot = poiAllocator.claimSlot(56, 210, 180, 120, 220);
    this.crashedAirship = new CrashedAirshipPOI(airshipSlot);
    this.addPad({
      x: this.crashedAirship.center.x,
      z: this.crashedAirship.center.z,
      innerRadius: 46.0,
      outerRadius: 74.0,
      height: this.crashedAirship.groundY,
    });

    // Place Hero POI #5: Enterable Bombed-Out Temple / Sanctum
    const templeSlot = poiAllocator.claimSlot(38, 200, 175, 115, 205);
    this.bombedTemple = new BombedTemplePOI(templeSlot);
    this.addPad({
      x: this.bombedTemple.center.x,
      z: this.bombedTemple.center.z,
      innerRadius: 34.0,
      outerRadius: 58.0,
      height: this.bombedTemple.groundY,
    });

    // Place Hero POI #6: The Hanging Tree & Impaled Field
    const hangingSlot = poiAllocator.claimSlot(38, 195, 175, 110, 195);
    this.hangingTree = new HangingTreePOI(hangingSlot);
    this.addPad({
      x: this.hangingTree.center.x,
      z: this.hangingTree.center.z,
      innerRadius: 34.0,
      outerRadius: 58.0,
      height: this.hangingTree.groundY,
    });

    // Place Hero POI #7: Abandoned Train Depot physically linked by railway track to the Gustav Gun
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

    this.layout.computeBridges((x, z, p) => this.sample(x, z, p, true).height, params);
    return this.layout;
  }

  public sample(x: number, z: number, params: WorldParams, applyLayout = true): TerrainSample {
    const biomes = this.getBiomes(x, z);
    const pathInfo = applyLayout && this.layout ? this.layout.getPathInfo(x, z) : null;
    const spurFactor = applyLayout && this.megaStatues ? this.megaStatues.getSpurPathFactor(x, z) : 0;
    const radarSpur = applyLayout && this.radarArray ? this.radarArray.getSpurPathFactor(x, z) : 0;
    const battleSpur = applyLayout && this.battleLine ? this.battleLine.getSpurPathFactor(x, z) : 0;
    const airshipSpur = applyLayout && this.crashedAirship ? this.crashedAirship.getSpurPathFactor(x, z) : 0;
    const templeSpur = applyLayout && this.bombedTemple ? this.bombedTemple.getSpurPathFactor(x, z) : 0;
    const treeSpur = applyLayout && this.hangingTree ? this.hangingTree.getSpurPathFactor(x, z) : 0;
    const railTrack = applyLayout && this.trainDepot ? this.trainDepot.getTrackFactor(x, z) : 0;
    const pathFactor = Math.max(
      pathInfo ? pathInfo.pathFactor : 0,
      spurFactor,
      radarSpur,
      battleSpur,
      airshipSpur,
      templeSpur,
      treeSpur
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
        (this.trainDepot && this.trainDepot.isInside(x, z, 12)) ||
        railTrack > 0.2)
        ? 1.0
        : 0;
    const pathClearWide = applyLayout && pathInfo ? 1.0 - smoothstep(6.0, 16.0, pathInfo.dist) : 0;
    const clearFactor = Math.max(pathFactor, arenaFactor, poiClear);
    const trenchClear = Math.max(arenaFactor, pathClearWide, poiClear);

    // Macro rolling terrain
    const macro = this.elevationNoise.fbm(x * 0.0045, z * 0.0045, 4);
    const micro = this.detailNoise.fbm(x * 0.035, z * 0.035, 3);

    // Biome-specific base elevations
    const tundraH = 1.6 + macro * 4.5 + micro * 0.9;
    const burnedH = 3.2 + macro * 6.5 + micro * 1.4;
    const ridgeVal = this.ridgeNoise.ridged(x * 0.0085, z * 0.0085, 4);
    const spikesH = 5.0 + ridgeVal * 22.0 * params.spikeIntensity + macro * 5.0 + micro * 1.8;
    const trenchesH = 2.0 + macro * 2.2 + micro * 0.45;

    let height =
      tundraH * biomes.tundra +
      burnedH * biomes.burned +
      spikesH * biomes.spikes +
      trenchesH * biomes.trenches;

    // Winding creeks / rivers (strongest in tundra & lowlands)
    const rWarpX = x + this.warpNoise.fbm(x * 0.006, z * 0.006, 2) * 32;
    const rWarpZ = z + this.warpNoise.fbm(x * 0.006 + 52.1, z * 0.006 + 11.4, 2) * 32;
    const rVal = Math.abs(this.riverNoise.fbm(rWarpX * 0.0042, rWarpZ * 0.0042, 3));
    let riverMask = smoothstep(0.085, 0.012, rVal) * (1.0 - biomes.spikes * 0.85);
    if (riverMask > 0.001) {
      const targetBed = params.waterLevel - 2.3;
      height = lerp(height, Math.min(height, targetBed), riverMask * 0.92);
    }

    // Trench cuts in trenches & burned biomes (zigzagging ditches)
    let trenchFactor = 0;
    const trenchBiomeWeight = biomes.trenches + biomes.burned * 0.25;
    if (trenchBiomeWeight > 0.05 && params.warScars > 0.01) {
      // Quantized / jagged warp for WWI-style fire-bay zigzags
      const tx = x + Math.sin(z * 0.09) * 3.5 + this.trenchNoise.noise(x * 0.02, z * 0.02) * 6.0;
      const tz = z + Math.cos(x * 0.09) * 3.5;
      const tVal = Math.abs(this.trenchNoise.noise(tx * 0.022, tz * 0.022));
      const cut = smoothstep(0.055, 0.015, tVal);
      const lip = smoothstep(0.11, 0.06, tVal) * (1.0 - cut);
      trenchFactor = cut * trenchBiomeWeight * params.warScars * (1.0 - trenchClear);
      height -= trenchFactor * 2.4;
      height += lip * 0.55 * trenchBiomeWeight * params.warScars * (1.0 - trenchClear);
    }

    // Shell craters (grid-jittered deterministic craters, suppressed on walkable path, shoulders & obelisk arena)
    let craterFactor = 0;
    const craterWeight =
      (biomes.burned * 0.9 + biomes.trenches * 1.0 + biomes.tundra * 0.25) *
      params.warScars *
      (1.0 - Math.max(clearFactor, pathClearWide * 0.9));
    if (craterWeight > 0.05) {
      const cellSize = 18;
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox;
          const gz = cz + oz;
          const h1 = hash2D(gx, gz, this.seedNum + 911);
          if (h1 > 0.58) {
            const h2 = hash2D(gx + 17, gz - 31, this.seedNum + 912);
            const h3 = hash2D(gx - 43, gz + 29, this.seedNum + 913);
            const centerX = (gx + 0.2 + h2 * 0.6) * cellSize;
            const centerZ = (gz + 0.2 + h3 * 0.6) * cellSize;
            const radius = 2.4 + h1 * 4.2;
            const dx = x - centerX;
            const dz = z - centerZ;
            const dist = Math.sqrt(dx * dx + dz * dz);
            if (dist < radius * 1.35) {
              const t = dist / radius;
              if (t < 1.0) {
                const bowl = (1.0 - t * t) * (1.3 + h1 * 1.2);
                height -= bowl * craterWeight;
                craterFactor = Math.max(craterFactor, (1.0 - t) * craterWeight);
              } else {
                const rim = Math.sin(((t - 1.0) / 0.35) * Math.PI) * 0.35;
                height += rim * craterWeight;
              }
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
          const blend = 1.0 - smoothstep(pad.innerRadius, pad.outerRadius, d);
          height = lerp(height, pad.height, blend);
          if (blend > 0.5) {
            riverMask = lerp(riverMask, 0, (blend - 0.5) * 2.0);
          }
        }
      }
    }

    return {
      height,
      riverFactor: riverMask,
      craterFactor: Math.min(1, craterFactor),
      trenchFactor: Math.min(1, trenchFactor),
      pathFactor,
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
