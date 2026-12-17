import { spawnEntity, removeEntity } from '../entities.js';
import { tuning } from '../util.js';

export function getPlayerEntity(sim, playerId) {
  const id = sim.state.players[playerId];
  return id === undefined ? null : sim.state.entities[id] ?? null;
}

export function addPlayer(sim, playerId) {
  if (sim.state.players[playerId] !== undefined) return;
  const spacing = tuning(sim, 'player.spawnSpacing');
  const entity = spawnEntity(sim, 'player', {
    playerId,
    pos: { x: playerId * spacing, y: 0, z: 0 },
    health: tuning(sim, 'player.maxHealth'),
  });
  sim.state.players[playerId] = entity.id;
  sim.state.inputs[playerId] = { x: 0, z: 0 };
}

export function removePlayer(sim, playerId) {
  const id = sim.state.players[playerId];
  if (id === undefined) return;
  removeEntity(sim, id);
  delete sim.state.players[playerId];
  delete sim.state.inputs[playerId];
}
