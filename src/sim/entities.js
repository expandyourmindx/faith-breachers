import { allocateId } from '../core/ids.js';
import { EventType } from '../core/protocol.js';
import { emit } from './util.js';

function vec(v) {
  return { x: v?.x ?? 0, y: v?.y ?? 0, z: v?.z ?? 0 };
}

// Entities are plain data. Never store functions or object references here.
export function spawnEntity(sim, type, fields = {}) {
  const id = allocateId(sim.state.ids);
  const entity = {
    id,
    type,
    pos: vec(fields.pos),
    vel: vec(fields.vel),
    yaw: fields.yaw ?? 0,
    pitch: fields.pitch ?? 0,
    health: fields.health ?? 0,
  };
  if (fields.playerId !== undefined) entity.playerId = fields.playerId;

  sim.state.entities[id] = entity;
  emit(sim, EventType.ENTITY_SPAWNED, {
    id,
    entityType: type,
    playerId: entity.playerId,
    pos: { ...entity.pos },
  });
  return entity;
}

export function removeEntity(sim, id) {
  const entity = sim.state.entities[id];
  if (!entity) return;
  delete sim.state.entities[id];
  emit(sim, EventType.ENTITY_REMOVED, { id, entityType: entity.type, playerId: entity.playerId });
}
