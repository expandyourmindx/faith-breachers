import { createIdCounter } from '../core/ids.js';

// All game state lives here as plain, serializable data.
// Later steps add enemies, gas, capture progress and drops.
export function createState(seed) {
  return {
    seed,
    tick: 0,
    ids: createIdCounter(1),
    entities: {}, // entity id -> entity (plain data, no functions or object refs)
    players: {}, // playerId -> entity id
    inputs: {}, // playerId -> { x, z } latest move intent (host-only, not replicated)
  };
}
