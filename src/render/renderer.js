import * as THREE from 'three';
import { EventType } from '../core/protocol.js';
import { findPlayer } from './renderState.js';
import { createWorldGroup } from './worldMesh.js';
import { createAtmosphereSystem } from './atmosphere.js';
import { createParticleSystem } from './particles.js';

const PLAYER_COLORS = [0x4f9dde, 0x6fcf6f, 0xe0c341, 0xc77dde];
const DUMMY_COLOR = 0xb33a3a;
const FIRE_FLASH_MS = 80;

// Draws render state. Reads state and reacts to events; never writes sim state.
export function createRenderer({ config, container }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.6, 6);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  container.appendChild(renderer.domElement);

  const atmosphere = createAtmosphereSystem({ scene, renderer, config });
  const particles = createParticleSystem({ scene, config });

  let worldHandle = null;
  let currentWorld = null;
  let soloPropGroup = null;
  let reviewLight = false;
  const projVec = new THREE.Vector3();

  const crosshair = document.createElement('div');
  crosshair.style.cssText =
    'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;' +
    'border-radius:50%;background:rgba(255,255,255,0.8);pointer-events:none;z-index:5;';
  document.body.appendChild(crosshair);
  let flashUntil = 0;

  config.onPrefixChange('atmosphere.', () => {
    atmosphere.apply(currentWorld, { reviewMode: reviewLight });
    particles.apply(currentWorld, { reviewMode: reviewLight });
    worldHandle?.updateMaterialColors?.();
    worldHandle?.updateWaterAppearance?.();
  });

  const liveColorKeys = [
    'world.materials.colors.bedrock',
    'world.materials.colors.scree',
    'world.materials.colors.sediment',
    'world.materials.colors.gravel',
    'world.materials.colors.sand',
    'world.materials.colors.mud',
    'world.materials.colors.soil',
    'world.materials.colors.stratum0',
    'world.materials.colors.stratum1',
    'world.materials.colors.stratum2',
    'world.materials.colors.stratum3',
    'world.materials.colors.stratum4',
    'world.materials.colors.stratum5',
    'world.materials.colorVariation',
    'world.materials.perFaceColor',
  ];
  for (const key of liveColorKeys) {
    config.onChange(key, () => worldHandle?.updateMaterialColors?.());
  }

  const geometries = {
    body: new THREE.BoxGeometry(0.8, 1.8, 0.8),
    nose: new THREE.BoxGeometry(0.2, 0.2, 0.5),
    dummy: new THREE.CylinderGeometry(0.5, 0.5, 1.6, 16),
    other: new THREE.BoxGeometry(0.5, 0.5, 0.5),
  };
  const meshes = new Map();

  function createEntityObject(r) {
    const group = new THREE.Group();
    if (r.type === 'player') {
      const color = PLAYER_COLORS[(r.playerId ?? 0) % PLAYER_COLORS.length];
      const material = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      const body = new THREE.Mesh(geometries.body, material);
      body.position.y = 0.9;
      const nose = new THREE.Mesh(geometries.nose, material);
      nose.position.set(0, 1.5, -0.55);
      group.add(body, nose);
    } else if (r.type === 'dummy') {
      const body = new THREE.Mesh(geometries.dummy, new THREE.MeshStandardMaterial({ color: DUMMY_COLOR }));
      body.position.y = 0.8;
      group.add(body);
    } else {
      const body = new THREE.Mesh(geometries.other, new THREE.MeshStandardMaterial({ color: 0xffffff }));
      body.position.y = 0.25;
      group.add(body);
    }
    return group;
  }

  function disposeObject(obj) {
    const seen = new Set();
    obj.traverse((child) => {
      if (child.material && !seen.has(child.material)) {
        seen.add(child.material);
        child.material.dispose();
      }
    });
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let lastRenderMs = performance.now();
  return {
    domElement: renderer.domElement,

    async setWorld(world, propsManifest) {
      currentWorld = world;
      if (worldHandle) {
        scene.remove(worldHandle.group);
        worldHandle.dispose();
        worldHandle = null;
      }
      atmosphere.apply(world, { reviewMode: reviewLight });
      particles.apply(world, { reviewMode: reviewLight });
      worldHandle = await createWorldGroup(world, propsManifest, config);
      worldHandle.group.visible = soloPropGroup === null;
      scene.add(worldHandle.group);
    },

    setSoloProp(obj) {
      if (soloPropGroup) {
        scene.remove(soloPropGroup);
        disposeObject(soloPropGroup);
        soloPropGroup = null;
      }
      if (obj) {
        soloPropGroup = obj;
        scene.add(soloPropGroup);
      }
      if (worldHandle) worldHandle.group.visible = soloPropGroup === null;
      for (const m of meshes.values()) m.visible = soloPropGroup === null;
    },

    getInfo() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    },

    setReviewLight(enabled) {
      reviewLight = Boolean(enabled);
      atmosphere.apply(currentWorld, { reviewMode: reviewLight });
      particles.apply(currentWorld, { reviewMode: reviewLight });
    },

    getReviewLight() {
      return reviewLight;
    },

    projectToScreen(x, y, z) {
      projVec.set(x, y, z);
      const dist = camera.position.distanceTo(projVec);
      projVec.project(camera);
      if (projVec.z > 1) return null;
      return {
        x: (projVec.x * 0.5 + 0.5) * window.innerWidth,
        y: (-projVec.y * 0.5 + 0.5) * window.innerHeight,
        dist,
      };
    },

    handleEvents(events, localPlayerId) {
      for (const ev of events) {
        if (ev.type === EventType.FIRED && ev.playerId === localPlayerId) {
          flashUntil = performance.now() + FIRE_FLASH_MS;
        }
      }
    },

    // view: the local client's own look angles, used for the camera so mouse
    // look has no network/interpolation delay. Position comes from state.
    render(renderState, { localPlayerId, view, cameraOverride = null }) {
      if (soloPropGroup) {
        const box = new THREE.Box3().setFromObject(soloPropGroup);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const dist = Math.max(4, Math.max(size.x, size.y, size.z) * 1.8);
        camera.position.set(center.x + dist * 0.7, center.y + dist * 0.4, center.z + dist * 0.7);
        camera.lookAt(center);
        crosshair.style.display = 'none';
        renderer.render(scene, camera);
        return;
      }

      crosshair.style.display = '';
      for (const [id, r] of renderState.entities) {
        let obj = meshes.get(id);
        if (!obj) {
          obj = createEntityObject(r);
          meshes.set(id, obj);
          scene.add(obj);
        }
        obj.position.set(r.x, r.y, r.z);
        obj.rotation.y = r.yaw;
        obj.visible = !(r.type === 'player' && r.playerId === localPlayerId);
      }
      for (const [id, obj] of meshes) {
        if (!renderState.entities.has(id)) {
          scene.remove(obj);
          disposeObject(obj);
          meshes.delete(id);
        }
      }

      if (cameraOverride) {
        camera.position.set(cameraOverride.x, cameraOverride.y, cameraOverride.z);
        camera.rotation.set(cameraOverride.pitch, cameraOverride.yaw, 0);
      } else {
        const local = findPlayer(renderState, localPlayerId);
        if (local) {
          camera.position.set(local.x, local.y + config.get('player.eyeHeight'), local.z);
          camera.rotation.set(view.pitch, view.yaw, 0);
        }
      }

      const nowMs = performance.now();
      const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastRenderMs) / 1000));
      lastRenderMs = nowMs;
      atmosphere.update(dtSec, camera.position);
      particles.update(dtSec, camera.position, nowMs / 1000);

      crosshair.style.background =
        nowMs < flashUntil ? 'rgba(255,200,80,1)' : 'rgba(255,255,255,0.8)';
      renderer.render(scene, camera);
    },
  };
}
