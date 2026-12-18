import { generateWorld } from './world.js';

// Runs world generation off the main thread so the page never freezes.
self.onmessage = (e) => {
  const { id, seed, configValues, propsManifest, vignettesManifest, debugForceVignette = null } = e.data;
  const config = {
    get(path) {
      return configValues[path];
    },
  };
  const world = generateWorld({ config, seed, propsManifest, vignettesManifest, debugForceVignette });
  const transfer = [
    world.heights.buffer,
    world.hardness.buffer,
    world.eroded.buffer,
    world.deposited.buffer,
    world.talus.buffer,
    world.stratumIdx.buffer,
    world.flowAcc.buffer,
    world.materialWeights.buffer,
    world.slopes.buffer,
    world.lakeMask.buffer,
    world.riverMask.buffer,
  ];
  // Functions cannot be structured-cloned; the main thread re-attaches queries.
  const payload = {
    ...world,
    heightAt: undefined,
    isWater: undefined,
    materialAt: undefined,
  };
  self.postMessage({ id, world: payload }, transfer);
};
