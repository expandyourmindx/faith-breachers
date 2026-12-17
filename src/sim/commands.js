import { CommandType, EventType, isValidCommand } from '../core/protocol.js';
import { addPlayer, removePlayer, getPlayerEntity } from './systems/players.js';
import { spawnDummy } from './systems/dummies.js';
import { emit, tuning, wrapAngle, clamp, finiteOr } from './util.js';

// Commands: { playerId, tick, type, payload }. Payloads are untrusted
// (they will arrive over the network later), so every field is sanitized.
export function applyCommand(sim, cmd) {
  if (!isValidCommand(cmd)) return;
  const payload = cmd.payload ?? {};

  switch (cmd.type) {
    case CommandType.JOIN:
      addPlayer(sim, cmd.playerId);
      return;
    case CommandType.LEAVE:
      removePlayer(sim, cmd.playerId);
      return;
    case CommandType.DEBUG_SPAWN:
      spawnDummy(sim);
      return;
  }

  const entity = getPlayerEntity(sim, cmd.playerId);
  if (!entity) return;

  switch (cmd.type) {
    case CommandType.MOVE: {
      sim.state.inputs[cmd.playerId] = {
        x: clamp(finiteOr(payload.x, 0), -1, 1),
        z: clamp(finiteOr(payload.z, 0), -1, 1),
      };
      break;
    }
    case CommandType.LOOK: {
      const limit = (tuning(sim, 'player.pitchLimit') * Math.PI) / 180;
      entity.yaw = wrapAngle(finiteOr(payload.yaw, entity.yaw));
      entity.pitch = clamp(finiteOr(payload.pitch, entity.pitch), -limit, limit);
      break;
    }
    case CommandType.FIRE:
      emit(sim, EventType.FIRED, {
        id: entity.id,
        playerId: cmd.playerId,
        pos: { ...entity.pos },
        yaw: entity.yaw,
        pitch: entity.pitch,
      });
      break;
    case CommandType.INTERACT:
      emit(sim, EventType.INTERACT, {
        id: entity.id,
        playerId: cmd.playerId,
        pos: { ...entity.pos },
      });
      break;
  }
}
