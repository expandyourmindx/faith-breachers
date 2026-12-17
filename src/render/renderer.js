import * as THREE from 'three';
import { EventType } from '../core/protocol.js';
import { findPlayer } from './renderState.js';
import { createWorldGroup } from './worldMesh.js';

const PLAYER_COLORS = [0x4f9dde, 0x6fcf6f, 0xe0c341, 0xc77dde];
const DUMMY_COLOR = 0xb33a3a;
const FIRE_FLASH_MS = 80;

// Draws render state. Reads state and reacts to events; never writes sim state.
export function createRenderer({ config, container }) {
  const fogColor = config.get('world.atmosphere.fogColor');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, config.get('world.atmosphere.fogDensity'));

  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 500);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.6, 6);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const hemi = new THREE.HemisphereLight(0x7d8fa3, 0x3d3024, 0.55);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe0b5, 1.55);
  sun.position.set(80, 28, 55);
  scene.add(sun);

  // Sky gradient dome (horizon = fogColor, zenith = skyTopColor, 1 draw call).
  const skyGeom = new THREE.SphereGeometry(1200, 24, 14);
  const skyColors = new Float32Array(skyGeom.attributes.position.count * 3);
  skyGeom.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(
    skyGeom,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    })
  );
  scene.add(skyDome);

  function updateSkyGradient(horizonHex, topHex) {
    const bot = new THREE.Color(horizonHex);
    const top = new THREE.Color(topHex);
    const pos = skyGeom.attributes.position;
    const col = skyGeom.attributes.color;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, pos.getY(i) / 1200));
      c.copy(bot).lerp(top, Math.pow(t, 0.65));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }
  let currentSkyTop = '#141a24';
  updateSkyGradient(fogColor, currentSkyTop);

  let worldHandle = null;
  let soloPropGroup = null;

  const crosshair = document.createElement('div');
  crosshair.style.cssText =
    'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;' +
    'border-radius:50%;background:rgba(255,255,255,0.8);pointer-events:none;z-index:5;';
  document.body.appendChild(crosshair);
  let flashUntil = 0;

  config.onChange('world.atmosphere.fogDensity', (density) => {
    scene.fog.density = density;
  });
  config.onChange('world.atmosphere.fogColor', (color) => {
    scene.fog.color.set(color);
    scene.background.set(color);
    updateSkyGradient(color, currentSkyTop);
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

  return {
    domElement: renderer.domElement,

    async setWorld(world, propsManifest) {
      if (worldHandle) {
        scene.remove(worldHandle.group);
        worldHandle.dispose();
        worldHandle = null;
      }
      if (world.atmosphere) {
        const atm = world.atmosphere;
        scene.fog.density = atm.fogDensity;
        scene.fog.color.set(atm.fogColor);
        scene.background.set(atm.fogColor);
        currentSkyTop = atm.skyTopColor ?? currentSkyTop;
        updateSkyGradient(atm.fogColor, currentSkyTop);

        const elevRad = ((atm.sunElevationDeg ?? 18) * Math.PI) / 180;
        const dist = 120;
        sun.position.set(
          Math.cos(elevRad) * dist * 0.8,
          Math.sin(elevRad) * dist,
          Math.cos(elevRad) * dist * 0.6
        );
        sun.color.set(atm.sunColor);
        sun.intensity = atm.sunIntensity;

        if (atm.hemiSkyColor) hemi.color.set(atm.hemiSkyColor);
        if (atm.hemiGroundColor) hemi.groundColor.set(atm.hemiGroundColor);
        if (atm.hemiIntensity !== undefined) hemi.intensity = atm.hemiIntensity;
      }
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

      crosshair.style.background =
        performance.now() < flashUntil ? 'rgba(255,200,80,1)' : 'rgba(255,255,255,0.8)';
      renderer.render(scene, camera);
    },
  };
}
