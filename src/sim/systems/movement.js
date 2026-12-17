import { tuning } from '../util.js';

// Moves players from their latest move intent, relative to their yaw.
// Forward is -Z at yaw 0: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
export function movementSystem(sim, dt) {
  const { state } = sim;
  const speed = tuning(sim, 'player.moveSpeed');

  for (const playerId in state.players) {
    const entity = state.entities[state.players[playerId]];
    const input = state.inputs[playerId];
    if (!entity || !input) continue;

    let x = input.x;
    let z = input.z;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }

    const sin = Math.sin(entity.yaw);
    const cos = Math.cos(entity.yaw);
    entity.vel.x = (x * cos - z * sin) * speed;
    entity.vel.z = (-x * sin - z * cos) * speed;
    entity.pos.x += entity.vel.x * dt;
    entity.pos.z += entity.vel.z * dt;
    entity.pos.y = sim.world ? sim.world.heightAt(entity.pos.x, entity.pos.z) : 0;
  }
}
