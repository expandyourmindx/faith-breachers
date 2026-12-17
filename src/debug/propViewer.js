import { createPropObject } from '../render/propFactory.js';

export function attachPropViewer({ gui, manifest, renderer }) {
  const folder = gui.addFolder('Prop Viewer');
  folder.close();

  const eras = ['all', ...new Set(manifest.map((p) => p.era))];
  const types = ['all', ...new Set(manifest.map((p) => p.type))];
  const byId = new Map(manifest.map((p) => [p.id, p]));

  const state = {
    era: 'all',
    type: 'all',
    prop: '(none - world)',
  };

  let propCtrl = null;

  function filteredIds() {
    return manifest
      .filter((p) => (state.era === 'all' || p.era === state.era) && (state.type === 'all' || p.type === state.type))
      .map((p) => p.id);
  }

  async function selectProp(id) {
    if (id === '(none - world)' || !byId.has(id)) {
      renderer.setSoloProp(null);
      return;
    }
    const obj = await createPropObject(byId.get(id));
    renderer.setSoloProp(obj);
  }

  function rebuildPropDropdown() {
    if (propCtrl) propCtrl.destroy();
    const choices = ['(none - world)', ...filteredIds()];
    if (!choices.includes(state.prop)) state.prop = choices[0];
    propCtrl = folder.add(state, 'prop', choices).name('selected').onChange(selectProp);
  }

  folder.add(state, 'era', eras).onChange(rebuildPropDropdown);
  folder.add(state, 'type', types).onChange(rebuildPropDropdown);
  rebuildPropDropdown();
}
