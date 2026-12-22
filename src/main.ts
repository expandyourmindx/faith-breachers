import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { audioBus } from './audio/events';
import { createDefaultAudioConfig, mergeAudioConfig } from './audio/config';
import { GameAudioEngine } from './audio/engine';
import { AcousticSpaceProbe } from './audio/spaceProbe';
import { SoundPanel } from './ui/soundPanel';
import { AirshipSystem } from './world/airships';
import { AtmosphereSystem, ATMOSPHERE_PRESETS } from './world/atmosphere';
import { WorldSampler } from './world/biomes';
import { ChunkManager } from './world/chunkManager';
import { DistantArtillerySystem } from './world/distantArtillery';
import { GasBoundarySystem } from './world/gasBoundary';
import { createSharedPropAssets } from './world/props';
import { OBELISK_SCATTER_MULT, updateSharedFogUniforms } from './world/sharedFog';
import { SetDressingSystem } from './world/setDressing';
import { ValleyMistSystem } from './world/valleyMist';
import { BiomeId, GAS_START_RADIUS, PLAYABLE_RADIUS, WorldParams } from './world/types';
import { DEFAULT_PLAYER_STATS, ExplorerControls } from './ui/controls';
import { RenderOptSettings, WorldHud } from './ui/hud';
import { RigStudio } from './player/rigStudio';
import { ViewmodelSystem } from './player/viewmodel';
import { BallisticsSystem, projectMuzzleToWorld } from './player/ballistics';
import { DEFAULT_THRONE_ANGEL_CONFIG, ThroneAngelConfig, ThroneAngelSystem } from './enemies/throneAngel';
import { AtmosphereStudio, MistDebugView } from './ui/atmosphereStudio';
import { AtmosphereConfig, SavedAtmosphereData } from './world/atmosphereConfig';
import { HalfResGodRayPass } from './world/godRayPass';
import savedAtmosphereRaw from './world/savedAtmosphere.json';
import savedEnemyRaw from './enemies/savedEnemy.json';
import savedRenderOptsRaw from './world/savedRenderOpts.json';
import savedWorldParamsRaw from './world/savedWorldParams.json';
import savedMovementRaw from './player/savedMovement.json';
import savedAudioRaw from './audio/savedAudio.json';

const app = document.getElementById('app')!;

const ENEMY_STORAGE_KEY = 'fb-enemy-saved-v1';
const PERF_STORAGE_KEY = 'fb-perf-saved-v1';
const WORLD_STORAGE_KEY = 'fb-world-saved-v1';
const MOVEMENT_STORAGE_KEY = 'fb-movement-saved-v1';
const AUDIO_STORAGE_KEY = 'fb-audio-saved-v1';

function loadMerged<T extends object>(defaults: T, diskRaw: unknown, storageKey: string): T {
  let out: T = { ...defaults };
  if (diskRaw && typeof diskRaw === 'object') {
    out = { ...out, ...(diskRaw as Partial<T>) };
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<T>;
      if (parsed && typeof parsed === 'object') {
        out = { ...out, ...parsed };
      }
    }
  } catch {
    // Ignore invalid localStorage
  }
  return out;
}

async function savePanelConfig(route: string, storageKey: string, label: string, data: object): Promise<string> {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
  try {
    const res = await fetch(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (res.ok) return `Saved to ${label}`;
    return 'Saved locally (dev save unavailable)';
  } catch {
    return 'Saved locally (localStorage)';
  }
}

const DEFAULT_WORLD_PARAMS: WorldParams = {
  seed: 'faith-breachers-01',
  atmosphere: 'crimson',
  fogDensity: ATMOSPHERE_PRESETS.crimson.defaultFogDensity,
  waterLevel: 0.4,
  spikeIntensity: 1.0,
  warScars: 1.0,
  foliageDensity: 1.0,
  flyMode: false,
};

const params: WorldParams = loadMerged(DEFAULT_WORLD_PARAMS, savedWorldParamsRaw, WORLD_STORAGE_KEY);

// Scene, Camera, Renderer
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.2, 2100);

// Render optimization settings (all toggleable live from Performance & Resolution panel)
const PRECOMPILE_STORAGE_KEY = 'fb-opt-precompile';
let savedPrecompile = true;
try {
  const raw = localStorage.getItem(PRECOMPILE_STORAGE_KEY);
  if (raw === '0') savedPrecompile = false;
} catch {
  // Ignore storage errors
}

const DEFAULT_RENDER_OPTS: RenderOptSettings = {
  renderScale: 1.0,
  dprCap15: true,
  autoRenderScale: false,
  halfResGodRays: true,
  halfResBloom: true,
  smartShadows: true,
  cullSmallProps: true,
  precompileShaders: savedPrecompile,
};
const renderOpts: RenderOptSettings = loadMerged(DEFAULT_RENDER_OPTS, savedRenderOptsRaw, PERF_STORAGE_KEY);
const SHADOW_MOVE_DIST_XZ = 6.0;
const SHADOW_MOVE_DIST_Y = 4.0;
let shadowDirty = true;
const lastShadowCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
const AUTO_SCALE_STEPS = [1.0, 0.85, 0.75, 0.65, 0.5];
const AUTO_SCALE_OVER_BUDGET_MS = 16.6;
const AUTO_SCALE_UNDER_BUDGET_MS = 11.5;
const AUTO_SCALE_COOLDOWN_MS = 2500;
let lastAutoScaleChangeTime = 0;

function getEffectivePixelRatio(): number {
  const cap = renderOpts.dprCap15 ? 1.5 : 2.0;
  return Math.min(window.devicePixelRatio, cap) * renderOpts.renderScale;
}

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(getEffectivePixelRatio());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = !renderOpts.smartShadows;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.appendChild(renderer.domElement);

// Offscreen world target with DepthTexture so the half/quarter-res mist pass can
// depth-test & soften intersections against terrain, trees, spikes, and Obelisk
// while rendering the world only ONCE per frame.
function getDrawingSize(): { w: number; h: number } {
  const dpr = getEffectivePixelRatio();
  return {
    w: Math.max(1, Math.floor(window.innerWidth * dpr)),
    h: Math.max(1, Math.floor(window.innerHeight * dpr)),
  };
}

const initSize = getDrawingSize();
const worldDepthTex = new THREE.DepthTexture(initSize.w, initSize.h);
worldDepthTex.format = THREE.DepthFormat;
worldDepthTex.type = THREE.UnsignedIntType;

const worldRT = new THREE.WebGLRenderTarget(initSize.w, initSize.h, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthTexture: worldDepthTex,
});

let mistResScale = 0.5;
const mistRT = new THREE.WebGLRenderTarget(
  Math.max(1, Math.floor(initSize.w * mistResScale)),
  Math.max(1, Math.floor(initSize.h * mistResScale)),
  {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  }
);

function resizeMistTarget(): void {
  const scale = valleyMist.getResolutionScale();
  const sz = getDrawingSize();
  const mw = Math.max(1, Math.floor(sz.w * Math.max(0.25, scale || 0.25)));
  const mh = Math.max(1, Math.floor(sz.h * Math.max(0.25, scale || 0.25)));
  if (mistRT.width !== mw || mistRT.height !== mh) {
    mistRT.setSize(mw, mh);
  }
  mistResScale = scale;
  valleyMist.bindDepthAndCamera(worldDepthTex, mw, mh, camera);
}

// Premultiplied-alpha composite pass: combines worldRT + half/quarter-res mistRT with zero halos
// NOTE: Render target textures MUST be assigned after `new ShaderPass({...})` because
// ShaderPass calls `UniformsUtils.clone()` on plain shader objects, which nulls render target textures.
const mistCompositePass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    tWorld: { value: null },
    tMist: { value: null },
    tDepth: { value: null },
    uMistEnabled: { value: 1.0 },
    uDebugMode: { value: 0 },
    uCameraNear: { value: camera.near },
    uCameraFar: { value: camera.far },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tWorld;
    uniform sampler2D tMist;
    uniform sampler2D tDepth;
    uniform float uMistEnabled;
    uniform int uDebugMode;
    uniform float uCameraNear;
    uniform float uCameraFar;
    varying vec2 vUv;

    float linearizeDepth(float d) {
      float z = d * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
    }

    void main() {
      if (uDebugMode == 1) {
        gl_FragColor = texture2D(tWorld, vUv);
        return;
      }
      if (uDebugMode == 2) {
        float lin = linearizeDepth(texture2D(tDepth, vUv).x);
        float v = clamp(lin / 450.0, 0.0, 1.0);
        gl_FragColor = vec4(vec3(v), 1.0);
        return;
      }
      if (uDebugMode == 3) {
        vec4 m = texture2D(tMist, vUv);
        gl_FragColor = vec4(m.rgb, 1.0);
        return;
      }

      vec4 w = texture2D(tWorld, vUv);
      if (uMistEnabled < 0.5) {
        gl_FragColor = w;
        return;
      }
      vec4 m = texture2D(tMist, vUv);
      // Premultiplied over blend: avoids dark fringes/halos at soft edges
      gl_FragColor = vec4(w.rgb * (1.0 - m.a) + m.rgb, w.a);
    }
  `,
});
// Assign live render target textures AFTER construction so UniformsUtils.clone() cannot null them
mistCompositePass.uniforms.tWorld.value = worldRT.texture;
mistCompositePass.uniforms.tMist.value = mistRT.texture;
mistCompositePass.uniforms.tDepth.value = worldDepthTex;

// Phase 1 direct world pass (used when mist is Off so worldRT + composite are skipped completely)
const worldRenderPass = new RenderPass(scene, camera);

// Selective bloom so only the obelisk pillar, eclipse corona, embers, and water glints glow
const composer = new EffectComposer(renderer);
composer.addPass(worldRenderPass);
composer.addPass(mistCompositePass);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.48, // strength
  0.56, // radius
  0.82  // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// Lightweight cinematic grade pass: radial CA, split-toning, S-curve contrast, vignette & film grain
const cinematicPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uContrast: { value: 0.22 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.028 },
    uChroma: { value: 0.0045 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChroma;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Subtle corner-only chromatic aberration (center stays razor sharp)
      vec2 caOffset = centered * r2 * uChroma;
      float r = texture2D(tDiffuse, vUv + caOffset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - caOffset).b;
      vec3 col = vec3(r, g, b);

      // Gentle S-curve contrast bump
      col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);

      // Split-toning: cooler charcoal-plum shadows vs slightly warmer highlights
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.92, 0.90, 1.04);
      vec3 highlightTint = vec3(1.04, 0.99, 0.95);
      col *= mix(shadowTint, highlightTint, smoothstep(0.15, 0.85, luma));

      // Cinematic vignette pulling focus toward the obelisk & weapon
      float vig = 1.0 - smoothstep(0.22, 0.78, r2 * 2.1);
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Fine animated film grain (eliminates banding in large crimson sky gradients)
      float grain = (hash(vUv * vec2(1440.0, 900.0) + fract(uTime * 17.3) * 100.0) - 0.5) * uGrain;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
});
composer.addPass(cinematicPass);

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
controls.stats = loadMerged(DEFAULT_PLAYER_STATS, savedMovementRaw, MOVEMENT_STORAGE_KEY);
const viewmodel = new ViewmodelSystem(window.innerWidth / window.innerHeight, params.atmosphere);
const ballistics = new BallisticsSystem(scene);
const initialEnemyCfg: ThroneAngelConfig = loadMerged(DEFAULT_THRONE_ANGEL_CONFIG, savedEnemyRaw, ENEMY_STORAGE_KEY);
const throneAngels = new ThroneAngelSystem(scene, initialEnemyCfg);
throneAngels.load();

// Web Audio plumbing: buses, ducking, loops, spatial listener, Sound Studio (F5)
let savedAudioObj: unknown = savedAudioRaw;
try {
  const localAudio = localStorage.getItem(AUDIO_STORAGE_KEY);
  if (localAudio) savedAudioObj = JSON.parse(localAudio);
} catch { /* ignore */ }
const audioEngine = new GameAudioEngine(mergeAudioConfig(createDefaultAudioConfig(), savedAudioObj));
const spaceProbe = new AcousticSpaceProbe();
const soundPanel = new SoundPanel(audioEngine);
const obeliskAudioPos = new THREE.Vector3();
const shotDirTmp = new THREE.Vector3();

// Player health, 0.5s hit i-frames, god mode, and quick respawn
const PLAYER_MAX_HP = 100;
const PLAYER_HIT_INVULN_SEC = 0.5;
let playerHp = PLAYER_MAX_HP;
let playerInvulnTimer = 0;
let godMode = false;
let pendingSpawnTimer = 0;
let pendingSpawnAction: (() => void) | null = null;

function startDelayedSpawn(action: () => void, collapseAndLock = true): void {
  if (collapseAndLock) {
    hud.collapseControlsPanel();
    if (!controls.isPointerLocked && !rigStudio.active) {
      controls.requestPointerLock();
    }
  }
  pendingSpawnAction = action;
  pendingSpawnTimer = 3.0;
  hud.setCountdown('3');
}

function respawnPlayer(): void {
  playerHp = PLAYER_MAX_HP;
  playerInvulnTimer = 0.5;
  spawnPlayerWithObeliskSightline();
  shadowDirty = true;
  hud.setPlayerHealthDisplay(playerHp, PLAYER_MAX_HP, godMode);
}

throneAngels.onPlayerHit = (damage) => {
  if (playerInvulnTimer > 0 || params.flyMode || godMode) return;
  playerHp = Math.max(0, playerHp - damage);
  playerInvulnTimer = PLAYER_HIT_INVULN_SEC;
  controls.kickCamera();
  hud.triggerDamageFlash(1.0);
  hud.setPlayerHealthDisplay(playerHp, PLAYER_MAX_HP, godMode);
  audioBus.emit('player:damage', {
    amount: damage,
    health: playerHp,
    maxHealth: PLAYER_MAX_HP,
    position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
  });
  if (playerHp <= 0) {
    audioBus.emit('player:death', {
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    });
    respawnPlayer();
  }
};
const muzzleWorldTmp = new THREE.Vector3();

// Render the first-person arms on top of the world with a depth clear so they never clip walls/terrain
const viewmodelPass = new RenderPass(viewmodel.scene, viewmodel.camera);
viewmodelPass.clear = false;
viewmodelPass.clearDepth = true;

// Screen-space radial god rays emanating from the obelisk beam (runs BEFORE viewmodelPass so rays never smear the gun)
const godRayPass = new HalfResGodRayPass();
godRayPass.halfRes = renderOpts.halfResGodRays;

composer.passes.splice(2, 0, godRayPass, viewmodelPass);

const godRayWorldPos = new THREE.Vector3();
const godRayProj = new THREE.Vector3();
const camForwardTmp = new THREE.Vector3();
const beamTargetWorld = new THREE.Vector3();
const occSamplePt = new THREE.Vector3();
let godRayBaseStrength = 0.72;
let envRebakeTimer: number | null = null;
let beaconOccAccum = 0.1;
let beaconOccluded = false;

function scheduleEnvRebake(cfg: AtmosphereConfig, immediate = false): void {
  if (envRebakeTimer !== null) {
    window.clearTimeout(envRebakeTimer);
    envRebakeTimer = null;
  }
  const runBake = () => {
    envRebakeTimer = null;
    const rt = atmosphere.bakeEnvironmentMap(renderer, cfg);
    viewmodel.setEnvironmentMap(rt);
  };
  if (immediate) {
    runBake();
  } else {
    envRebakeTimer = window.setTimeout(runBake, 180);
  }
}

function isBeaconLineOccluded(origin: THREE.Vector3, target: THREE.Vector3): boolean {
  if (chunkManager.collisions.isSegmentOccluded(origin, target, 28)) {
    return true;
  }
  // 10-step height check along the segment to catch terrain ridges blocking the beam
  for (let i = 1; i <= 10; i++) {
    const t = 0.08 + (i / 10) * 0.84;
    occSamplePt.lerpVectors(origin, target, t);
    const groundY = sampler.sample(occSamplePt.x, occSamplePt.z, params).height;
    if (groundY > occSamplePt.y) return true;
  }
  return false;
}

function applyAtmosphereConfig(cfg: AtmosphereConfig, immediateBake = false): void {
  renderer.toneMappingExposure = cfg.exposure;
  atmosphere.applyConfig(cfg, scene);
  viewmodel.applyAtmosphereConfig(cfg);
  OBELISK_SCATTER_MULT.value = cfg.obeliskHaze;
  valleyMist.setConfig(cfg.fogColor, cfg.beaconColor, cfg.mistOpacity, cfg.mistScatter, {
    enabled: cfg.mistEnabled,
    quality: cfg.mistQuality,
    sizeScale: cfg.mistSize,
    heightScale: cfg.mistHeight,
    windSpeed: cfg.mistWindSpeed,
    fadeStart: cfg.mistFadeStart,
    fadeEnd: cfg.mistFadeEnd,
  });
  resizeMistTarget();
  chunkManager.setAtmosphere(cfg.beaconColor, cfg.terrainScatterStrength);
  bloomPass.strength = cfg.bloomStrength;
  bloomPass.radius = cfg.bloomRadius;
  bloomPass.threshold = cfg.bloomThreshold;
  godRayBaseStrength = cfg.godRayStrength;
  godRayPass.uniforms.uRayColor.value.set(cfg.beaconLightColor);
  cinematicPass.uniforms.uContrast.value = cfg.contrast;
  cinematicPass.uniforms.uVignette.value = cfg.vignette;
  cinematicPass.uniforms.uGrain.value = cfg.grain;
  cinematicPass.uniforms.uChroma.value = cfg.chromaticAberration;
  params.fogDensity = cfg.fogDensity;
  controls.recoilStrength = cfg.recoilStrength;
  controls.recoilRecovery = cfg.recoilRecovery;
  shadowDirty = true;
  scheduleEnvRebake(cfg, immediateBake);
}

let currentDebugView: MistDebugView = 'final';
const DEBUG_MODE_MAP: Record<MistDebugView, number> = {
  final: 0,
  world: 1,
  depth: 2,
  mist: 3,
};

const atmosphereStudio = new AtmosphereStudio(
  savedAtmosphereRaw as SavedAtmosphereData,
  params.atmosphere,
  {
    getPreset: () => params.atmosphere,
    setPreset: (preset) => {
      params.atmosphere = preset;
      viewmodel.applyAtmosphere(preset);
    },
    onChange: (_preset, cfg) => {
      applyAtmosphereConfig(cfg, false);
    },
    onDebugViewChange: (view) => {
      currentDebugView = view;
      mistCompositePass.uniforms.uDebugMode.value = DEBUG_MODE_MAP[view];
    },
  }
);
applyAtmosphereConfig(atmosphereStudio.getConfig(params.atmosphere), true);

const rigStudio = new RigStudio(viewmodel, renderer.domElement, window.innerWidth / window.innerHeight, (active) => {
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.toggle('dev-hidden', active);
});

// Quick test keys for viewmodel action animations + FPS horde test hotkeys (ignored inside inputs or Rig Studio)
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (rigStudio.active) return;

  if (e.code === 'KeyK') {
    respawnPlayer();
    return;
  }
  if (e.code === 'Digit1') {
    camera.getWorldDirection(shotDirTmp);
    throneAngels.spawnTestSquad(camera.position, shotDirTmp, sampler, params, 5, true);
    return;
  }
  if (e.code === 'Digit2') {
    camera.getWorldDirection(shotDirTmp);
    throneAngels.spawnTestSquad(camera.position, shotDirTmp, sampler, params, 20, true);
    return;
  }
  if (e.code === 'Digit3') {
    throneAngels.killAll(sampler, params);
    return;
  }
  if (e.code === 'Digit4') {
    playerHp = PLAYER_MAX_HP;
    hud.setPlayerHealthDisplay(playerHp, PLAYER_MAX_HP, godMode);
    return;
  }
  if (e.code === 'Digit5') {
    godMode = !godMode;
    hud.setPlayerHealthDisplay(playerHp, PLAYER_MAX_HP, godMode);
    return;
  }

  if (params.flyMode) return;
  if (e.code === 'KeyF') viewmodel.playMelee(camera);
  else if (e.code === 'KeyR') viewmodel.playReload(camera);
});
renderer.domElement.addEventListener('mousedown', (e: MouseEvent) => {
  audioEngine.unlock();
  if (e.button === 2 && !rigStudio.active) {
    // Right-click aiming cancels sprint immediately
    controls.cancelSprint();
    return;
  }
  if (e.button === 0 && !rigStudio.active) {
    // Clicking the game canvas always captures the mouse when unlocked
    if (!controls.isPointerLocked) {
      controls.requestPointerLock();
      return;
    }
    if (params.flyMode) return;
    controls.cancelSprint();
    viewmodel.playFire(camera);
    controls.kickCamera();
    camera.getWorldDirection(shotDirTmp);
    projectMuzzleToWorld(viewmodel.muzzleAnchor, viewmodel.camera, camera, muzzleWorldTmp);
    const shotHit = ballistics.fireAndPlay(
      viewmodel.activeWeaponId,
      muzzleWorldTmp,
      camera.position,
      shotDirTmp,
      chunkManager.collisions,
      sampler,
      params
    );
    throneAngels.notifyPlayerShot(camera.position);
    const enemyHit = throneAngels.raycastShot(
      camera.position,
      shotDirTmp,
      shotHit.hit ? shotHit.distance : 300,
      sampler,
      params
    );
    if (enemyHit.hit && enemyHit.killed) {
      console.info('[ThroneAngel] Grunt eliminated');
    }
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
    const cfg = atmosphereStudio.getConfig(params.atmosphere);
    cfg.fogDensity = params.fogDensity;
    applyAtmosphereConfig(cfg);
    valleyMist.setWaterLevel(params.waterLevel);
    viewmodel.applyAtmosphere(params.atmosphere);
    audioBus.emit('world:atmosphere', { preset: params.atmosphere, fogDensity: params.fogDensity });
    if (rebuildTerrain) {
      layout = sampler.initLayout(params);
      chunkManager.rebuildAll(camera.position, params);
      setDressing.rebuild(sampler, propAssets, params, chunkManager.collisions);
      valleyMist.populateBanks(sampler, params);
      resizeMistTarget();
      ballistics.clearDecalsAndTracers();
      shadowDirty = true;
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
    valleyMist.populateBanks(sampler, params);
    resizeMistTarget();
    ballistics.clearDecalsAndTracers();
    shadowDirty = true;
    audioBus.emit('world:seed', { seed: newSeed });
  },
  onTeleportBiome: (biome) => {
    const loc = sampler.findBiomeLocation(biome, camera.position.x, camera.position.z);
    const s = sampler.sample(loc.x, loc.z, params);
    camera.position.set(loc.x, Math.max(s.height, params.waterLevel) + 14, loc.z);
    chunkManager.update(camera.position, params);
    shadowDirty = true;
  },
  onTeleportMegaStatues: () => {
    spawnPlayerWithObeliskSightline();
    shadowDirty = true;
  },
  onTeleportRadarArray: () => {
    const poi = sampler.radarArray;
    if (!poi) return;
    // Frame all 3 colossal radar dishes looming against the sky
    const tx = poi.center.x + poi.forward.x * 58;
    const tz = poi.center.z + poi.forward.z * 58;
    camera.position.set(tx, poi.groundY + 4.0, tz);
    controls.lookAt(poi.center.x, poi.groundY + 24, poi.center.z);
    shadowDirty = true;
  },
  onTeleportBattleLine: () => {
    const poi = sampler.battleLine;
    if (!poi) return;
    // Frame the colossal Gustav railway gun looming over the howitzers, trench, tanks, and distant Obelisk
    const tx = poi.center.x - poi.obeliskDir.x * 78 + poi.obeliskDir.z * 26;
    const tz = poi.center.z - poi.obeliskDir.z * 78 - poi.obeliskDir.x * 26;
    camera.position.set(tx, poi.groundY + 11.5, tz);
    controls.lookAt(poi.center.x + poi.obeliskDir.x * 18, poi.groundY + 16, poi.center.z + poi.obeliskDir.z * 18);
    shadowDirty = true;
  },
  onTeleportCrashedAirship: () => {
    const poi = sampler.crashedAirship;
    if (!poi) return;
    // Frame the broken zeppelin sticking skyward with snapped bow, scorched crater, and rising smoke
    const tx = poi.center.x + poi.forward.x * 68 + poi.forward.z * 22;
    const tz = poi.center.z + poi.forward.z * 68 - poi.forward.x * 22;
    camera.position.set(tx, poi.groundY + 7.5, tz);
    controls.lookAt(poi.center.x, poi.groundY + 18, poi.center.z);
    shadowDirty = true;
  },
  onTeleportBombedTemple: () => {
    const poi = sampler.bombedTemple;
    if (!poi) return;
    // Frame the fractured pediment and crimson sanctum orb glowing inside the nave doorway
    const tx = poi.center.x + poi.forward.x * 42;
    const tz = poi.center.z + poi.forward.z * 42;
    camera.position.set(tx, poi.groundY + 4.2, tz);
    controls.lookAt(poi.center.x, poi.groundY + 6.5, poi.center.z);
    shadowDirty = true;
  },
  onTeleportHangingTree: () => {
    const poi = sampler.hangingTree;
    if (!poi) return;
    // Frame the colossal gnarled tree, swaying figures, impaled pikes, and gothic abbey gables
    const tx = poi.center.x + poi.forward.x * 42;
    const tz = poi.center.z + poi.forward.z * 42;
    camera.position.set(tx, poi.groundY + 4.8, tz);
    controls.lookAt(poi.center.x, poi.groundY + 13.5, poi.center.z);
    shadowDirty = true;
  },
  onTeleportTrainDepot: () => {
    const poi = sampler.trainDepot;
    if (!poi) return;
    // Frame the signal tower, derelict locomotive, platform, and overhead catenary leading to the Gustav Gun
    const tx = poi.center.x - poi.forward.x * 46 + poi.forward.z * 16;
    const tz = poi.center.z - poi.forward.z * 46 - poi.forward.x * 16;
    camera.position.set(tx, poi.groundY + 6.5, tz);
    controls.lookAt(poi.gustavLink.x, poi.groundY + 6.0, poi.gustavLink.z);
    shadowDirty = true;
  },
  onTogglePointerLock: () => {
    controls.requestPointerLock();
  },
  onRenderOptChange: (next) => {
    const shadowsChanged = renderOpts.smartShadows !== next.smartShadows;
    const cullChanged = renderOpts.cullSmallProps !== next.cullSmallProps;
    const precompileChanged = renderOpts.precompileShaders !== next.precompileShaders;
    renderOpts.renderScale = next.renderScale;
    renderOpts.dprCap15 = next.dprCap15;
    renderOpts.autoRenderScale = next.autoRenderScale;
    renderOpts.halfResGodRays = next.halfResGodRays;
    renderOpts.halfResBloom = next.halfResBloom;
    renderOpts.smartShadows = next.smartShadows;
    renderOpts.cullSmallProps = next.cullSmallProps;
    renderOpts.precompileShaders = next.precompileShaders;
    if (shadowsChanged) {
      renderer.shadowMap.autoUpdate = !renderOpts.smartShadows;
      shadowDirty = true;
    }
    if (cullChanged) {
      chunkManager.setPropCullingEnabled(renderOpts.cullSmallProps);
    }
    if (precompileChanged) {
      try {
        localStorage.setItem(PRECOMPILE_STORAGE_KEY, renderOpts.precompileShaders ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
    }
    applyRenderResolution();
  },
  onSaveRenderOpts: (opts) => savePanelConfig('/__perf-save', PERF_STORAGE_KEY, 'savedRenderOpts.json', opts),
  onResetRenderOpts: () => ({ ...DEFAULT_RENDER_OPTS }),
  onEnemyConfigChange: (next) => {
    const hpChanged = throneAngels.config.maxHealth !== next.maxHealth;
    Object.assign(throneAngels.config, next);
    if (hpChanged) throneAngels.applyMaxHealthToAlive();
  },
  onSaveEnemyConfig: (cfg) => savePanelConfig('/__enemy-save', ENEMY_STORAGE_KEY, 'savedEnemy.json', cfg),
  onResetEnemyConfig: () => ({ ...DEFAULT_THRONE_ANGEL_CONFIG }),
  onSaveWorldParams: (p) => savePanelConfig('/__world-save', WORLD_STORAGE_KEY, 'savedWorldParams.json', p),
  onResetWorldParams: () => ({ ...DEFAULT_WORLD_PARAMS }),
  onMovementStatsChange: (next) => {
    Object.assign(controls.stats, next);
  },
  onSaveMovementStats: (s) => savePanelConfig('/__movement-save', MOVEMENT_STORAGE_KEY, 'savedMovement.json', s),
  onResetMovementStats: () => ({ ...DEFAULT_PLAYER_STATS }),
  onSpawnEnemies: (count, forceHunt = false) => {
    startDelayedSpawn(() => {
      camera.getWorldDirection(shotDirTmp);
      throneAngels.spawnTestSquad(camera.position, shotDirTmp, sampler, params, count, forceHunt);
    }, true);
  },
  onSpawnPatrols: () => {
    startDelayedSpawn(() => {
      throneAngels.spawnWorldPatrols(sampler, params);
    }, true);
  },
  onClearEnemies: () => {
    pendingSpawnAction = null;
    pendingSpawnTimer = 0;
    hud.setCountdown(null);
    throneAngels.clear();
  },
  onPlayerRespawn: () => {
    respawnPlayer();
  },
}, viewmodel, renderOpts, throneAngels.config, controls.stats);

throneAngels.onStatsChange = (alive, total, hordeState) => hud.setEnemyStatsDisplay(alive, total, hordeState);
hud.setPlayerHealthDisplay(playerHp, PLAYER_MAX_HP, godMode);

controls.onLockChange = (locked) => hud.setPointerLocked(locked);

function applyPostProcessResolutions(sz: { w: number; h: number }): void {
  godRayPass.halfRes = renderOpts.halfResGodRays;
  godRayPass.setSize(sz.w, sz.h);
  const bw = renderOpts.halfResBloom ? Math.max(1, Math.floor(sz.w * 0.5)) : sz.w;
  const bh = renderOpts.halfResBloom ? Math.max(1, Math.floor(sz.h * 0.5)) : sz.h;
  bloomPass.setSize(bw, bh);
}

function applyRenderResolution(isAuto = false): void {
  const effDpr = getEffectivePixelRatio();
  renderer.setPixelRatio(effDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(effDpr);
  composer.setSize(window.innerWidth, window.innerHeight);
  const sz = getDrawingSize();
  worldRT.setSize(sz.w, sz.h);
  resizeMistTarget();
  applyPostProcessResolutions(sz);
  hud.updateRenderScaleDisplay(renderOpts.renderScale, sz.w, sz.h, isAuto);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.setAspect(window.innerWidth / window.innerHeight);
  rigStudio.setSize(window.innerWidth, window.innerHeight);
  applyRenderResolution();
});

// Initial chunk build + structured set dressing + upright mist banks
chunkManager.update(camera.position, params);
chunkManager.setPropCullingEnabled(renderOpts.cullSmallProps);
setDressing.rebuild(sampler, propAssets, params);
valleyMist.populateBanks(sampler, params);
applyRenderResolution();

// Precompile all shaders upfront (including hidden muzzle flash, tracers, impacts, and decals)
if (renderOpts.precompileShaders) {
  const tCompile0 = performance.now();
  ballistics.setPrecompileVisible(true);
  viewmodel.setPrecompileVisible(true);
  renderer.compile(scene, camera);
  renderer.compile(valleyMist.mistScene, camera);
  renderer.compile(viewmodel.scene, viewmodel.camera);
  ballistics.setPrecompileVisible(false);
  viewmodel.setPrecompileVisible(false);
  const compileMs = performance.now() - tCompile0;
  hud.setCompileTimeDisplay(`${compileMs.toFixed(0)} ms`);
  console.info(`[Perf] Shaders precompiled in ${compileMs.toFixed(1)} ms`);
} else {
  hud.setCompileTimeDisplay('off');
}

// Optional WebGL2 GPU timer query support (never stalls pipeline)
const gl = renderer.getContext() as WebGL2RenderingContext;
const gpuExt = renderer.capabilities.isWebGL2
  ? (gl.getExtension('EXT_disjoint_timer_query_webgl2') as {
      TIME_ELAPSED_EXT: number;
      GPU_DISJOINT_EXT: number;
    } | null)
  : null;
const pendingGpuQueries: WebGLQuery[] = [];
let latestGpuMs: number | null = gpuExt ? 0 : null;

function pollGpuQueries(): void {
  if (!gpuExt) return;
  const disjoint = gl.getParameter(gpuExt.GPU_DISJOINT_EXT);
  while (pendingGpuQueries.length > 0) {
    const q = pendingGpuQueries[0];
    const available = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
    if (!available) break;
    pendingGpuQueries.shift();
    if (!disjoint) {
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      const ms = ns / 1e6;
      latestGpuMs = latestGpuMs === null ? ms : latestGpuMs * 0.85 + ms * 0.15;
    }
    gl.deleteQuery(q);
  }
}

// Main Loop
let lastTime = performance.now();
let elapsed = 0;
let fpsAccum = 0;
let fpsFrames = 0;
let currentFps = 60;
const frameSamples: Array<{ t: number; ms: number }> = [];
let avgFrameMs = 16.7;
let worstFrameMs = 16.7;
let lastBiome: BiomeId | null = null;
let lastGasInside = false;
let lastGasEmitIntensity = 0;

const FIXED_DT = 1 / 60;
let physicsAccum = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);
  const rawFrameMs = now - lastTime;
  const dt = Math.min(0.1, rawFrameMs / 1000);
  lastTime = now;
  elapsed += dt;

  // 2-second rolling window for average & worst frame time
  if (rawFrameMs > 0 && rawFrameMs < 500) {
    frameSamples.push({ t: now, ms: rawFrameMs });
  }
  const cutoff = now - 2000;
  while (frameSamples.length > 0 && frameSamples[0].t < cutoff) {
    frameSamples.shift();
  }
  if (frameSamples.length > 0) {
    let sum = 0;
    let worst = 0;
    for (let i = 0; i < frameSamples.length; i++) {
      const ms = frameSamples[i].ms;
      sum += ms;
      if (ms > worst) worst = ms;
    }
    avgFrameMs = sum / frameSamples.length;
    worstFrameMs = worst;
  }

  fpsAccum += dt;
  fpsFrames++;
  if (fpsAccum >= 0.4) {
    currentFps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }

  if (!rigStudio.active) {
    physicsAccum = Math.min(0.15, physicsAccum + dt);
    while (physicsAccum >= FIXED_DT) {
      controls.update(FIXED_DT, sampler, params, chunkManager.collisions);
      physicsAccum -= FIXED_DT;
    }
  }
  const movementState = controls.getState();
  viewmodel.config.visible = rigStudio.active || !params.flyMode;
  viewmodel.update(dt, movementState, camera);

  // Target a point on the beam ~45m above the Obelisk pyramidion tip (ground + 200m)
  const obGroundY = sampler.sample(layout.obeliskPos.x, layout.obeliskPos.z, params).height;
  beamTargetWorld.set(layout.obeliskPos.x, obGroundY + 245, layout.obeliskPos.z);

  // Check occlusion ~10 times per second using CollisionWorld + terrain height samples
  beaconOccAccum += dt;
  if (beaconOccAccum >= 0.1) {
    beaconOccAccum = 0;
    beaconOccluded = isBeaconLineOccluded(camera.position, beamTargetWorld);
  }
  viewmodel.updateWorldLighting(dt, camera, beamTargetWorld, beaconOccluded);

  rigStudio.update();
  atmosphere.setBeaconTarget(
    layout.obeliskPos.x,
    360,
    layout.obeliskPos.z,
    camera.position
  );
  valleyMist.setBeaconTarget(
    layout.obeliskPos.x,
    360,
    layout.obeliskPos.z,
    camera.position
  );
  chunkManager.setBeaconTarget(
    layout.obeliskPos.x,
    360,
    layout.obeliskPos.z,
    camera.position
  );
  const dShadowXZ = Math.hypot(camera.position.x - lastShadowCamPos.x, camera.position.z - lastShadowCamPos.z);
  const dShadowY = Math.abs(camera.position.y - lastShadowCamPos.y);
  const shouldUpdateShadow =
    !renderOpts.smartShadows ||
    shadowDirty ||
    dShadowXZ >= SHADOW_MOVE_DIST_XZ ||
    dShadowY >= SHADOW_MOVE_DIST_Y;
  if (shouldUpdateShadow) {
    lastShadowCamPos.copy(camera.position);
    shadowDirty = false;
    renderer.shadowMap.needsUpdate = true;
  }
  atmosphere.update(dt, elapsed, camera.position, shouldUpdateShadow);
  updateSharedFogUniforms(undefined, undefined, undefined, elapsed);
  cinematicPass.uniforms.uTime.value = elapsed;

  // Project the obelisk beacon into screen space for radial volumetric god rays
  godRayWorldPos.set(layout.obeliskPos.x, 120, layout.obeliskPos.z);
  camForwardTmp.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const toBeacon = godRayProj.copy(godRayWorldPos).sub(camera.position).normalize();
  const facing = camForwardTmp.dot(toBeacon);
  if (facing > 0.15) {
    godRayProj.copy(godRayWorldPos).project(camera);
    const sx = godRayProj.x * 0.5 + 0.5;
    const sy = godRayProj.y * 0.5 + 0.5;
    const edgeDist = Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5));
    const onScreenFade = 1.0 - Math.max(0, Math.min(1, (edgeDist - 0.55) / 0.65));
    const faceFade = Math.max(0, Math.min(1, (facing - 0.15) / 0.45));
    godRayPass.uniforms.uLightPos.value.set(sx, sy);
    godRayPass.uniforms.uStrength.value = godRayBaseStrength * onScreenFade * faceFade;
  } else {
    godRayPass.uniforms.uStrength.value = 0.0;
  }

  valleyMist.update(elapsed, camera.position, dt);
  ballistics.update(dt);
  if (playerInvulnTimer > 0) playerInvulnTimer = Math.max(0, playerInvulnTimer - dt);
  if (pendingSpawnAction) {
    pendingSpawnTimer -= dt;
    if (pendingSpawnTimer > 0) {
      hud.setCountdown(String(Math.ceil(pendingSpawnTimer)));
    } else {
      const fn = pendingSpawnAction;
      pendingSpawnAction = null;
      pendingSpawnTimer = 0;
      hud.setCountdown(null);
      fn();
    }
  }
  hud.updateDamageFlash(dt);
  throneAngels.update(dt, camera.position, sampler, params, controls.stats.baseSpeed);
  hud.setEnemyCpuDisplay(throneAngels.lastCpuMs, throneAngels.settledRingsCount);
  obeliskAudioPos.set(layout.obeliskPos.x, obGroundY, layout.obeliskPos.z);
  spaceProbe.update(
    dt,
    camera.position,
    chunkManager.collisions,
    sampler,
    params,
    audioEngine.config.maxEchoDist,
    audioEngine.config.enclosureSensitivity
  );
  audioEngine.update(
    dt,
    camera,
    obeliskAudioPos,
    throneAngels.getNearestAudioSources(camera.position, audioEngine.config.wheelHumMaxVoices),
    spaceProbe.state
  );
  soundPanel.updateDebug(dt, spaceProbe.state);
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
    movementState,
    avgFrameMs,
    worstFrameMs,
    latestGpuMs
  );

  if (rigStudio.active) {
    rigStudio.render(renderer, scene, camera);
  } else {
    pollGpuQueries();

    // Optional Auto Render Scale: adjusts in fixed steps based on GPU timer, max once per cooldown
    if (
      renderOpts.autoRenderScale &&
      latestGpuMs !== null &&
      latestGpuMs > 0 &&
      now - lastAutoScaleChangeTime >= AUTO_SCALE_COOLDOWN_MS
    ) {
      let curIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < AUTO_SCALE_STEPS.length; i++) {
        const diff = Math.abs(AUTO_SCALE_STEPS[i] - renderOpts.renderScale);
        if (diff < bestDiff) {
          bestDiff = diff;
          curIdx = i;
        }
      }
      if (latestGpuMs > AUTO_SCALE_OVER_BUDGET_MS && curIdx < AUTO_SCALE_STEPS.length - 1) {
        renderOpts.renderScale = AUTO_SCALE_STEPS[curIdx + 1];
        lastAutoScaleChangeTime = now;
        applyRenderResolution(true);
      } else if (latestGpuMs < AUTO_SCALE_UNDER_BUDGET_MS && curIdx > 0) {
        renderOpts.renderScale = AUTO_SCALE_STEPS[curIdx - 1];
        lastAutoScaleChangeTime = now;
        applyRenderResolution(true);
      }
    }

    let frameQuery: WebGLQuery | null = null;
    if (gpuExt && pendingGpuQueries.length < 4) {
      frameQuery = gl.createQuery();
      if (frameQuery) {
        gl.beginQuery(gpuExt.TIME_ELAPSED_EXT, frameQuery);
      }
    }

    // Use Phase 1 direct RenderPass when mist is Off (and not inspecting a debug view)
    const useMistPath = mistResScale > 0 || currentDebugView !== 'final';
    if (useMistPath) {
      worldRenderPass.enabled = false;
      mistCompositePass.enabled = true;

      // 1. Render world ONCE into worldRT (color + DepthTexture)
      renderer.setRenderTarget(worldRT);
      renderer.setClearColor(scene.fog instanceof THREE.FogExp2 ? scene.fog.color : 0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);

      // 2. Render mist (lowest plane + upright banks) in its own half/quarter-res pass
      if (mistResScale > 0) {
        const prevAutoClear = renderer.autoClear;
        renderer.autoClear = true;
        renderer.setRenderTarget(mistRT);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);
        renderer.render(valleyMist.mistScene, camera);
        renderer.autoClear = prevAutoClear;
        mistCompositePass.uniforms.uMistEnabled.value = 1.0;
      } else {
        mistCompositePass.uniforms.uMistEnabled.value = 0.0;
      }
    } else {
      // Phase 1 fast path: skip worldRT & composite completely
      worldRenderPass.enabled = true;
      mistCompositePass.enabled = false;
    }

    // 3. World/Mist -> god rays -> viewmodel -> bloom -> output -> cinematic grade
    renderer.setRenderTarget(null);
    composer.render();

    if (gpuExt && frameQuery) {
      gl.endQuery(gpuExt.TIME_ELAPSED_EXT);
      pendingGpuQueries.push(frameQuery);
    }
  }
}

requestAnimationFrame(animate);
