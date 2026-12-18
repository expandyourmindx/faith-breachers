import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import { config } from '../src/config/config.js';
import { createAtmosphereSystem } from '../src/render/atmosphere.js';
import { createParticleSystem } from '../src/render/particles.js';
import {
  loadPropsManifestRaw,
  loadVignettesManifestRaw,
  createPropObject,
  hasParametricGenerator,
} from '../src/render/propFactory.js';
import { countObjectStats, createPropRng } from '../src/render/propGenerators.js';
import {
  serializePropsManifest,
  savePropsManifestToProject,
  saveVignettesManifestToProject,
  exportSystemJson,
} from '../src/config/persist.js';
import {
  createSceneEditor,
  VIGNETTE_FALLBACK_REFS,
  EVENT_TYPES,
  PLACEMENT_ZONES,
} from './sceneEditor.js';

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

function makeGroundHeightFn(slopeDeg, roughness) {
  const slopeTan = Math.tan((slopeDeg * Math.PI) / 180);
  return (x, z) => {
    let h = z * slopeTan;
    if (roughness > 0) {
      h += (Math.sin(x * 0.22 + z * 0.17) * 0.55 + Math.cos(x * 0.11 - z * 0.29) * 0.45) * roughness;
    }
    return h;
  };
}

function buildGroundPatch(size = 360, heightFn = () => 0) {
  const segs = Math.min(48, Math.max(16, Math.round(size / 2)));
  const geom = new THREE.PlaneGeometry(size, size, segs, segs);
  geom.rotateX(-Math.PI / 2);
  const posAttr = geom.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, heightFn(x, z));
  }
  const nonIdx = geom.toNonIndexed();
  geom.dispose();
  const pos = nonIdx.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c1 = new THREE.Color('#272524');
  const c2 = new THREE.Color('#3a312b');
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const t = (Math.sin(cx * 0.17 + cz * 0.13) + Math.cos(cx * 0.07 - cz * 0.19)) * 0.25 + 0.5;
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

async function resolveReferenceUrl(id, isScene = false) {
  const fb = isScene ? VIGNETTE_FALLBACK_REFS[id] : FALLBACK_REFS[id];
  if (fb) return fb;
  const dirBase = isScene ? `/Reference Images/Vignettes/${id}/` : `/Reference Images/Props/${id}/`;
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

  const [rawManifest, rawVignettes] = await Promise.all([
    loadPropsManifestRaw(),
    loadVignettesManifestRaw(),
  ]);
  const propsList = Array.isArray(rawManifest?.props) ? rawManifest.props : [];
  const tierBudgets = rawManifest?.tierBudgets ?? TIER_DEFAULT_BUDGETS;
  const byId = new Map(propsList.map((p) => [p.id, p]));

  if (!Array.isArray(rawVignettes.vignettes)) rawVignettes.vignettes = [];
  const vignettesList = rawVignettes.vignettes;
  const vignettesById = new Map(vignettesList.map((v) => [v.id, v]));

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

  let ground = buildGroundPatch(360);
  scene.add(ground);

  const humanFigure = buildHumanFigure();
  scene.add(humanFigure);

  let propRoot = new THREE.Group();
  scene.add(propRoot);

  const scenePatchSize = Math.min(60, Math.max(15, config.get('workshop.scenePatchSize') ?? 60));

  const defaultMode = urlParams.get('mode') === 'scene' ? 'scene' : 'prop';
  const defaultPropId =
    urlParams.get('prop') && byId.has(urlParams.get('prop'))
      ? urlParams.get('prop')
      : byId.has('shard_spire')
        ? 'shard_spire'
        : propsList[0]?.id ?? '';
  const defaultVigId =
    urlParams.get('vignette') && vignettesById.has(urlParams.get('vignette'))
      ? urlParams.get('vignette')
      : vignettesList[0]?.id ?? '';

  const state = {
    mode: defaultMode,
    propId: defaultPropId,
    vignetteId: defaultVigId,
    addPropId: defaultPropId,
    cameraMode: urlParams.get('cam') === 'eye' ? 'playerEye' : 'orbit',
    viewMode: urlParams.get('grid') === '1' ? 'grid9' : 'single',
    lod: urlParams.get('lod') === 'distant' ? 'distant' : 'full',
    lighting: urlParams.get('light') === 'review' ? 'review' : 'basalt',
    seed: Number(urlParams.get('seed') || 1),
    trySeed: Number(urlParams.get('trySeed') || 1480349182),
    showHuman: urlParams.get('human') !== '0',
    showRef: urlParams.get('ref') === '1',
    refOpacity: 0.48,
    varyParamsInGrid: true,
    groundSlopeDeg: 0,
    groundRoughness: 0,
    snapToGround: true,
    nextSeed: () => {
      state.seed += 1;
      seedCtrl?.updateDisplay();
      rebuildActiveMode();
    },
    randomizeInRange: () => {
      const entry = byId.get(state.propId);
      if (!entry?.params) return;
      state.seed += 1;
      const rng = createPropRng(state.seed * 73);
      for (const def of Object.values(entry.params)) {
        const step = def.step || 0.01;
        const raw = rng.range(def.min, def.max);
        def.value = Number((Math.round(raw / step) * step).toFixed(4));
      }
      seedCtrl?.updateDisplay();
      rebuildParamControllers();
      rebuildActiveMode();
    },
    saveToProject: async () => {
      try {
        if (state.mode === 'scene') {
          sceneEditor.syncTemplateParts();
          const jsonText = serializePropsManifest(rawVignettes);
          await saveVignettesManifestToProject(jsonText);
          alert('Saved props/vignettes.json to project.');
        } else {
          const jsonText = serializePropsManifest(rawManifest);
          await savePropsManifestToProject(jsonText);
          alert('Saved props/props.json to project.');
        }
      } catch (err) {
        alert(`Save failed: ${err.message}`);
      }
    },
    exportJson: () => {
      if (state.mode === 'scene') {
        sceneEditor.syncTemplateParts();
        exportSystemJson('vignettes', serializePropsManifest(rawVignettes));
      } else {
        exportSystemJson('props', serializePropsManifest(rawManifest));
      }
    },
  };

  let groundHeightFn = makeGroundHeightFn(state.groundSlopeDeg, state.groundRoughness);
  function refreshGround() {
    groundHeightFn =
      state.mode === 'scene'
        ? makeGroundHeightFn(state.groundSlopeDeg, state.groundRoughness)
        : () => 0;
    scene.remove(ground);
    ground.geometry.dispose();
    ground.material.dispose();
    ground = buildGroundPatch(state.mode === 'scene' ? scenePatchSize : 360, groundHeightFn);
    scene.add(ground);
    basaltWorldStub.heightAt = groundHeightFn;
  }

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
    const keyHint = state.mode === 'scene' ? '[O]' : '[R]';
    document.getElementById('hud-ref').textContent = activeRefUrl
      ? state.showRef
        ? 'ON'
        : `available ${keyHint}`
      : 'none';
  }

  function frameCamera(box) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.y, size.z, 2.0);

    if (state.cameraMode === 'playerEye' && (state.mode === 'scene' || state.viewMode === 'single')) {
      controls.enabled = false;
      const dist = Math.max(5.5, Math.min(48, Math.max(size.x, size.z) * 1.15 + size.y * 0.45 + 3.0));
      const ey = groundHeightFn(dist * 0.25, dist) + 1.7;
      camera.position.set(center.x + dist * 0.25, ey, center.z + dist);
      const lookY = center.y + Math.min(size.y * 0.35, 6.5);
      camera.lookAt(center.x, Math.max(ey - 0.5, lookY), center.z);
    } else {
      controls.enabled = true;
      const dist = maxSpan * (state.viewMode === 'grid9' && state.mode === 'prop' ? 1.35 : 1.55) + 3;
      camera.position.set(center.x + dist * 0.72, center.y + dist * 0.48, center.z + dist * 0.78);
      controls.target.copy(center);
      controls.update();
    }
    document.getElementById('hud-cam').textContent = state.cameraMode;
  }

  // Outliner DOM rendering
  const outlinerEl = document.getElementById('outliner');
  const outlinerListEl = document.getElementById('outliner-list');
  const outlinerCountEl = document.getElementById('outliner-count');

  function renderOutliner(partsList, selIdx) {
    outlinerCountEl.textContent = String(partsList.length);
    outlinerListEl.innerHTML = '';
    partsList.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = `outliner-row${idx === selIdx ? ' selected' : ''}${p.hidden ? ' hidden-part' : ''}`;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'outliner-name';
      nameSpan.textContent = p.name;
      nameSpan.title = `${p.name} (${p.propId})`;

      const renBtn = document.createElement('button');
      renBtn.className = 'outliner-btn';
      renBtn.textContent = '✎';
      renBtn.title = 'Rename';
      renBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = prompt('Rename instance:', p.name);
        if (next) sceneEditor.renamePart(idx, next);
      });

      const hideBtn = document.createElement('button');
      hideBtn.className = 'outliner-btn';
      hideBtn.textContent = p.hidden ? '◌' : '👁';
      hideBtn.title = p.hidden ? 'Show' : 'Hide';
      hideBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        sceneEditor.toggleHide(idx);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'outliner-btn';
      delBtn.textContent = '×';
      delBtn.title = 'Delete';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        sceneEditor.selectIndex(idx);
        sceneEditor.deleteSelected();
      });

      row.append(nameSpan, renBtn, hideBtn, delBtn);
      row.addEventListener('click', () => sceneEditor.selectIndex(idx));
      outlinerListEl.appendChild(row);
    });
  }

  const sceneEditor = createSceneEditor({
    scene,
    camera,
    renderer,
    orbitControls: controls,
    propsById: byId,
    tierBudgets,
    groundHeightAt: (x, z) => groundHeightFn(x, z),
    onStatsChange: ({ triangles, drawCalls, budget, tier }) => {
      if (state.mode !== 'scene') return;
      const tpl = sceneEditor.getTemplate();
      document.getElementById('hud-prop').textContent = `${tpl?.label ?? tpl?.id ?? 'Scene'}${sceneEditor.isPreviewMode() ? ' (Variation Preview)' : ''}`;
      document.getElementById('hud-tier').textContent = tier;
      document.getElementById('hud-lod').textContent = 'full';
      const trisEl = document.getElementById('hud-tris');
      trisEl.textContent = `${triangles} / ${budget}`;
      trisEl.className = `val ${triangles <= budget ? 'ok' : 'warn'}`;
      document.getElementById('hud-calls').textContent = String(drawCalls);
      const box = sceneEditor.getSceneBox();
      const sz = box.getSize(new THREE.Vector3());
      document.getElementById('hud-size').textContent = `${sz.x.toFixed(1)} × ${sz.y.toFixed(1)} × ${sz.z.toFixed(1)}m`;
    },
    onSelectionChange: () => rebuildSelectedPieceGui(),
    onOutlinerChange: (pList, selIdx) => renderOutliner(pList, selIdx),
    onTemplateChange: () => rebuildTemplateMetaGui(),
  });

  // Expose for automated verification
  window.__workshopScene = sceneEditor;

  let buildNonce = 0;
  async function rebuildPropScene(keepCamera = false) {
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
      humanFigure.visible = state.showHuman;
      humanFigure.position.set(box.min.x - 1.6, 0, Math.max(0, box.max.z * 0.4));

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
    rebuildSelectedPieceGui();
    } else {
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
    resolveReferenceUrl(entry.id, false).then((url) => {
      if (myNonce === buildNonce && url) {
        activeRefUrl = url;
        applyRefOverlay();
      }
    });
  }

  async function rebuildSceneMode(keepCamera = false) {
    const tpl = vignettesById.get(state.vignetteId);
    if (!tpl) return;
    await sceneEditor.loadTemplate(tpl);
    const box = sceneEditor.getSceneBox();
    humanFigure.visible = state.showHuman;
    const hx = box.min.x - 1.8;
    const hz = Math.max(0, box.max.z * 0.4);
    humanFigure.position.set(hx, groundHeightFn(hx, hz), hz);
    if (!keepCamera) frameCamera(box);
    rebuildSelectedPieceGui();

    activeRefUrl = VIGNETTE_FALLBACK_REFS[tpl.id] ?? null;
    applyRefOverlay();
    resolveReferenceUrl(tpl.id, true).then((url) => {
      if (url) {
        activeRefUrl = url;
        applyRefOverlay();
      }
    });
  }

  async function rebuildActiveMode(keepCamera = false) {
    const isScene = state.mode === 'scene';
    propRoot.visible = !isScene;
    sceneEditor.setActive(isScene);
    outlinerEl.classList.toggle('visible', isScene);
    document.getElementById('help-bar').innerHTML = isScene
      ? '[G] Move | [R] Rotate | [S] Scale | [1/2/3] Axis Lock | [Shift+D] Dup | [X] Del | [Ctrl+Z] Undo | [E] Eye | [O] Ref | [L] Light'
      : '[E] Player Eye / Orbit | [G] 9-Grid | [H] 2m Human | [R] Reference Overlay | [L / F10] Review / Basalt Light | [N] Next Seed';

    if (isScene) {
      await rebuildSceneMode(keepCamera);
    } else {
      await rebuildPropScene(keepCamera);
    }
  }

  // GUI Setup
  const gui = new GUI({ title: 'Prop Workshop', width: 350 });
  const propIds = propsList.map((p) => p.id);
  const vigIds = vignettesList.map((v) => v.id);

  gui
    .add(state, 'mode', ['prop', 'scene'])
    .name('Mode')
    .onChange(() => {
      refreshGround();
      toggleModeFolders();
      rebuildActiveMode();
    });

  // Shared controls
  gui.add(state, 'cameraMode', ['orbit', 'playerEye']).name('Camera [E]').onChange(() => {
    const box = state.mode === 'scene' ? sceneEditor.getSceneBox() : new THREE.Box3().setFromObject(propRoot);
    frameCamera(box);
  });
  gui.add(state, 'lighting', ['basalt', 'review']).name('Lighting [L]').onChange(applyLighting);
  gui.add(state, 'showHuman').name('2m Human [H]').onChange(() => {
    humanFigure.visible = state.showHuman;
  });

  // Prop-mode folders
  const propModeFolder = gui.addFolder('Prop Inspector');
  propModeFolder.add(state, 'propId', propIds).name('Prop').onChange(() => {
    rebuildParamControllers();
    rebuildActiveMode();
  });
  propModeFolder.add(state, 'viewMode', ['single', 'grid9']).name('View [G]').onChange(() => rebuildActiveMode());
  propModeFolder.add(state, 'lod', ['full', 'distant']).name('LOD').onChange(() => rebuildActiveMode(true));

  const seedFolder = propModeFolder.addFolder('Variant Seed');
  const seedCtrl = seedFolder.add(state, 'seed', 1, 9999, 1).name('seed').onChange(() => rebuildActiveMode(true));
  seedFolder.add(state, 'nextSeed').name('Next Seed [N]');
  seedFolder.add(state, 'randomizeInRange').name('Randomize Params');
  seedFolder.add(state, 'varyParamsInGrid').name('Vary Grid Params').onChange(() => {
    if (state.viewMode === 'grid9') rebuildActiveMode(true);
  });

  let paramsFolder = propModeFolder.addFolder('Parameters (Value + Min/Max)');
  function rebuildParamControllers() {
    paramsFolder.destroy();
    paramsFolder = propModeFolder.addFolder('Parameters (Value + Min/Max)');
    const entry = byId.get(state.propId);
    if (!entry?.params) {
      paramsFolder.add({ info: 'No parametric defs (placeholder)' }, 'info').disable();
      return;
    }
    for (const [key, def] of Object.entries(entry.params)) {
      const sub = paramsFolder.addFolder(key);
      const step = def.step ?? 0.05;
      const valCtrl = sub.add(def, 'value', def.min, def.max, step).name('value').onChange(() => rebuildActiveMode(true));
      sub.add(def, 'min').name('min').onFinishChange((v) => {
        valCtrl.min(v);
        if (def.value < v) {
          def.value = v;
          valCtrl.updateDisplay();
          rebuildActiveMode(true);
        }
      });
      sub.add(def, 'max').name('max').onFinishChange((v) => {
        valCtrl.max(v);
        if (def.value > v) {
          def.value = v;
          valCtrl.updateDisplay();
          rebuildActiveMode(true);
        }
      });
      sub.close();
    }
  }

  // Scene-mode folders
  const sceneModeFolder = gui.addFolder('Scene / Vignette Editor');
  let vigPickerCtrl = sceneModeFolder.add(state, 'vignetteId', vigIds).name('Vignette').onChange(() => {
    rebuildActiveMode();
    rebuildTemplateMetaGui();
  });

  sceneModeFolder
    .add(
      {
        newTemplate: () => {
          const id = prompt('New vignette ID (lowercase_underscores):', `vignette_${vignettesList.length + 1}`);
          if (!id || vignettesById.has(id)) return;
          const tpl = {
            id: id.trim(),
            label: id.trim().replace(/_/g, ' '),
            eventType: 'no_mans_land',
            era: 'WW1',
            allowedBiomes: ['all'],
            tier: 'building',
            footprintRadius: 6,
            maxSlope: 0.35,
            placementZone: 'any',
            minSpacing: 24,
            parts: [],
          };
          vignettesList.push(tpl);
          vignettesById.set(tpl.id, tpl);
          state.vignetteId = tpl.id;
          vigPickerCtrl.options(vignettesList.map((v) => v.id));
          vigPickerCtrl.setValue(tpl.id);
          rebuildTemplateMetaGui();
          rebuildActiveMode();
        },
      },
      'newTemplate'
    )
    .name('New Template');

  sceneModeFolder.add(state, 'trySeed', 1, 2147483647, 1).name('Try World Seed');
  sceneModeFolder
    .add(
      {
        tryInWorld: () => {
          const url = `/?seed=${state.trySeed}&tryVignette=${encodeURIComponent(state.vignetteId)}`;
          window.open(url, '_blank');
        },
      },
      'tryInWorld'
    )
    .name('Try in world');

  const addFolder = sceneModeFolder.addFolder('Add & Transform');
  addFolder.add(state, 'addPropId', propIds).name('Prop to Add');
  addFolder.add({ add: () => sceneEditor.addProp(state.addPropId) }, 'add').name('+ Add Prop');
  addFolder.add(state, 'snapToGround').name('Snap to Ground').onChange((v) => sceneEditor.setSnapToGround(v));
  addFolder.add({ m: () => sceneEditor.setTransformMode('translate') }, 'm').name('Move [G]');
  addFolder.add({ r: () => sceneEditor.setTransformMode('rotate') }, 'r').name('Rotate [R]');
  addFolder.add({ s: () => sceneEditor.setTransformMode('scale') }, 's').name('Scale [S]');
  addFolder.add({ d: () => sceneEditor.duplicateSelected() }, 'd').name('Duplicate [Shift+D]');
  addFolder.add({ x: () => sceneEditor.deleteSelected() }, 'x').name('Delete [X]');
  addFolder.add({ u: () => sceneEditor.undo() }, 'u').name('Undo [Ctrl+Z]');
  addFolder.add({ r: () => sceneEditor.redo() }, 'r').name('Redo [Ctrl+Shift+Z]');
  addFolder.add(state, 'groundSlopeDeg', 0, 20, 1).name('Ground Slope (deg)').onChange(() => {
    refreshGround();
    sceneEditor.rebuildMeshes();
  });
  addFolder.add(state, 'groundRoughness', 0, 1.5, 0.05).name('Ground Roughness').onChange(() => {
    refreshGround();
    sceneEditor.rebuildMeshes();
  });

  const varFolder = sceneModeFolder.addFolder('Variation Preview');
  varFolder.add({ prev: () => sceneEditor.previewVariation() }, 'prev').name('Preview Variation');
  varFolder.add({ rst: () => sceneEditor.resetPreview() }, 'rst').name('Reset Preview');

  let selPieceFolder = sceneModeFolder.addFolder('Selected Piece');
  function rebuildSelectedPieceGui() {
    selPieceFolder.destroy();
    selPieceFolder = sceneModeFolder.addFolder('Selected Piece');
    const p = sceneEditor.getSelectedPart();
    if (!p) {
      selPieceFolder.add({ none: 'Click a piece or outliner row' }, 'none').disable();
      return;
    }
    selPieceFolder.add(p, 'seed', 1, 9999, 1).name('seed').onFinishChange(() => sceneEditor.updateSelectedFromInspector(true));
    const posObj = {
      x: p.offset[0],
      y: p.offset[1],
      z: p.offset[2],
    };
    const syncPos = () => {
      p.offset = [posObj.x, posObj.y, posObj.z];
      sceneEditor.updateSelectedFromInspector(true);
    };
    selPieceFolder.add(posObj, 'x', -30, 30, 0.05).name('pos.x').onFinishChange(syncPos);
    selPieceFolder.add(posObj, 'y', -10, 30, 0.05).name('pos.y').onFinishChange(syncPos);
    selPieceFolder.add(posObj, 'z', -30, 30, 0.05).name('pos.z').onFinishChange(syncPos);

    const rotObj = {
      rx: (p.rot[0] * 180) / Math.PI,
      ry: (p.rot[1] * 180) / Math.PI,
      rz: (p.rot[2] * 180) / Math.PI,
    };
    const syncRot = () => {
      p.rot = [(rotObj.rx * Math.PI) / 180, (rotObj.ry * Math.PI) / 180, (rotObj.rz * Math.PI) / 180];
      sceneEditor.updateSelectedFromInspector(true);
    };
    selPieceFolder.add(rotObj, 'ry', -180, 180, 1).name('yaw (deg)').onFinishChange(syncRot);

    const scObj = { scale: p.scale[0] };
    selPieceFolder.add(scObj, 'scale', 0.2, 4.0, 0.05).name('scale').onFinishChange((v) => {
      p.scale = [v, v, v];
      sceneEditor.updateSelectedFromInspector(true);
    });

    const vf = selPieceFolder.addFolder('Allowed Variation');
    vf.add(p.variation, 'posJitter', 0, 3, 0.05).name('posJitter (m)').onFinishChange(() => sceneEditor.syncTemplateParts());
    vf.add(p.variation, 'rotJitterDeg', 0, 180, 1).name('rotJitter (deg)').onFinishChange(() => sceneEditor.syncTemplateParts());
    vf.add(p.variation, 'scaleMin', 0.4, 1.5, 0.05).name('scaleMin').onFinishChange(() => sceneEditor.syncTemplateParts());
    vf.add(p.variation, 'scaleMax', 0.5, 2.0, 0.05).name('scaleMax').onFinishChange(() => sceneEditor.syncTemplateParts());
    vf.add(p.variation, 'omitChance', 0, 0.9, 0.05).name('omitChance').onFinishChange(() => sceneEditor.syncTemplateParts());
    vf.close();
  }

  let metaFolder = sceneModeFolder.addFolder('Template Metadata');
  function rebuildTemplateMetaGui() {
    metaFolder.destroy();
    metaFolder = sceneModeFolder.addFolder('Template Metadata');
    const tpl = vignettesById.get(state.vignetteId);
    if (!tpl) return;
    tpl.era = tpl.era ?? 'WW1';
    tpl.tier = tpl.tier ?? 'building';
    tpl.footprintRadius = tpl.footprintRadius ?? 6;
    tpl.maxSlope = tpl.maxSlope ?? 0.35;
    tpl.placementZone = tpl.placementZone ?? 'any';
    tpl.minSpacing = tpl.minSpacing ?? 24;
    tpl.allowedBiomes = tpl.allowedBiomes ?? ['all'];

    const rec = (fn) => {
      sceneEditor.pushUndoSnapshot();
      fn();
    };
    metaFolder.add(tpl, 'label').name('label').onFinishChange(() => rec(() => {}));
    metaFolder.add(tpl, 'eventType', EVENT_TYPES).name('eventType').onChange(() => rec(() => {}));
    metaFolder.add(tpl, 'era', ['WW1', 'ancient', 'arc-tech', 'mixed']).name('era').onChange(() => rec(() => {}));
    metaFolder.add(tpl, 'tier', ['human', 'building', 'monumental', 'colossal']).name('tier').onChange(() => sceneEditor.rebuildMeshes());
    metaFolder.add(tpl, 'footprintRadius', 1, 30, 0.5).name('footprintRadius');
    metaFolder.add(tpl, 'maxSlope', 0.05, 1.0, 0.05).name('maxSlope');
    metaFolder.add(tpl, 'placementZone', PLACEMENT_ZONES).name('placementZone');
    metaFolder.add(tpl, 'minSpacing', 4, 100, 2).name('minSpacing');
    const biomeObj = { biomes: tpl.allowedBiomes.join(', ') };
    metaFolder.add(biomeObj, 'biomes').name('allowedBiomes').onFinishChange((val) => {
      tpl.allowedBiomes = val.split(',').map((s) => s.trim()).filter(Boolean);
    });
    metaFolder.close();
  }

  function toggleModeFolders() {
    if (state.mode === 'scene') {
      propModeFolder.hide();
      sceneModeFolder.show();
      sceneModeFolder.open();
    } else {
      sceneModeFolder.hide();
      propModeFolder.show();
      propModeFolder.open();
    }
  }

  const refFolder = gui.addFolder('Reference Overlay');
  refFolder.add(state, 'showRef').name('Show Overlay').onChange(applyRefOverlay);
  refFolder.add(state, 'refOpacity', 0.1, 1.0, 0.02).name('Opacity').onChange(applyRefOverlay);

  const persistFolder = gui.addFolder('Persist');
  persistFolder.add(state, 'saveToProject').name('Save to Project');
  persistFolder.add(state, 'exportJson').name('Export JSON');

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (state.mode === 'scene') {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) sceneEditor.redo();
        else sceneEditor.undo();
        return;
      }
      if (e.shiftKey && e.code === 'KeyD') {
        e.preventDefault();
        sceneEditor.duplicateSelected();
        return;
      }
      if (e.code === 'KeyG') { sceneEditor.setTransformMode('translate'); return; }
      if (e.code === 'KeyR') { sceneEditor.setTransformMode('rotate'); return; }
      if (e.code === 'KeyS') { sceneEditor.setTransformMode('scale'); return; }
      if (e.code === 'KeyX' || e.code === 'Delete') { sceneEditor.deleteSelected(); return; }
      if (e.code === 'Digit1') { sceneEditor.toggleAxisLock('X'); return; }
      if (e.code === 'Digit2') { sceneEditor.toggleAxisLock('Y'); return; }
      if (e.code === 'Digit3') { sceneEditor.toggleAxisLock('Z'); return; }
      if (e.code === 'KeyO') {
        state.showRef = !state.showRef;
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
        applyRefOverlay();
        return;
      }
    } else {
      if (e.code === 'KeyG') {
        state.viewMode = state.viewMode === 'single' ? 'grid9' : 'single';
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
        rebuildActiveMode();
        return;
      }
      if (e.code === 'KeyR') {
        state.showRef = !state.showRef;
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
        applyRefOverlay();
        return;
      }
      if (e.code === 'KeyN') {
        state.nextSeed();
        return;
      }
    }

    if (e.code === 'KeyE') {
      state.cameraMode = state.cameraMode === 'orbit' ? 'playerEye' : 'orbit';
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      const box = state.mode === 'scene' ? sceneEditor.getSceneBox() : new THREE.Box3().setFromObject(propRoot);
      frameCamera(box);
    } else if (e.code === 'KeyH') {
      state.showHuman = !state.showHuman;
      humanFigure.visible = state.showHuman;
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    } else if (e.code === 'KeyL' || e.code === 'F10') {
      e.preventDefault();
      state.lighting = state.lighting === 'basalt' ? 'review' : 'basalt';
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      applyLighting();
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
  refreshGround();
  toggleModeFolders();
  rebuildParamControllers();
  rebuildTemplateMetaGui();
  await rebuildActiveMode();
}

main();
