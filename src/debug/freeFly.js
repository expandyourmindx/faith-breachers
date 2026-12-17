// Render-only free-fly debug camera. Never touches sim state.
export function createFreeFly({ element, config }) {
  let active = false;
  const pose = { x: 0, y: 12, z: 12, yaw: 0, pitch: -0.25 };
  const keys = new Set();

  window.addEventListener('keydown', (e) => {
    if (!active) return;
    keys.add(e.code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => keys.clear());

  document.addEventListener('mousemove', (e) => {
    if (!active || document.pointerLockElement !== element) return;
    const sens = config.get('player.lookSensitivity') ?? 0.0025;
    pose.yaw -= e.movementX * sens;
    pose.pitch = Math.max(-1.5, Math.min(1.5, pose.pitch - e.movementY * sens));
  });

  return {
    get active() {
      return active;
    },
    setActive(flag, initialPose = null) {
      active = Boolean(flag);
      keys.clear();
      if (active && initialPose) {
        pose.x = initialPose.x;
        pose.y = initialPose.y;
        pose.z = initialPose.z;
        pose.yaw = initialPose.yaw;
        pose.pitch = initialPose.pitch;
      }
    },
    update(dtSec) {
      if (!active) return null;
      const speed = config.get('world.debug.freeFlySpeed') ?? 35;
      const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const vert = (keys.has('Space') ? 1 : 0) - (keys.has('ShiftLeft') || keys.has('KeyC') ? 1 : 0);

      const sin = Math.sin(pose.yaw);
      const cos = Math.cos(pose.yaw);
      pose.x += (strafe * cos - fwd * sin) * speed * dtSec;
      pose.z += (-strafe * sin - fwd * cos) * speed * dtSec;
      pose.y += vert * speed * dtSec;

      return { ...pose };
    },
  };
}
