import GUI from 'lil-gui';
import { isPlainObject } from './schema.js';
import { exportSystemJson, isSaveToProjectSupported, saveSystemToProject } from './persist.js';

function injectPanelStyles() {
  if (document.getElementById('fb-dev-panel-styles')) return;
  const style = document.createElement('style');
  style.id = 'fb-dev-panel-styles';
  style.textContent = `
    .lil-gui .lil-controller.fb-modified {
      border-left: 3px solid #f59e0b;
      background: rgba(245, 158, 11, 0.08);
    }
    .lil-gui .lil-controller.fb-modified > .lil-name::after {
      content: " *";
      color: #f59e0b;
      font-weight: bold;
    }
    .fb-pending-bar {
      display: none;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      padding: 6px 8px;
      background: #2a2112;
      border-bottom: 1px solid #f59e0b;
      color: #fde68a;
      font-size: 11px;
    }
    .fb-pending-bar.visible {
      display: flex;
    }
    .fb-pending-badge {
      font-weight: 600;
      margin-right: auto;
    }
    .fb-pending-btn {
      background: #f59e0b;
      color: #111827;
      border: none;
      border-radius: 3px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .fb-pending-btn:hover {
      background: #fbbf24;
    }
  `;
  document.head.appendChild(style);
}

function isEntryNode(node) {
  return isPlainObject(node) && typeof node.path === 'string' && 'fileValue' in node;
}

export function createDevPanel(config, seedOptions = null) {
  injectPanelStyles();

  const gui = new GUI({ title: 'Config (` to toggle)', width: 340 });
  gui.hide();

  let seedCtrl = null;
  const seedState = {
    seed: seedOptions ? String(seedOptions.seed ?? '') : '',
    regenerate: () => config.triggerApply('regen'),
    newSeed: () => seedOptions?.onNewSeed?.(),
  };

  if (seedOptions) {
    const seedFolder = gui.addFolder('World Seed');
    seedCtrl = seedFolder.add(seedState, 'seed').name('seed').onFinishChange((val) => {
      const trimmed = String(val).trim();
      if (!trimmed) return;
      const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
      seedOptions.onSeedChange?.(parsed);
    });
    seedFolder.add(seedState, 'regenerate').name('Regenerate');
    seedFolder.add(seedState, 'newSeed').name('New Seed');
  }

  const pendingBar = document.createElement('div');
  pendingBar.className = 'fb-pending-bar';

  const pendingBadge = document.createElement('span');
  pendingBadge.className = 'fb-pending-badge';
  pendingBadge.textContent = 'Pending changes';

  const regenBtn = document.createElement('button');
  regenBtn.className = 'fb-pending-btn';
  regenBtn.textContent = 'Regenerate';
  regenBtn.addEventListener('click', () => config.triggerApply('regen'));

  const restartBtn = document.createElement('button');
  restartBtn.className = 'fb-pending-btn';
  restartBtn.textContent = 'Restart';
  restartBtn.addEventListener('click', () => config.triggerApply('restart'));

  pendingBar.append(pendingBadge, regenBtn, restartBtn);
  const childrenEl = gui.domElement.querySelector(':scope > .children');
  if (childrenEl) {
    gui.domElement.insertBefore(pendingBar, childrenEl);
  } else {
    gui.domElement.appendChild(pendingBar);
  }

  const controllerRecords = [];
  const saveSupported = isSaveToProjectSupported();

  function buildFolder(folder, node) {
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (isEntryNode(child)) {
        const proxy = { [key]: child.value };
        let ctrl;
        if (child.type === 'select') {
          ctrl = folder.add(proxy, key, child.options);
        } else if (child.type === 'color') {
          ctrl = folder.addColor(proxy, key);
        } else if (child.type === 'boolean') {
          ctrl = folder.add(proxy, key);
        } else {
          ctrl = folder.add(proxy, key, child.min, child.max, child.step);
        }

        const tooltip = `${child.description} [apply: ${child.apply}]`;
        ctrl.domElement.title = tooltip;

        ctrl.onChange((val) => {
          config.set(child.path, val);
        });

        controllerRecords.push({ entry: child, proxy, key, ctrl });
      } else if (isPlainObject(child)) {
        const subFolder = folder.addFolder(key);
        buildFolder(subFolder, child);
      }
    }
  }

  for (const [system, tree] of config.getTrees()) {
    const sysFolder = gui.addFolder(system);
    sysFolder.close();
    buildFolder(sysFolder, tree);

    const actions = {
      resetToFile: () => config.resetSystem(system),
      exportJson: () => exportSystemJson(system, config.serializeSystem(system)),
      saveToProject: async () => {
        try {
          await saveSystemToProject(system, config.serializeSystem(system));
          config.markSystemSaved(system);
        } catch (err) {
          if (err?.name !== 'AbortError') {
            console.error(`[config] Save to Project failed for "${system}":`, err);
            alert(err?.message || `Failed to save ${system}.json`);
          }
        }
      },
    };

    sysFolder.add(actions, 'resetToFile').name('Reset to file');
    sysFolder.add(actions, 'exportJson').name('Export');
    if (saveSupported) {
      sysFolder.add(actions, 'saveToProject').name('Save to Project');
    }

    if (system === 'atmosphere') {
      const presetChoices = [];
      for (const t of ['trench_badlands', 'impact_caldera', 'flooded_arc_mire', 'shattered_basalt_spires']) {
        presetChoices.push(`${t}.variant0`, `${t}.variant1`);
      }
      const copyState = {
        source: presetChoices[0],
        copyToActive: () => {
          const ovP = config.get('atmosphere.override.preset');
          const ovV = config.get('atmosphere.override.variant');
          const dstP = ovP && ovP !== 'auto' ? ovP : seedOptions?.getAtmosphere?.()?.preset ?? 'trench_badlands';
          const dstV = ovV && ovV !== 'auto' ? ovV : String(seedOptions?.getAtmosphere?.()?.variant ?? 0);
          const srcPrefix = `atmosphere.${copyState.source}.`;
          const dstPrefix = `atmosphere.${dstP}.variant${dstV}.`;
          const copyWalk = (node, p) => {
            for (const k of Object.keys(node)) {
              const v = node[k];
              if (v && typeof v === 'object' && 'path' in v) {
                if (v.path.startsWith(srcPrefix)) {
                  const sub = v.path.slice(srcPrefix.length);
                  config.set(dstPrefix + sub, config.get(v.path));
                }
              } else if (v && typeof v === 'object') {
                copyWalk(v, `${p}.${k}`);
              }
            }
          };
          copyWalk(tree, 'atmosphere');
        },
      };
      sysFolder.add(copyState, 'source', presetChoices).name('Copy From');
      sysFolder.add(copyState, 'copyToActive').name('Copy to Active Preset');
    }
  }

  function syncUI() {
    for (const rec of controllerRecords) {
      const current = config.get(rec.entry.path);
      if (rec.proxy[rec.key] !== current) {
        rec.proxy[rec.key] = current;
        rec.ctrl.updateDisplay();
      }
      rec.ctrl.domElement.classList.toggle('fb-modified', config.isModified(rec.entry.path));
    }

    const pending = config.getPendingApplies();
    const hasRegen = pending.has('regen');
    const hasRestart = pending.has('restart');
    pendingBar.classList.toggle('visible', hasRegen || hasRestart);
    regenBtn.style.display = hasRegen ? '' : 'none';
    restartBtn.style.display = hasRestart ? '' : 'none';
  }

  syncUI();
  config.onStateChange(syncUI);

  let visible = false;
  function toggle() {
    visible = !visible;
    if (visible) {
      gui.show();
    } else {
      gui.hide();
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      toggle();
    }
  });

  return {
    gui,
    toggle,
    syncUI,
    setSeed(val) {
      seedState.seed = String(val);
      seedCtrl?.updateDisplay();
    },
  };
}
