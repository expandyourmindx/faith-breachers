import { CommandType } from '../core/protocol.js';

// A scripted command source standing in for a remote guest. It connects
// through the same transport as the real player and only sends commands.
export function createFakeGuest({ transport, session, config, playerId }) {
  let client = null;
  let yaw = 0;

  return {
    playerId,
    get active() {
      return client !== null;
    },
    start() {
      if (client) return;
      session.addGuest(playerId);
      client = transport.connect(playerId);
      yaw = 0;
      client.sendCommand(CommandType.MOVE, { x: 0, z: 1 });
    },
    stop() {
      if (!client) return;
      client.disconnect();
      client = null;
      session.removeGuest(playerId);
    },
    // Walk forward while turning at a constant rate: a circle.
    update(dtSec) {
      if (!client) return;
      const period = config.get('world.debug.fakeGuestCirclePeriod');
      yaw += (dtSec * Math.PI * 2) / period;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      client.sendCommand(CommandType.LOOK, { yaw, pitch: 0 });
    },
  };
}
