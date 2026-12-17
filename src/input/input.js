import { CommandType } from '../core/protocol.js';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

function isTyping() {
  const tag = document.activeElement?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Turns keyboard and mouse into commands sent through a transport client.
// Never touches sim state or the camera. It keeps its own view angles only
// to build absolute look commands; the renderer may read them via getView().
export function createInput({ element, client, config }) {
  const keys = new Set();
  const view = { yaw: 0, pitch: 0 };
  let move = { x: 0, z: 0 };
  let lookDirty = false;

  function updateMove() {
    const x = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const z = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    if (x === move.x && z === move.z) return;
    move = { x, z };
    client.sendCommand(CommandType.MOVE, { x, z });
  }

  function onKeyDown(e) {
    if (isTyping()) return;
    if (MOVE_KEYS.has(e.code)) {
      keys.add(e.code);
      updateMove();
    } else if (e.code === 'KeyE' && !e.repeat) {
      client.sendCommand(CommandType.INTERACT);
    }
  }

  function onKeyUp(e) {
    if (MOVE_KEYS.has(e.code)) {
      keys.delete(e.code);
      updateMove();
    }
  }

  function onBlur() {
    keys.clear();
    updateMove();
  }

  function onMouseDown(e) {
    if (document.pointerLockElement !== element) {
      const req = element.requestPointerLock();
      if (req && typeof req.catch === 'function') req.catch(() => {});
      return;
    }
    if (e.button === 0) client.sendCommand(CommandType.FIRE);
  }

  function onMouseMove(e) {
    if (document.pointerLockElement !== element) return;
    const sensitivity = config.get('player.lookSensitivity');
    const limit = (config.get('player.pitchLimit') * Math.PI) / 180;
    view.yaw = wrapAngle(view.yaw - e.movementX * sensitivity);
    view.pitch = Math.min(limit, Math.max(-limit, view.pitch - e.movementY * sensitivity));
    lookDirty = true;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  element.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onMouseMove);

  return {
    // Call once per frame: sends at most one look command per frame.
    update() {
      if (!lookDirty) return;
      lookDirty = false;
      client.sendCommand(CommandType.LOOK, { yaw: view.yaw, pitch: view.pitch });
    },
    getView() {
      return { yaw: view.yaw, pitch: view.pitch };
    },
  };
}
