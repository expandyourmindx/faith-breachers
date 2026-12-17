import { createRng } from '../core/rng.js';
import { createEventBus } from '../core/events.js';
import { createState } from './state.js';
import { stepSim } from './tick.js';
import { takeSnapshot } from './snapshot.js';

// Host-authoritative simulation. Runs in the browser or headless in Node:
// no Three.js, DOM, window or localStorage. `config` is any object with
// get(path) returning the plain value.
export function createSim({ config, seed, world = null }) {
  if (!config || typeof config.get !== 'function') {
    throw new Error('createSim requires a config object with get(path).');
  }
  const rng = createRng(seed);
  const sim = {
    config,
    rng,
    world,
    bus: createEventBus(),
    state: createState(rng.seed),
    step(commands) {
      stepSim(sim, commands);
    },
    snapshot() {
      return takeSnapshot(sim.state);
    },
    setWorld(newWorld) {
      sim.world = newWorld;
      if (!newWorld?.spawn) return;
      for (const playerId in sim.state.players) {
        const entity = sim.state.entities[sim.state.players[playerId]];
        if (!entity) continue;
        entity.pos.x = newWorld.spawn.pos.x;
        entity.pos.y = newWorld.spawn.pos.y;
        entity.pos.z = newWorld.spawn.pos.z;
        entity.yaw = newWorld.spawn.yaw;
        entity.pitch = 0;
      }
    },
  };
  return sim;
}
