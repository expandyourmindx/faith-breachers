import { TICK_DT } from '../core/time.js';
import { applyCommand } from './commands.js';
import { movementSystem } from './systems/movement.js';

// Advances the sim by exactly one fixed tick. `commands` are the commands due
// this tick, applied in order before systems run. Events emitted during the
// tick stay queued on sim.bus until the caller flushes them.
export function stepSim(sim, commands) {
  sim.state.tick += 1;
  if (commands) {
    for (const cmd of commands) applyCommand(sim, cmd);
  }
  movementSystem(sim, TICK_DT);
}
