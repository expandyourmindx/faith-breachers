import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { audioBus } from './audio/events';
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
import { ExplorerControls } from './ui/controls';
import { WorldHud } from './ui/hud';
import { RigStudio } from './player/rigStudio';
import { ViewmodelSystem } from './player/viewmodel';
import { BallisticsSystem, projectMuzzleToWorld } from './player/ballistics';
import { AtmosphereStudio, MistDebugView } from './ui/atmosphereStudio';
import { AtmosphereConfig, SavedAtmosphereData } from './world/atmosphereConfig';
import savedAtmosphereRaw from './world/savedAtmosphere.json';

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
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.appendChild(renderer.domElement);

// Offscreen world target with DepthTexture so the half/quarter-res mist pass can
// depth-test & soften intersections against terrain, trees, spikes, and Obelisk
// while rendering the world only ONCE per frame.
function getDrawingSize(): { w: number; h: number } {
  const dpr = Math.min(window.devicePixelRatio, 2);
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
const viewmodel = new ViewmodelSystem(window.innerWidth / window.innerHeight, params.atmosphere);
const ballistics = new BallisticsSystem(scene);
const shotDirTmp = new THREE.Vector3();
const muzzleWorldTmp = new THREE.Vector3();

// Render the first-person arms on top of the world with a depth clear so they never clip walls/terrain
const viewmodelPass = new RenderPass(viewmodel.scene, viewmodel.camera);
viewmodelPass.clear = false;
viewmodelPass.clearDepth = true;

// Screen-space radial god rays emanating from the obelisk beam (runs BEFORE viewmodelPass so rays never smear the gun)
const godRayPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uLightPos: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0.0 },
    uRayColor: { value: new THREE.Color('#ff8c4a') },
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
    uniform vec2 uLightPos;
    uniform float uStrength;
    uniform vec3 uRayColor;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) {
        gl_FragColor = base;
        return;
      }

      vec2 delta = (vUv - uLightPos) * (0.85 / 28.0);
      vec2 uv = vUv;
      float illuminationDecay = 1.0;
      vec3 acc = vec3(0.0);

      for (int i = 0; i < 28; i++) {
        uv -= delta;
        vec2 clampedUv = clamp(uv, 0.001, 0.999);
        vec3 s = texture2D(tDiffuse, clampedUv).rgb;
        float luma = dot(s, vec3(0.299, 0.587, 0.114));
        float bright = smoothstep(0.58, 1.15, luma);
        acc += s * bright * illuminationDecay;
        illuminationDecay *= 0.945;
      }

      vec3 rays = (acc / 28.0) * uRayColor * uStrength;
      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
});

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
    controls.kickCamera();
    camera.getWorldDirection(shotDirTmp);
    projectMuzzleToWorld(viewmodel.muzzleAnchor, viewmodel.camera, camera, muzzleWorldTmp);
    ballistics.fireAndPlay(
      viewmodel.activeWeaponId,
      muzzleWorldTmp,
      camera.position,
      shotDirTmp,
      chunkManager.collisions,
      sampler,
      params
    );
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
  const sz = getDrawingSize();
  worldRT.setSize(sz.w, sz.h);
  resizeMistTarget();
});

// Initial chunk build + structured set dressing + upright mist banks
chunkManager.update(camera.position, params);
setDressing.rebuild(sampler, propAssets, params);
valleyMist.populateBanks(sampler, params);
resizeMistTarget();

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
    controls.update(dt, sampler, params, chunkManager.collisions);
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
  atmosphere.update(dt, elapsed, camera.position);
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
