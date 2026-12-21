import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { audioBus } from './audio/events';
import { AirshipSystem } from './world/airships';
import { AtmosphereSystem, ATMOSPHERE_PRESETS } from './world/atmosphere';
import { WorldSampler } from './world/biomes';
import { ChunkManager } from './world/chunkManager';
import { DistantArtillerySystem } from './world/distantArtillery';
import { GasBoundarySystem } from './world/gasBoundary';
import { createSharedPropAssets } from './world/props';
import { SetDressingSystem } from './world/setDressing';
import { ValleyMistSystem } from './world/valleyMist';
import { BiomeId, GAS_START_RADIUS, PLAYABLE_RADIUS, WorldParams } from './world/types';
import { ExplorerControls } from './ui/controls';
import { WorldHud } from './ui/hud';
import { RigStudio } from './player/rigStudio';
import { ViewmodelSystem } from './player/viewmodel';

const app = document.getElementById('app')!;

const params: WorldParams = {
  seed: 'faith-breachers-01',
  atmosphere: 'crimson',
  fogDensity: ATMOSPHERE_PRESETS.crimson.defaultFogDensity,
  waterLevel: 0.4,
  spikeIntensity: 1.0,
  warScars: 1.0,
  foliageDensity: 1.0,
  flyMode: false,
};

// Scene, Camera, Renderer
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.2, 2100);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.appendChild(renderer.domElement);

// Subtle post-processing bloom so the obelisk pillar, eclipse, tracers, and water glints bleed into the mist
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.38, // strength
  0.52, // radius
  0.76  // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// World Systems
let sampler = new WorldSampler(params.seed);
let layout = sampler.initLayout(params);
const atmosphere = new AtmosphereSystem(scene, params.atmosphere);
const valleyMist = new ValleyMistSystem(scene, params.atmosphere, params.waterLevel);
const gasBoundary = new GasBoundarySystem(scene);
const airships = new AirshipSystem(scene);
const distantArtillery = new DistantArtillerySystem(scene);
const propAssets = createSharedPropAssets();
const chunkManager = new ChunkManager(scene, sampler, propAssets, atmosphere.waterMaterial);
const setDressing = new SetDressingSystem(scene);

// Controls, Viewmodel, Rig Studio & HUD
const controls = new ExplorerControls(camera, renderer.domElement);
const viewmodel = new ViewmodelSystem(window.innerWidth / window.innerHeight, params.atmosphere);

// Render the first-person arms on top of the world with a depth clear so they never clip walls/terrain
const viewmodelPass = new RenderPass(viewmodel.scene, viewmodel.camera);
viewmodelPass.clear = false;
viewmodelPass.clearDepth = true;
composer.passes.splice(1, 0, viewmodelPass);

const rigStudio = new RigStudio(viewmodel, renderer.domElement, window.innerWidth / window.innerHeight, (active) => {
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.toggle('dev-hidden', active);
});

// Quick test keys for viewmodel action animations (ignored inside inputs or Rig Studio)
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (params.flyMode || rigStudio.active) return;
  if (e.code === 'KeyF') viewmodel.playMelee(camera);
  else if (e.code === 'KeyR') viewmodel.playReload(camera);
});
renderer.domElement.addEventListener('mousedown', (e: MouseEvent) => {
  if (e.button === 0 && controls.isPointerLocked && !params.flyMode && !rigStudio.active) {
    viewmodel.playFire(camera);
  }
});

function spawnPlayerWithObeliskSightline(): void {
  const ob = layout.obeliskPos;
  const obSample = sampler.sample(ob.x, ob.z, params);
  const mega = sampler.megaStatues;
  if (mega) {
    // Spawn inside the back of the Mega Statues canyon looking straight down between the colossal giants toward the Obelisk
    const sx = mega.center.x - mega.forward.x * 16;
    const sz = mega.center.z - mega.forward.z * 16;
    const startY = mega.groundY + 2.15;
    camera.position.set(sx, startY, sz);
    controls.lookAt(ob.x, obSample.height + 68, ob.z);
    return;
  }
  const sp = layout.spawnPos;
  const spSample = sampler.sample(sp.x, sp.z, params);
  const startY = Math.max(spSample.height, params.waterLevel) + 2.15;
  camera.position.set(sp.x, startY, sp.z);
  controls.lookAt(ob.x, obSample.height + 68, ob.z);
}

spawnPlayerWithObeliskSightline();
const hudRoot = document.createElement('div');
document.body.appendChild(hudRoot);

const hud = new WorldHud(hudRoot, params, {
  onParamsChange: (rebuildTerrain) => {
    atmosphere.applyPreset(params.atmosphere, params.fogDensity, scene);
    valleyMist.applyPreset(params.atmosphere);
    valleyMist.setWaterLevel(params.waterLevel);
    viewmodel.applyAtmosphere(params.atmosphere);
    audioBus.emit('world:atmosphere', { preset: params.atmosphere, fogDensity: params.fogDensity });
    if (rebuildTerrain) {
      layout = sampler.initLayout(params);
      chunkManager.rebuildAll(camera.position, params);
      setDressing.rebuild(sampler, propAssets, params, chunkManager.collisions);
    }
  },
  onSeedChange: (newSeed) => {
    params.seed = newSeed;
    sampler = new WorldSampler(newSeed);
    layout = sampler.initLayout(params);
    chunkManager.setSampler(sampler);
    spawnPlayerWithObeliskSightline();
    chunkManager.rebuildAll(camera.position, params);
    setDressing.rebuild(sampler, propAssets, params);
    audioBus.emit('world:seed', { seed: newSeed });
  },
  onTeleportBiome: (biome) => {
    const loc = sampler.findBiomeLocation(biome, camera.position.x, camera.position.z);
    const s = sampler.sample(loc.x, loc.z, params);
    camera.position.set(loc.x, Math.max(s.height, params.waterLevel) + 14, loc.z);
    chunkManager.update(camera.position, params);
  },
  onTeleportMegaStatues: () => {
    spawnPlayerWithObeliskSightline();
  },
  onTeleportRadarArray: () => {
    const poi = sampler.radarArray;
    if (!poi) return;
    // Frame all 3 colossal radar dishes looming against the sky
    const tx = poi.center.x + poi.forward.x * 58;
    const tz = poi.center.z + poi.forward.z * 58;
    camera.position.set(tx, poi.groundY + 4.0, tz);
    controls.lookAt(poi.center.x, poi.groundY + 24, poi.center.z);
  },
  onTeleportBattleLine: () => {
    const poi = sampler.battleLine;
    if (!poi) return;
    // Frame the colossal Gustav railway gun looming over the howitzers, trench, tanks, and distant Obelisk
    const tx = poi.center.x - poi.obeliskDir.x * 78 + poi.obeliskDir.z * 26;
    const tz = poi.center.z - poi.obeliskDir.z * 78 - poi.obeliskDir.x * 26;
    camera.position.set(tx, poi.groundY + 11.5, tz);
    controls.lookAt(poi.center.x + poi.obeliskDir.x * 18, poi.groundY + 16, poi.center.z + poi.obeliskDir.z * 18);
  },
  onTeleportCrashedAirship: () => {
    const poi = sampler.crashedAirship;
    if (!poi) return;
    // Frame the broken zeppelin sticking skyward with snapped bow, scorched crater, and rising smoke
    const tx = poi.center.x + poi.forward.x * 68 + poi.forward.z * 22;
    const tz = poi.center.z + poi.forward.z * 68 - poi.forward.x * 22;
    camera.position.set(tx, poi.groundY + 7.5, tz);
    controls.lookAt(poi.center.x, poi.groundY + 18, poi.center.z);
  },
  onTeleportBombedTemple: () => {
    const poi = sampler.bombedTemple;
    if (!poi) return;
    // Frame the fractured pediment and crimson sanctum orb glowing inside the nave doorway
    const tx = poi.center.x + poi.forward.x * 42;
    const tz = poi.center.z + poi.forward.z * 42;
    camera.position.set(tx, poi.groundY + 4.2, tz);
    controls.lookAt(poi.center.x, poi.groundY + 6.5, poi.center.z);
  },
  onTeleportHangingTree: () => {
    const poi = sampler.hangingTree;
    if (!poi) return;
    // Frame the colossal gnarled tree, swaying figures, impaled pikes, and gothic abbey gables
    const tx = poi.center.x + poi.forward.x * 42;
    const tz = poi.center.z + poi.forward.z * 42;
    camera.position.set(tx, poi.groundY + 4.8, tz);
    controls.lookAt(poi.center.x, poi.groundY + 13.5, poi.center.z);
  },
  onTeleportTrainDepot: () => {
    const poi = sampler.trainDepot;
    if (!poi) return;
    // Frame the signal tower, derelict locomotive, platform, and overhead catenary leading to the Gustav Gun
    const tx = poi.center.x - poi.forward.x * 46 + poi.forward.z * 16;
    const tz = poi.center.z - poi.forward.z * 46 - poi.forward.x * 16;
    camera.position.set(tx, poi.groundY + 6.5, tz);
    controls.lookAt(poi.gustavLink.x, poi.groundY + 6.0, poi.gustavLink.z);
  },
  onTogglePointerLock: () => {
    controls.requestPointerLock();
  },
}, viewmodel);

controls.onLockChange = (locked) => hud.setPointerLocked(locked);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.setAspect(window.innerWidth / window.innerHeight);
  rigStudio.setSize(window.innerWidth, window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// Initial chunk build + structured set dressing
chunkManager.update(camera.position, params);
setDressing.rebuild(sampler, propAssets, params);

// Main Loop
let lastTime = performance.now();
let elapsed = 0;
let fpsAccum = 0;
let fpsFrames = 0;
let currentFps = 60;
let lastBiome: BiomeId | null = null;
let lastGasInside = false;
let lastGasEmitIntensity = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  elapsed += dt;

  fpsAccum += dt;
  fpsFrames++;
  if (fpsAccum >= 0.4) {
    currentFps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }

  if (!rigStudio.active) {
    controls.update(dt, sampler, params, chunkManager.collisions);
  }
  const movementState = controls.getState();
  viewmodel.config.visible = rigStudio.active || !params.flyMode;
  viewmodel.update(dt, movementState, camera);
  rigStudio.update();
  atmosphere.setBeaconTarget(
    layout.obeliskPos.x,
    360,
    layout.obeliskPos.z,
    camera.position
  );
  atmosphere.update(dt, elapsed, camera.position);
  valleyMist.update(elapsed);
  gasBoundary.update(dt, elapsed);
  airships.update(dt, elapsed, camera.position);
  distantArtillery.update(dt, camera.position);
  setDressing.update(dt, elapsed);
  sampler.megaStatues?.update(dt, elapsed);
  sampler.radarArray?.update(elapsed);
  sampler.battleLine?.update(elapsed);
  sampler.crashedAirship?.update(elapsed);
  sampler.bombedTemple?.update(elapsed);
  sampler.hangingTree?.update(elapsed);
  sampler.trainDepot?.update(elapsed);
  const activeChunks = chunkManager.update(camera.position, params);

  const distFromCenter = Math.hypot(camera.position.x, camera.position.z);
  const gasIntensity =
    distFromCenter > GAS_START_RADIUS
      ? (distFromCenter - GAS_START_RADIUS) / (PLAYABLE_RADIUS - GAS_START_RADIUS)
      : 0;
  const gasInside = gasIntensity > 0.05;
  if (gasInside !== lastGasInside || Math.abs(gasIntensity - lastGasEmitIntensity) > 0.05) {
    lastGasInside = gasInside;
    lastGasEmitIntensity = gasIntensity;
    audioBus.emit('player:gas', { intensity: gasIntensity, inside: gasInside });
  }

  const curSample = sampler.sample(camera.position.x, camera.position.z, params);
  if (curSample.biomes.dominant !== lastBiome) {
    lastBiome = curSample.biomes.dominant;
    audioBus.emit('player:biome', {
      biome: lastBiome,
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    });
  }
  hud.updateTelemetry(
    camera.position.x,
    camera.position.y,
    camera.position.z,
    curSample.biomes.dominant,
    activeChunks,
    currentFps,
    gasIntensity,
    movementState
  );

  if (rigStudio.active) {
    rigStudio.render(renderer, scene, camera);
  } else {
    composer.render();
  }
}

requestAnimationFrame(animate);
