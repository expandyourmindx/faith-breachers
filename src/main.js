import { config } from './config/config.js';
import { createDevPanel } from './config/devPanel.js';
import { createSim } from './sim/sim.js';
import { createLocalTransport } from './net/localTransport.js';
import { createHostSession, HOST_PLAYER_ID } from './net/session.js';
import { createSnapshotBuffer, interpolateSnapshots } from './net/snapshots.js';
import { createRenderer } from './render/renderer.js';
import { createRenderState, applySnapshot } from './render/renderState.js';
import { createInput } from './input/input.js';
import { createDebugTools } from './debug/debug.js';

const MAX_FRAME_DT = 0.25;

function resolveSeed() {
  const param = new URLSearchParams(window.location.search).get('seed');
  if (param) return /^\d+$/.test(param) ? Number(param) : param;
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

async function init() {
  await config.load();
  createDevPanel(config);

  // Host side. Single player = a host session with zero guests.
  const sim = createSim({ config, seed: resolveSeed() });
  const transport = createLocalTransport();
  const session = createHostSession({ sim, transport });

  // Client side. Everything below talks to the sim only through `client`
  // (commands out, events/snapshots in) or reads copied frames.
  const client = transport.connect(HOST_PLAYER_ID);
  const renderer = createRenderer({ config, container: document.body });
  const input = createInput({ element: renderer.domElement, client, config });
  const snapshots = createSnapshotBuffer();
  const renderState = createRenderState();
  const debug = createDebugTools({ client, session, transport, config, seed: sim.state.seed });

  client.onSnapshot((snapshot) => snapshots.push(snapshot));
  client.onEvents((tick, events) => renderer.handleEvents(events, client.playerId));

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME_DT);
    last = now;
    const start = performance.now();

    input.update();
    debug.update(dt);
    session.update(dt);

    const sampled = snapshots.sample(dt);
    let view;
    if (debug.renderFromSnapshots) {
      view = sampled;
    } else {
      const [prev, cur] = session.liveFrames;
      view = interpolateSnapshots(prev, cur, session.alpha);
    }
    if (view) applySnapshot(renderState, view);

    renderer.render(renderState, { localPlayerId: client.playerId, view: input.getView() });
    debug.draw(renderState, dt, performance.now() - start);
  }
  requestAnimationFrame(frame);
}

init();
