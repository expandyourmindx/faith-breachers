import { spawnEntity } from '../entities.js';
import { tuning } from '../util.js';

// Spawns a static debug dummy at a position drawn from the "spawns" stream.
export function spawnDummy(sim) {
  const spawns = sim.rng.stream('spawns');
  const radius = tuning(sim, 'world.debug.dummySpawnRadius');
  const angle = spawns.range(0, Math.PI * 2);
  const dist = radius * Math.sqrt(spawns.next()); // uniform over the disk
  return spawnEntity(sim, 'dummy', {
    pos: { x: Math.cos(angle) * dist, y: 0, z: Math.sin(angle) * dist },
    yaw: spawns.range(-Math.PI, Math.PI),
    health: tuning(sim, 'world.debug.dummyHealth'),
  });
}
