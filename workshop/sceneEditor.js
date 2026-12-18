import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createPropObject } from '../src/render/propFactory.js';
import { countObjectStats, createPropRng } from '../src/render/propGenerators.js';

export const VIGNETTE_FALLBACK_REFS = {
  field_grave: '/Reference Images/Prop References/Grave Sites.jpg',
  stairs_to_nowhere: '/Reference Images/Prop References/Stairs Leading somewhere.jpg',
  last_stand: '/Reference Images/Prop References/Hanging Tree.jpg',
};

export const EVENT_TYPES = [
  'sector_held',
  'sector_broke',
  'artillery_battery',
  'command_post',
  'support_line',
  'no_mans_land',
  'arctech_engagement',
  'cliff_landmark',
];

export const PLACEMENT_ZONES = [
  'any',
  'near_trench',
  'no_mans_land',
  'beside_path',
  'cliff_base',
  'high_ground',
  'clearing',
];

export function normalizePart(part, index = 0) {
  const rawOff = part.offset ?? [0, 0, 0];
  const offset = rawOff.length === 2 ? [rawOff[0], 0, rawOff[1]] : [rawOff[0] ?? 0, rawOff[1] ?? 0, rawOff[2] ?? 0];
  const rot = part.rot
    ? [part.rot[0] ?? 0, part.rot[1] ?? 0, part.rot[2] ?? 0]
    : [0, part.yaw ?? 0, 0];
  const scale = Array.isArray(part.scale)
    ? [part.scale[0] ?? 1, part.scale[1] ?? 1, part.scale[2] ?? 1]
    : [part.scale ?? 1, part.scale ?? 1, part.scale ?? 1];
  return {
    name: part.name ?? `${part.propId}_${index + 1}`,
    propId: part.propId,
    offset,
    rot,
    scale,
    seed: part.seed ?? 1,
    params: part.params ? structuredClone(part.params) : null,
    hidden: Boolean(part.hidden),
    variation: {
      posJitter: part.variation?.posJitter ?? 0.25,
      rotJitterDeg: part.variation?.rotJitterDeg ?? 10,
      scaleMin: part.variation?.scaleMin ?? 0.9,
      scaleMax: part.variation?.scaleMax ?? 1.1,
      omitChance: part.variation?.omitChance ?? 0,
    },
  };
}

export function serializePartForManifest(p) {
  const isUniformScale = Math.abs(p.scale[0] - p.scale[1]) < 0.001 && Math.abs(p.scale[1] - p.scale[2]) < 0.001;
  const out = {
    name: p.name,
    propId: p.propId,
    offset: p.offset.map((v) => Number(v.toFixed(3))),
    yaw: Number(p.rot[1].toFixed(3)),
    rot: p.rot.map((v) => Number(v.toFixed(3))),
    scale: isUniformScale ? Number(p.scale[0].toFixed(3)) : p.scale.map((v) => Number(v.toFixed(3))),
    seed: p.seed,
  };
  if (p.params && Object.keys(p.params).length > 0) out.params = p.params;
  if (p.hidden) out.hidden = true;
  out.variation = {
    posJitter: Number(p.variation.posJitter.toFixed(3)),
    rotJitterDeg: Number(p.variation.rotJitterDeg.toFixed(2)),
    scaleMin: Number(p.variation.scaleMin.toFixed(3)),
    scaleMax: Number(p.variation.scaleMax.toFixed(3)),
    omitChance: Number(p.variation.omitChance.toFixed(3)),
  };
  return out;
}

export function createSceneEditor({
  scene,
  camera,
  renderer,
  orbitControls,
  propsById,
  tierBudgets,
  groundHeightAt,
  onStatsChange,
  onSelectionChange,
  onOutlinerChange,
  onTemplateChange,
}) {
  const sceneGroup = new THREE.Group();
  sceneGroup.visible = false;
  scene.add(sceneGroup);

  const piecesGroup = new THREE.Group();
  sceneGroup.add(piecesGroup);

  // Origin ring + Forward arrow (+Z)
  const originRing = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.58, 16),
    new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide, depthTest: false })
  );
  originRing.rotation.x = -Math.PI / 2;
  originRing.position.y = 0.05;
  const forwardArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.25, 0), 3.5, 0x34d399, 0.7, 0.4);
  sceneGroup.add(originRing, forwardArrow);

  const transformControls = new TransformControls(camera, renderer.domElement);
  transformControls.setSize(0.85);
  const gizmoHelper = transformControls.getHelper();
  gizmoHelper.visible = false;
  scene.add(gizmoHelper);

  let active = false;
  let snapToGround = true;
  let previewMode = false;
  let previewSeed = 1;
  let template = null;
  let parts = [];
  let selectedIdx = -1;
  const meshNodes = []; // parallel to parts
  const undoStack = [];
  const redoStack = [];
  let dragStartSnapshot = null;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function captureSnapshot() {
    return {
      templateMeta: template
        ? {
            id: template.id,
            label: template.label,
            eventType: template.eventType,
            era: template.era ?? 'WW1',
            allowedBiomes: [...(template.allowedBiomes ?? ['all'])],
            tier: template.tier ?? 'building',
            footprintRadius: template.footprintRadius ?? 6,
            maxSlope: template.maxSlope ?? 0.35,
            placementZone: template.placementZone ?? 'any',
            minSpacing: template.minSpacing ?? 24,
          }
        : null,
      parts: structuredClone(parts),
      selectedIdx,
    };
  }

  function pushUndo(prevSnapshot = null) {
    undoStack.push(prevSnapshot ?? captureSnapshot());
    if (undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
  }

  async function restoreSnapshot(snap) {
    if (!snap) return;
    if (snap.templateMeta && template) {
      Object.assign(template, snap.templateMeta);
      onTemplateChange?.();
    }
    parts = structuredClone(snap.parts);
    selectedIdx = Math.min(snap.selectedIdx, parts.length - 1);
    syncTemplateParts();
    await rebuildMeshes();
    selectIndex(selectedIdx);
  }

  async function undo() {
    if (!undoStack.length) return false;
    redoStack.push(captureSnapshot());
    const snap = undoStack.pop();
    await restoreSnapshot(snap);
    return true;
  }

  async function redo() {
    if (!redoStack.length) return false;
    undoStack.push(captureSnapshot());
    const snap = redoStack.pop();
    await restoreSnapshot(snap);
    return true;
  }

  function syncTemplateParts() {
    if (!template) return;
    template.parts = parts.map(serializePartForManifest);
  }

  function updateOriginMarkers() {
    const oy = groundHeightAt(0, 0);
    originRing.position.y = oy + 0.05;
    forwardArrow.position.set(0, oy + 0.25, 0);
  }

  async function rebuildMeshes() {
    transformControls.detach();
    while (piecesGroup.children.length) {
      const c = piecesGroup.children[0];
      piecesGroup.remove(c);
    }
    meshNodes.length = 0;
    updateOriginMarkers();

    const rng = previewMode ? createPropRng(previewSeed * 97) : null;
    let totalTris = 0;
    let totalCalls = 0;

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const entry = propsById.get(p.propId);
      if (!entry) {
        meshNodes.push(null);
        continue;
      }

      let omitted = false;
      let ox = p.offset[0];
      let oy = p.offset[1];
      let oz = p.offset[2];
      let rx = p.rot[0];
      let ry = p.rot[1];
      let rz = p.rot[2];
      let sx = p.scale[0];
      let sy = p.scale[1];
      let sz = p.scale[2];
      let vSeed = p.seed;

      if (previewMode && rng) {
        if (rng.chance(p.variation.omitChance)) omitted = true;
        ox += rng.range(-p.variation.posJitter, p.variation.posJitter);
        oz += rng.range(-p.variation.posJitter, p.variation.posJitter);
        const rj = (p.variation.rotJitterDeg * Math.PI) / 180;
        ry += rng.range(-rj, rj);
        const sMul = rng.range(p.variation.scaleMin, p.variation.scaleMax);
        sx *= sMul;
        sy *= sMul;
        sz *= sMul;
        vSeed = p.seed + rng.int(0, 999);
      }

      const obj = await createPropObject(entry, {
        seed: vSeed,
        lod: 'full',
        paramOverrides: p.params,
      });
      obj.userData.partIndex = i;
      const groundY = groundHeightAt(ox, oz);
      obj.position.set(ox, oy + (previewMode ? groundY - groundHeightAt(p.offset[0], p.offset[2]) : 0), oz);
      obj.rotation.set(rx, ry, rz, 'YXZ');
      obj.scale.set(sx, sy, sz);
      obj.visible = !p.hidden && !omitted;
      piecesGroup.add(obj);
      meshNodes.push(obj);

      if (obj.visible) {
        const st = countObjectStats(obj);
        totalTris += st.triangles;
        totalCalls += st.drawCalls;
      }
    }

    if (selectedIdx >= 0 && meshNodes[selectedIdx] && active && !previewMode) {
      transformControls.attach(meshNodes[selectedIdx]);
      gizmoHelper.visible = true;
    } else {
      gizmoHelper.visible = false;
    }

    const tier = template?.tier ?? 'building';
    const budget = tierBudgets?.[tier]?.full ?? 1500;
    onStatsChange?.({ triangles: totalTris, drawCalls: totalCalls, budget, tier });
    onOutlinerChange?.(parts, selectedIdx);
  }

  function selectIndex(idx) {
    selectedIdx = idx >= 0 && idx < parts.length ? idx : -1;
    if (selectedIdx >= 0 && meshNodes[selectedIdx] && active && !previewMode) {
      transformControls.attach(meshNodes[selectedIdx]);
      gizmoHelper.visible = true;
    } else {
      transformControls.detach();
      gizmoHelper.visible = false;
    }
    onOutlinerChange?.(parts, selectedIdx);
    onSelectionChange?.(selectedIdx >= 0 ? parts[selectedIdx] : null, selectedIdx);
  }

  transformControls.addEventListener('dragging-changed', (e) => {
    orbitControls.enabled = !e.value;
    if (e.value) {
      dragStartSnapshot = captureSnapshot();
    } else if (dragStartSnapshot && selectedIdx >= 0 && meshNodes[selectedIdx]) {
      const node = meshNodes[selectedIdx];
      const p = parts[selectedIdx];
      if (snapToGround && transformControls.getMode() === 'translate') {
        node.position.y = groundHeightAt(node.position.x, node.position.z);
      }
      p.offset = [node.position.x, node.position.y, node.position.z];
      p.rot = [node.rotation.x, node.rotation.y, node.rotation.z];
      p.scale = [node.scale.x, node.scale.y, node.scale.z];
      syncTemplateParts();
      pushUndo(dragStartSnapshot);
      dragStartSnapshot = null;
      onSelectionChange?.(p, selectedIdx);
      onOutlinerChange?.(parts, selectedIdx);
    }
  });

  // Viewport click selection
  let downPos = { x: 0, y: 0 };
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPos = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!active || e.button !== 0 || transformControls.dragging) return;
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(piecesGroup.children, true);
    if (hits.length > 0) {
      let cur = hits[0].object;
      while (cur && cur.userData?.partIndex === undefined) cur = cur.parent;
      if (cur && cur.userData?.partIndex !== undefined) {
        selectIndex(cur.userData.partIndex);
      }
    } else {
      selectIndex(-1);
    }
  });

  return {
    setActive(val) {
      active = Boolean(val);
      sceneGroup.visible = active;
      if (!active) {
        transformControls.detach();
        gizmoHelper.visible = false;
      } else if (selectedIdx >= 0 && meshNodes[selectedIdx] && !previewMode) {
        transformControls.attach(meshNodes[selectedIdx]);
        gizmoHelper.visible = true;
      }
    },
    isActive: () => active,
    setSnapToGround(val) {
      snapToGround = Boolean(val);
    },
    getSnapToGround: () => snapToGround,
    async loadTemplate(tpl) {
      template = tpl;
      undoStack.length = 0;
      redoStack.length = 0;
      parts = (tpl?.parts ?? []).map((p, i) => normalizePart(p, i));
      selectedIdx = parts.length > 0 ? 0 : -1;
      previewMode = false;
      await rebuildMeshes();
    },
    getTemplate: () => template,
    getParts: () => parts,
    getSelectedPart: () => (selectedIdx >= 0 ? parts[selectedIdx] : null),
    getSelectedIndex: () => selectedIdx,
    selectIndex,
    async addProp(propId) {
      if (!propsById.has(propId)) return;
      pushUndo();
      const idx = parts.length;
      const x = (idx % 3 - 1) * 0.5;
      const z = 0;
      const y = snapToGround ? groundHeightAt(x, z) : 0;
      parts.push(
        normalizePart(
          {
            name: `${propId}_${idx + 1}`,
            propId,
            offset: [x, y, z],
            rot: [0, 0, 0],
            scale: 1,
            seed: 1,
          },
          idx
        )
      );
      selectedIdx = parts.length - 1;
      syncTemplateParts();
      await rebuildMeshes();
    },
    async deleteSelected() {
      if (selectedIdx < 0 || selectedIdx >= parts.length) return;
      pushUndo();
      parts.splice(selectedIdx, 1);
      selectedIdx = Math.min(selectedIdx, parts.length - 1);
      syncTemplateParts();
      await rebuildMeshes();
    },
    async duplicateSelected() {
      if (selectedIdx < 0 || selectedIdx >= parts.length) return;
      pushUndo();
      const copy = structuredClone(parts[selectedIdx]);
      copy.name = `${copy.name}_copy`;
      copy.offset[0] += 1.2;
      if (snapToGround) copy.offset[1] = groundHeightAt(copy.offset[0], copy.offset[2]);
      parts.push(copy);
      selectedIdx = parts.length - 1;
      syncTemplateParts();
      await rebuildMeshes();
    },
    async toggleHide(idx) {
      if (idx < 0 || idx >= parts.length) return;
      pushUndo();
      parts[idx].hidden = !parts[idx].hidden;
      syncTemplateParts();
      await rebuildMeshes();
    },
    async renamePart(idx, newName) {
      if (idx < 0 || idx >= parts.length || !newName?.trim()) return;
      pushUndo();
      parts[idx].name = newName.trim();
      syncTemplateParts();
      onOutlinerChange?.(parts, selectedIdx);
    },
    async updateSelectedFromInspector(recordUndo = true) {
      if (selectedIdx < 0) return;
      if (recordUndo) pushUndo();
      syncTemplateParts();
      await rebuildMeshes();
    },
    pushUndoSnapshot: () => pushUndo(),
    syncTemplateParts,
    setTransformMode(mode) {
      transformControls.setMode(mode);
    },
    toggleAxisLock(axis) {
      const cur = transformControls.axis;
      transformControls.axis = cur === axis ? null : axis;
    },
    async previewVariation(seed = null) {
      previewMode = true;
      previewSeed = seed ?? previewSeed + 1;
      await rebuildMeshes();
    },
    async resetPreview() {
      previewMode = false;
      await rebuildMeshes();
    },
    isPreviewMode: () => previewMode,
    undo,
    redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    rebuildMeshes,
    getSceneBox() {
      const box = new THREE.Box3();
      if (piecesGroup.children.length > 0) box.setFromObject(piecesGroup);
      else box.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 3, 4));
      return box;
    },
  };
}
