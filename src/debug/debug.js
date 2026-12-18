import { CommandType } from '../core/protocol.js';
import { createFakeGuest } from './fakeGuest.js';
import { createFreeFly } from './freeFly.js';
import { createDebugMap } from './debugMap.js';
import { createDebugLabels } from './debugLabels.js';
import { findPlayer } from '../render/renderState.js';

// Debug keys are function keys with no default browser action in Chrome/Edge.
export const DEBUG_KEYS = Object.freeze({
  overlay: 'F2',
  labels: 'F3',
  spawnDummy: 'F4',
  freeFly: 'F6',
  debugMap: 'F7',
  fakeGuest: 'F8',
  snapshots: 'F9',
  reviewLight: 'F10',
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

export function createDebugTools({ client, session, transport, config, seed, element, input, renderer }) {
  const el = document.createElement('pre');
  el.style.cssText =
    'position:fixed;top:8px;left:8px;margin:0;padding:8px 10px;z-index:10;pointer-events:none;' +
    'font:11px/1.45 monospace;color:#d6e6f5;background:rgba(0,0,0,0.6);border-radius:4px;white-space:pre;';
  document.body.appendChild(el);

  const fakeGuest = createFakeGuest({ transport, session, config, playerId: FAKE_GUEST_PLAYER_ID });
  const freeFly = createFreeFly({ element, config });
  const debugMap = createDebugMap();
  const debugLabels = createDebugLabels();
  const eventLog = [];
  const speeds = [];
  let overlayVisible = true;
  let renderFromSnapshots = false;
  let currentSeed = seed;
  let currentWorld = null;
  let lastLocal = null;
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
      case DEBUG_KEYS.labels:
        debugLabels.toggle();
        break;
      case DEBUG_KEYS.reviewLight:
        renderer.setReviewLight(!renderer.getReviewLight());
        break;
      case DEBUG_KEYS.spawnDummy:
        client.sendCommand(CommandType.DEBUG_SPAWN);
        break;
      case DEBUG_KEYS.freeFly: {
        const next = !freeFly.active;
        const view = input.getView();
        const initial = lastLocal
          ? {
              x: lastLocal.x,
              y: lastLocal.y + (config.get('player.eyeHeight') ?? 1.6),
              z: lastLocal.z,
              yaw: view.yaw,
              pitch: view.pitch,
            }
          : null;
        freeFly.setActive(next, initial);
        input.setDisabled(next);
        break;
      }
      case DEBUG_KEYS.debugMap:
        debugMap.cycleMode();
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

    setWorld(world, newSeed) {
      currentWorld = world;
      if (newSeed !== undefined) currentSeed = newSeed;
    },

    update(dtSec) {
      fakeGuest.update(dtSec);
      return freeFly.update(dtSec);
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
      lastLocal = local;
      if (local && lastLocalPos && dtSec > 0) {
        speeds.push(Math.hypot(local.x - lastLocalPos.x, local.z - lastLocalPos.z) / dtSec);
        if (speeds.length > SPEED_WINDOW) speeds.shift();
      }
      lastLocalPos = local ? { x: local.x, z: local.z } : null;

      debugMap.draw(currentWorld, local ? { x: local.x, z: local.z } : null);
      debugLabels.draw(currentWorld, renderer);

      if (!overlayVisible) return;

      const avg = speeds.reduce((s, v) => s + v, 0) / (speeds.length || 1);
      const speedLine =
        avg > MOVING_THRESHOLD
          ? `${fmt(Math.min(...speeds))} / ${fmt(avg)} / ${fmt(Math.max(...speeds))}`
          : 'idle';
      const info = renderer.getInfo();
      const inWater = local && currentWorld ? currentWorld.isWater(local.x, local.z) : false;
      const m = currentWorld?.metrics;
      const ovP = config.get('atmosphere.override.preset');
      const ovV = config.get('atmosphere.override.variant');
      const atmP = ovP && ovP !== 'auto' ? ovP : m?.atmospherePreset ?? '';
      const atmV = ovV && ovV !== 'auto' ? ovV : m?.atmosphereVariant ?? 0;
      const geoLine = m
        ? `geo: v${m.variant} atm ${atmP}.v${atmV} chk ${m.checksumHex} | water ${(m.waterPct * 100).toFixed(1)}% (L:${m.lakeCount} R:${m.riverCount} WF:${m.waterfallCount}) | walk ${((m.walkableTotalPct ?? m.walkablePct) * 100).toFixed(1)}% (land ${((m.walkableLandPct ?? m.walkablePct) * 100).toFixed(1)}%) | gen ${m.timings.totalMs.toFixed(0)}ms`
        : '';
      const sb = m?.siteBreakdown;
      const siteLine = sb
        ? `site: score ${sb.total.toFixed(2)} [prom ${sb.obeliskProminence.toFixed(2)} hold ${sb.holdoutWalkable.toFixed(2)} walk ${sb.ringWalkable.toFixed(2)} elev ${sb.elevationVariety.toFixed(2)} wat ${sb.waterBalance.toFixed(2)} bnd ${sb.boundaryDrama.toFixed(2)} chk ${sb.chokepointScore.toFixed(2)}] | route ${m.routeLength.toFixed(0)}u (${m.routeTimeSec.toFixed(1)}s / ${m.firstWaveSeconds.toFixed(0)}s ${m.timingOk ? 'OK' : 'SLOW'}) | obVis:${m.obeliskVisible ? 'Y' : 'N'} cp:${m.chokepointCount}`
        : '';
      const logLine = currentWorld?.battleLog ? `battle: ${currentWorld.battleLog}` : '';
      const lines = [
        `FAITH BREACHERS debug          seed ${currentSeed}   ${currentWorld?.topology ?? ''}`,
        geoLine,
        siteLine,
        ...(logLine ? [logLine] : []),
        `tick ${client.serverTick}   render tick ${fmt(renderState.tick, 1)}   entities ${renderState.entities.size}`,
        `fps ${fmt(fps, 0)}   frame cpu ${fmt(frameMs)} ms   calls ${info.calls}   tris ${info.triangles}`,
        `render: ${renderFromSnapshots ? 'SNAPSHOTS 15/s interpolated' : 'live sim'}   freeFly [${freeFly.active ? 'on' : 'off'}]   map [${debugMap.mode}]   labels [${debugLabels.enabled ? 'on' : 'off'}]   review [${renderer.getReviewLight() ? 'on' : 'off'}]   guests: [${session.guests.join(', ')}]`,
        local
          ? `you (id ${local.id}): x ${fmt(local.x)} y ${fmt(local.y)} z ${fmt(local.z)} yaw ${fmt((local.yaw * 180) / Math.PI, 1)}deg speed ${fmt(Math.hypot(local.vx, local.vz))}${inWater ? ' [WATER]' : ''}`
          : 'you: (not spawned)',
        `rendered speed min/avg/max (${SPEED_WINDOW}f): ${speedLine}`,
        '',
        `${DEBUG_KEYS.overlay} overlay  ${DEBUG_KEYS.labels} labels  ${DEBUG_KEYS.spawnDummy} dummy  ${DEBUG_KEYS.freeFly} freeFly  ${DEBUG_KEYS.debugMap} map  ${DEBUG_KEYS.fakeGuest} guest [${fakeGuest.active ? 'on' : 'off'}]  ${DEBUG_KEYS.snapshots} snap [${renderFromSnapshots ? 'on' : 'off'}]  ${DEBUG_KEYS.reviewLight} review`,
        '',
        'last events:',
        ...(eventLog.length ? eventLog.map((s) => `  ${s}`) : ['  (none)']),
      ];
      el.textContent = lines.join('\n');
    },
  };
}
