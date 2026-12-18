import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import { config } from '../src/config/config.js';
import { createAtmosphereSystem } from '../src/render/atmosphere.js';
import { createParticleSystem } from '../src/render/particles.js';
import { loadPropsManifestRaw, createPropObject, hasParametricGenerator } from '../src/render/propFactory.js';
import { countObjectStats, createPropRng } from '../src/render/propGenerators.js';
import { serializePropsManifest, savePropsManifestToProject, exportSystemJson } from '../src/config/persist.js';

const FALLBACK_REFS = {
  carved_statue: '/Reference Images/Ancient Ruin References/Mega Statues.jpg',
  monumental_temple_front: '/Reference Images/Ancient Ruin References/Bombed out temple.jpg',
  shard_spire: '/Reference Images/Landscape References/Shattered Spikes/Rocky Spiked Landscape.jpg',
  ridge_crown_strip: '/Reference Images/Landscape References/Shattered Spikes/Rocky Spiked Landscape 2.jpg',
};

const TIER_DEFAULT_BUDGETS = {
  human: { full: 300, distant: 80 },
  building: { full: 1500, distant: 350 },
  monumental: { full: 5000, distant: 900 },
  colossal: { full: 12000, distant: 1800 },
};

function inferTier(entry) {
  if (entry.tier) return entry.tier;
  if (entry.type === 'monumental_ruin' || entry.type === 'landmark' || entry.type === 'poi_landmark') return 'monumental';
  if (entry.type === 'large_ruin' || entry.type === 'large_wreck' || entry.type === 'large_fortification') return 'building';
  return 'human';
}

function buildHumanFigure() {
  const g = new THREE.Group();
  const matSuit = new THREE.MeshStandardMaterial({ color: '#4f9dde', roughness: 0.65, flatShading: true });
  const matHelmet = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.55, flatShading: true });
  const matBoots = new THREE.MeshStandardMaterial({ color: '#221f1c', roughness: 0.85, flatShading: true });

  const addBox = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
  };

  // Total height = 2.0m
  addBox(0.18, 0.2, 0.28, -0.14, 0.1, 0.03, matBoots);
  addBox(0.18, 0.2, 0.28, 0.14, 0.1, 0.03, matBoots);
  addBox(0.17, 0.72, 0.18, -0.14, 0.56, 0, matSuit);
  addBox(0.17, 0.72, 0.18, 0.14, 0.56, 0, matSuit);
  addBox(0.48, 0.72, 0.28, 0, 1.28, 0, matSuit);
  addBox(0.15, 0.64, 0.16, -0.34, 1.28, 0, matSuit);
  addBox(0.15, 0.64, 0.16, 0.34, 1.28, 0, matSuit);
  addBox(0.28, 0.34, 0.28, 0, 1.83, 0, matHelmet);
  return g;
}

function buildGroundPatch(size = 360) {
  const geom = new THREE.PlaneGeometry(size, size, 36, 36);
  geom.rotateX(-Math.PI / 2);
  const nonIdx = geom.toNonIndexed();
  geom.dispose();
  const pos = nonIdx.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c1 = new THREE.Color('#272524');
  const c2 = new THREE.Color('#3a312b');
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const t = ((Math.sin(cx * 0.17 + cz * 0.13) + Math.cos(cx * 0.07 - cz * 0.19)) * 0.25 + 0.5);
    const c = c1.clone().lerp(c2, Math.max(0, Math.min(1, t)));
    for (let k = 0; k < 3; k++) {
      cols[(i + k) * 3] = c.r;
      cols[(i + k) * 3 + 1] = c.g;
      cols[(i + k) * 3 + 2] = c.b;
    }
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  nonIdx.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(nonIdx, mat);
  mesh.position.y = -0.01;
  return mesh;
}

async function resolveReferenceUrl(propId) {
  if (FALLBACK_REFS[propId]) return FALLBACK_REFS[propId];
  const dirBase = `/Reference Images/Props/${propId}/`;
  for (const name of ['ref.jpg', 'ref.png', '1.jpg', '1.png']) {
    try {
      const res = await fetch(dirBase + name, { method: 'HEAD', cache: 'no-store' });
      if (res.ok) return dirBase + name;
    } catch {
      // ignore
    }
  }
  return null;
}

function disposeObjectTree(obj) {
  const seenGeom = new Set();
  const seenMat = new Set();
  obj.traverse((child) => {
    if (child.geometry && !seenGeom.has(child.geometry)) {
      seenGeom.add(child.geometry);
      child.geometry.dispose();
    }
    if (child.material && !seenMat.has(child.material)) {
      seenMat.add(child.material);
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  });
}

async function main() {
  const urlParams = new URLSearchParams(window.location.search);

  await config.load();

  const rawManifest = await loadPropsManifestRaw();
  const propsList = Array.isArray(rawManifest?.props) ? rawManifest.props : [];
  const tierBudgets = rawManifest?.tierBudgets ?? TIER_DEFAULT_BUDGETS;
  const byId = new Map(propsList.map((p) => [p.id, p]));

  const wrap = document.getElementById('canvas-wrap');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.position.set(8, 5, 12);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  wrap.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const atmosphere = createAtmosphereSystem({ scene, renderer, config });
  const particles = createParticleSystem({ scene, config });
  const basaltWorldStub = {
    atmospherePreset: 'shattered_basalt_spires',
    atmosphereVariant: 0,
    isWater: () => false,
    heightAt: () => 0,
  };

  const ground = buildGroundPatch(360);
  scene.add(ground);

  const humanFigure = buildHumanFigure();
  scene.add(humanFigure);

  let propRoot = new THREE.Group();
  scene.add(propRoot);

  const defaultPropId = urlParams.get('prop') && byId.has(urlParams.get('prop'))
    ? urlParams.get('prop')
    : byId.has('shard_spire') ? 'shard_spire' : propsList[0]?.id ?? '';

  const state = {
    propId: defaultPropId,
    cameraMode: urlParams.get('cam') === 'eye' ? 'playerEye' : 'orbit',
    viewMode: urlParams.get('grid') === '1' ? 'grid9' : 'single',
    lod: urlParams.get('lod') === 'distant' ? 'distant' : 'full',
    lighting: urlParams.get('light') === 'review' ? 'review' : 'basalt',
    seed: Number(urlParams.get('seed') || 1),
    showHuman: urlParams.get('human') !== '0',
    showRef: urlParams.get('ref') === '1',
    refOpacity: 0.48,
    varyParamsInGrid: true,
    nextSeed: () => {
      state.seed += 1;
      seedCtrl?.updateDisplay();
      rebuildScene();
    },
    randomizeInRange: () => {
      const entry = byId.get(state.propId);
      if (!entry?.params) return;
      state.seed += 1;
      const rng = createPropRng(state.seed * 73);
      for (const def of Object.values(entry.params)) {
        const step = def.step || 0.01;
        const raw = rng.range(def.min, def.max);
        def.value = Math.round(raw / step) * step;
        def.value = Number(def.value.toFixed(4));
      }
      seedCtrl?.updateDisplay();
      rebuildParamControllers();
      rebuildScene();
    },
    saveToProject: async () => {
      try {
        const jsonText = serializePropsManifest(rawManifest);
        await savePropsManifestToProject(jsonText);
        alert('Saved props/props.json to project.');
      } catch (err) {
        alert(`Save failed: ${err.message}`);
      }
    },
    exportJson: () => {
      const jsonText = serializePropsManifest(rawManifest);
      exportSystemJson('props', jsonText);
    },
  };

  let activeRefUrl = null;
  const refOverlay = document.getElementById('ref-overlay');
  const refImg = document.getElementById('ref-img');

  function applyLighting() {
    const reviewMode = state.lighting === 'review';
    atmosphere.apply(basaltWorldStub, { reviewMode });
    particles.apply(basaltWorldStub, { reviewMode });
    document.getElementById('hud-light').textContent = state.lighting;
  }

  function applyRefOverlay() {
    refOverlay.style.opacity = String(state.refOpacity);
    if (state.showRef && activeRefUrl) {
      refImg.src = activeRefUrl;
      refOverlay.classList.add('visible');
    } else {
      refOverlay.classList.remove('visible');
    }
    document.getElementById('hud-ref').textContent = activeRefUrl ? (state.showRef ? 'ON' : 'available [R]') : 'none';
  }

  function frameCamera(box) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.y, size.z, 1.5);

    if (state.cameraMode === 'playerEye' && state.viewMode === 'single') {
      controls.enabled = false;
      const dist = Math.max(4.5, Math.min(48, Math.max(size.x, size.z) * 1.15 + size.y * 0.45 + 2.5));
      camera.position.set(dist * 0.25, 1.7, dist);
      // Look at natural player horizon / lower third so monumental tops rise off-screen
      const lookY = Math.min(size.y * 0.48, 8.5);
      camera.lookAt(0, Math.max(1.2, lookY), 0);
    } else {
      controls.enabled = true;
      const dist = maxSpan * (state.viewMode === 'grid9' ? 1.35 : 1.65) + 2;
      camera.position.set(center.x + dist * 0.72, center.y + dist * 0.46, center.z + dist * 0.78);
      controls.target.copy(center);
      controls.update();
    }
    document.getElementById('hud-cam').textContent = state.cameraMode;
  }

  let buildNonce = 0;
  async function rebuildScene(keepCamera = false) {
    const myNonce = ++buildNonce;
    const entry = byId.get(state.propId);
    if (!entry) return;

    scene.remove(propRoot);
    disposeObjectTree(propRoot);
    propRoot = new THREE.Group();
    scene.add(propRoot);

    if (state.viewMode === 'single') {
      const obj = await createPropObject(entry, { seed: state.seed, lod: state.lod });
      if (myNonce !== buildNonce) {
        disposeObjectTree(obj);
        return;
      }
      propRoot.add(obj);

      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const min = box.min;

      humanFigure.visible = state.showHuman;
      humanFigure.position.set(min.x - 1.6, 0, Math.max(0, box.max.z * 0.4));

      const stats = countObjectStats(obj);
      const tier = inferTier(entry);
      const budget = tierBudgets[tier]?.[state.lod] ?? 1500;

      document.getElementById('hud-prop').textContent = `${entry.id}${hasParametricGenerator(entry.id) ? '' : ' (placeholder)'}`;
      document.getElementById('hud-tier').textContent = tier;
      document.getElementById('hud-lod').textContent = state.lod;
      const trisEl = document.getElementById('hud-tris');
      trisEl.textContent = `${stats.triangles} / ${budget}`;
      trisEl.className = `val ${stats.triangles <= budget ? 'ok' : 'warn'}`;
      document.getElementById('hud-calls').textContent = String(stats.drawCalls);
      document.getElementById('hud-size').textContent = `${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)}m`;

      if (!keepCamera) frameCamera(box);
    } else {
      // 9-variant 3x3 grid
      const items = [];
      let maxSpan = 3.0;
      let totalTris = 0;
      let totalCalls = 0;

      for (let i = 0; i < 9; i++) {
        const vSeed = state.seed + i;
        let overrides = null;
        if (state.varyParamsInGrid && entry.params) {
          overrides = {};
          const rng = createPropRng(vSeed * 101);
          for (const [k, def] of Object.entries(entry.params)) {
            const st = def.step || 0.01;
            const val = rng.range(def.min, def.max);
            overrides[k] = Math.round(val / st) * st;
          }
        }
        const obj = await createPropObject(entry, { seed: vSeed, lod: state.lod, paramOverrides: overrides });
        if (myNonce !== buildNonce) {
          disposeObjectTree(obj);
          items.forEach(disposeObjectTree);
          return;
        }
        const b = new THREE.Box3().setFromObject(obj);
        const sz = b.getSize(new THREE.Vector3());
        maxSpan = Math.max(maxSpan, sz.x, sz.z);
        items.push(obj);
        const st = countObjectStats(obj);
        totalTris += st.triangles;
        totalCalls += st.drawCalls;
      }

      const step = maxSpan * 1.35 + 3.0;
      for (let i = 0; i < 9; i++) {
        const gx = (i % 3) - 1;
        const gz = Math.floor(i / 3) - 1;
        items[i].position.set(gx * step, 0, gz * step);
        propRoot.add(items[i]);
      }

      humanFigure.visible = state.showHuman;
      humanFigure.position.set(-step * 1.45, 0, step * 1.15);

      const gridBox = new THREE.Box3().setFromObject(propRoot);
      const tier = inferTier(entry);
      document.getElementById('hud-prop').textContent = `${entry.id} (9-Grid)`;
      document.getElementById('hud-tier').textContent = tier;
      document.getElementById('hud-lod').textContent = state.lod;
      const trisEl = document.getElementById('hud-tris');
      trisEl.textContent = `${Math.round(totalTris / 9)} avg (${totalTris} total)`;
      trisEl.className = 'val';
      document.getElementById('hud-calls').textContent = String(totalCalls);
      document.getElementById('hud-size').textContent = `${maxSpan.toFixed(1)}m max span`;

      if (!keepCamera) frameCamera(gridBox);
    }

    activeRefUrl = FALLBACK_REFS[entry.id] ?? null;
    applyRefOverlay();
    resolveReferenceUrl(entry.id).then((url) => {
      if (myNonce === buildNonce && url) {
        activeRefUrl = url;
        applyRefOverlay();
      }
    });
  }

  // GUI Setup
  const gui = new GUI({ title: 'Prop Workshop', width: 350 });
  const propIds = propsList.map((p) => p.id);

  gui.add(state, 'propId', propIds).name('Prop').onChange(() => {
    rebuildParamControllers();
    rebuildScene();
  });
  gui.add(state, 'cameraMode', ['orbit', 'playerEye']).name('Camera [E]').onChange(() => rebuildScene());
  gui.add(state, 'viewMode', ['single', 'grid9']).name('View [G]').onChange(() => rebuildScene());
  gui.add(state, 'lod', ['full', 'distant']).name('LOD').onChange(() => rebuildScene(true));
  gui.add(state, 'lighting', ['basalt', 'review']).name('Lighting [L]').onChange(applyLighting);
  gui.add(state, 'showHuman').name('2m Human [H]').onChange(() => {
    humanFigure.visible = state.showHuman;
  });

  const seedFolder = gui.addFolder('Variant Seed');
  const seedCtrl = seedFolder.add(state, 'seed', 1, 9999, 1).name('seed').onChange(() => rebuildScene(true));
  seedFolder.add(state, 'nextSeed').name('Next Seed [N]');
  seedFolder.add(state, 'randomizeInRange').name('Randomize Params');
  seedFolder.add(state, 'varyParamsInGrid').name('Vary Grid Params').onChange(() => {
    if (state.viewMode === 'grid9') rebuildScene(true);
  });

  const refFolder = gui.addFolder('Reference Overlay');
  refFolder.add(state, 'showRef').name('Show Overlay [R]').onChange(applyRefOverlay);
  refFolder.add(state, 'refOpacity', 0.1, 1.0, 0.02).name('Opacity').onChange(applyRefOverlay);

  let paramsFolder = gui.addFolder('Parameters (Value + Min/Max)');
  function rebuildParamControllers() {
    paramsFolder.destroy();
    paramsFolder = gui.addFolder('Parameters (Value + Min/Max)');
    const entry = byId.get(state.propId);
    if (!entry?.params) {
      paramsFolder.add({ info: 'No parametric defs (placeholder)' }, 'info').disable();
      return;
    }
    for (const [key, def] of Object.entries(entry.params)) {
      const sub = paramsFolder.addFolder(key);
      const step = def.step ?? 0.05;
      const valCtrl = sub.add(def, 'value', def.min, def.max, step).name('value').onChange(() => rebuildScene(true));
      sub.add(def, 'min').name('min').onFinishChange((v) => {
        valCtrl.min(v);
        if (def.value < v) {
          def.value = v;
          valCtrl.updateDisplay();
          rebuildScene(true);
        }
      });
      sub.add(def, 'max').name('max').onFinishChange((v) => {
        valCtrl.max(v);
        if (def.value > v) {
          def.value = v;
          valCtrl.updateDisplay();
          rebuildScene(true);
        }
      });
      sub.close();
    }
  }

  const persistFolder = gui.addFolder('Persist');
  persistFolder.add(state, 'saveToProject').name('Save to Project (props.json)');
  persistFolder.add(state, 'exportJson').name('Export props.json');

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'KeyE') {
      state.cameraMode = state.cameraMode === 'orbit' ? 'playerEye' : 'orbit';
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      rebuildScene();
    } else if (e.code === 'KeyG') {
      state.viewMode = state.viewMode === 'single' ? 'grid9' : 'single';
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      rebuildScene();
    } else if (e.code === 'KeyH') {
      state.showHuman = !state.showHuman;
      humanFigure.visible = state.showHuman;
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    } else if (e.code === 'KeyR') {
      state.showRef = !state.showRef;
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      applyRefOverlay();
    } else if (e.code === 'KeyL' || e.code === 'F10') {
      e.preventDefault();
      state.lighting = state.lighting === 'basalt' ? 'review' : 'basalt';
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      applyLighting();
    } else if (e.code === 'KeyN') {
      state.nextSeed();
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let lastMs = performance.now();
  function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - lastMs) / 1000));
    lastMs = now;
    if (controls.enabled) controls.update();
    atmosphere.update(dt, camera.position);
    particles.update(dt, camera.position, now / 1000);
    renderer.render(scene, camera);
  }
  animate();

  applyLighting();
  rebuildParamControllers();
  await rebuildScene();
}

main();
