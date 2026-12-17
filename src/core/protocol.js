// Shared message vocabulary for commands (client -> host) and events
// (host -> clients). Plain strings so everything stays serializable.

export const CommandType = Object.freeze({
  MOVE: 'move', // payload { x: strafe -1..1, z: forward -1..1 }
  LOOK: 'look', // payload { yaw, pitch } in radians, absolute
  FIRE: 'fire',
  INTERACT: 'interact',
  // Host-issued only. Rejected when they arrive from a client transport,
  // except DEBUG_SPAWN from the host's own player.
  JOIN: 'join',
  LEAVE: 'leave',
  DEBUG_SPAWN: 'debugSpawn',
});

export const EventType = Object.freeze({
  ENTITY_SPAWNED: 'entitySpawned',
  ENTITY_REMOVED: 'entityRemoved',
  FIRED: 'fired',
  INTERACT: 'interact',
});

const KNOWN_COMMANDS = new Set(Object.values(CommandType));

export function isValidCommand(cmd) {
  return (
    cmd !== null &&
    typeof cmd === 'object' &&
    Number.isInteger(cmd.playerId) &&
    cmd.playerId >= 0 &&
    Number.isInteger(cmd.tick) &&
    KNOWN_COMMANDS.has(cmd.type)
  );
}
