// Render-side state rebuilt from snapshots. The renderer only ever reads this;
// it holds copies, so nothing here can reach back into the sim.

export function createRenderState() {
  return { tick: 0, entities: new Map() };
}

export function applySnapshot(renderState, snapshot) {
  renderState.tick = snapshot.tick;
  const seen = new Set();
  for (const e of snapshot.entities) {
    let r = renderState.entities.get(e.id);
    if (!r) {
      r = { id: e.id, type: e.type, playerId: e.pid ?? null };
      renderState.entities.set(e.id, r);
    }
    r.x = e.p[0];
    r.y = e.p[1];
    r.z = e.p[2];
    r.vx = e.v[0];
    r.vz = e.v[2];
    r.yaw = e.yaw;
    r.pitch = e.pitch;
    r.health = e.hp;
    seen.add(e.id);
  }
  for (const id of renderState.entities.keys()) {
    if (!seen.has(id)) renderState.entities.delete(id);
  }
  return renderState;
}

export function findPlayer(renderState, playerId) {
  for (const r of renderState.entities.values()) {
    if (r.type === 'player' && r.playerId === playerId) return r;
  }
  return null;
}
