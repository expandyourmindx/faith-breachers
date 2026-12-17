// Compact, plain-object copy of all replicated state. Contains no references
// into sim state, so readers can never write back into the sim through it.
export function takeSnapshot(state) {
  const entities = [];
  for (const id in state.entities) {
    const e = state.entities[id];
    const s = {
      id: e.id,
      type: e.type,
      p: [e.pos.x, e.pos.y, e.pos.z],
      v: [e.vel.x, e.vel.y, e.vel.z],
      yaw: e.yaw,
      pitch: e.pitch,
      hp: e.health,
    };
    if (e.playerId !== undefined) s.pid = e.playerId;
    entities.push(s);
  }
  return { tick: state.tick, entities };
}
