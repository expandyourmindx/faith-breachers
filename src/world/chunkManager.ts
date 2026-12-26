import * as THREE from 'three';
import { buildArches } from './archMesh';
import { CityMeshes } from './cityMesh';
import { TrenchMeshes } from './trenchMesh';
import { SHAFT_COLOR, buildCaveRoof } from './caveRoof';
import { WorldSampler } from './biomes';
import { CollisionWorld } from './collision';
import { hash2D } from './noise';
import { SharedPropAssets } from './props';
import { buildProws } from './prowMesh';
import { PylonMeshes } from './pylonMesh';
import { TrunkMeshes } from './trunkMesh';
import {
  OBELISK_SCATTER_MULT,
  PROP_CULL_ENABLED,
  applySharedFogToGroup,
  patchMaterialWithDistanceShrink,
  patchMaterialWithSharedFog,
  updateSharedFogUniforms,
} from './sharedFog';
import { WorldParams } from './types';

export const CHUNK_SIZE = 88;
const CHUNK_SEGMENTS = 48;
const CHUNK_MIN = -6; // -528m..+528m (1056m x 1056m total, 12x12 = 144 chunks)
const CHUNK_MAX = 5;
const LANDMARK_CELL = 290;
const LANDMARK_WALL_GAP = 26;
const GRID_SIZE = (CHUNK_MAX - CHUNK_MIN + 1) * CHUNK_SEGMENTS + 1;
/** Slice of a rock spike the player's body can touch. */
const BODY_HEIGHT = 2.3;
/** How far from a cliff its foot darkens the ground, in meters. */
const SHADE_REACH = 10;
const CHUNK_HALF_DIAG = CHUNK_SIZE * 0.7072; // ~62.2m
const GRASS_CULL_START = 105;
const GRASS_CULL_END = 145;
/** Flooded grass stands in water up to this deep. */
const REED_DEPTH = -0.35;
/** Where moss grows, grass goes no higher above the water than this. */
const REED_HEIGHT = 0.4;
const STAKE_CULL_START = 130;
const STAKE_CULL_END = 180;

const COLOR_TUNDRA = new THREE.Color('#872d25');
const COLOR_BURNED = new THREE.Color('#66615c');
const COLOR_SPIKES = new THREE.Color('#535a66');
const COLOR_TRENCHES = new THREE.Color('#524235');
const COLOR_MUD_WET = new THREE.Color('#1c1714');
const COLOR_ASH_CHAR = new THREE.Color('#232120');
const COLOR_PATH = new THREE.Color('#9c8977');
const COLOR_RIDGE_HIGHLIGHT = new THREE.Color('#c2b6aa');
const COLOR_CLIFF_ROCK = new THREE.Color('#36383e');
/** Paler than small cliffs: most wall faces see only ambient light, and dark rock turns into a black hole. */
const COLOR_WALL_ROCK = new THREE.Color(1.5, 1.36, 1.3);

/**
 * Point lights in the world on every map, whatever stands on it. Lights without a job stay at zero. A different
 * count would recompile every lit shader.
 */
const WORLD_POINT_LIGHTS = 12;

/** Frees the meshes of a world that is being replaced. Shared ones simply upload again on their next use. */
export function disposeMeshes(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) obj.geometry.dispose();
  });
}

interface ChunkData {
  key: string;
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  group: THREE.Group;
  terrainGeo: THREE.BufferGeometry;
  waterGeo?: THREE.BufferGeometry;
  /** Grass and moss. */
  grassInsts: THREE.InstancedMesh[];
  stakeInst?: THREE.InstancedMesh;
}

export class ChunkManager {
  private scene: THREE.Scene;
  private sampler: WorldSampler;
  private assets: SharedPropAssets;
  private waterMaterial: THREE.Material;
  private terrainMaterial: THREE.MeshStandardMaterial;
  public readonly collisions = new CollisionWorld();
  private chunks = new Map<string, ChunkData>();
  private landmarks = new Map<string, THREE.Group>();
  private obeliskGroup: THREE.Group | null = null;
  private megaStatuesGroup: THREE.Group | null = null;
  private reliquaryExclusion: ((x: number, z: number) => boolean) | null = null;

  public setReliquaryExclusion(fn: ((x: number, z: number) => boolean) | null): void {
    this.reliquaryExclusion = fn;
  }
  private radarArrayGroup: THREE.Group | null = null;
  private battleLineGroup: THREE.Group | null = null;
  private crashedAirshipGroup: THREE.Group | null = null;
  private bombedTempleGroup: THREE.Group | null = null;
  private hangingTreeGroup: THREE.Group | null = null;
  private gravesGroup: THREE.Group | null = null;
  private trainDepotGroup: THREE.Group | null = null;
  private prowGroup: THREE.Group | null = null;
  private forestGroup: THREE.Group | null = null;
  private pylonGroup: THREE.Group | null = null;
  private archGroup: THREE.Group | null = null;
  private roofGroup: THREE.Group | null = null;
  private cityGroup: THREE.Group | null = null;
  private trenchGroup: THREE.Group | null = null;
  /** The layers of this place's cliffs, and how strongly they show. Read by the terrain shader. */
  private readonly strata = { uPaved: { value: 0 }, uStrata: { value: 0 }, uStrataPale: { value: new THREE.Color() }, uStrataDark: { value: new THREE.Color() } };
  private readonly trunkMeshes: TrunkMeshes;
  private readonly pylonMeshes: PylonMeshes;
  private readonly cityMeshes: CityMeshes;
  private readonly trenchMeshes: TrenchMeshes;
  private readonly spareLights = new THREE.Group();
  private built = false;
  private readonly groundHeights = new Float32Array(GRID_SIZE * GRID_SIZE);
  private propCullingEnabled = true;
  private grassFraction = 1.0;

  constructor(
    scene: THREE.Scene,
    sampler: WorldSampler,
    assets: SharedPropAssets,
    waterMaterial: THREE.Material
  ) {
    this.scene = scene;
    this.scene.add(this.spareLights);
    this.sampler = sampler;
    this.assets = assets;
    this.waterMaterial = waterMaterial;
    this.terrainMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(1.85, 1.75, 1.65),
      vertexColors: true,
      map: assets.textures.terrainAlbedo,
      normalMap: assets.textures.terrainNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: assets.textures.terrainRoughness,
      roughness: 1.0,
      metalness: 0.05,
      flatShading: false,
    });
    this.installTerrainSplatShader(this.terrainMaterial, assets.textures);
    this.trunkMeshes = new TrunkMeshes(assets.deadTreeMat);
    patchMaterialWithSharedFog(this.trunkMeshes.material);
    this.pylonMeshes = new PylonMeshes(assets.deadTreeMat);
    patchMaterialWithSharedFog(this.pylonMeshes.material);
    this.cityMeshes = new CityMeshes(assets.stoneMat);
    this.trenchMeshes = new TrenchMeshes(assets.deadTreeMat);
    patchMaterialWithSharedFog(this.terrainMaterial);
    patchMaterialWithSharedFog(assets.grassMat);
    patchMaterialWithSharedFog(assets.deadTreeMat);
    patchMaterialWithSharedFog(assets.pineTreeMat);
    patchMaterialWithSharedFog(assets.spikeMat);
    patchMaterialWithSharedFog(assets.stakeMat);
    patchMaterialWithSharedFog(assets.stoneMat);
    patchMaterialWithDistanceShrink(assets.grassMat, GRASS_CULL_START, GRASS_CULL_END);
    patchMaterialWithDistanceShrink(assets.stakeMat, STAKE_CULL_START, STAKE_CULL_END);
  }

  public setPropCullingEnabled(enabled: boolean): void {
    this.propCullingEnabled = enabled;
    PROP_CULL_ENABLED.value = enabled ? 1.0 : 0.0;
    if (!enabled) {
      for (const chunk of this.chunks.values()) {
        for (const inst of chunk.grassInsts) inst.visible = true;
        if (chunk.stakeInst) chunk.stakeInst.visible = true;
      }
    }
  }

  /** Draws only the first `fraction` of each chunk's (randomly ordered) grass instances. */
  public setGrassDensity(fraction: number): void {
    this.grassFraction = fraction;
    for (const chunk of this.chunks.values()) for (const inst of chunk.grassInsts) this.applyGrassDensity(inst);
  }

  private applyGrassDensity(inst: THREE.InstancedMesh): void {
    inst.count = Math.round(inst.instanceMatrix.count * this.grassFraction);
  }

  private installTerrainSplatShader(
    mat: THREE.MeshStandardMaterial,
    t: SharedPropAssets['textures']
  ): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTexTundra = { value: t.terrainAlbedo };
      shader.uniforms.uTexBurned = { value: t.burnedAlbedo };
      shader.uniforms.uTexSpikes = { value: t.rockGroundAlbedo };
      shader.uniforms.uTexTrenches = { value: t.trenchMudAlbedo };
      shader.uniforms.uTexPath = { value: t.mudAlbedo };
      shader.uniforms.uTexCliff = { value: t.rockAlbedo };
      shader.uniforms.uTexSnow = { value: t.snowAlbedo };
      Object.assign(shader.uniforms, this.strata);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aBiome;
          attribute vec3 aFeat;
          varying vec4 vBiome;
          varying vec3 vFeat;
          varying vec3 vWorldPosSplat;
          varying vec3 vWorldNormSplat;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vBiome = aBiome;
          vFeat = aFeat;
          vec4 wpSplat = modelMatrix * vec4(transformed, 1.0);
          vWorldPosSplat = wpSplat.xyz;
          vWorldNormSplat = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uTexTundra;
          uniform sampler2D uTexBurned;
          uniform sampler2D uTexSpikes;
          uniform sampler2D uTexTrenches;
          uniform sampler2D uTexPath;
          uniform sampler2D uTexCliff;
          uniform sampler2D uTexSnow;
          uniform float uPaved;
          uniform float uStrata;
          uniform vec3 uStrataPale;
          uniform vec3 uStrataDark;
          varying vec4 vBiome;
          varying vec3 vFeat;
          varying vec3 vWorldPosSplat;
          varying vec3 vWorldNormSplat;

          // Layers of rock: thick and thin bands that dip a little across the land
          vec3 layers(vec3 p) {
            float y = p.y + sin(p.x * 0.013 + p.z * 0.017) * 2.6 + sin(p.x * 0.071 - p.z * 0.053) * 0.5;
            float thick = 0.5 + 0.5 * sin(y * 0.52 + 1.7 * sin(y * 0.19));
            float thin = smoothstep(0.55, 0.9, sin(y * 2.3 + 2.0 * sin(y * 0.41)));
            return mix(uStrataPale, uStrataDark, clamp(thick * 0.85 + thin * 0.4, 0.0, 1.0));
          }

          float slabHash(vec2 p) {
            return fract(sin(dot(p, vec2(41.3, 289.1))) * 9371.37);
          }

          // Stone slabs in rows, each a little lighter or darker. The joints fade out before they would flicker
          float slabs(vec2 wp) {
            vec2 q = wp / vec2(2.6, 1.7);
            vec2 aa = fwidth(q);
            q.x += 0.5 * mod(floor(q.y), 2.0);
            vec2 f = fract(q);
            vec2 rim = min(f, 1.0 - f) * vec2(2.6, 1.7);
            float near = 1.0 - smoothstep(0.12, 0.5, max(aa.x, aa.y));
            float joint = mix(0.9, mix(0.22, 1.0, smoothstep(0.03, 0.14, min(rim.x, rim.y))), near);
            return joint * mix(1.0, 0.6 + 0.75 * slabHash(floor(q)), near);
          }

          vec3 sampleAntiTile(sampler2D tex, vec2 wp) {
            vec2 uv1 = wp / 10.5;
            vec2 uv2 = wp / 37.0 + vec2(0.37, 0.61);
            float blend = 0.5 + 0.5 * sin(wp.x * 0.055 + sin(wp.y * 0.043) * 1.6);
            return mix(texture2D(tex, uv1).rgb, texture2D(tex, uv2).rgb, blend * 0.36);
          }`
        )
        .replace(
          '#include <map_fragment>',
          `vec2 wp = vWorldPosSplat.xz;
          vec3 cTundra = sampleAntiTile(uTexTundra, wp) * vec3(1.38, 0.92, 0.85);
          vec3 cBurned = sampleAntiTile(uTexBurned, wp) * vec3(0.76, 0.74, 0.72);
          vec3 cSpikes = sampleAntiTile(uTexSpikes, wp) * vec3(0.88, 0.95, 1.10);
          vec3 cTrench = sampleAntiTile(uTexTrenches, wp) * vec3(1.10, 0.90, 0.74);
          vec3 cPath   = sampleAntiTile(uTexPath, wp) * vec3(1.48, 1.34, 1.16);
          // Rock faces take their texture from the side, or it would smear down the cliffs
          vec3 cliffW = pow(abs(vWorldNormSplat), vec3(3.0));
          cliffW /= cliffW.x + cliffW.y + cliffW.z;
          vec3 cCliff  = (sampleAntiTile(uTexCliff, wp) * cliffW.y
            + sampleAntiTile(uTexCliff, vWorldPosSplat.zy) * cliffW.x
            + sampleAntiTile(uTexCliff, vWorldPosSplat.xy) * cliffW.z) * vec3(0.95, 0.98, 1.06);
          vec3 cSnow   = sampleAntiTile(uTexSnow, wp) * vec3(1.22, 1.20, 1.24);

          vec4 bw = max(vBiome, vec4(0.0));
          float bSum = max(0.0001, bw.x + bw.y + bw.z + bw.w);
          bw /= bSum;

          vec3 splat = cTundra * bw.x + cBurned * bw.y + cSpikes * bw.z + cTrench * bw.w;

          // Rule 2: Wheel-rutted compacted dirt road
          float pathMask = smoothstep(0.08, 0.58, vFeat.x);
          splat = mix(splat, cPath, pathMask * 0.92);

          // Slabs, gone to mud in patches
          if (uPaved > 0.5) {
            float gone = smoothstep(0.52, 0.72, 0.5 + 0.25 * (sin(wp.x * 0.11 + 2.0 * sin(wp.y * 0.07)) + sin(wp.y * 0.13 + 1.7 * sin(wp.x * 0.09))));
            splat = mix(mix(vec3(dot(cSpikes, vec3(0.333))), vec3(0.3), 0.5) * vec3(1.5, 1.36, 1.28) * slabs(wp), splat, gone * 0.85);
          }

          // Rule 3: Steep cliffs / trench walls / crater rims -> dark_rock
          float slopeMask = 1.0 - smoothstep(0.68, 0.92, vWorldNormSplat.y);
          if (uStrata > 0.5) cCliff *= layers(vWorldPosSplat) * 3.2;
          splat = mix(splat, cCliff, slopeMask * 0.92);

          // Rule 4: Frosty ash/snowy dirt dusting on ridges & elevated mounds
          float snowMask = smoothstep(0.12, 0.88, vFeat.z) * (1.0 - slopeMask * 0.75) * (1.0 - pathMask * 0.7);
          splat = mix(splat, cSnow, snowMask * 0.68);

          // Rule 5: Wet creek beds / craters / trench bottoms darken albedo
          float wetMask = clamp(vFeat.y, 0.0, 1.0);
          splat *= mix(1.0, 0.52, wetMask * 0.82);

          diffuseColor.rgb *= splat;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.28, clamp(vFeat.y, 0.0, 1.0) * 0.78);`
        );
    };
    mat.customProgramCacheKey = () => 'fb-terrain-splat-v9';
    mat.needsUpdate = true;
  }

  public setAtmosphere(beaconColorHex: string, scatterScale: number): void {
    updateSharedFogUniforms(undefined, beaconColorHex, scatterScale);
    SHAFT_COLOR.value.set(beaconColorHex);
  }

  public setBeaconTarget(worldX: number, worldY: number, worldZ: number, cameraPos: THREE.Vector3): void {
    const tmp = new THREE.Vector3(worldX - cameraPos.x, worldY - cameraPos.y, worldZ - cameraPos.z).normalize();
    updateSharedFogUniforms(tmp);
  }

  public setSampler(sampler: WorldSampler): void {
    this.sampler = sampler;
  }

  public rebuildAll(cameraPos: THREE.Vector3, params: WorldParams): void {
    this.clearAll();
    this.built = false;
    this.update(cameraPos, params);
  }

  /** Root objects of every built POI. */
  public get poiGroups(): THREE.Object3D[] {
    return [
      this.megaStatuesGroup, this.radarArrayGroup, this.battleLineGroup, this.crashedAirshipGroup,
      this.bombedTempleGroup, this.hangingTreeGroup, this.trainDepotGroup, this.gravesGroup,
    ].filter((g): g is THREE.Group => g !== null);
  }

  public clearAll(): void {
    for (const g of [...this.poiGroups, ...this.landmarks.values(), this.obeliskGroup, this.prowGroup, this.forestGroup, this.pylonGroup, this.archGroup, this.roofGroup, this.cityGroup, this.trenchGroup]) {
      if (g) disposeMeshes(g);
    }
    if (this.prowGroup) {
      this.scene.remove(this.prowGroup);
      this.prowGroup = null;
    }
    if (this.forestGroup) {
      this.scene.remove(this.forestGroup);
      this.forestGroup = null;
    }
    if (this.pylonGroup) {
      this.scene.remove(this.pylonGroup);
      this.pylonGroup = null;
    }
    if (this.archGroup) {
      this.scene.remove(this.archGroup);
      this.archGroup = null;
    }
    if (this.roofGroup) {
      this.scene.remove(this.roofGroup);
      this.roofGroup = null;
    }
    if (this.cityGroup) {
      this.scene.remove(this.cityGroup);
      this.cityGroup = null;
    }
    if (this.trenchGroup) {
      this.scene.remove(this.trenchGroup);
      this.trenchGroup = null;
    }
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();

    for (const lm of this.landmarks.values()) {
      this.scene.remove(lm);
    }
    this.landmarks.clear();

    if (this.obeliskGroup) {
      this.scene.remove(this.obeliskGroup);
      this.obeliskGroup = null;
    }

    if (this.megaStatuesGroup) {
      this.scene.remove(this.megaStatuesGroup);
      this.megaStatuesGroup = null;
    }

    if (this.radarArrayGroup) {
      this.scene.remove(this.radarArrayGroup);
      this.radarArrayGroup = null;
    }

    if (this.battleLineGroup) {
      this.scene.remove(this.battleLineGroup);
      this.battleLineGroup = null;
    }

    if (this.crashedAirshipGroup) {
      this.scene.remove(this.crashedAirshipGroup);
      this.crashedAirshipGroup = null;
    }

    if (this.bombedTempleGroup) {
      this.scene.remove(this.bombedTempleGroup);
      this.bombedTempleGroup = null;
    }

    if (this.hangingTreeGroup) {
      this.scene.remove(this.hangingTreeGroup);
      this.hangingTreeGroup = null;
    }

    if (this.gravesGroup) {
      this.scene.remove(this.gravesGroup);
      this.gravesGroup = null;
    }

    if (this.trainDepotGroup) {
      this.scene.remove(this.trainDepotGroup);
      this.trainDepotGroup = null;
    }

    this.collisions.clear();
  }

  private disposeChunk(chunk: ChunkData): void {
    this.scene.remove(chunk.group);
    disposeMeshes(chunk.group);
  }

  public update(cameraPos: THREE.Vector3, params: WorldParams): number {
    if (this.built) {
      if (this.propCullingEnabled) {
        const grassCutoffSq = (GRASS_CULL_END + CHUNK_HALF_DIAG) ** 2;
        const stakeCutoffSq = (STAKE_CULL_END + CHUNK_HALF_DIAG) ** 2;
        for (const chunk of this.chunks.values()) {
          const dx = chunk.centerX - cameraPos.x;
          const dz = chunk.centerZ - cameraPos.z;
          const dSq = dx * dx + dz * dz;
          for (const inst of chunk.grassInsts) inst.visible = dSq <= grassCutoffSq;
          if (chunk.stakeInst) chunk.stakeInst.visible = dSq <= stakeCutoffSq;
        }
      }
      return this.chunks.size;
    }
    this.built = true;
    const { strata } = this.sampler.place;
    this.strata.uStrata.value = strata ? 1 : 0;
    this.strata.uPaved.value = this.sampler.place.paved ? 1 : 0;
    if (strata) {
      this.strata.uStrataPale.value.set(strata[0]);
      this.strata.uStrataDark.value.set(strata[1]);
    }

    // Pre-register flattening pads for secondary ruins BEFORE generating terrain chunks
    this.registerLandmarkPads(params);

    for (let cz = CHUNK_MIN; cz <= CHUNK_MAX; cz++) {
      for (let cx = CHUNK_MIN; cx <= CHUNK_MAX; cx++) {
        const key = `${cx},${cz}`;
        const chunk = this.buildChunk(cx, cz, params);
        this.chunks.set(key, chunk);
        this.scene.add(chunk.group);
      }
    }

    this.sampler.setHeightGrid({
      origin: CHUNK_MIN * CHUNK_SIZE,
      spacing: CHUNK_SIZE / CHUNK_SEGMENTS,
      size: GRID_SIZE,
      heights: this.groundHeights,
    });

    this.updateLandmarks(params);

    if (this.sampler.layout) {
      const obsPos = this.sampler.layout.obeliskPos;
      const obsY = this.sampler.sample(obsPos.x, obsPos.z, params).height;
      this.obeliskGroup = this.sampler.layout.buildMeshes(this.assets, obsY, params.waterLevel, this.collisions);
      this.scene.add(this.obeliskGroup);
    }

    if (this.sampler.megaStatues) {
      this.megaStatuesGroup = this.sampler.megaStatues.buildGroup(
        this.assets,
        this.sampler.seedNum,
        this.collisions
      );
      this.scene.add(this.megaStatuesGroup);
    }

    if (this.sampler.radarArray) {
      this.radarArrayGroup = this.sampler.radarArray.buildGroup(this.assets, this.sampler.seedNum, this.collisions);
      this.scene.add(this.radarArrayGroup);
    }

    if (this.sampler.battleLine) {
      this.battleLineGroup = this.sampler.battleLine.buildGroup(this.assets, this.sampler.seedNum, this.collisions);
      this.scene.add(this.battleLineGroup);
    }

    if (this.sampler.crashedAirship) {
      this.crashedAirshipGroup = this.sampler.crashedAirship.buildGroup(this.assets, this.sampler.seedNum, this.collisions);
      this.scene.add(this.crashedAirshipGroup);
    }

    if (this.sampler.bombedTemple) {
      this.bombedTempleGroup = this.sampler.bombedTemple.buildGroup(this.assets, this.sampler.seedNum, this.collisions);
      this.scene.add(this.bombedTempleGroup);
    }

    if (this.sampler.hangingTree) {
      this.hangingTreeGroup = this.sampler.hangingTree.buildGroup(
        this.assets,
        this.sampler.seedNum,
        this.collisions
      );
      this.scene.add(this.hangingTreeGroup);
    }

    if (this.sampler.graves) {
      this.gravesGroup = this.sampler.graves.buildGroup(this.assets, this.sampler.seedNum, this.collisions);
      this.scene.add(this.gravesGroup);
    }

    if (this.sampler.trainDepot) {
      this.trainDepotGroup = this.sampler.trainDepot.buildGroup(
        this.assets,
        this.sampler.seedNum,
        (x, z) => this.sampler.groundHeight(x, z, params),
        params.waterLevel,
        this.collisions
      );
      this.scene.add(this.trainDepotGroup);
    }

    if (this.sampler.land) {
      this.prowGroup = buildProws(
        this.sampler.land.prows,
        this.sampler.seedNum,
        this.assets.spikeMat,
        (x, z) => this.sampler.groundHeight(x, z, params),
        this.collisions
      );
      this.scene.add(this.prowGroup);
    }
    if (this.sampler.trunks.length > 0) {
      this.forestGroup = this.trunkMeshes.build(this.sampler.trunks, CHUNK_SIZE, (x, z) => this.sampler.groundHeight(x, z, params), this.collisions);
      this.scene.add(this.forestGroup);
    }
    const pylons = this.sampler.land?.pylons;
    if (pylons && pylons.length > 0) {
      this.pylonGroup = this.pylonMeshes.build(pylons, (x, z) => this.sampler.groundHeight(x, z, params), this.collisions);
      this.scene.add(this.pylonGroup);
    }
    const arches = this.sampler.land?.arches;
    if (arches && arches.length > 0) {
      this.archGroup = buildArches(arches, this.sampler.seedNum, COLOR_WALL_ROCK, this.terrainMaterial, (x, z) => this.sampler.groundHeight(x, z, params));
      this.scene.add(this.archGroup);
    }
    if (this.sampler.land?.roof) {
      this.roofGroup = buildCaveRoof(this.sampler, params.waterLevel, COLOR_WALL_ROCK, this.terrainMaterial, this.assets.spikeMat);
      this.scene.add(this.roofGroup);
    }
    const houses = this.sampler.land?.houses;
    if (houses && houses.length > 0) {
      this.cityGroup = this.cityMeshes.build(houses, this.sampler, (x, z) => this.sampler.groundHeight(x, z, params), this.collisions);
      this.scene.add(this.cityGroup);
    }
    if (this.sampler.land?.trenches) {
      this.trenchGroup = this.trenchMeshes.build(this.sampler, params, (x, z) => this.sampler.groundHeight(x, z, params));
      this.scene.add(this.trenchGroup);
    }
    this.fillLights();

    // Apply shared fog uniformly to all built POI & landmark meshes
    for (const lm of this.landmarks.values()) applySharedFogToGroup(lm);
    if (this.obeliskGroup) {
      // Clone Obelisk stone material so the "Obelisk Haze" slider affects only the Obelisk
      this.obeliskGroup.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.material === this.assets.stoneMat) {
          const obMat = this.assets.stoneMat.clone();
          obMat.userData = {};
          obMat.onBeforeCompile = () => {};
          obMat.customProgramCacheKey = () => 'obelisk-stone';
          patchMaterialWithSharedFog(obMat, OBELISK_SCATTER_MULT);
          obj.material = obMat;
        }
      });
      applySharedFogToGroup(this.obeliskGroup, OBELISK_SCATTER_MULT);
    }
    if (this.megaStatuesGroup) applySharedFogToGroup(this.megaStatuesGroup);
    if (this.radarArrayGroup) applySharedFogToGroup(this.radarArrayGroup);
    if (this.battleLineGroup) applySharedFogToGroup(this.battleLineGroup);
    if (this.crashedAirshipGroup) applySharedFogToGroup(this.crashedAirshipGroup);
    if (this.bombedTempleGroup) applySharedFogToGroup(this.bombedTempleGroup);
    if (this.hangingTreeGroup) applySharedFogToGroup(this.hangingTreeGroup);
    if (this.trainDepotGroup) applySharedFogToGroup(this.trainDepotGroup);
    if (this.gravesGroup) applySharedFogToGroup(this.gravesGroup);

    return this.chunks.size;
  }

  /** Adds or drops idle lights until the world has as many as every other map. */
  private fillLights(): void {
    let used = 0;
    for (const g of [...this.poiGroups, this.obeliskGroup]) g?.traverse((obj) => (used += obj instanceof THREE.PointLight ? 1 : 0));
    if (used > WORLD_POINT_LIGHTS) console.warn(`[World] ${used} point lights, more than WORLD_POINT_LIGHTS`);
    this.spareLights.clear();
    for (let i = used; i < WORLD_POINT_LIGHTS; i++) this.spareLights.add(new THREE.PointLight('#000000', 0, 1));
  }

  private buildChunk(cx: number, cz: number, params: WorldParams): ChunkData {
    const group = new THREE.Group();
    const worldX = cx * CHUNK_SIZE;
    const worldZ = cz * CHUNK_SIZE;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGMENTS, CHUNK_SEGMENTS);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const biomesAttr = new Float32Array(pos.count * 4);
    const featAttr = new Float32Array(pos.count * 3);
    const tmpColor = new THREE.Color();
    const onWall = new Uint8Array(pos.count);
    let hasWater = false;
    const { place } = this.sampler;
    const tundra = place.tundra ? new THREE.Color(place.tundra) : COLOR_TUNDRA;
    const burned = place.ash ? new THREE.Color(place.ash) : COLOR_BURNED;
    const road = place.roadColor ? new THREE.Color(place.roadColor) : COLOR_PATH;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = worldX + lx + CHUNK_SIZE * 0.5;
      const wz = worldZ + lz + CHUNK_SIZE * 0.5;

      const s = this.sampler.sample(wx, wz, params);
      pos.setY(i, s.height);
      if (s.wallDistance < 2) onWall[i] = 1;
      const col = i % (CHUNK_SEGMENTS + 1);
      const row = (i - col) / (CHUNK_SEGMENTS + 1);
      this.groundHeights[((cz - CHUNK_MIN) * CHUNK_SEGMENTS + row) * GRID_SIZE + (cx - CHUNK_MIN) * CHUNK_SEGMENTS + col] = s.height;

      biomesAttr[i * 4] = s.biomes.tundra;
      biomesAttr[i * 4 + 1] = s.biomes.burned;
      biomesAttr[i * 4 + 2] = s.biomes.spikes;
      biomesAttr[i * 4 + 3] = s.biomes.trenches;

      const waterProx = Math.max(0, Math.min(1, 1.0 - (s.height - params.waterLevel) / 1.4));
      const wetness = Math.min(1, Math.max(waterProx * 0.9, s.riverFactor, s.trenchFactor * 0.72, s.craterFactor * 0.55));
      const elevSnow = Math.max(0, Math.min(1, (s.height - (params.waterLevel + place.ashFrom)) / place.ashRange));
      featAttr[i * 3] = s.riverFactor < 0.35 ? s.pathFactor : 0;
      featAttr[i * 3 + 1] = wetness;
      featAttr[i * 3 + 2] = elevSnow;

      if (s.height < params.waterLevel + 0.15) {
        hasWater = true;
      }

      // Blend biome base colors
      tmpColor.setRGB(
        tundra.r * s.biomes.tundra +
          burned.r * s.biomes.burned +
          COLOR_SPIKES.r * s.biomes.spikes +
          COLOR_TRENCHES.r * s.biomes.trenches,
        tundra.g * s.biomes.tundra +
          burned.g * s.biomes.burned +
          COLOR_SPIKES.g * s.biomes.spikes +
          COLOR_TRENCHES.g * s.biomes.trenches,
        tundra.b * s.biomes.tundra +
          burned.b * s.biomes.burned +
          COLOR_SPIKES.b * s.biomes.spikes +
          COLOR_TRENCHES.b * s.biomes.trenches
      );

      // Subtle elevation shading so ridges, plateaus, and valleys read clearly
      const elevBoost = Math.max(0, Math.min(1, (s.height - params.waterLevel) / (place.ashFrom + 18.8)));
      if (elevBoost > 0.1) {
        tmpColor.lerp(COLOR_RIDGE_HIGHLIGHT, elevBoost * 0.24);
      }

      // Darken wet riverbeds, trenches, and craters for strong figure-ground contrast
      if (s.riverFactor > 0.05) {
        tmpColor.lerp(COLOR_MUD_WET, Math.min(1, s.riverFactor * 0.85));
      }
      if (s.trenchFactor > 0.05) {
        tmpColor.lerp(COLOR_MUD_WET, Math.min(1, s.trenchFactor * 0.8));
      }
      if (s.craterFactor > 0.05) {
        tmpColor.lerp(COLOR_ASH_CHAR, Math.min(1, s.craterFactor * 0.72));
      }
      if (s.pathFactor > 0.05 && s.riverFactor < 0.35) {
        tmpColor.lerp(road, Math.min(1, s.pathFactor * 0.9));
      }

      // The sky does not reach the foot of a cliff
      if (place.shade && s.wallDistance < SHADE_REACH) tmpColor.multiplyScalar(1 - place.shade * (1 - Math.max(0, s.wallDistance) / SHADE_REACH) ** 1.5);

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aBiome', new THREE.BufferAttribute(biomesAttr, 4));
    geo.setAttribute('aFeat', new THREE.BufferAttribute(featAttr, 3));
    geo.computeVertexNormals();

    // Slope-based exposed cliff rock tinting so steep walls, embankments, and ridges pop
    const normAttr = geo.attributes.normal;
    const colAttr = geo.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const ny = normAttr.getY(i);
      if (ny < 0.88) {
        const slope = Math.min(1, (0.88 - ny) / 0.38);
        const rock = onWall[i] ? COLOR_WALL_ROCK : COLOR_CLIFF_ROCK;
        const r = colAttr.getX(i) * (1 - slope * 0.72) + rock.r * (slope * 0.72);
        const g = colAttr.getY(i) * (1 - slope * 0.72) + rock.g * (slope * 0.72);
        const b = colAttr.getZ(i) * (1 - slope * 0.72) + rock.b * (slope * 0.72);
        colAttr.setXYZ(i, r, g, b);
      }
    }
    colAttr.needsUpdate = true;

    const terrainMesh = new THREE.Mesh(geo, this.terrainMaterial);
    terrainMesh.position.set(worldX + CHUNK_SIZE * 0.5, 0, worldZ + CHUNK_SIZE * 0.5);
    terrainMesh.receiveShadow = true;
    group.add(terrainMesh);

    // Add creek/water plane if chunk dips below waterLevel
    let waterGeo: THREE.BufferGeometry | undefined;
    if (hasWater) {
      waterGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 1, 1);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
      waterMesh.position.set(worldX + CHUNK_SIZE * 0.5, params.waterLevel, worldZ + CHUNK_SIZE * 0.5);
      group.add(waterMesh);
    }

    const chunk: ChunkData = {
      key: `${cx},${cz}`,
      cx,
      cz,
      centerX: worldX + CHUNK_SIZE * 0.5,
      centerZ: worldZ + CHUNK_SIZE * 0.5,
      group,
      terrainGeo: geo,
      waterGeo,
      grassInsts: [],
    };
    this.populateProps(chunk, cx, cz, worldX, worldZ, params);

    return chunk;
  }

  private populateProps(
    chunk: ChunkData,
    cx: number,
    cz: number,
    worldX: number,
    worldZ: number,
    params: WorldParams
  ): void {
    const group = chunk.group;
    const grassMatrices: THREE.Matrix4[] = [];
    const mossMatrices: THREE.Matrix4[] = [];
    const deadTreeMatrices: THREE.Matrix4[] = [];
    const pineMatrices: THREE.Matrix4[] = [];
    const spikeMatrices: THREE.Matrix4[] = [];
    const stakeMatrices: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();
    const seed = this.sampler.seedNum;

    // 1. Red Grass Tufts (dense in Tundra)
    const grassAttempts = Math.floor(140 * params.foliageDensity * this.sampler.place.grass);
    const { place } = this.sampler;
    const grassFrom = params.waterLevel + (place.flooded ? REED_DEPTH : 0.15);
    const grassTo = place.moss ? params.waterLevel + REED_HEIGHT : Infinity;
    for (let i = 0; i < grassAttempts; i++) {
      const rx = hash2D(cx * 131 + i, cz * 197 + i, seed + 11);
      const rz = hash2D(cx * 257 - i, cz * 83 + i, seed + 12);
      const wx = worldX + rx * CHUNK_SIZE;
      const wz = worldZ + rz * CHUNK_SIZE;
      const s = this.sampler.sample(wx, wz, params);
      if (s.pathFactor > 0.15 || s.wallDistance < 1 || this.reliquaryExclusion?.(wx, wz)) continue;
      if (s.height > grassFrom && s.height < grassTo && s.biomes.tundra > 0.35 && s.riverFactor < 0.25) {
        dummy.position.set(wx, s.height - 0.05, wz);
        dummy.rotation.set(0, rx * Math.PI * 2, 0);
        const sc = (0.75 + rz * 0.85) * (place.flooded ? 1.35 : 1);
        dummy.scale.set(sc, sc * (0.8 + rx * 0.6), sc);
        dummy.updateMatrix();
        grassMatrices.push(dummy.matrix.clone());
      }
    }

    // Moss cushions, in patches with bare ground in between
    const mossAttempts = Math.floor((place.moss ?? 0) * params.foliageDensity);
    for (let i = 0; i < mossAttempts; i++) {
      const rx = hash2D(cx * 149 + i, cz * 227 + i, seed + 13);
      const rz = hash2D(cx * 271 - i, cz * 97 + i, seed + 14);
      const wx = worldX + rx * CHUNK_SIZE;
      const wz = worldZ + rz * CHUNK_SIZE;
      const thick = 0.5 + 0.25 * (Math.sin(wx * 0.11 + Math.sin(wz * 0.07) * 2) + Math.sin(wz * 0.13 - Math.sin(wx * 0.05) * 2));
      const pick = hash2D(cx * 53 + i, cz * 61 - i, seed + 15);
      if (pick > 0.2 + thick) continue;
      const s = this.sampler.sample(wx, wz, params);
      if (s.height < params.waterLevel + 0.1 || s.pathFactor > 0.15 || s.wallDistance < 1 || this.reliquaryExclusion?.(wx, wz)) continue;
      dummy.position.set(wx, s.height - 0.04, wz);
      dummy.rotation.set(0, rx * Math.PI * 2, 0);
      const sc = 0.8 + rz * 0.7 + thick * 0.8;
      dummy.scale.set(sc, sc * (0.6 + pick * 0.6), sc);
      dummy.updateMatrix();
      mossMatrices.push(dummy.matrix.clone());
    }

    // 2. Dead/Burned Trees & Tundra Pines
    const treeAttempts = Math.floor(38 * params.foliageDensity * this.sampler.place.trees);
    for (let i = 0; i < treeAttempts; i++) {
      const rx = hash2D(cx * 313 + i, cz * 419 - i, seed + 21);
      const rz = hash2D(cx * 179 + i, cz * 293 + i, seed + 22);
      const rh = hash2D(cx * 641 + i, cz * 733 - i, seed + 23);
      const rw = hash2D(cx * 919 - i, cz * 521 + i, seed + 24);
      const wx = worldX + rx * CHUNK_SIZE;
      const wz = worldZ + rz * CHUNK_SIZE;
      const s = this.sampler.sample(wx, wz, params);
      if (s.pathFactor > 0.08 || s.height < params.waterLevel + 0.2 || s.riverFactor > 0.2 || s.trenchFactor > 0.2 || s.wallDistance < 3) continue;
      if (this.isNearObeliskOrSpawn(wx, wz)) continue;

      if (s.biomes.burned > 0.38 || (s.biomes.tundra > 0.4 && rx > 0.65)) {
        dummy.position.set(wx, s.height - 0.2, wz);
        dummy.rotation.set((rw - 0.5) * 0.24, rz * Math.PI * 2, (rh - 0.5) * 0.24);
        // Wide height variation: short snapped trunks (0.45x) to towering gaunt trees (2.4x)
        const heightScale = 0.45 + Math.pow(rh, 1.3) * 1.95;
        const widthScale = 0.65 + rw * 0.75;
        dummy.scale.set(widthScale, heightScale, widthScale);
        dummy.updateMatrix();
        deadTreeMatrices.push(dummy.matrix.clone());
        this.collisions.addCircle(wx, wz, 0.42 * widthScale, s.height + 9.0 * heightScale);
      } else if (s.biomes.tundra > 0.5 && rx <= 0.65) {
        dummy.position.set(wx, s.height - 0.15, wz);
        dummy.rotation.set((rw - 0.5) * 0.08, rz * Math.PI * 2, (rh - 0.5) * 0.08);
        // Varied tundra pines: stunted saplings (0.45x) up to tall conifers (2.15x)
        const heightScale = 0.45 + Math.pow(rh, 1.2) * 1.7;
        const widthScale = 0.7 + rw * 0.65;
        dummy.scale.set(widthScale, heightScale, widthScale);
        dummy.updateMatrix();
        pineMatrices.push(dummy.matrix.clone());
        this.collisions.addCircle(wx, wz, 0.35 * widthScale, s.height + 7.5 * heightScale);
      }
    }

    // 3. Shattered Rock Spikes
    const spikeAttempts = Math.floor(26 * Math.max(0.2, params.spikeIntensity) * (place.shards ?? 1));
    for (let i = 0; i < spikeAttempts; i++) {
      const rx = hash2D(cx * 503 + i, cz * 617 + i, seed + 31);
      const rz = hash2D(cx * 719 - i, cz * 389 + i, seed + 32);
      const wx = worldX + rx * CHUNK_SIZE;
      const wz = worldZ + rz * CHUNK_SIZE;
      const s = this.sampler.sample(wx, wz, params);
      if (s.pathFactor > 0.08 || this.isNearObeliskOrSpawn(wx, wz)) continue;
      // Shards crowd the foot of the rock walls and thin out fast, so the open ground stays open
      const nearWall = s.wallDistance > -5 && s.wallDistance < 9;
      const stray = s.biomes.spikes > 0.6 && s.wallDistance >= 9 && hash2D(cx * 211 + i, cz * 307 - i, seed + 33) < 0.12;
      if (nearWall || stray) {
        dummy.position.set(wx, s.height - 0.8, wz);
        // Dramatic tilted shattered basalt shards
        dummy.rotation.set((rx - 0.5) * 0.65, rz * Math.PI * 2, (rz - 0.5) * 0.65);
        const sx = 0.8 + rx * 1.4;
        const sy = (0.9 + rz * 1.7) * params.spikeIntensity;
        dummy.scale.set(sx, sy, sx);
        dummy.updateMatrix();
        spikeMatrices.push(dummy.matrix.clone());
        this.addSpikeCollider(dummy, s.height, s.height + 8.8 * sy);
      }
    }

    // 4. Trench Stakes & War Debris
    const stakeAttempts = Math.floor(32 * params.warScars);
    for (let i = 0; i < stakeAttempts; i++) {
      const rx = hash2D(cx * 821 + i, cz * 907 - i, seed + 41);
      const rz = hash2D(cx * 461 + i, cz * 557 + i, seed + 42);
      const wx = worldX + rx * CHUNK_SIZE;
      const wz = worldZ + rz * CHUNK_SIZE;
      const s = this.sampler.sample(wx, wz, params);
      if (s.pathFactor > 0.1 || s.wallDistance < 2 || this.isNearObeliskOrSpawn(wx, wz)) continue;
      if (s.height > params.waterLevel && (s.biomes.trenches > 0.4 || s.craterFactor > 0.2)) {
        dummy.position.set(wx, s.height + 0.45, wz);
        dummy.rotation.set((rx - 0.5) * 0.5, rz * Math.PI * 2, (rz - 0.5) * 0.5);
        dummy.scale.set(1, 0.8 + rx * 0.7, 1);
        dummy.updateMatrix();
        stakeMatrices.push(dummy.matrix.clone());
      }
    }

    for (const [geo, matrices] of [[this.assets.grassGeo, grassMatrices], [this.assets.mossGeo, mossMatrices]] as const) {
      const inst = this.addInstanced(group, geo, this.assets.grassMat, matrices, false);
      if (!inst) continue;
      chunk.grassInsts.push(inst);
      this.applyGrassDensity(inst);
    }
    this.addInstanced(group, this.assets.deadTreeGeo, this.assets.deadTreeMat, deadTreeMatrices, true);
    this.addInstanced(group, this.assets.pineTreeGeo, this.assets.pineTreeMat, pineMatrices, true);
    this.addInstanced(group, this.assets.spikeGeo, this.assets.spikeMat, spikeMatrices, true);
    chunk.stakeInst = this.addInstanced(group, this.assets.stakeGeo, this.assets.stakeMat, stakeMatrices, true);
  }

  /** Boxes in the part of a leaning rock at body height. A plain circle leaves invisible walls on its thin sides. */
  private addSpikeCollider(rock: THREE.Object3D, groundY: number, topY: number): void {
    const pos = this.assets.spikeGeo.attributes.position;
    const index = this.assets.spikeGeo.index;
    const yaw = rock.rotation.y;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    const add = (x: number, z: number): void => {
      const u = (x - rock.position.x) * c - (z - rock.position.z) * s;
      const v = (x - rock.position.x) * s + (z - rock.position.z) * c;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    };
    const corners = index ? index.count : pos.count;
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < corners; i++) {
      const next = i % 3 === 2 ? i - 2 : i + 1;
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(rock.matrix);
      b.fromBufferAttribute(pos, index ? index.getX(next) : next).applyMatrix4(rock.matrix);
      // Clip the edge to the body-height band
      for (const y of [groundY, groundY + BODY_HEIGHT]) {
        if ((a.y - y) * (b.y - y) < 0) {
          const t = (y - a.y) / (b.y - a.y);
          add(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
        }
      }
      if (a.y >= groundY && a.y <= groundY + BODY_HEIGHT) add(a.x, a.z);
    }
    if (minU > maxU) return;
    const midU = (minU + maxU) * 0.5;
    const midV = (minV + maxV) * 0.5;
    // The rock's outline is a rough polygon, so a box pulled in a little fits better than one touching every tip
    this.collisions.addBox(
      rock.position.x + midU * c + midV * s,
      rock.position.z - midU * s + midV * c,
      (maxU - minU) * 0.86,
      (maxV - minV) * 0.86,
      yaw,
      topY
    );
  }

  private isNearObeliskOrSpawn(x: number, z: number): boolean {
    if (this.reliquaryExclusion?.(x, z)) return true;
    if (this.sampler.megaStatues?.isInside(x, z, 6)) return true;
    if (this.sampler.radarArray?.isInside(x, z, 8)) return true;
    if (this.sampler.battleLine?.isInside(x, z, 8)) return true;
    if (this.sampler.crashedAirship?.isInside(x, z, 8)) return true;
    if (this.sampler.bombedTemple?.isInside(x, z, 8)) return true;
    if (this.sampler.hangingTree?.isInside(x, z, 8)) return true;
    if (this.sampler.graves?.isInside(x, z, 3)) return true;
    if (this.sampler.trainDepot?.isInside(x, z, 8)) return true;
    if (this.sampler.trainDepot && this.sampler.trainDepot.getTrackFactor(x, z) > 0.1) return true;
    const layout = this.sampler.layout;
    if (!layout) return false;
    const dObs = Math.hypot(x - layout.obeliskPos.x, z - layout.obeliskPos.z);
    if (dObs < 54) return true;
    const dSpawn = Math.hypot(x - layout.spawnPos.x, z - layout.spawnPos.z);
    if (dSpawn < 14) return true;
    return layout.isInSpawnSightline(x, z);
  }

  private addInstanced(
    group: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    castShadow = false
  ): THREE.InstancedMesh | undefined {
    if (matrices.length === 0) return undefined;
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    return inst;
  }

  private registerLandmarkPads(params: WorldParams): void {
    const seed = this.sampler.seedNum;
    for (let gz = -1; gz <= 0; gz++) {
      for (let gx = -1; gx <= 0; gx++) {
        const h = hash2D(gx, gz, seed + 777);
        if (h < 0.35) continue;
        const rx = hash2D(gx + 13, gz - 7, seed + 778);
        const rz = hash2D(gx - 29, gz + 19, seed + 779);
        const wx = (gx + 0.2 + rx * 0.6) * LANDMARK_CELL;
        const wz = (gz + 0.2 + rz * 0.6) * LANDMARK_CELL;
        if (this.reliquaryExclusion?.(wx, wz)) continue;
        if (this.sampler.walls && this.sampler.walls.distance(wx, wz) < LANDMARK_WALL_GAP) continue;
        if (this.sampler.megaStatues?.isInside(wx, wz, 20)) continue;
        if (this.sampler.radarArray?.isInside(wx, wz, 22)) continue;
        if (this.sampler.battleLine?.isInside(wx, wz, 24)) continue;
        if (this.sampler.crashedAirship?.isInside(wx, wz, 22)) continue;
        if (this.sampler.bombedTemple?.isInside(wx, wz, 22)) continue;
        if (this.sampler.hangingTree?.isInside(wx, wz, 22)) continue;
        if (this.sampler.graves?.isInside(wx, wz, 26)) continue;
        if (this.sampler.trainDepot?.isInside(wx, wz, 24)) continue;
        if (this.sampler.layout) {
          const dObs = Math.hypot(wx - this.sampler.layout.obeliskPos.x, wz - this.sampler.layout.obeliskPos.z);
          if (dObs < 60) continue;
          const pInfo = this.sampler.layout.getPathInfo(wx, wz);
          if (pInfo.dist < 16) continue;
          if (this.sampler.layout.isInSpawnSightline(wx, wz)) continue;
        }
        const s = this.sampler.sample(wx, wz, params, false);
        const targetY = Math.max(s.height, params.waterLevel + 0.6);
        this.sampler.addPad({
          x: wx,
          z: wz,
          innerRadius: 11.0,
          outerRadius: 23.0,
          height: targetY,
        });
      }
    }
  }

  private updateLandmarks(params: WorldParams): void {
    for (let gz = -1; gz <= 0; gz++) {
      for (let gx = -1; gx <= 0; gx++) {
        const key = `${gx},${gz}`;
        const lm = this.buildLandmark(gx, gz, params);
        if (lm) {
          this.landmarks.set(key, lm);
          this.scene.add(lm);
        }
      }
    }
  }

  private buildLandmark(gx: number, gz: number, params: WorldParams): THREE.Group | null {
    const seed = this.sampler.seedNum;
    const h = hash2D(gx, gz, seed + 777);
    if (h < 0.35) return null; // Sparse dramatic landmarks

    const rx = hash2D(gx + 13, gz - 7, seed + 778);
    const rz = hash2D(gx - 29, gz + 19, seed + 779);
    const wx = (gx + 0.2 + rx * 0.6) * LANDMARK_CELL;
    const wz = (gz + 0.2 + rz * 0.6) * LANDMARK_CELL;
    // Do not spawn secondary ruins inside the reliquary, obelisk arena, walkable path, sightline, or Hero POIs
    if (this.reliquaryExclusion?.(wx, wz)) return null;
    if (this.sampler.walls && this.sampler.walls.distance(wx, wz) < LANDMARK_WALL_GAP) return null;
    if (this.sampler.megaStatues?.isInside(wx, wz, 20)) return null;
    if (this.sampler.radarArray?.isInside(wx, wz, 22)) return null;
    if (this.sampler.battleLine?.isInside(wx, wz, 24)) return null;
    if (this.sampler.crashedAirship?.isInside(wx, wz, 22)) return null;
    if (this.sampler.bombedTemple?.isInside(wx, wz, 22)) return null;
    if (this.sampler.hangingTree?.isInside(wx, wz, 22)) return null;
    if (this.sampler.graves?.isInside(wx, wz, 26)) return null;
    if (this.sampler.trainDepot?.isInside(wx, wz, 24)) return null;
    if (this.sampler.layout) {
      const dObs = Math.hypot(wx - this.sampler.layout.obeliskPos.x, wz - this.sampler.layout.obeliskPos.z);
      if (dObs < 60) return null;
      const pInfo = this.sampler.layout.getPathInfo(wx, wz);
      if (pInfo.dist < 16) return null;
      if (this.sampler.layout.isInSpawnSightline(wx, wz)) return null;
    }
    const s = this.sampler.sample(wx, wz, params);
    const y = s.height;

    const group = new THREE.Group();
    group.position.set(wx, y, wz);

    // Secondary ruins have NO light pillars or glowing cores — only the main Obelisk has a pillar of light
    const kind = Math.floor(h * 10) % 2;
    if (kind === 0) {
      // Stone foundation plinth seated into the flattened terrain pad
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.0, 5.5), this.assets.stoneMat);
      plinth.position.y = -1.25;
      group.add(plinth);

      // Ruined stone archway / broken colonnade
      for (const side of [-4.5, 4.5]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(2.2, 12.5 + rx * 4, 2.2), this.assets.stoneMat);
        col.position.set(side, 5.2, 0);
        col.rotation.z = (rx - 0.5) * 0.12;
        group.add(col);
        this.collisions.addCircle(wx + side, wz, 1.25, y + 12.5 + rx * 4);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(11.5, 1.8, 2.6), this.assets.stoneMat);
      beam.position.set(0, 11.2, 0);
      beam.rotation.z = 0.06;
      group.add(beam);
    } else {
      // Stone foundation plinth seated into the flattened terrain pad
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(18.0, 3.0, 6.0), this.assets.stoneMat);
      plinth.position.set(0, -1.25, -4);
      group.add(plinth);

      // Bombed-Out Temple Ruins (dark, unlit)
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        const colH = 12 - Math.abs(i) * 1.2;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, colH, 7), this.assets.stoneMat);
        col.position.set(i * 3.4, 5, -4);
        group.add(col);
        this.collisions.addCircle(wx + i * 3.4, wz - 4, 0.95, y + colH);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(16, 2.1, 3.2), this.assets.stoneMat);
      lintel.position.set(0, 10.5, -4);
      lintel.rotation.z = 0.04;
      group.add(lintel);
    }

    return group;
  }
}
