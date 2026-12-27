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
import { AtmosphereSystem } from './world/atmosphere';
import { WorldSampler } from './world/biomes';
import { checkMap } from './world/mapCheck';
import { BEAM_WAKE } from './world/objectiveShaders';
import { SKY_FLARE_MATERIAL, type ObeliskPathLayout } from './world/obeliskPath';
import { type PoiId, rollPlace, rollSeed } from './world/places';
import { ChunkManager } from './world/chunkManager';
import { DistantArtillerySystem } from './world/distantArtillery';
import { GasBoundarySystem } from './world/gasBoundary';
import { createSharedPropAssets } from './world/props';
import { ReliquarySystem } from './world/reliquary';
import { OBELISK_SCATTER_MULT, updateSharedFogUniforms } from './world/sharedFog';
import { SetDressingSystem } from './world/setDressing';
import { ValleyMistSystem } from './world/valleyMist';
import { BiomeId, GAS_START_RADIUS, PlaceId, WorldParams } from './world/types';
import { DEFAULT_PLAYER_STATS, ExplorerControls } from './ui/controls';
import { RenderOptSettings, WorldHud } from './ui/hud';
import { RigStudio } from './player/rigStudio';
import { EQUIP_SEC, MELEE_SEC, ViewmodelSystem } from './player/viewmodel';
import { BallisticsSystem, projectMuzzleToWorld } from './player/ballistics';
import { HostSystem } from './enemies/hostSystem';
import { shootThrough, ShotTargets } from './enemies/shotTargets';
import { HOST_TYPES, hostTypeIndex, HostTypeId } from './game/enemyTypes';
import { FuelTrail } from './world/fuelTrail';
import { Puffs } from './world/puffs';
import { WorldTitles } from './world/worldTitles';
import { XpShards } from './world/xpShards';
import { bindRunSounds } from './audio/runSounds';
import { DEFAULT_THRONE_ANGEL_CONFIG, ThroneAngelConfig, ThroneAngelSystem } from './enemies/throneAngel';
import { AtmosphereStudio, MistDebugView } from './ui/atmosphereStudio';
import { AtmosphereConfig, DEFAULT_ATMOSPHERE_CONFIGS, MOOD_IDS, rollMood, SavedAtmosphereData } from './world/atmosphereConfig';
import { SceneLook } from './world/sceneLook';
import { AtmospherePresetId } from './world/types';
import { HalfResGodRayPass } from './world/godRayPass';
import savedAtmosphereRaw from './world/savedAtmosphere.json';
import savedEnemyRaw from './enemies/savedEnemy.json';
import savedRenderOptsRaw from './world/savedRenderOpts.json';
import savedWorldParamsRaw from './world/savedWorldParams.json';
import savedMovementRaw from './player/savedMovement.json';
import { loadSavedAudio } from './audio/savedConfig';
import savedGameplayRaw from './game/savedGameplay.json';
import { DEFAULT_GAMEPLAY_CONFIG, GameplayConfig, xpToNext } from './game/gameConfig';
import { HintFrame, Hints } from './game/hints';
import { changedValues, HurtBy, RunFacts, RunLog } from './game/runLog';
import { ObjectiveSystem } from './game/objectives';
import { GasZone } from './game/gasZone';
import { cloneTimeline } from './game/timeline';
import { TimelineEditor } from './ui/timelineEditor';
import { Loadout } from './game/loadout';
import { MAX_SITES, PoiCaptureSystem, Site } from './game/poiCaptures';
import { rollDraft } from './game/upgrades';
import { Ascension, BOONS, shelfValue } from './game/ascension';
import { clashWith, isPowerLevel, POWERS, rollPowers } from './game/powers';
import { PlayerPowers } from './player/powers';
import { PlayerRelics } from './player/relics';
import { noRelics, RelicDef, RelicId, RELIC_RARITIES, RelicStash, relicChance, relicDef, rollRelic } from './game/relics';
import { MachineDef, MACHINES, slotCost, SlotLever, SlotLuck, SlotPrize } from './game/slots';
import { WaveDirector } from './game/waveDirector';
import { WEAPONS } from './game/weapons';
import { CardOffer, CardTray } from './ui/cardTray';
import { Compass } from './ui/compass';
import { lootIcons, PoiMarker } from './ui/poiMarker';
import { BuildHud } from './ui/buildHud';
import { PrizeFeed } from './ui/prizeFeed';
import { PlayerWilds } from './player/wilds';
import type { StatMachine } from './world/statMachine';
import { StatMachines } from './world/statMachines';
import { HeavenGates } from './world/heavenGates';
import { DraftCard, UpgradeDraft } from './ui/upgradeDraft';
import { WeaponCard } from './ui/weaponCard';
import { RunPhase, RunState } from './game/runState';
import {
  GameMode,
  GameSettings,
  GRASS_FRACTION,
  resolutionToPixelRatio,
  SettingsStore,
  SHADOW_MAP_SIZE,
} from './game/settings';
import { DevPanel, DevPanelCallbacks } from './ui/devPanel';
import { applyModeClass, GameMenu } from './ui/menu';
import { PlayerHud, PlayerHudFrame } from './ui/playerHud';
import { HitMarks } from './ui/hitMarks';

const app = document.getElementById('app')!;

const ENEMY_STORAGE_KEY = 'fb-enemy-saved-v2';
const PERF_STORAGE_KEY = 'fb-perf-saved-v1';
const WORLD_STORAGE_KEY = 'fb-world-saved-v1';
const MOVEMENT_STORAGE_KEY = 'fb-movement-saved-v1';
const GAMEPLAY_STORAGE_KEY = 'fb-gameplay-saved-v1';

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
  // Rolled anew for every run, unless Dev Mode holds the map
  seed: 'faith-breachers-01',
  place: 'battlefield',
  holdMap: false,
  atmosphere: 'crimson',
  fogDensity: DEFAULT_ATMOSPHERE_CONFIGS.crimson.fogDensity,
  waterLevel: 0.4,
  spikeIntensity: 1.0,
  warScars: 1.0,
  foliageDensity: 1.0,
  wallCoverage: 0.2,
  wallHeight: 1.0,
  groundRelief: 1.0,
  flyMode: false,
};

const params: WorldParams = loadMerged(DEFAULT_WORLD_PARAMS, savedWorldParamsRaw, WORLD_STORAGE_KEY);
// Saved before the moods got their present names
if (!MOOD_IDS.includes(params.atmosphere)) params.atmosphere = 'crimson';

// Player settings, gameplay tuning, and the run state machine
const settings = new SettingsStore();
const gameplay: GameplayConfig = loadMerged(DEFAULT_GAMEPLAY_CONFIG, savedGameplayRaw, GAMEPLAY_STORAGE_KEY);
// Own copy: the Timeline table edits it in place
gameplay.timeline = cloneTimeline(gameplay.timeline);
const run = new RunState();
const runLog = new RunLog(run);
const hints = new Hints(gameplay);
hints.onEvent = (what, id) => runLog.event(what, { move: id });
/** The phase the last run ended in. */
let endedIn: RunPhase = 'menu';
window.__FAITH_RUN__ = run;
const isDevMode = (): boolean => settings.values.mode === 'dev';

// Escape handling, plus one gate for every dev-only F-key panel. Capture phase, and registered before
// any panel is constructed, so their listeners never see the key in Player Mode or while a menu is up.
const DEV_PANEL_KEYS = new Set(['F1', 'F2', 'F3', 'F4', 'F5']);
window.addEventListener(
  'keydown',
  (e: KeyboardEvent) => {
    if (e.code === 'Escape') {
      if (menu.screen === 'settings') menu.show('main');
      else if (isPlaying()) openPause();
    } else if (DEV_PANEL_KEYS.has(e.code) && !(isDevMode() && isPlaying())) {
      e.stopImmediatePropagation();
    }
  },
  true
);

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
  const base = resolutionToPixelRatio(settings.values.resolution);
  // The F1 panel's cap & render scale are dev overrides; Player Mode uses the preset as-is
  if (!isDevMode()) return base;
  return Math.min(base, renderOpts.dprCap15 ? 1.5 : 2.0) * renderOpts.renderScale;
}

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(getEffectivePixelRatio());
renderer.shadowMap.enabled = settings.values.shadows !== 'off';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = !renderOpts.smartShadows;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
// The Reliquary clips its own walls at the portal plane (see `ReliquarySystem.portalClip`)
renderer.localClippingEnabled = true;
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
worldDepthTex.format = THREE.DepthStencilFormat;
worldDepthTex.type = THREE.UnsignedInt248Type;

const worldRT = new THREE.WebGLRenderTarget(initSize.w, initSize.h, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: true,
  stencilBuffer: true,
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
      if (uMistEnabled <= 0.001) {
        gl_FragColor = w;
        return;
      }
      vec4 m = texture2D(tMist, vUv) * clamp(uMistEnabled, 0.0, 1.0);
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
const composerRT = new THREE.WebGLRenderTarget(initSize.w, initSize.h, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: true,
  stencilBuffer: true,
});
const composer = new EffectComposer(renderer, composerRT);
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
let sampler!: WorldSampler;
let layout!: ObeliskPathLayout;
/** The run that used this map is over, or under way: the next one gets a new map. */
let mapUsed = false;
const MAP_TRIES = 8;

/** Dev Mode can keep one map for every run. */
const holdsMap = (): boolean => isDevMode() && params.holdMap;

/** Lays out the map of `params`, without building it. */
function layOutMap(): void {
  sampler = new WorldSampler(params.seed, params.place);
  layout = sampler.initLayout(params);
}

/** Rolls maps until one keeps its promises. Costs a few milliseconds each: nothing is built yet. */
function rollMap(last: PlaceId | null, lastMood: AtmospherePresetId | null): void {
  params.place = rollPlace(last);
  params.atmosphere = rollMood(lastMood);
  for (let i = 0; i < MAP_TRIES; i++) {
    params.seed = rollSeed();
    layOutMap();
    const { problems } = checkMap(sampler, params);
    if (problems.length === 0) return;
    console.info(`[World] Threw out ${params.place} ${params.seed}: ${problems.join(', ')}`);
  }
}
if (holdsMap()) layOutMap();
else rollMap(null, null);
const atmosphere = new AtmosphereSystem(scene, DEFAULT_ATMOSPHERE_CONFIGS[params.atmosphere]);
const valleyMist = new ValleyMistSystem(scene, params.waterLevel);
const gasBoundary = new GasBoundarySystem(scene);
const airships = new AirshipSystem(scene);
const distantArtillery = new DistantArtillerySystem(scene);
const propAssets = createSharedPropAssets();
const chunkManager = new ChunkManager(scene, sampler, propAssets, atmosphere.waterMaterial);
const setDressing = new SetDressingSystem(scene);
const reliquary = new ReliquarySystem(scene, propAssets);
reliquary.setSunlight(settings.values.interiorSun && settings.values.shadows !== 'off');
chunkManager.setReliquaryExclusion((x, z) => reliquary.isInsideFootprint(x, z, 4, 10, 4));
const objectives = new ObjectiveSystem(scene, propAssets, run, gameplay);
const machines = new StatMachines(scene);
const slotLuck = new SlotLuck();
const titles = new WorldTitles(scene, gameplay);
const loadout = new Loadout(gameplay);
const poiCaptures = new PoiCaptureSystem(scene, run, gameplay, loadout, machines);
const director = new WaveDirector(gameplay);
const gasZone = new GasZone(gameplay, GAS_START_RADIUS);
const RELIQUARY_FOG_COLOR = new THREE.Color('#08121f');
const RELIQUARY_FOG_DENSITY = 0.0085;
const outdoorFogColor = new THREE.Color('#1c0808');
let outdoorFogDensity = params.fogDensity;
/** The Reliquary keeps one light in every mood: the one it was tuned in. */
const ROOM_MOOD: AtmospherePresetId = 'crimson';
const roomLook = new SceneLook();
const outdoorLook = new SceneLook();
/** What is on screen: the two above, mixed. */
const look = new SceneLook();
let reliquaryFogBlend = 1.0; // 1 = full cold blue interior, 0 = full outdoor orange palette
let mistFadeAlpha = 0.0; // Smooth 0 -> 1 fade-in for valley mist when crossing out of the reliquary
let lastActiveChunkCount = -1;

// Controls, Viewmodel, Rig Studio & HUD
const controls = new ExplorerControls(camera, renderer.domElement);
controls.stats = loadMerged(DEFAULT_PLAYER_STATS, savedMovementRaw, MOVEMENT_STORAGE_KEY);
controls.floorOverride = (x, z) => reliquary.getFloorY(x, z);
const viewmodel = new ViewmodelSystem(window.innerWidth / window.innerHeight);
const ballistics = new BallisticsSystem(scene);
const initialEnemyCfg: ThroneAngelConfig = loadMerged(DEFAULT_THRONE_ANGEL_CONFIG, savedEnemyRaw, ENEMY_STORAGE_KEY);
const throneAngels = new ThroneAngelSystem(scene, initialEnemyCfg);
const hosts = new HostSystem(scene, gameplay);
const heavenGates = new HeavenGates(scene);
const shards = new XpShards(scene, gameplay);
const puffs = new Puffs(scene);
const powers = new PlayerPowers(gameplay, loadout, hosts, throneAngels, puffs, new FuelTrail(scene, gameplay, puffs));
const wilds = new PlayerWilds(gameplay, loadout, hosts, puffs);
hosts.onFlame = (x, y, z) => puffs.emit('flame', x + Math.random() - 0.5, y, z + Math.random() - 0.5, 0, 1, 0, 0.17);
const relicStash = new RelicStash();
const ascension = new Ascension();
/** In the Reliquary, close enough to the war table to burn the shelf. */
let atWarTable = false;
const relics = new PlayerRelics(gameplay, noRelics(), hosts, throneAngels, scene);
/** The relic taken off the shelf for this run, at the crossing. Lost on death. */
let carriedRelics: RelicId[] = [];
/** The relic shelf niche the player looks at, or -1. */
let shelfNiche = -1;
const lookDirTmp = new THREE.Vector3();
const cellSpawnTmp = new THREE.Vector3();
const tablePosTmp = new THREE.Vector3();
/** Meters from the middle of the war table: half its length, and an arm. */
const WAR_TABLE_REACH = 4;
let tablePrompt = '';
let hqLine = '';
const cellLookTmp = new THREE.Vector3();
const feetTmp = new THREE.Vector3();
const shotTargets: readonly ShotTargets[] = [hosts, throneAngels];
/** Everyone the horde can go after. One player for now; co-op adds to this list. */
const players: readonly THREE.Vector3[] = [camera.position];

/** 0 at level 1, 1 at max level. */
/** The run opens quietly: nothing walks until the delay is over, or the altar is lit. */
function hordeAwake(): boolean {
  return run.phase !== 'explore' || run.timeSec >= gameplay.hordeStartDelay;
}
throneAngels.load();

// Web Audio plumbing: buses, ducking, loops, spatial listener, Sound Studio (F5)
const audioEngine = new GameAudioEngine(mergeAudioConfig(createDefaultAudioConfig(), loadSavedAudio()));
const spaceProbe = new AcousticSpaceProbe();
const soundPanel = new SoundPanel(audioEngine);
const obeliskAudioPos = new THREE.Vector3();
const portalHumPos = new THREE.Vector3();
/** Meters above the breach's threshold the portal hum comes from: about head height, not the 17.5 m arch's middle. */
const PORTAL_HUM_HEIGHT = 3;
const shotDirTmp = new THREE.Vector3();

// Player health, 0.5s hit i-frames, god mode, and quick respawn
const PLAYER_HIT_INVULN_SEC = 0.5;
let playerHp = gameplay.playerMaxHp;
/** Bloodied Grail: healing past full HP, used up before HP and fading over time. */
let playerShield = 0;
let playerInvulnTimer = 0;
let godMode = false;

// Trigger state: held for automatic guns, and a short buffer so quick clicks are never lost
const CLICK_BUFFER_SEC = 0.12;
let triggerHeld = false;
let clickBuffer = 0;
/** Levels whose cards have not been picked yet, the hand on show included. */
let cardsPending = 0;
/** The hand on show for a level. */
let levelOffer: CardOffer | null = null;
/** Old Soldier: the power this run starts with is still to be chosen. */
let pendingStartPower = false;
/** The stat machine in reach, the one whose reels turn, which lever's key is held there, and what comes out once the reels stop. */
let atMachine: StatMachine | null = null;
let pulling: StatMachine | null = null;
let leverHeld: SlotLever | null = null;
let slotPrize: SlotPrize | null = null;
/** `[Q]` and `[E]` pull these. */
const LEVER_KEYS: Record<string, SlotLever | undefined> = { KeyQ: 'offense', KeyE: 'survival' };

function playerMaxHp(): number {
  return gameplay.playerMaxHp + loadout.bonusMaxHp;
}

/** The gas stops small on-kill heals, or a leech build could simply live in it. */
function healPlayer(amount: number, onKill = false): void {
  const grail = relics.active.bloodiedGrail;
  if (amount <= 0 || playerHp <= 0 || (onKill && gasZone.inside && !grail)) return;
  const over = playerHp + amount - playerMaxHp();
  playerHp = Math.min(playerMaxHp(), playerHp + amount);
  if (grail && over > 0) playerShield = Math.min(playerMaxHp() * gameplay.grailShieldMax, playerShield + over);
  hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);
}

/** Pushes upgrade effects that live outside the Loadout into the systems that use them. */
function applyLoadout(): void {
  controls.speedMult = loadout.speedMult;
  controls.bonusDashes = loadout.bonusDashes;
  controls.bonusAirJumps = relics.active.seraphFeather ? gameplay.seraphAirJumps : 0;
  controls.glideFall = relics.active.seraphFeather ? gameplay.seraphGlideFall : 0;
  loadout.setStarterTier(relics.active.quartermasterTag ? 1 : 0);
  poiCaptures.firstCrateBetter = relics.active.pilgrimCompass ? 1 : 0;
}

/** Shows the held gun's model. Also undoes a model picked for editing in Rig Studio. */
function syncHeldWeapon(): void {
  viewmodel.equip(loadout.weapon.def.id);
}
let pendingSpawnTimer = 0;
let pendingSpawnAction: (() => void) | null = null;

function startDelayedSpawn(action: () => void, collapseAndLock = true): void {
  if (collapseAndLock) {
    hud.collapseControlsPanel();
    if (!controls.isPointerLocked && !rigStudio.active) {
      void controls.requestPointerLock();
    }
  }
  runLog.devUsed('spawn');
  pendingSpawnAction = action;
  pendingSpawnTimer = 3.0;
  hud.setCountdown('3');
}

/** Resets the player, enemies, and objectives, then starts a run inside the reliquary. */
function startRun(): void {
  if (run.phase !== 'menu') run.transition('menu');
  if (mapUsed && !holdsMap()) newMap();
  runLog.reset();
  hints.reset();
  pendingSpawnAction = null;
  pendingSpawnTimer = 0;
  wakeShakeLeft = 0;
  hud.setCountdown(null);
  throneAngels.clear();
  hosts.clear();
  shards.clear();
  puffs.clear();
  ballistics.clearDecalsAndTracers();
  loadout.reset();
  powers.reset();
  wilds.reset();
  relics.reset();
  // Nothing leaves the shelf until the crossing; until then the relic in hand can be tried out here
  carriedRelics = [];
  run.depth = ascension.depth;
  pendingStartPower = ascension.boons.oldSoldier;
  poiCaptures.extraPowers = pendingStartPower ? 1 : 0;
  previewChosenRelic();
  syncShelf();
  playerShield = 0;
  applyLoadout();
  syncHeldWeapon();
  director.reset();
  clearCards();
  slotLuck.reset();
  slotLuck.headStart = ascension.boons.openEyes ? 1 : 0;
  slotPrize = null;
  leverHeld = null;
  pulling = null;
  prizeFeed.clear();
  compass.reset();
  triggerHeld = false;
  playerHp = playerMaxHp();
  playerInvulnTimer = 0.5;
  spawnPlayerWithObeliskSightline();
  placePlayerAtShelf();
  const breach = sampler.breach!;
  titles.place('cross', breach.x, breach.y + controls.stats.eyeHeight, breach.z, breach.dirX, breach.dirZ, sampler, params);
  run.transition('reliquary');
  // Seeded now (enemies stay frozen until the crossing) so the crossing frame itself allocates nothing
  if (gameplay.exploreEnemyPatrols) throneAngels.spawnWorldPatrols(sampler, params);
  gasZone.reset(layout.obeliskPos.x, layout.obeliskPos.z);
  shadowDirty = true;
  hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);
}

function setGodMode(on: boolean): void {
  godMode = on && isDevMode();
  hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);
}

function canBeHurt(): boolean {
  return run.isLive && !reliquary.inReliquary && !params.flyMode && !godMode;
}

// Has its own rhythm (`contactInterval`) and gives no i-frames, or a crowd would shield you from a wheel
hosts.onContact = (_player, rawDamage) => {
  if (!canBeHurt() || relics.graceLeft > 0 || relics.blockTouch(camera.position)) return;
  controls.kickCamera(0.03, 0.02);
  hud.triggerDamageFlash(0.8);
  const from = hosts.contactFrom;
  for (let i = 0; i < from.length; i += 2) hitMarks.add(from[i], from[i + 1]);
  hints.hit();
  damagePlayer(rawDamage * loadout.damageTakenMult, 'touch');
  if (playerHp > 0) wilds.touched(camera.position, sampler.groundHeight(camera.position.x, camera.position.z, params));
};

throneAngels.onPlayerHit = (rawDamage, dirX, dirZ) => {
  if (!canBeHurt() || playerInvulnTimer > 0) return;
  playerInvulnTimer = PLAYER_HIT_INVULN_SEC;
  controls.kickCamera();
  hud.triggerDamageFlash(1.0);
  hitMarks.add(-dirX, -dirZ);
  damagePlayer(rawDamage * loadout.damageTakenMult, 'wheel');
};

/** Applies damage as given. Callers handle resistance, i-frames and hit feedback. `pierce` goes past the Grail's shield. */
function damagePlayer(damage: number, by: HurtBy, silent = false, pierce = false): void {
  if (relics.graceLeft > 0) return;
  if (!pierce && playerShield > 0) {
    const absorbed = Math.min(playerShield, damage);
    playerShield -= absorbed;
    damage -= absorbed;
    if (damage <= 0) return;
  }
  timelineEditor.addLost(damage);
  runLog.hurt(by, Math.min(damage, playerHp), damage >= playerHp);
  playerHp = Math.max(0, playerHp - damage);
  if (playerHp <= 0 && relics.cheatDeath()) {
    playerHp = 1;
    hud.triggerPortalFlash(0.6);
  }
  hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);
  if (!silent) {
    audioBus.emit('player:damage', {
      amount: damage,
      health: playerHp,
      maxHealth: playerMaxHp(),
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    });
  }
  if (playerHp <= 0) {
    audioBus.emit('player:death', {
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    });
    run.transition('dead');
  }
}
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
    const groundY = sampler.groundHeight(occSamplePt.x, occSamplePt.z, params);
    if (groundY > occSamplePt.y) return true;
  }
  return false;
}

/** Direction from the player to a point, in eighths clockwise from ahead. */
function eighthTo(to: { x: number; z: number }): number {
  const { x: fx, z: fz } = throneAngels.playerFacing;
  const dx = to.x - camera.position.x;
  const dz = to.z - camera.position.z;
  return (Math.round(Math.atan2(dz * fx - dx * fz, dx * fx + dz * fz) / (Math.PI / 4)) + 8) % 8;
}

/** Each place decides how far you can see in a mood. */
function applyPlaceFog(cfg: AtmosphereConfig): void {
  outdoorFogDensity = cfg.fogDensity * sampler.place.fog;
  atmosphere.applyConfig({ ...cfg, fogDensity: outdoorFogDensity }, scene);
}

/** Mixes the room's light and film look into the mood's: 1 inside the Reliquary, 0 outside. */
function applyLook(room: number): void {
  look.mix(outdoorLook, roomLook, room);
  renderer.toneMappingExposure = look.exposure;
  atmosphere.ambientLight.color.copy(look.ambient);
  atmosphere.ambientLight.intensity = look.ambientIntensity;
  atmosphere.hemiLight.color.copy(look.hemiSky);
  atmosphere.hemiLight.groundColor.copy(look.hemiGround);
  atmosphere.hemiLight.intensity = look.hemiIntensity;
  bloomPass.strength = look.bloom;
  const film = cinematicPass.uniforms;
  film.uContrast.value = look.contrast;
  film.uVignette.value = look.vignette;
  film.uGrain.value = look.grain;
  film.uChroma.value = look.chroma;
}

/** The mood's glow in the clouds over the Obelisk, before `BEAM_WAKE`. */
let skyFlare = 0;

function applyAtmosphereConfig(cfg: AtmosphereConfig, immediateBake = false): void {
  applyPlaceFog(cfg);
  roomLook.set(atmosphereStudio.getConfig(ROOM_MOOD));
  outdoorLook.set(cfg);
  const { fill = 1 } = sampler.place;
  outdoorLook.ambientIntensity *= fill;
  outdoorLook.hemiIntensity *= fill;
  viewmodel.applyAtmosphereConfig(cfg);
  titles.setMood(cfg);
  OBELISK_SCATTER_MULT.value = cfg.obeliskHaze;
  skyFlare = cfg.skyFlare;
  valleyMist.setConfig(cfg.fogColor, cfg.beaconColor, cfg.mistOpacity, cfg.mistScatter, {
    enabled: cfg.mistEnabled && settings.values.postFx,
    quality: cfg.mistQuality,
    sizeScale: cfg.mistSize,
    heightScale: cfg.mistHeight,
    windSpeed: cfg.mistWindSpeed,
    fadeStart: cfg.mistFadeStart,
    fadeEnd: cfg.mistFadeEnd,
  });
  resizeMistTarget();
  chunkManager.setAtmosphere(cfg.beaconColor, cfg.terrainScatterStrength);
  bloomPass.radius = cfg.bloomRadius;
  bloomPass.threshold = cfg.bloomThreshold;
  godRayBaseStrength = cfg.godRayStrength;
  godRayPass.uniforms.uRayColor.value.set(cfg.beaconLightColor);
  params.fogDensity = cfg.fogDensity;
  outdoorFogColor.set(cfg.fogColor);
  controls.recoilStrength = cfg.recoilStrength;
  controls.recoilRecovery = cfg.recoilRecovery;
  applyLook(reliquaryFogBlend);
  shadowDirty = true;
  scheduleEnvRebake(cfg, immediateBake);
}

/** Changes the sky, the light and the film look of the battlefield. Not during a run. */
function setMood(mood: AtmospherePresetId): void {
  params.atmosphere = mood;
  atmosphereStudio.show(mood);
  applyAtmosphereConfig(atmosphereStudio.getConfig(mood), true);
  hud.syncMap();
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
      params.holdMap = true;
      setMood(preset);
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

const rigStudio = new RigStudio(viewmodel, renderer.domElement, window.innerWidth / window.innerHeight, (weaponId, clip) => {
  const def = WEAPONS.find((w) => w.id === weaponId);
  if (clip === 'melee') return { seconds: MELEE_SEC, kick: 1 };
  if (clip === 'equip') return { seconds: EQUIP_SEC, kick: 1 };
  if (!def) return { seconds: clip === 'reload' ? 1.5 : 0.22, kick: 1 };
  return { seconds: clip === 'reload' ? gameplay[def.reloadKey] : 1 / gameplay[def.fireRateKey], kick: gameplay[def.recoilKey] };
}, (active) => {
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.toggle('dev-hidden', active);
  if (!active) syncHeldWeapon();
});

// Interact, viewmodel actions, and Dev Mode test hotkeys (ignored inside inputs or Rig Studio)
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (rigStudio.active || !isPlaying()) return;
  // Before the dev keys: 1 to 5 also spawn things
  if (!e.repeat && cardTray.key(e.code)) return;
  if (isDevMode() && handleDevHotkey(e.code)) {
    if (e.code.startsWith('Digit')) runLog.devUsed(e.code);
    return;
  }

  if (params.flyMode) return;
  const lever = LEVER_KEYS[e.code];
  if (lever && atMachine) slamLever(atMachine, lever, e.repeat);
  else if (e.code === 'KeyE') {
    if (reliquary.inReliquary) {
      if (shelfNiche >= 0) useShelf();
      else if (atWarTable) offerAscension();
    }
    else if (weaponCard.visible) swapWeapon();
    else if (!objectives.interact(camera.position)) swapWeapon();
  } else if (e.code === 'KeyG' && !reliquary.inReliquary) {
    camera.getWorldDirection(shotDirTmp);
    relics.use(camera.position, shotDirTmp, sampler, params);
  }
  else if (e.code === 'KeyF') {
    if (!reliquary.inReliquary) updateFacing();
    if (reliquary.inReliquary || powers.melee(camera.position, throneAngels.playerFacing)) {
      viewmodel.playMelee(camera);
      hints.shoved();
    }
  } else if (e.code === 'KeyR') reload();
});

/** Returns true if `code` was a dev hotkey. */
function handleDevHotkey(code: string): boolean {
  if (code === 'Backquote') {
    devPanel.setOpen(!devPanel.open);
    if (devPanel.open) document.exitPointerLock();
    else void controls.requestPointerLock();
    return true;
  }
  if (code === 'KeyK') {
    startRun();
    return true;
  }
  if (code === 'Digit1') {
    camera.getWorldDirection(shotDirTmp);
    throneAngels.spawnTestSquad(camera.position, shotDirTmp, sampler, params, 5, true);
    return true;
  }
  if (code === 'Digit2') {
    camera.getWorldDirection(shotDirTmp);
    spawnCrowd(100, null);
    return true;
  }
  if (code === 'Digit3') {
    throneAngels.killAll(sampler, params);
    hosts.killAll();
    return true;
  }
  if (code === 'Digit4') {
    playerHp = playerMaxHp();
    hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);
    return true;
  }
  if (code === 'Digit5') {
    setGodMode(!godMode);
    devPanel.refresh();
    return true;
  }
  return false;
}
// Browsers allow sound only after the player clicks or presses a key. The first one anywhere, on the menu
// included, unlocks it, so the menu music starts there and not only at "Enter the Reliquary"
function unlockAudioOnce(): void {
  audioEngine.unlock();
  window.removeEventListener('pointerdown', unlockAudioOnce, true);
  window.removeEventListener('keydown', unlockAudioOnce, true);
}
window.addEventListener('pointerdown', unlockAudioOnce, true);
window.addEventListener('keydown', unlockAudioOnce, true);
renderer.domElement.addEventListener('mousedown', (e: MouseEvent) => {
  audioEngine.unlock();
  if (!isPlaying()) return;
  if (e.button === 2 && !rigStudio.active) {
    // Right-click aiming cancels sprint immediately
    controls.cancelSprint();
    return;
  }
  if (e.button === 0 && !rigStudio.active) {
    // Clicking the game canvas always captures the mouse when unlocked
    if (!controls.isPointerLocked) {
      void controls.requestPointerLock();
      return;
    }
    if (params.flyMode) return;
    triggerHeld = true;
    clickBuffer = CLICK_BUFFER_SEC;
  }
});
window.addEventListener('keyup', (e: KeyboardEvent) => {
  if (leverHeld && LEVER_KEYS[e.code] === leverHeld) leverHeld = null;
});
window.addEventListener('mouseup', (e: MouseEvent) => {
  if (e.button === 0) triggerHeld = false;
});

function reload(): void {
  const empty = loadout.ammo === 0;
  if (!loadout.startReload()) return;
  viewmodel.playReload(camera, loadout.stats.reload);
  if (empty && !reliquary.inReliquary) powers.reloadedEmpty(camera.position);
}

function swapWeapon(): void {
  const next = poiCaptures.swap(loadout.weapon);
  if (!next) return;
  runLog.event('gun', { gun: next.def.id, rarity: next.rarity.id, left: loadout.weapon.def.id });
  loadout.equip(next);
  syncHeldWeapon();
  audioBus.emit('player:swap', { weapon: next.def.id });
}

/** Advances ammo, cooldown and reload, and fires while the trigger asks for it. */
function updateWeapon(dt: number): void {
  loadout.tick(dt);
  clickBuffer = Math.max(0, clickBuffer - dt);
  if (!isPlaying() || rigStudio.active || params.flyMode) return;
  const wantsFire = clickBuffer > 0 || (triggerHeld && loadout.weapon.def.automatic);
  const tearing = loadout.tearing;
  if (wantsFire && loadout.tryFire()) {
    clickBuffer = 0;
    fireShot(tearing);
  }
  if (loadout.isEmpty) reload();
}

const DEG = Math.PI / 180;
const GOLDEN_ANGLE = 2.39996;
const pelletDirTmp = new THREE.Vector3();
const camAxisTmp = new THREE.Vector3();

const lightFuel = (x: number, y: number, z: number): void => powers.roundHit(x, y, z);
const bodyStruck = (x: number, y: number, z: number): void => {
  lightFuel(x, y, z);
  wilds.struck(x, y, z);
};

function fireShot(tearsThrough: boolean): void {
  hints.fired();
  const recoil = gameplay[loadout.weapon.def.recoilKey];
  controls.cancelSprint();
  viewmodel.playFire(camera, 1 / loadout.stats.fireRate, recoil);
  controls.kickCamera(0.022 * recoil, 0.008 * recoil);
  camera.getWorldDirection(shotDirTmp);
  projectMuzzleToWorld(viewmodel.muzzleAnchor, viewmodel.camera, camera, muzzleWorldTmp);
  const { scatter, piercingWidthKey } = loadout.weapon.def;
  const { pellets, damage } = loadout.stats;
  const range = scatter ? gameplay[scatter.rangeKey] : 300;
  const side = scatter ? Math.tan(gameplay[scatter.sideKey] * DEG) : 0;
  const up = scatter ? Math.tan(gameplay[scatter.upKey] * DEG) : 0;
  const width = (piercingWidthKey ? gameplay[piercingWidthKey] : 0) + (tearsThrough ? gameplay.lastRitesWidth : 0);
  const through = tearsThrough || piercingWidthKey !== undefined;
  // Enemies are dormant until the crossing: shots inside the reliquary must not wake or hit them
  const live = !reliquary.inReliquary;
  if (live) throneAngels.notifyPlayerShot(camera.position);
  if (live && tearsThrough) audioBus.emit('power:last_rites', { position: camera.position });
  const turn = Math.random() * Math.PI * 2;
  let kills = 0;
  if (live) wilds.beginShot();
  // Split Shot: a shotgun gets more pellets, any other gun fires a fan
  const rounds = pellets + (live ? wilds.extraRounds(pellets) : 0);
  const fan = scatter ? 0 : gameplay.splitAngle * DEG;
  for (let i = 0; i < rounds; i++) {
    // Evenly over the whole oval, so there are no lucky holes in it
    const r = Math.sqrt(i / rounds);
    const a = turn + i * GOLDEN_ANGLE;
    pelletDirTmp.copy(shotDirTmp)
      .addScaledVector(camAxisTmp.setFromMatrixColumn(camera.matrixWorld, 0), Math.cos(a) * r * side + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * fan)
      .addScaledVector(camAxisTmp.setFromMatrixColumn(camera.matrixWorld, 1), Math.sin(a) * r * up)
      .normalize();
    const hit = ballistics.fireAndPlay(
      viewmodel.activeWeaponId, muzzleWorldTmp, camera.position, pelletDirTmp, chunkManager.collisions, sampler, params,
      scatter ? range : undefined, i > 0
    );
    if (!live) continue;
    kills += shootThrough(
      shotTargets, camera.position, pelletDirTmp, hit.hit ? hit.distance : range, damage, through, width, sampler, params, bodyStruck
    );
    if (hit.hit) lightFuel(hit.point.x, hit.point.y, hit.point.z);
  }
  if (!live) return;
  wilds.endShot(damage);
  creditKills(kills, tearsThrough ? 'lastRites' : loadout.weapon.def.id);
  if (loadout.shotKilled(kills)) {
    audioBus.emit('power:refill', {});
    playerHud.flashAmmo();
  }
}

/** Kills by the player. `source` is the gun, power, wild roll or relic that made them, `healShare` how much of the HP per kill they give. */
function creditKills(count: number, source: string, healShare = 1): void {
  runLog.killed(source, count);
  for (let i = 0; i < count; i++) {
    healPlayer(loadout.healPerKill * healShare, true);
    run.addKill();
  }
}
powers.onKills = creditKills;
wilds.onKills = (count, wild) => creditKills(count, wild, gameplay.wildHeal);
wilds.onImpact = (strength) => controls.addShake(strength);
wilds.onDashBack = () => {
  if (!controls.refundDash()) return false;
  audioBus.emit('wild:dash', {});
  return true;
};
run.on('player:kill', () => wilds.killed());
wilds.onRefill = () => {
  audioBus.emit('power:refill', {});
  playerHud.flashAmmo();
};
const bounceFrom = new THREE.Vector3();
const bounceTo = new THREE.Vector3();
wilds.onBounce = (ax, ay, az, bx, by, bz) => ballistics.tracer(bounceFrom.set(ax, ay, az), bounceTo.set(bx, by, bz), 120, 5);
hosts.onPowerKill = (_player, power) => creditKills(1, power);
relics.onKills = creditKills;
relics.onImpact = (strength) => controls.addShake(strength);
powers.onImpact = (strength) => controls.addShake(strength);
powers.onBurnPlayer = (_player, rawDamage) => {
  if (!canBeHurt() || relics.graceLeft > 0) return;
  controls.kickCamera(0.03, 0.02);
  hud.triggerDamageFlash(0.8);
  damagePlayer(rawDamage * loadout.damageTakenMult, 'fire');
};
powers.onDashRefund = () => {
  controls.refundDash();
  hud.flashDash();
  audioBus.emit('power:refill', {});
};
powers.onFreeDash = () => controls.freeDash();
powers.onLaunch = (height) => controls.launch(height);
controls.onSlam = (drop) => {
  const feather = relics.active.seraphFeather ? gameplay.seraphSlamMult : 1;
  if (!reliquary.inReliquary && run.isLive) powers.slammed(camera.position, drop * feather, sampler, params);
};

/** Where the player looks, flat. Wheels and melee both use it. */
function updateFacing(): void {
  camera.getWorldDirection(shotDirTmp);
  const flat = Math.hypot(shotDirTmp.x, shotDirTmp.z) || 1;
  throneAngels.playerFacing.x = shotDirTmp.x / flat;
  throneAngels.playerFacing.z = shotDirTmp.z / flat;
}

function spawnPlayerWithObeliskSightline(): void {
  const ob = layout.obeliskPos;
  const obSample = sampler.sample(ob.x, ob.z, params);
  const breach = sampler.breach!;
  reliquary.place({
    thresholdX: breach.x,
    thresholdY: breach.y,
    thresholdZ: breach.z,
    forwardX: breach.dirX,
    forwardZ: breach.dirZ,
  });
  controls.resetMotion();
  reliquary.enterReliquary();
  reliquaryFogBlend = 1.0;
  mistFadeAlpha = 0.0;
  lastActiveChunkCount = -1;
  const spWorld = reliquary.getSpawnWorldPos();
  camera.position.copy(spWorld);
  controls.lookAt(ob.x, obSample.height + 54, ob.z);
}

reliquary.onCrossPortal = () => {
  mapUsed = true;
  // The relic in hand leaves the shelf now, and only comes back with an extraction
  carriedRelics = relicStash.takeChosen();
  for (const id of Object.keys(relics.active) as RelicId[]) relics.active[id] = carriedRelics.includes(id);
  applyLoadout();
  syncShelf();
  controls.triggerFovKick(5.5);
  hud.triggerPortalFlash(0.92);
  shadowDirty = true;
  runLog.begin(carriedRelics.slice(), hints.known);
  run.transition('explore');
  const { x, z, dirX, dirZ } = sampler.breach!;
  poiCaptures.supply.start(x, z, dirX, dirZ);
  titles.show('cross');
  setHudQuiet(true);
};

objectives.onLightning = () => {
  controls.triggerFovKick(4);
  controls.addShake(0.8);
  hud.triggerPortalFlash(0.85);
};

/** Seconds of shaking left from the Obelisk waking up. */
let wakeShakeLeft = 0;
objectives.onWake = () => {
  runLog.event('obelisk_awake');
  audioBus.emit('obelisk:awaken', {});
  controls.triggerFovKick(4);
  wakeShakeLeft = gameplay.wakeShakeSec;
};

objectives.onSoulRise = (x, y, z) => audioBus.emit('soul:rise', { position: { x, y, z } });
objectives.onSoulTaken = ({ x, y, z }, fill) => {
  audioBus.emit('soul:obelisk', { position: { x, y, z }, pitch: 0.8 + 0.7 * fill });
  controls.addShake(gameplay.obeliskSoulShake * fill);
};

/** Text on the way to the exit is seen from the way there: this far along it, in meters. */
const EXIT_AIM = 40;
/** How far a text may turn aside, in degrees, where rock or the Obelisk stands in the way. */
const TITLE_TURN = { charge: 15, exit: 120 };

/** Stands a text up ahead of the player, toward (x, z). */
function titleToward(id: keyof typeof TITLE_TURN, x: number, z: number): void {
  const p = camera.position;
  const dx = x - p.x;
  const dz = z - p.z;
  const len = Math.hypot(dx, dz) || 1;
  titles.appear(id, p.x, p.y, p.z, dx / len, dz / len, TITLE_TURN[id], chunkManager.collisions, sampler, params);
}

/** The relic is taken. In a maze the text stands along the way to the exit, not where the rock hides it. */
run.on('breach:spawn', (exit) => {
  const { x, z } = objectives.wayFrom(camera.position.x, camera.position.z, EXIT_AIM) ?? exit;
  titleToward('exit', x, z);
});

/** The text before the Obelisk, once per run. */
let chargeShown = false;
run.on('phase:change', ({ to }) => {
  if (to === 'reliquary') chargeShown = false;
});
function updateChargeTitle(): void {
  if (chargeShown || run.phase !== 'explore' || !objectives.awake || poiCaptures.inRing) return;
  const { x, z } = layout.obeliskPos;
  if (Math.hypot(x - camera.position.x, z - camera.position.z) > gameplay.titleChargeFrom) return;
  chargeShown = true;
  titleToward('charge', x, z);
}

function sendWave(count: number): void {
  hosts.spawnWave(count, players, sampler, params);
}

/** Puts the horde at what the director says right now. */
function applyDirector(): void {
  const { now } = director;
  hosts.damageMult = now.damage;
  hosts.healthMult = now.health;
  hosts.quickShare = now.quick;
  hosts.toughShare = now.tough;
  hosts.opening = run.opening(gameplay);
  hosts.bigPacks = run.hordeSec >= gameplay.packBigFrom;
}

/** Tops the horde up to `fill` of what the clock allows right now. */
function fillField(fill: number): void {
  // The clock may have just jumped: these must already be what walks at that minute
  director.update(0, run.hordeSec, run.phase === 'holdout', true);
  applyDirector();
  sendWave(Math.round(director.now.alive * fill) - hosts.alive);
  controls.addShake(0.8);
}

run.on('phase:change', ({ to }) => {
  if (to === 'holdout') {
    gasZone.closeOnAltar(objectives.altar.position.x, objectives.altar.position.z);
    fillField(gameplay.altarWaveFill);
  } else if (to === 'extract') {
    fillField(gameplay.relicWaveFill);
  }
});
run.on('phase:change', ({ from, to }) => {
  if (to === 'victory' || to === 'dead') endedIn = from;
  if (to !== 'menu') runLog.event('phase', { to });
  else runLog.finish('quit', from, runFacts(null));
});
run.on('player:levelup', ({ level }) => runLog.event('level', { level }));
run.on('relic:held', ({ sec, full }) => {
  runLog.event('held', { sec });
  if (full) gasZone.swallow();
});
// The exit throws down everyone around it as the player arrives: one clear moment to get in, however dense the horde is
run.on('breach:reach', ({ x, y, z }) => {
  const { exitBlastRadius: radius, exitBlastPush, exitBlastDown, exitBlastShake } = gameplay;
  const down = hosts.knockDown(x, z, radius, exitBlastPush, exitBlastDown);
  runLog.event('exit_reached', { down });
  if (radius <= 0) return;
  puffs.ring(x, y, z, radius);
  if (Math.hypot(camera.position.x - x, camera.position.z - z) <= radius) controls.addShake(exitBlastShake);
  if (down > 0) audioBus.emit('enemy:knockdown', { position: { x, y, z } });
});
// Closing the page ends the run too
window.addEventListener('pagehide', () => runLog.finish('quit', run.phase, runFacts(null)));

const ownedIds = (owned: Record<string, boolean>): string[] => Object.keys(owned).filter((id) => owned[id]);

const LEGENDARY = RELIC_RARITIES.findIndex((r) => r.id === 'legendary');

/** What the run log keeps about the player and the game as they are now. */
function runFacts(relicFound: string | null): RunFacts {
  const { resolution, shadows, postFx, grass } = settings.values;
  return {
    build: document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? 'unknown',
    place: params.place,
    seed: params.seed,
    mood: params.atmosphere,
    depth: run.depth,
    boons: ownedIds(ascension.boons),
    upgrades: { ...loadout.stacks },
    wilds: { ...loadout.wilds },
    powers: ownedIds(loadout.powers),
    evolved: ownedIds(loadout.evolved),
    gun: loadout.weapon.def.id,
    rarity: loadout.weapon.rarity.id,
    relicFound,
    heldSec: Math.round(run.heldSec),
    tuning: {
      gameplay: changedValues(gameplay, DEFAULT_GAMEPLAY_CONFIG),
      movement: changedValues(controls.stats, DEFAULT_PLAYER_STATS),
      enemy: changedValues(throneAngels.config, DEFAULT_THRONE_ANGEL_CONFIG),
    },
    graphics: { resolution, shadows, postFx, grass, width: renderer.domElement.width, height: renderer.domElement.height },
  };
}

run.on('breach:spawn', ({ x, z }) => {
  const a = objectives.altar.position;
  gasZone.closeOnExit(x, z, a.x, a.z, objectives.exitWalk);
  hosts.exit = { x, z };
});
run.on('player:levelup', () => {
  if (!relics.active.bloodiedGrail) healPlayer(gameplay.levelUpHeal);
  cardsPending++;
});
function enemyKilled(x: number, y: number, z: number, xp: number): void {
  shards.drop(x, z, xp, players, sampler, params);
  poiCaptures.addKill(x, y, z);
  objectives.addKill(x, y, z);
}
throneAngels.onKilled = (x, y, z, age) => {
  relics.wheelKilled();
  powers.wheelKilled(x, y, z, age, sampler.groundHeight(x, z, params), camera.position);
  runLog.enemyDied('wheel');
  audioBus.emit('enemy:kill_wheel', { position: { x, y, z } });
  if (hosts.knockDown(x, z, gameplay.wheelBlastRadius, gameplay.wheelBlastPush, gameplay.wheelBlastDown) > 0) {
    audioBus.emit('enemy:knockdown', { position: { x, y, z } });
  }
  enemyKilled(x, y, z, gameplay.wheelXp);
};
hosts.onKilled = (x, y, z, type) => {
  runLog.enemyDied(type);
  wilds.hostDied(x, y, z, hosts.healthOf(hostTypeIndex(type)));
  audioBus.emit('enemy:kill', { position: { x, y: y + 1, z } });
  enemyKilled(x, y, z, gameplay[HOST_TYPES[hostTypeIndex(type)].xp]);
};
shards.radiusOf = () => loadout.pickupRadius * (relics.active.tallowCandle ? gameplay.candlePickup : 1);
shards.onCollect = (_player, value, streak) => {
  // A run of pickups climbs one semitone at a time, up to an octave
  if (loadout.powers.harvest) loadout.loadShard();
  audioBus.emit('xp:pickup', { value, pitch: 2 ** (Math.min(streak - 1, 12) / 12) });
  timelineEditor.addXp(value);
  run.addXp(value, gameplay);
};
bindRunSounds(run);
poiCaptures.onWave = sendWave;
poiCaptures.onSoulRise = (x, y, z) => audioBus.emit('soul:rise', { position: { x, y, z } });
poiCaptures.onSoulTaken = ({ x, y, z }, fill) => audioBus.emit('soul:crate', { position: { x, y, z }, pitch: 0.8 + 0.7 * fill });
run.on('poi:captured', ({ name, road }) => runLog.event(road ? 'road_crate' : 'poi', { name }));
run.on('clock:start', ({ clock }) => runLog.event('clock_start', { clock }));
poiCaptures.supply.onFall = (at) => audioBus.emit('drop:fall', { position: at });
poiCaptures.supply.onLand = (at) => {
  const away = Math.hypot(at.x - camera.position.x, at.z - camera.position.z);
  puffs.impact(at.x, at.y, at.z, away);
  controls.addShake(gameplay.dropShake * Math.max(0, 1 - away / gameplay.dropShakeRange) ** 2);
  audioBus.emit('drop:land', { position: at });
  shadowDirty = true;
};
poiCaptures.onCaptured = (drop, site, slot) => {
  hints.captured();
  // The arrow that led here goes up to the compass, and shows the player where to look from now on
  if (run.poisTaken === (site.road ? 0 : 1)) {
    const { x, y } = poiMarker.locate(site.crate.position, 3, camera);
    compass.receive(FIRST_SITE_MARK + slot, siteMachine(site) ? 'machine' : 'crate', x, y);
  }
  runLog.event('crate', { gun: drop.def.id, rarity: drop.rarity.id });
  healPlayer(gameplay.poiHeal);
};
// Run through one of the two powers of a POI. It goes off at once, so nobody has to read what it does
poiCaptures.onPower = (id, evolve, other, poi) => {
  if (evolve) loadout.evolve(id);
  else loadout.addPower(id);
  runLog.event('power', { power: id, evolve, other, poi });
  audioBus.emit('power:gain', { id });
  buildHud.update(loadout);
  prizeFeed.addPower(POWERS.find((p) => p.id === id)!, evolve);
  updateFacing();
  powers.showOff(id, camera.position, throneAngels.playerFacing, sampler, params);
};

/** Builds everything that stands on the map just laid out. Takes most of a second, so never during a run. */
function buildMap(): void {
  mapUsed = false;
  chunkManager.setSampler(sampler);
  // The HQ stands in the world, so it has to be in place before anything is put around it
  spawnPlayerWithObeliskSightline();
  chunkManager.rebuildAll(camera.position, params);
  setDressing.rebuild(sampler, propAssets, params);
  dressMap();
  setMood(params.atmosphere);
  spawnPlayerWithObeliskSightline();
  if (warmedUp) renderWarmUpFrame();
  audioBus.emit('world:seed', { seed: params.seed });
}

/** What has to follow every change to the terrain, which clears all colliders. */
function dressMap(): void {
  objectives.rebuild(sampler, params, chunkManager.collisions);
  poiCaptures.rebuild(sampler, params, chunkManager.collisions, chunkManager.poiGroups);
  machines.buildCabinets(propAssets);
  hosts.machines = machines.live;
  hosts.obelisk = layout.obeliskPos;
  reliquary.buildWarTable(sampler, params);
  valleyMist.populateBanks(sampler, params);
  const ob = layout.obeliskPos;
  atmosphere.setReflections(
    sampler.place.mirror,
    sampler.land?.roof !== undefined,
    { ...ob, y: sampler.groundHeight(ob.x, ob.z, params) },
    (sampler.land?.pylons ?? []).map((p) => ({ x: p.x, y: sampler.groundHeight(p.x, p.z, params), z: p.z, height: p.height }))
  );
  resizeMistTarget();
  ballistics.clearDecalsAndTracers();
  shadowDirty = true;
}

/** A new random map in another place than the last. */
function newMap(): void {
  const t0 = performance.now();
  rollMap(params.place, params.atmosphere);
  buildMap();
  console.info(`[World] ${params.place} ${params.seed} in ${(performance.now() - t0).toFixed(0)} ms`);
}

// For looking at maps from the console and from scripts: `__FAITH_VIEW__(back)` stands that many meters inside the breach
if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
  Object.assign(window, {
    __FAITH_VIEW__: (back = 0, up = 0, side = 0) => {
      const b = sampler.breach!;
      controls.resetMotion();
      camera.position.set(b.x - b.dirX * back - b.dirZ * side, b.y + controls.stats.eyeHeight + up, b.z - b.dirZ * back + b.dirX * side);
      controls.lookAt(layout.obeliskPos.x, b.y + 40, layout.obeliskPos.z);
      return { place: params.place, seed: params.seed };
    },
    __FAITH_WORLD__: () => ({ sampler, params, camera, controls, scene, renderer, reliquary, hosts, poiCaptures, objectives, titles, collisions: chunkManager.collisions, loadout, wilds, machines, powers, run, slotLuck }),
    /** Loads one map and leaves the HQ. */
    __FAITH_MAP__: (place: PlaceId, seed: string, mood = params.atmosphere) => {
      Object.assign(params, { place, seed, atmosphere: mood });
      run.transition('menu');
      layOutMap();
      menu.show('none'); // behind an end screen the world would stand still, without its fog
      buildMap();
      startRun();
      reliquary.exitReliquary();
    },
    /** Looks at a POI from `dist` meters away, `angle` degrees around it from its trail. `aim` is a height above its ground. */
    __FAITH_POI__: (id: PoiId, dist = 45, angle = 0, up = 0, aim = 8) => {
      const poi = sampler[id];
      if (!poi) return `not on this map: ${sampler.place.pois.join(', ')}`;
      if (reliquary.inReliquary) reliquary.exitReliquary();
      const front = 'roadLink' in poi ? poi.roadLink : poi.gustavLink;
      const a = Math.atan2(front.x - poi.center.x, front.z - poi.center.z) + (angle * Math.PI) / 180;
      const x = poi.center.x + Math.sin(a) * dist;
      const z = poi.center.z + Math.cos(a) * dist;
      controls.resetMotion();
      hosts.clear();
      camera.position.set(x, sampler.groundHeight(x, z, params) + controls.stats.eyeHeight + up, z);
      controls.lookAt(poi.center.x, poi.groundY + aim, poi.center.z);
      shadowDirty = true;
      return sampler.place.id;
    },
  });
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
    audioBus.emit('world:atmosphere', { preset: params.atmosphere, fogDensity: params.fogDensity });
    if (rebuildTerrain) {
      layout = sampler.initLayout(params);
      chunkManager.rebuildAll(camera.position, params);
      setDressing.rebuild(sampler, propAssets, params, chunkManager.collisions);
      dressMap();
    }
  },
  onMoodChange: (mood) => {
    params.holdMap = true;
    setMood(mood);
  },
  onMapChange: (seed, place) => {
    run.transition('menu');
    params.seed = seed;
    params.place = place;
    params.holdMap = true;
    layOutMap();
    buildMap();
    startRun();
  },
  onTeleportBiome: (biome) => {
    const loc = sampler.findBiomeLocation(biome, camera.position.x, camera.position.z);
    const s = sampler.sample(loc.x, loc.z, params);
    camera.position.set(loc.x, Math.max(s.height, params.waterLevel) + 14, loc.z);
    chunkManager.update(camera.position, params);
    shadowDirty = true;
  },
  onTeleportMegaStatues: () => {
    startRun();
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
    void controls.requestPointerLock();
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
    hosts.clear();
    shards.clear();
  puffs.clear();
  },
  onPlayerRespawn: () => {
    startRun();
  },
}, viewmodel, renderOpts, throneAngels.config, controls.stats);

throneAngels.onStatsChange = (alive, total, hordeState) => hud.setEnemyStatsDisplay(alive, total, hordeState);
hud.setPlayerHealthDisplay(playerHp, playerMaxHp(), godMode);

// --- Menu, pause, settings & mode flow ---
const playerHud = new PlayerHud(gameplay);
const hitMarks = new HitMarks(gameplay);
run.on('phase:change', () => hitMarks.clear());
run.on('phase:change', () => titles.clear());
const weaponCard = new WeaponCard();
const draft = new UpgradeDraft();
const cardTray = new CardTray();
const buildHud = new BuildHud(gameplay);
const prizeFeed = new PrizeFeed(buildHud);
const poiMarker = new PoiMarker();
/** Places on the compass: the Obelisk, the exit, then one for each crate. */
const OBELISK_MARK = 0;
const EXIT_MARK = 1;
const FIRST_SITE_MARK = 2;
const compass = new Compass(FIRST_SITE_MARK + MAX_SITES);

hosts.facings.push(throneAngels.playerFacing);

const timelineEditor = new TimelineEditor({
  config: gameplay,
  run,
  director,
  alive: () => ({ walkers: hosts.alive, wheels: throneAngels.getStats().alive }),
  onSave: saveGameplay,
  onUsed: () => runLog.devUsed('timeline'),
});

function saveGameplay(): Promise<string> {
  return savePanelConfig('/__gameplay-save', GAMEPLAY_STORAGE_KEY, 'savedGameplay.json', gameplay);
}

/** Every tool in the dev panel marks the run in the run log, or test runs would count as real ones. */
function marksRun(cb: DevPanelCallbacks): DevPanelCallbacks {
  const tools = cb as unknown as Record<string, unknown>;
  for (const [name, fn] of Object.entries(tools)) {
    if (!name.startsWith('on') || name === 'onSave' || name === 'onToggle' || typeof fn !== 'function') continue;
    tools[name] = (...args: unknown[]) => {
      runLog.devUsed(name);
      fn(...args);
    };
  }
  return cb;
}

const devPanel = new DevPanel(gameplay, marksRun({
  onSave: saveGameplay,
  onToggle: (open) => timelineEditor.setOpen(open),
  onSkipToHoldout: devSkipToHoldout,
  onInstantCapture: () => {
    devSkipToHoldout();
    if (run.phase === 'holdout') run.captureProgress = 1;
  },
  onRespawnBreach: () => {
    devSkipToHoldout();
    if (run.phase === 'holdout') run.transition('relic_dropped');
    if (run.phase === 'relic_dropped') objectives.pickUpRelic();
    else if (run.phase === 'extract') {
      objectives.planExit();
      objectives.spawnBreach();
    }
  },
  onSetLevel: (level) => {
    while (run.isLive && run.level < Math.min(level, gameplay.maxLevel)) {
      if (gameplay.statMachines) {
        run.xp += slotCost(gameplay, run.level - 1);
        run.payPull(gameplay);
        const lever = run.level % 2 ? 'survival' : 'offense';
        takePrize(slotLuck.pull(gameplay, MACHINES[0], lever, loadout.stacks, loadout.wilds));
      } else run.addXp(xpToNext(gameplay, run.level) - run.xp, gameplay);
    }
    devPanel.setOpen(false);
  },
  onGiveGun: (gun) => {
    if (!run.isLive) return;
    loadout.equip(gun);
    syncHeldWeapon();
  },
  onOpenCrate: () => {
    if (run.phase === 'reliquary') reliquary.exitReliquary();
    const spot = run.isLive ? poiCaptures.openNearest(camera.position) : null;
    if (!spot) return;
    controls.resetMotion();
    camera.position.set(spot.x + 3, spot.y + controls.stats.eyeHeight, spot.z + 3);
    controls.lookAt(spot.x, spot.y + 2, spot.z);
    shadowDirty = true;
  },
  onSpawnCrowd: (count, type) => {
    if (run.phase === 'reliquary') reliquary.exitReliquary();
    spawnCrowd(count, type);
  },
  powers: loadout.powers,
  evolved: loadout.evolved,
  wilds: loadout.wilds,
  relics: relics.active,
  onRelicsChange: () => {
    applyLoadout();
  },
  onGiveRelic: (id) => {
    relicStash.add(id);
    syncShelf();
  },
  onResetAscension: () => {
    ascension.reset();
    run.depth = 0;
    syncShelf();
  },
  onEmptyShelf: () => {
    for (const id of Object.keys(relicStash.counts) as RelicId[]) relicStash.counts[id] = 0;
    relicStash.save();
    syncShelf();
  },
  onPullShards: () => shards.pullAll(0),
  onKillWheel: () => throneAngels.killNearest(camera.position, sampler, params),
  onSkipGasStage: () => gasZone.skipStage(),
  onReset: () => {
    gameplay.timeline = cloneTimeline(gameplay.timeline);
    timelineEditor.rebuild();
  },
  onChange: () => {
    loadout.recompute();
    applyLoadout();
  },
  getGodMode: () => godMode,
  setGodMode,
}));

/** Dev Mode: a crowd standing where the player is looking. */
function spawnCrowd(count: number, type: HostTypeId | null): void {
  if (!run.isLive || reliquary.inReliquary) return;
  camera.getWorldDirection(shotDirTmp);
  hosts.spawnCrowd(count, type, camera.position, shotDirTmp, sampler, params);
}

/** Teleports to the altar and starts the holdout. No-op once the holdout has begun. */
function devSkipToHoldout(): void {
  if (run.phase === 'reliquary') reliquary.exitReliquary();
  if (run.phase !== 'explore') return;
  const { position, outward } = objectives.altar;
  controls.resetMotion();
  camera.position.set(position.x + outward.x * 5, position.y + controls.stats.eyeHeight, position.z + outward.y * 5);
  controls.lookAt(position.x, position.y + 3, position.z);
  shadowDirty = true;
  run.poisTaken = Math.max(run.poisTaken, gameplay.poisToWake);
  run.lightAltar(gameplay);
}

const menu = new GameMenu(settings, {
  onEnter: () => void enterFromMenu(),
  onResume: resumeGame,
  onReturnToMenu: returnToMenu,
  onExportRuns: () => runLog.export(),
});
document.body.classList.add('in-menu');

/** True while a run is live and no menu covers it. */
function isPlaying(): boolean {
  return run.isLive && menu.screen === 'none' && !draft.open;
}

function clearCards(): void {
  cardsPending = 0;
  levelOffer = null;
}

/** The cards for the oldest level still open, or null if nothing is left to upgrade. `starting`: Old Soldier's power. */
function rollLevelOffer(starting: boolean): CardOffer | null {
  const level = starting ? 0 : run.level - cardsPending + 1;
  const choices = ascension.boons.openEyes ? 4 : 3;
  const shownAt = run.timeSec;
  const taken = (kind: 'power' | 'upgrade', offered: string[], picked: string): void => {
    runLog.event('draft', { kind, level, offered, picked, waited: Math.round((run.timeSec - shownAt) * 10) / 10 });
    if (!starting) cardsPending--;
    levelOffer = null;
  };
  const powersOffered = starting || isPowerLevel(gameplay, level) ? rollPowers(loadout.powers, choices) : [];
  if (powersOffered.length > 0) {
    return {
      forLevel: !starting,
      title: starting ? 'Old Soldier: a power' : `Level ${level}: a power`,
      cards: powersOffered.map((p) => {
        const clash = clashWith(p, loadout.powers);
        return { headline: p.move, name: p.name, kind: 'power', detail: p.effect(gameplay), warning: clash ? `Works against ${clash}` : undefined };
      }),
      pick: (i) => {
        const { id } = powersOffered[i];
        audioBus.emit('power:gain', { id });
        taken('power', powersOffered.map((p) => p.id), id);
        loadout.addPower(id);
      },
    };
  }
  const options = starting ? [] : rollDraft(gameplay, loadout.stacks, Math.random, choices);
  if (options.length === 0) return null;
  return {
    forLevel: true,
    title: `Level ${level}`,
    cards: options.map((u) => ({ headline: u.headline(gameplay), name: u.name, kind: u.kind })),
    pick: (i) => {
      const { id } = options[i];
      audioBus.emit('ui:pick', {});
      taken('upgrade', options.map((o) => o.id), id);
      loadout.addUpgrade(id);
      applyLoadout();
      if (id === 'maxHp') healPlayer(gameplay.upMaxHp);
    },
  };
}

/** Deals the next hand once the last one is picked. The game goes on meanwhile. */
function updateCards(): void {
  const outside = run.isLive && !reliquary.inReliquary;
  if (outside && !levelOffer) {
    // The start power waits until the crossing's flash is over
    if (pendingStartPower && run.timeSec > 1) {
      pendingStartPower = false;
      levelOffer = rollLevelOffer(true);
    } else if (cardsPending > 0) {
      levelOffer = rollLevelOffer(false);
      if (!levelOffer) cardsPending--;
    }
  }
  const offer = levelOffer;
  // Cards nobody can see must not be picked by their keys
  cardTray.show(outside && !hudQuiet ? offer : null, cardsPending - (offer?.forLevel ? 1 : 0));
}

/** Its key goes down. Pressed while the reels still turn, they stop at once and pay, so every press is a pull. */
function slamLever(machine: StatMachine, lever: SlotLever, repeat: boolean): void {
  if (repeat) return;
  leverHeld = lever;
  if (pulling?.stop()) payOut();
  if (!pullLever(machine, lever)) audioBus.emit('slot:broke', { position: machine.mouth });
}

function payOut(): void {
  if (slotPrize) pulling?.celebrate(slotPrize.size);
  takePrize(slotPrize);
  slotPrize = null;
  pulling = null;
}

/** A machine with something left for this player. The HUD points to no other. */
function stillPays(def: MachineDef): boolean {
  return slotLuck.open(gameplay, def, 'offense', loadout.stacks, loadout.wilds) || slotLuck.open(gameplay, def, 'survival', loadout.stacks, loadout.wilds);
}

/** Pays for a pull and starts the reels. False if there is not enough XP, or nothing left to win. */
function pullLever(machine: StatMachine, lever: SlotLever): boolean {
  if (!slotLuck.open(gameplay, machine.def, lever, loadout.stacks, loadout.wilds)) return false;
  const cost = slotCost(gameplay, run.level - 1);
  if (!run.payPull(gameplay)) return false;
  const { heat } = slotLuck;
  slotPrize = slotLuck.pull(gameplay, machine.def, lever, loadout.stacks, loadout.wilds);
  pulling = machine;
  machine.spin(lever, slotPrize!.size, gameplay.slotSpinSec);
  runLog.event('pull', { machine: machine.def.id, lever, cost, heat, size: slotPrize!.size, prize: (slotPrize!.wild ?? slotPrize!.upgrade)!.id });
  audioBus.emit('slot:pull', { position: machine.mouth });
  return true;
}

function takePrize(prize: SlotPrize | null): void {
  if (!prize) return;
  if (!relics.active.bloodiedGrail) healPlayer(gameplay.levelUpHeal);
  const { size, upgrade, wild, amount } = prize;
  const position = pulling?.mouth ?? camera.position;
  if (wild) {
    loadout.addWild(wild.id);
    audioBus.emit('slot:jackpot', { position });
  } else if (upgrade) {
    loadout.addUpgrade(upgrade.id, amount);
    audioBus.emit('slot:win', { position, pitch: size === 'small' ? 0.85 : size === 'medium' ? 1 : 1.26 });
  }
  applyLoadout();
  buildHud.update(loadout);
  prizeFeed.add(prize, gameplay, loadout.wilds);
  if (upgrade?.id === 'maxHp') healPlayer(gameplay.upMaxHp * amount);
}

/** Reels, whether the machine is in reach, and pulling on for as long as a key is held. The game never stops for it. */
function updateMachine(dt: number): void {
  if (pulling?.update(dt)) payOut();
  machines.shine(dt, run.xp >= slotCost(gameplay, run.level - 1), camera.position);
  const closest = gameplay.statMachines && run.isLive && !reliquary.inReliquary && !params.flyMode && !weaponCard.visible ? machines.closest(camera.position) : null;
  atMachine = closest?.inReach(camera.position, gameplay.slotRadius) ? closest : null;
  if (!atMachine || !isPlaying()) {
    leverHeld = null;
    return;
  }
  atMachine.setHeat(slotLuck.jackpotChance(gameplay));
  if (leverHeld && !pulling) pullLever(atMachine, leverHeld);
}

/** Fills the prompt at a stat machine. */
function updateLeverPrompt(f: PlayerHudFrame): void {
  f.atMachine = atMachine !== null;
  if (!atMachine) return;
  f.pullMissing = Math.max(0, slotCost(gameplay, run.level - 1) - run.xp);
  f.pullChance = Math.round(slotLuck.jackpotChance(gameplay) * 100);
  f.attackOpen = slotLuck.open(gameplay, atMachine.def, 'offense', loadout.stacks, loadout.wilds);
  f.survivalOpen = slotLuck.open(gameplay, atMachine.def, 'survival', loadout.stacks, loadout.wilds);
}

/** A full screen of cards that freezes the game. Only for what is offered in the HQ. */
function showDraft(title: string, cards: DraftCard[], onPick: (index: number) => void, backText: string): void {
  const resume = (): void => {
    controls.setEnabled(true);
    void lockPointer();
  };
  draft.show(title, cards, (i) => {
    onPick(i);
    resume();
  }, resume, backText);
  triggerHeld = false;
  controls.setEnabled(false);
  if (document.pointerLockElement) document.exitPointerLock();
}

/** Chrome refuses to re-lock for about a second after ESC, so keep trying briefly. */
async function lockPointer(): Promise<void> {
  for (let i = 0; i < 5 && isPlaying() && !controls.isPointerLocked; i++) {
    if (await controls.requestPointerLock()) return;
    await new Promise((r) => window.setTimeout(r, 350));
  }
}

async function enterFromMenu(): Promise<void> {
  menu.setBusy(true);
  // Both need the click's user activation, so they must run before anything is awaited
  audioEngine.unlock();
  const locked = controls.requestPointerLock();
  await warmUpWorld();
  await locked;
  startRun();
  menu.setBusy(false);
  menu.show('none');
  document.body.classList.remove('in-menu');
  controls.setEnabled(true);
  void lockPointer();
}

function openPause(): void {
  triggerHeld = false;
  menu.show('pause');
  controls.setEnabled(false);
  if (document.pointerLockElement) document.exitPointerLock();
}

function resumeGame(): void {
  menu.show('none');
  controls.setEnabled(true);
  void lockPointer();
}

function closeDevPanels(): void {
  devPanel.setOpen(false);
  atmosphereStudio.setOpen(false);
  soundPanel.setOpen(false);
  if (rigStudio.active) rigStudio.setActive(false);
}

function returnToMenu(): void {
  run.transition('menu');
  gasZone.reset(layout.obeliskPos.x, layout.obeliskPos.z);
  closeDevPanels();
  controls.setEnabled(false);
  throneAngels.clear();
  hosts.clear();
  shards.clear();
  puffs.clear();
  pendingSpawnAction = null;
  hud.setCountdown(null);
  if (mapUsed && !holdsMap()) newMap();
  // Park the camera back in the reliquary as the menu backdrop
  spawnPlayerWithObeliskSightline();
  shadowDirty = true;
  document.body.classList.add('in-menu');
  menu.show('main');
}

function syncShelf(): void {
  reliquary.shelf.sync(relicStash.counts, relicStash.chosen, relicStash.fresh);
  const value = shelfValue(gameplay, relicStash.counts);
  const cost = ascension.cost(gameplay);
  const worth = `Shelf ${value} / ${cost}`;
  hqLine = `${ascension.depth > 0 ? `Layer ${ascension.depth + 1} · ` : ''}${worth}${value >= cost ? ' · burn it at the war table' : ''}`;
  tablePrompt = value >= cost ? 'Burn your whole shelf and break deeper' : `Burn the shelf · needs ${cost}, worth ${value}`;
}
syncShelf();

/** In the Reliquary, the relic the player holds is already in effect, so it can be tried out before the run. */
function previewChosenRelic(): void {
  for (const id of Object.keys(relics.active) as RelicId[]) relics.active[id] = relicStash.chosen.includes(id);
  applyLoadout();
}

/** Starts the player in front of their relic shelf, facing it. */
function placePlayerAtShelf(): void {
  reliquary.getRunSpawn(controls.stats.eyeHeight, cellSpawnTmp, cellLookTmp);
  controls.resetMotion();
  camera.position.copy(cellSpawnTmp);
  controls.lookAt(cellLookTmp.x, cellLookTmp.y, cellLookTmp.z);
}

/** `[E]` at the shelf: take the relic in the niche looked at, or put back the one in hand. */
function useShelf(): void {
  if (shelfNiche < 0) return;
  const def = reliquary.shelf.relicAt(shelfNiche);
  if (relicStash.counts[def.id] <= 0) return;
  const taking = relicStash.toggle(def.id, ascension.relicSlots);
  previewChosenRelic();
  syncShelf();
  if (taking) audioBus.emit('power:gain', { id: def.id });
}

/** `[E]` at the war table: burn every relic, choose what stays, and wake one layer deeper. */
function offerAscension(): void {
  if (shelfValue(gameplay, relicStash.counts) < ascension.cost(gameplay)) return;
  const boons = BOONS.filter((b) => !ascension.boons[b.id]);
  const cards: DraftCard[] = boons.length > 0
    ? boons.map((b) => ({ name: b.name, kind: 'power', effect: b.effect, note: b.note }))
    : [{ name: 'Break deeper', kind: 'power', effect: 'Nothing new to take along. Only what lies below', note: '' }];
  showDraft('Burn every relic. What stays with you?', cards, (i) => {
    relicStash.burn();
    ascension.go(boons[i]?.id ?? null);
    startRun();
    controls.addShake(1);
    controls.triggerFovKick(5.5);
    hud.triggerPortalFlash(1);
    audioBus.emit('altar:lightning', {});
  }, 'Keep my relics');
}

run.on('run:end', (summary) => {
  // Extracting brings the carried relics home along with the altar's. Dying loses them all
  const carried = carriedRelics.map(relicDef);
  let found: RelicDef | null = null;
  if (summary.result === 'victory') {
    found = rollRelic(gameplay, run.held(gameplay), run.depth);
    if (found) relicStash.add(found.id, 1, true);
    for (const r of carried) relicStash.add(r.id);
  }
  if (cardsPending > 0) runLog.event('cards_left', { count: cardsPending });
  runLog.finish(summary.result, endedIn, runFacts(found?.id ?? null));
  carriedRelics = [];
  syncShelf();
  clearCards();
  pendingStartPower = false;
  triggerHeld = false;
  closeDevPanels();
  controls.setEnabled(false);
  document.body.classList.add('in-menu');
  menu.showEnd(summary, { found, carried, effect: found?.effect(gameplay) ?? '', shelf: `Your shelf is worth ${shelfValue(gameplay, relicStash.counts)} of the ${ascension.cost(gameplay)} it takes to break deeper.` }, runLog.count);
  if (document.pointerLockElement) document.exitPointerLock();
});

controls.onLockChange = (locked) => {
  hud.setPointerLocked(locked);
  // Losing the lock means ESC or alt-tab, unless a dev panel released the cursor on purpose
  const devCursor = devPanel.open || atmosphereStudio.open || soundPanel.open || rigStudio.active;
  if (!locked && isPlaying() && !devCursor) openPause();
};

function applyMode(mode: GameMode): void {
  applyModeClass(mode);
  if (mode === 'dev') return;
  // Strip every dev override so Player Mode always runs the real rules
  closeDevPanels();
  setGodMode(false);
  params.flyMode = false;
  hud.syncFlyButton(false);
  viewmodel.slowMo = false;
  currentDebugView = 'final';
  mistCompositePass.uniforms.uDebugMode.value = 0;
}

function applyPostFx(): void {
  const on = settings.values.postFx;
  godRayPass.enabled = on;
  bloomPass.enabled = on;
  cinematicPass.enabled = on;
  valleyMist.enabled = on && atmosphereStudio.getConfig(params.atmosphere).mistEnabled;
  resizeMistTarget();
}

function applySettings(v: Readonly<GameSettings>, changed: ReadonlyArray<keyof GameSettings>): void {
  const has = (k: keyof GameSettings): boolean => changed.includes(k);
  if (has('mode')) applyMode(v.mode);
  if (has('mode') || has('resolution')) applyRenderResolution();
  if (has('shadows')) {
    renderer.shadowMap.enabled = v.shadows !== 'off';
    atmosphere.setShadowQuality(v.shadows === 'off' ? 0 : SHADOW_MAP_SIZE[v.shadows]);
    shadowDirty = true;
  }
  if (has('postFx')) applyPostFx();
  // Without shadows the Reliquary's sun would shine straight through its walls
  if (has('interiorSun') || has('shadows')) {
    reliquary.setSunlight(v.interiorSun && v.shadows !== 'off');
    shadowDirty = true;
  }
  // All need shader programs that may not exist yet: take that hit now, in the menu, not mid-run
  if (warmedUp && (has('shadows') || has('postFx') || has('interiorSun'))) renderWarmUpFrame();
  if (has('grass')) chunkManager.setGrassDensity(GRASS_FRACTION[v.grass]);
  if (has('fov')) controls.setBaseFov(v.fov);
  if (has('masterVolume') || has('sfxVolume') || has('musicVolume')) {
    audioEngine.setUserVolumes(v.masterVolume, v.sfxVolume, v.musicVolume);
  }
  if (has('mouseSensitivity')) controls.sensitivity = v.mouseSensitivity;
}
settings.onChange = (values, changed) => {
  applySettings(values, changed);
  // Ticked again: someone new is playing
  if (changed.includes('tutorials') && values.tutorials) hints.forget();
};

let warmedUp = false;

/** One-time: wait for late-loading models, then compile and upload everything the run will need. */
async function warmUpWorld(): Promise<void> {
  if (warmedUp) return;
  await throneAngels.load();
  for (let i = 0; i < 80 && !(viewmodel.loaded && viewmodel.weaponLoaded); i++) {
    await new Promise((r) => window.setTimeout(r, 50));
  }
  await viewmodel.preloadWeapons(WEAPONS.map((w) => w.id));
  poiCaptures.addDisplays(scene, (id) => viewmodel.getWeaponModel(id));
  // The war table's furniture must be in the scene before the warm-up compiles everything
  await reliquary.furnitureReady();
  await titles.ready;
  await Promise.all([machines.draw(), poiCaptures.drawIcons()]);
  if (reliquary.inReliquary) reliquary.syncWorldStencils();
  // Give the button's busy state a chance to paint before blocking
  await new Promise((r) => window.setTimeout(r, 40));
  renderWarmUpFrame();
  warmedUp = true;
}

/**
 * Draws every object once, hidden and off-screen ones included, into the real render targets.
 * This compiles all programs (color + shadow) and uploads all geometry and textures up front.
 */
function renderWarmUpFrame(): void {
  const t0 = performance.now();
  const forced: Array<{ obj: THREE.Object3D; visible: boolean; culled: boolean }> = [];
  for (const root of [scene, valleyMist.mistScene, viewmodel.scene]) {
    root.traverse((obj) => {
      // Never touch lights: a different light count would warm the wrong shader variants
      if ((obj as THREE.Light).isLight) return;
      forced.push({ obj, visible: obj.visible, culled: obj.frustumCulled });
      obj.visible = true;
      obj.frustumCulled = false;
    });
  }
  titles.warmUp(renderer);
  const prevTarget = renderer.getRenderTarget();
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(worldRT);
  renderer.clear(true, true, true);
  renderer.render(scene, camera);
  renderer.render(viewmodel.scene, viewmodel.camera);
  renderer.setRenderTarget(mistRT);
  renderer.render(valleyMist.mistScene, camera);
  renderer.setRenderTarget(prevTarget);
  for (const f of forced) {
    f.obj.visible = f.visible;
    f.obj.frustumCulled = f.culled;
  }
  // God rays are skipped indoors, so force them once to compile the pass before the crossing
  godRayPass.uniforms.uStrength.value = 0.01;
  composer.render();
  shadowDirty = true;
  console.info(`[Perf] World warm-up in ${(performance.now() - t0).toFixed(0)} ms`);
}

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
dressMap();
if (reliquary.inReliquary) reliquary.syncWorldStencils();
applySettings(settings.values, Object.keys(settings.values) as Array<keyof GameSettings>);

// Precompile all shaders upfront (including hidden muzzle flash, tracers, impacts, and decals)
if (renderOpts.precompileShaders) {
  const tCompile0 = performance.now();
  ballistics.setPrecompileVisible(true);
  viewmodel.setPrecompileVisible(true);
  // Programs are keyed by output color space & tone mapping, so compile against the target we draw into
  const prevTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(worldRT);
  renderer.compile(scene, camera);
  renderer.compile(valleyMist.mistScene, camera);
  renderer.compile(viewmodel.scene, viewmodel.camera);
  // Offscreen warm-up render of the mist pass so crossing the threshold never stalls on first upload
  renderer.setRenderTarget(mistRT);
  renderer.clear(true, true, false);
  renderer.render(valleyMist.mistScene, camera);
  renderer.setRenderTarget(prevTarget);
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

const playerHudFrame: PlayerHudFrame = {
  hp: playerMaxHp(),
  shield: 0,
  maxHp: playerMaxHp(),
  xp: 0,
  xpToNext: 0,
  atMachine: false,
  pullMissing: 0,
  pullChance: 0,
  attackOpen: true,
  survivalOpen: true,
  machineMeters: -1,
  machineDir: 0,
  inDare: false,
  held: 0,
  legendary: 0,
  poiName: null,
  poiProgress: 0,
  poiInRing: false,
  clockHeld: false,
  ringKnown: false,
  compassOn: false,
  guided: true,
  crateGoal: null,
  prompt: null,
  hqLine: '',
  targetDistance: 0,
  targetDir: -1,
  inZone: false,
};

const hintFrame: HintFrame = {
  inHq: true, busy: false, speed: 0, dashing: false, dashCharges: 0, sprinting: false, sliding: false, airJumpsLeft: 0, stamina: 1,
  reloading: false, nearestHost: Infinity, nearestAhead: Infinity,
};

/** Meters into the gas at which its haze and sound reach full strength. */
const GAS_FADE_DISTANCE = 18;

const gasGroundY = (x: number, z: number): number => Math.max(sampler.groundHeight(x, z, params), params.waterLevel);

function updateGas(dt: number): void {
  if (!run.isLive || run.phase === 'reliquary') {
    gasZone.update(0, 0, 0);
    return;
  }
  const damage = relics.filterGas(gasZone.update(dt, camera.position.x, camera.position.z), gasZone.exposureSec);
  // The gas ignores armor, the Grail's shield included
  if (damage > 0 && !godMode && !params.flyMode) damagePlayer(damage, 'gas', true, true);
}

/** Set while the HUD is hidden: in the Reliquary, and until the text past the breach begins to fade. */
let hudQuiet = false;
/** The parts it hides. The [E] prompt, hit marks and flashes stay. */
const quietParts = document.querySelectorAll('#ph-top, #ph-vitals, #ph-weapon, #poi-marker, #compass, #stamina-hud, #dash-hud, #crosshair');
for (const el of quietParts) el.classList.add('quiet-part');

function setHudQuiet(quiet: boolean): void {
  hudQuiet = quiet;
  document.body.classList.toggle('hud-quiet', quiet);
}

/** Hides the HUD, and fades it back in while the text fades out. Whoever is hurt before that needs it at once. */
function updateQuietHud(): void {
  const hurt = playerHp < playerMaxHp();
  // Once back it stays: only the Reliquary hides it anew
  const waiting = hudQuiet && titles.holds('cross') && !hurt && run.timeSec < gameplay.titleHudMaxSec;
  const quiet = run.isLive && (reliquary.inReliquary || waiting);
  if (quiet === hudQuiet) return;
  setHudQuiet(quiet);
  if (quiet || !run.isLive) return;
  const ms = hurt ? 150 : gameplay.titleFadeSec * 1000;
  // Only a start is given, so each part ends at its own opacity
  for (const el of quietParts) el.animate([{ opacity: 0, offset: 0 }], ms);
}

/** The stat machine that belongs to a crate, or null where there was no room. */
function siteMachine(site: Site): StatMachine | null {
  const machine = site.road ? machines.graves : site.machine;
  return machine?.active ? machine : null;
}

/** The styles know that the player stands at a stat machine. */
let machineShown = false;

/** The arrow in the world and the compass. `machine`: the closest one with anything left for the player. */
function updateWay(dt: number, machine: StatMachine | null): void {
  const { phase } = run;
  const exploring = phase === 'explore';
  // The first crates have an arrow. After the first POI the player knows, and the compass is enough
  const guided = exploring && run.poisTaken === 0;
  const closest = exploring ? poiCaptures.nearestClosed(camera.position) : null;
  const busy = poiCaptures.inRing || atMachine !== null || weaponCard.visible;
  const arrowTo = guided && !busy && !compass.receiving ? closest : null;
  if (phase === 'extract' && !objectives.inZone) poiMarker.updateExit(objectives.exitWay, objectives.targetDistance, camera, 1 - titles.strength);
  else poiMarker.update(arrowTo, loadout.powers, camera, 1 - titles.strength);

  if (phase === 'extract') compass.show(true);
  playerHudFrame.compassOn = compass.visible;
  playerHudFrame.guided = guided;
  if (!compass.visible || !run.isLive) return;

  compass.begin(camera);
  const ob = layout.obeliskPos;
  const awake = run.obeliskAwake(gameplay);
  if (phase !== 'extract') compass.mark(OBELISK_MARK, 'obelisk', ob.x, ob.z, phase === 'relic_dropped' || (awake && !closest) ? 'call' : awake ? 'on' : 'dim');
  // The arrow in the world says how far it is
  else compass.mark(EXIT_MARK, 'exit', objectives.exitWay.x, objectives.exitWay.z, 'call', false);
  if (exploring) {
    const spend = machine && run.xp >= slotCost(gameplay, run.level - 1) ? machine : null;
    for (let i = 0; i < poiCaptures.sites.length; i++) {
      const s = poiCaptures.sites[i];
      if (!s.active || !s.crate.landed) continue;
      const own = s.done ? siteMachine(s) : null;
      const at = own?.position ?? s.crate.position;
      compass.mark(FIRST_SITE_MARK + i, own ? 'machine' : 'crate', at.x, at.z, s.done ? (own && own === spend ? 'call' : 'dim') : s === closest && !guided ? 'call' : 'on');
    }
  }
  // Whatever the player looks at tells what it is, unless something else needs the room
  const quiet = !exploring || busy || playerHud.objectiveShown || titles.strength > 0.05;
  const ahead = quiet ? -1 : compass.ahead(gameplay.compassAimDeg);
  compass.aimed = ahead;
  if (ahead >= 0) {
    const site = ahead >= FIRST_SITE_MARK ? poiCaptures.sites[ahead - FIRST_SITE_MARK] : null;
    const key = (loadout.version * 2 + (site?.done ? 1 : 0)) * 32 + ahead;
    if (compass.needsDetail(key)) {
      const own = site && siteMachine(site);
      // The graves have no powers, and those of a captured POI are for the player to run through
      const icons = site ? lootIcons(site.done ? null : site.offer, site.road && !site.done ? undefined : own?.def, loadout.powers) : '';
      compass.setDetail(key, `<strong>${site ? (site.done && own ? 'Stat machine' : site.name) : 'Obelisk'}</strong><div>${icons}</div>`);
    }
  }
  compass.showDetail(ahead >= 0);
  compass.end(dt, gameplay.compassFlySec);
}

const FIXED_DT = 1 / 60;
let physicsAccum = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);
  // The first frame can be stamped earlier than the clock started; time must never run backwards
  const rawFrameMs = Math.max(0, now - lastTime);
  const frameDt = Math.min(0.1, rawFrameMs / 1000);
  // Pause and end screens and Rig Studio freeze the simulation; the main menu keeps its backdrop animating
  const frozen = menu.screen === 'pause' || menu.screen === 'end' || draft.open || rigStudio.active;
  const dt = frozen ? 0 : frameDt;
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

  fpsAccum += frameDt;
  fpsFrames++;
  if (fpsAccum >= 0.4) {
    currentFps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }

  if (!rigStudio.active && isPlaying()) {
    physicsAccum = Math.min(0.15, physicsAccum + dt);
    while (physicsAccum >= FIXED_DT) {
      const extraCols = reliquary.inReliquary ? reliquary.reliquaryColliders : null;
      controls.update(FIXED_DT, sampler, params, chunkManager.collisions, extraCols);
      physicsAccum -= FIXED_DT;
    }
  }
  reliquary.update(dt, elapsed, camera.position);
  run.tick(dt, gameplay);
  objectives.update(dt, elapsed, camera.position);
  SKY_FLARE_MATERIAL.opacity = skyFlare * BEAM_WAKE.value;
  if (wakeShakeLeft > 0) {
    controls.addShake((gameplay.wakeShake * wakeShakeLeft) / gameplay.wakeShakeSec);
    wakeShakeLeft -= dt;
  }
  poiCaptures.update(dt, elapsed, camera, scene.fog instanceof THREE.FogExp2 ? scene.fog : null);
  updateWeapon(dt);
  updateCards();
  updateMachine(dt);
  if (reliquary.inReliquary) {
    mistFadeAlpha = 0.0;
  } else if (mistFadeAlpha < 1.0) {
    mistFadeAlpha = Math.min(1.0, mistFadeAlpha + dt / 0.22);
  }
  if (scene.fog instanceof THREE.FogExp2) {
    if (reliquary.inReliquary) {
      reliquaryFogBlend = 1.0;
      scene.fog.color.copy(RELIQUARY_FOG_COLOR);
      scene.fog.density = RELIQUARY_FOG_DENSITY;
      applyLook(1);
    } else if (reliquaryFogBlend > 0.001) {
      reliquaryFogBlend = Math.max(0, reliquaryFogBlend - dt / 0.16);
      scene.fog.color.copy(outdoorFogColor).lerp(RELIQUARY_FOG_COLOR, reliquaryFogBlend);
      scene.fog.density = outdoorFogDensity + (RELIQUARY_FOG_DENSITY - outdoorFogDensity) * reliquaryFogBlend;
      applyLook(reliquaryFogBlend);
    }
  }
  updateChargeTitle();
  if (scene.fog instanceof THREE.FogExp2) {
    titles.update(dt, camera, scene.fog);
    heavenGates.update(dt, hosts.gates.list, scene.fog);
  }
  const movementState = controls.getState();
  viewmodel.config.visible = rigStudio.active || (!params.flyMode && run.isLive);
  viewmodel.update(rigStudio.active ? frameDt : dt, movementState, camera);

  // Target a point on the beam ~45m above the Obelisk pyramidion tip (ground + 200m)
  const obGroundY = sampler.groundHeight(layout.obeliskPos.x, layout.obeliskPos.z, params);
  // Under a roof the beam starts out of sight, so there it is the Obelisk itself
  beamTargetWorld.set(layout.obeliskPos.x, obGroundY + (sampler.land?.roof ? 175 : 245), layout.obeliskPos.z);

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
    godRayPass.uniforms.uStrength.value = reliquary.inReliquary ? 0.0 : godRayBaseStrength * onScreenFade * faceFade;
  } else {
    godRayPass.uniforms.uStrength.value = 0.0;
  }

  valleyMist.update(elapsed, camera.position, dt);
  ballistics.update(dt);
  puffs.update(dt);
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
  hud.updateDamageFlash(frameDt);
  hitMarks.update(dt, throneAngels.playerFacing);
  if (!reliquary.inReliquary && run.isLive) {
    const awake = hordeAwake();
    director.update(dt, run.hordeSec, run.phase === 'holdout', awake, poiCaptures.inRing, run.opening(gameplay));
    const { now, spawnRate } = director;
    updateFacing();
    powers.update(dt, camera.position, movementState, players, sampler, params);
    wilds.update(dt, movementState, camera.position);
    controls.speedMult = loadout.speedMult * (1 + wilds.speedBoost);
    relics.update(dt, feetTmp.copy(camera.position).setY(camera.position.y - controls.stats.eyeHeight), camera.position, sampler, params);
    if (playerShield > 0) playerShield = Math.max(0, playerShield - gameplay.grailDecay * dt);
    applyDirector();
    // Once at the exit they come from everywhere again
    const chased = run.phase === 'extract' && !run.exitReached;
    hosts.chaseAngle = chased ? Math.atan2(objectives.exitWay.z - camera.position.z, objectives.exitWay.x - camera.position.x) : null;
    hosts.stream(dt, spawnRate, director.maxActive, players, sampler, params);
    hosts.update(dt, players, sampler, params, chunkManager.collisions);
    shards.update(dt, players);
    if (awake && !throneAngels.hunting) throneAngels.startWave(camera.position, sampler, params, 0);
    throneAngels.damageMult = now.damage;
    throneAngels.spawnRate = spawnRate * gameplay.wheelShare;
    throneAngels.maxActive = powers.wheelLimit(now.wheels);
    throneAngels.fuseSec = powers.wheelFuse;
    throneAngels.ramSlots = director.ramSlots;
    throneAngels.ramInterval = director.ramInterval;
    throneAngels.leashDistance = gameplay.enemyLeashDistance;
    // Base speed, not the upgraded one: enemies must not speed up with the player
    throneAngels.update(dt, camera.position, sampler, params, controls.stats.baseSpeed);
  }
  hud.setEnemyCpuDisplay(throneAngels.lastCpuMs + hosts.lastCpuMs, throneAngels.settledRingsCount, hosts.alive);
  obeliskAudioPos.set(layout.obeliskPos.x, obGroundY, layout.obeliskPos.z);
  spaceProbe.update(
    frameDt,
    camera.position,
    chunkManager.collisions,
    sampler,
    params,
    audioEngine.config.maxEchoDist,
    audioEngine.config.enclosureSensitivity
  );
  // The ambience bed only plays past the breach; inside the Reliquary the portal hums instead
  const humBreach = sampler.breach;
  const inHq = run.isLive && reliquary.inReliquary;
  if (humBreach) portalHumPos.set(humBreach.x, humBreach.y + PORTAL_HUM_HEIGHT, humBreach.z);
  audioEngine.setPlace(run.isLive && !reliquary.inReliquary, inHq && humBreach ? portalHumPos : null, run.phase === 'menu');
  audioEngine.update(
    frameDt,
    camera,
    obeliskAudioPos,
    throneAngels.getNearestAudioSources(camera.position, audioEngine.config.wheelHumMaxVoices),
    spaceProbe.state
  );
  soundPanel.updateDebug(frameDt, spaceProbe.state);
  updateGas(dt);
  gasBoundary.update(dt, elapsed, gasZone.circle, gasGroundY);
  airships.update(dt, elapsed, camera.position);
  distantArtillery.update(dt, camera.position);
  setDressing.update(dt, elapsed, camera.position);
  sampler.megaStatues?.update(dt, elapsed);
  sampler.radarArray?.update(elapsed);
  sampler.battleLine?.update(elapsed);
  sampler.crashedAirship?.update(elapsed);
  sampler.bombedTemple?.update(elapsed);
  sampler.hangingTree?.update(elapsed);
  sampler.trainDepot?.update(elapsed);
  const activeChunks = chunkManager.update(camera.position, params);
  if (reliquary.inReliquary && activeChunks !== lastActiveChunkCount) {
    lastActiveChunkCount = activeChunks;
    reliquary.syncWorldStencils();
  }

  // Zero until the edge, then thickens with depth
  const gasIntensity = Math.max(0, Math.min(1, 0.05 - gasZone.edgeDistance / GAS_FADE_DISTANCE));
  const gasInside = gasZone.inside;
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

  playerHudFrame.hp = playerHp;
  playerHudFrame.shield = playerShield;
  playerHudFrame.maxHp = playerMaxHp();
  playerHudFrame.hqLine = hqLine;
  playerHudFrame.xp = run.xp;
  playerHudFrame.xpToNext = run.nextCost(gameplay);
  playerHudFrame.inDare = objectives.inDare;
  playerHudFrame.held = run.held(gameplay);
  playerHudFrame.legendary = run.exitReached ? relicChance(gameplay, LEGENDARY, playerHudFrame.held, run.depth) : 0;
  const nearCrate = poiCaptures.nearCrate;
  weaponCard.update(
    isPlaying() ? nearCrate?.drop ?? null : null, nearCrate?.crate.weaponPos ?? null, camera, loadout, gameplay
  );
  if (reliquary.inReliquary && isPlaying()) {
    camera.getWorldDirection(lookDirTmp);
    shelfNiche = reliquary.shelf.pick(camera.position, lookDirTmp);
    reliquary.warTable.group.getWorldPosition(tablePosTmp);
    atWarTable = Math.hypot(tablePosTmp.x - camera.position.x, tablePosTmp.z - camera.position.z) < WAR_TABLE_REACH;
  } else {
    shelfNiche = -1;
    atWarTable = false;
  }
  if (reliquary.inReliquary) {
    playerHudFrame.prompt = shelfNiche >= 0 ? reliquary.shelf.prompt(shelfNiche, relicStash.counts, relicStash.chosen, ascension.relicSlots) : atWarTable ? tablePrompt : null;
  } else {
    playerHudFrame.prompt = weaponCard.visible ? null : objectives.prompt ?? (nearCrate ? 'Swap weapon' : null);
  }
  updateLeverPrompt(playerHudFrame);
  const machine = gameplay.statMachines && run.isLive && !reliquary.inReliquary ? machines.closest(camera.position, stillPays) : null;
  playerHudFrame.machineMeters = machine ? Math.hypot(machine.position.x - camera.position.x, machine.position.z - camera.position.z) : -1;
  playerHudFrame.machineDir = machine ? eighthTo(machine.position) : 0;
  playerHudFrame.poiName = poiCaptures.activeSite?.name ?? null;
  playerHudFrame.poiProgress = poiCaptures.activeSite?.progress ?? 0;
  playerHudFrame.poiInRing = poiCaptures.inRing;
  playerHudFrame.targetDistance = objectives.targetDistance;
  playerHudFrame.ringKnown = hints.knowsRings;
  playerHudFrame.clockHeld = run.opening(gameplay);
  updateWay(dt, machine);
  updateQuietHud();
  const asleep = run.phase === 'explore' && !run.obeliskAwake(gameplay);
  playerHudFrame.crateGoal = asleep ? (poiCaptures.anyOpened ? 'another' : 'first') : null;
  // The arrow on the screen already says how far the crate is
  if (asleep) playerHudFrame.targetDistance = 0;
  // Where rock hides the exit's light, an arrow has to do
  playerHudFrame.targetDir = sampler.routes && run.phase === 'extract' ? eighthTo(objectives.exitWay) : -1;
  playerHudFrame.inZone = objectives.inZone;
  playerHud.update(run, playerHudFrame);
  hints.enabled = settings.values.tutorials;
  if (isPlaying() && !params.flyMode && !rigStudio.active) {
    const f = hintFrame;
    f.inHq = reliquary.inReliquary;
    f.busy = weaponCard.visible || atMachine !== null;
    f.speed = movementState.speed;
    f.dashing = movementState.isDashing;
    f.dashCharges = movementState.dashCharges;
    f.sprinting = movementState.isSprinting;
    f.sliding = movementState.isSliding;
    f.airJumpsLeft = movementState.airJumpsLeft;
    f.stamina = movementState.stamina / movementState.maxStamina;
    f.reloading = loadout.reloadLeft > 0;
    f.nearestHost = hosts.nearest;
    f.nearestAhead = hosts.nearestAhead(camera.position, throneAngels.playerFacing);
    // No key hints over the text either
    if (!hudQuiet || f.inHq) hints.update(dt, f);
  }
  playerHud.updateHint(isPlaying() && (!hudQuiet || reliquary.inReliquary) ? hints.current : null);
  if (isDevMode()) timelineEditor.update(frameDt);
  if (isPlaying()) {
    if (godMode) runLog.devUsed('god');
    if (params.flyMode) runLog.devUsed('fly');
    if (runLog.tick(rawFrameMs / 1000)) {
      runLog.sample({ hp: playerHp, maxHp: playerMaxHp(), walkers: hosts.alive, wheels: throneAngels.getStats().alive });
    }
  }
  playerHud.updateGas(gasZone, gameplay.gasWarnDistance, run.isLive && run.phase !== 'reliquary');
  playerHud.updateWeapon(loadout, dt);
  buildHud.update(loadout);
  buildHud.tick(dt, atMachine !== null || menu.screen === 'pause');
  if (machineShown !== (atMachine !== null)) document.body.classList.toggle('at-machine', (machineShown = atMachine !== null));
  buildHud.setCharging('retaliation', wilds.retaliateLeft > 0);
  buildHud.setCharging('slideReload', wilds.slideLeft > 0);
  buildHud.setCharging('adrenaline', wilds.rushLeft <= 0);
  let crateMeters = -1;
  let crateDir = 0;
  const crate = relics.active.pilgrimCompass && run.isLive && !reliquary.inReliquary ? poiCaptures.nearestClosed(camera.position)?.crate.position : null;
  if (crate) {
    crateMeters = Math.hypot(crate.x - camera.position.x, crate.z - camera.position.z);
    crateDir = eighthTo(crate);
  }
  playerHud.updateRelics(relics, run.isLive, crateMeters, crateDir);

  if (rigStudio.drawsFrame) {
    rigStudio.render(renderer);
  } else {
    pollGpuQueries();

    // Optional Auto Render Scale: adjusts in fixed steps based on GPU timer, max once per cooldown
    if (
      isDevMode() &&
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

      // 1. Render world ONCE into worldRT (color + DepthStencil)
      renderer.setRenderTarget(worldRT);
      renderer.setClearColor(scene.fog instanceof THREE.FogExp2 ? scene.fog.color : 0x000000, 1);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);

      // 2. Render mist (lowest plane + upright banks) in its own half/quarter-res pass
      // Skip completely while inside the reliquary so outdoor red mist cannot bleed over interior stone walls.
      if (mistResScale > 0 && mistFadeAlpha > 0.001) {
        const prevAutoClear = renderer.autoClear;
        renderer.autoClear = true;
        renderer.setRenderTarget(mistRT);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);
        renderer.render(valleyMist.mistScene, camera);
        renderer.autoClear = prevAutoClear;
        mistCompositePass.uniforms.uMistEnabled.value = mistFadeAlpha;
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
