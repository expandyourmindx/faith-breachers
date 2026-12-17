import { CommandType } from '../core/protocol.js';
import { createFakeGuest } from './fakeGuest.js';
import { findPlayer } from '../render/renderState.js';

// Debug keys are function keys with no default browser action in Chrome/Edge.
export const DEBUG_KEYS = Object.freeze({
  overlay: 'F2',
  spawnDummy: 'F4',
  fakeGuest: 'F8',
  snapshots: 'F9',
});

const EVENT_LOG_SIZE = 10;
const SPEED_WINDOW = 30;
const FPS_WINDOW_SEC = 0.5;
const FAKE_GUEST_PLAYER_ID = 1;
const MOVING_THRESHOLD = 0.1;

function fmt(n, digits = 2) {
  return Number.isFinite(n) ? n.toFixed(digits) : '-';
}

function describeEvent(ev) {
  const parts = [`t${ev.tick}`, ev.type];
  if (ev.id !== undefined) parts.push(`id=${ev.id}`);
  if (ev.entityType) parts.push(ev.entityType);
  if (ev.playerId !== undefined) parts.push(`player=${ev.playerId}`);
  return parts.join(' ');
}

export function createDebugTools({ client, session, transport, config, seed }) {
  const el = document.createElement('pre');
  el.style.cssText =
    'position:fixed;top:8px;left:8px;margin:0;padding:8px 10px;z-index:10;pointer-events:none;' +
    'font:11px/1.45 monospace;color:#d6e6f5;background:rgba(0,0,0,0.6);border-radius:4px;white-space:pre;';
  document.body.appendChild(el);

  const fakeGuest = createFakeGuest({ transport, session, config, playerId: FAKE_GUEST_PLAYER_ID });
  const eventLog = [];
  const speeds = [];
  let overlayVisible = true;
  let renderFromSnapshots = false;
  let fps = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  let lastLocalPos = null;

  client.onEvents((tick, events) => {
    for (const ev of events) {
      eventLog.push(describeEvent(ev));
      if (eventLog.length > EVENT_LOG_SIZE) eventLog.shift();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    switch (e.code) {
      case DEBUG_KEYS.overlay:
        overlayVisible = !overlayVisible;
        el.style.display = overlayVisible ? '' : 'none';
        break;
      case DEBUG_KEYS.spawnDummy:
        client.sendCommand(CommandType.DEBUG_SPAWN);
        break;
      case DEBUG_KEYS.fakeGuest:
        if (fakeGuest.active) fakeGuest.stop();
        else fakeGuest.start();
        break;
      case DEBUG_KEYS.snapshots:
        renderFromSnapshots = !renderFromSnapshots;
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  return {
    get renderFromSnapshots() {
      return renderFromSnapshots;
    },

    update(dtSec) {
      fakeGuest.update(dtSec);
    },

    draw(renderState, dtSec, frameMs) {
      fpsFrames++;
      fpsTime += dtSec;
      if (fpsTime >= FPS_WINDOW_SEC) {
        fps = fpsFrames / fpsTime;
        fpsFrames = 0;
        fpsTime = 0;
      }

      // Rendered speed of the local player, frame to frame. Stair-stepping
      // (un-interpolated snapshots) shows up as a wide min/max spread.
      const local = findPlayer(renderState, client.playerId);
      if (local && lastLocalPos && dtSec > 0) {
        speeds.push(Math.hypot(local.x - lastLocalPos.x, local.z - lastLocalPos.z) / dtSec);
        if (speeds.length > SPEED_WINDOW) speeds.shift();
      }
      lastLocalPos = local ? { x: local.x, z: local.z } : null;

      if (!overlayVisible) return;

      const avg = speeds.reduce((s, v) => s + v, 0) / (speeds.length || 1);
      const speedLine =
        avg > MOVING_THRESHOLD
          ? `${fmt(Math.min(...speeds))} / ${fmt(avg)} / ${fmt(Math.max(...speeds))}`
          : 'idle';
      const lines = [
        `FAITH BREACHERS debug          seed ${seed}`,
        `tick ${client.serverTick}   render tick ${fmt(renderState.tick, 1)}   entities ${renderState.entities.size}`,
        `fps ${fmt(fps, 0)}   frame cpu ${fmt(frameMs)} ms`,
        `render: ${renderFromSnapshots ? 'SNAPSHOTS 15/s interpolated' : 'live sim'}   guests: [${session.guests.join(', ')}]`,
        local
          ? `you (id ${local.id}): x ${fmt(local.x)} z ${fmt(local.z)} yaw ${fmt((local.yaw * 180) / Math.PI, 1)}deg speed ${fmt(Math.hypot(local.vx, local.vz))}`
          : 'you: (not spawned)',
        `rendered speed min/avg/max (${SPEED_WINDOW}f): ${speedLine}`,
        '',
        `${DEBUG_KEYS.overlay} overlay  ${DEBUG_KEYS.spawnDummy} spawn dummy  ${DEBUG_KEYS.fakeGuest} fake guest [${fakeGuest.active ? 'on' : 'off'}]  ${DEBUG_KEYS.snapshots} snapshots [${renderFromSnapshots ? 'on' : 'off'}]`,
        '',
        'last events:',
        ...(eventLog.length ? eventLog.map((s) => `  ${s}`) : ['  (none)']),
      ];
      el.textContent = lines.join('\n');
    },
  };
}
