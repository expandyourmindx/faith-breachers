import { TICK_DT, TICK_RATE } from '../core/time.js';
import { CommandType, isValidCommand } from '../core/protocol.js';
import { SNAPSHOT_RATE, MAX_TICKS_PER_FRAME } from './constants.js';

export const HOST_PLAYER_ID = 0;

// Host session: owns the sim, runs the fixed timestep, applies queued
// commands from the transport, and sends events and snapshots back out.
// Single player is a host session with zero guests.
export function createHostSession({ sim, transport }) {
  const queue = [];
  const ticksPerSnapshot = Math.round(TICK_RATE / SNAPSHOT_RATE);
  let accumulator = 0;
  let prevFrame = sim.snapshot();
  let curFrame = prevFrame;

  function enqueueHostCommand(type, playerId, payload = null) {
    queue.push({ playerId, tick: sim.state.tick + 1, type, payload });
  }

  transport.host.onCommand((cmd) => {
    if (!isValidCommand(cmd)) return;
    if (cmd.type === CommandType.JOIN || cmd.type === CommandType.LEAVE) return;
    if (cmd.type === CommandType.DEBUG_SPAWN && cmd.playerId !== HOST_PLAYER_ID) return;
    queue.push(cmd);
  });

  function tick() {
    const next = sim.state.tick + 1;
    const due = [];
    let keep = 0;
    for (const cmd of queue) {
      if (cmd.tick <= next) due.push(cmd);
      else queue[keep++] = cmd;
    }
    queue.length = keep;

    sim.step(due);
    const events = sim.bus.flush();
    transport.host.sendEvents(sim.state.tick, events);

    prevFrame = curFrame;
    curFrame = sim.snapshot();
    if (sim.state.tick % ticksPerSnapshot === 0) {
      transport.host.sendSnapshot(curFrame);
    }
  }

  const session = {
    hostPlayerId: HOST_PLAYER_ID,
    guests: [],
    get tick() {
      return sim.state.tick;
    },
    // Fraction of a tick elapsed since the last step, for render interpolation.
    get alpha() {
      return accumulator / TICK_DT;
    },
    // Last two per-tick frames straight from the host sim ("live" rendering).
    get liveFrames() {
      return [prevFrame, curFrame];
    },
    addGuest(playerId) {
      if (playerId === HOST_PLAYER_ID || session.guests.includes(playerId)) return;
      session.guests.push(playerId);
      enqueueHostCommand(CommandType.JOIN, playerId);
    },
    removeGuest(playerId) {
      const i = session.guests.indexOf(playerId);
      if (i === -1) return;
      session.guests.splice(i, 1);
      enqueueHostCommand(CommandType.LEAVE, playerId);
    },
    update(dtSec) {
      accumulator += dtSec;
      let steps = 0;
      while (accumulator >= TICK_DT && steps < MAX_TICKS_PER_FRAME) {
        tick();
        accumulator -= TICK_DT;
        steps++;
      }
      if (accumulator >= TICK_DT) accumulator = 0;
    },
  };

  enqueueHostCommand(CommandType.JOIN, HOST_PLAYER_ID);
  return session;
}
