import { generateWorld } from './world.js';

// Runs world generation off the main thread so the page never freezes.
self.onmessage = (e) => {
  const { id, seed, configValues } = e.data;
  const config = {
    get(path) {
      return configValues[path];
    },
  };
  const world = generateWorld({ config, seed });
  const transfer = [
    world.heights.buffer,
    world.hardness.buffer,
    world.lakeMask.buffer,
    world.riverMask.buffer,
  ];
  // Functions cannot be structured-cloned; the main thread re-attaches heightAt/isWater.
  const payload = {
    ...world,
    heightAt: undefined,
    isWater: undefined,
  };
  self.postMessage({ id, world: payload }, transfer);
};
