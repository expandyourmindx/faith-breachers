import { createRng } from '../core/rng.js';
import { createEventBus } from '../core/events.js';
import { createState } from './state.js';
import { stepSim } from './tick.js';
import { takeSnapshot } from './snapshot.js';

// Host-authoritative simulation. Runs in the browser or headless in Node:
// no Three.js, DOM, window or localStorage. `config` is any object with
// get(path) returning the plain value.
export function createSim({ config, seed }) {
  if (!config || typeof config.get !== 'function') {
    throw new Error('createSim requires a config object with get(path).');
  }
  const rng = createRng(seed);
  const sim = {
    config,
    rng,
    bus: createEventBus(),
    state: createState(rng.seed),
    step(commands) {
      stepSim(sim, commands);
    },
    snapshot() {
      return takeSnapshot(sim.state);
    },
  };
  return sim;
}
