import * as THREE from 'three';
import { resolveActivePreset } from './atmosphere.js';

const MAX_PER_TYPE = 250;
const BOX_XZ = 72;
const BOX_Y = 24;
const MIST_XZ = 110;
const MIST_Y = 5;

function makeTypePool({ isMist = false }) {
  const geom = isMist ? new THREE.BoxGeometry(1, 0.35, 1) : new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: isMist ? 0.22 : 0.72,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geom, mat, MAX_PER_TYPE);
  mesh.frustumCulled = false;
  mesh.count = 0;

  const ox = new Float32Array(MAX_PER_TYPE);
  const oy = new Float32Array(MAX_PER_TYPE);
  const oz = new Float32Array(MAX_PER_TYPE);
  const phase = new Float32Array(MAX_PER_TYPE);
  let s = isMist ? 7717 : 3133;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const spanXZ = isMist ? MIST_XZ : BOX_XZ;
  const spanY = isMist ? MIST_Y : BOX_Y;
  for (let i = 0; i < MAX_PER_TYPE; i++) {
    ox[i] = (rand() - 0.5) * spanXZ;
    oy[i] = (rand() - 0.5) * spanY;
    oz[i] = (rand() - 0.5) * spanXZ;
    phase[i] = rand() * Math.PI * 2;
  }

  return {
    mesh,
    ox,
    oy,
    oz,
    phase,
    isMist,
    enabled: false,
    count: 0,
    size: 0.15,
    speed: 2.0,
    driftX: 1,
    driftY: 0,
    driftZ: 0.4,
  };
}

export function createParticleSystem({ scene, config }) {
  const pools = {
    dust: makeTypePool({}),
    ash: makeTypePool({}),
    embers: makeTypePool({}),
    mist: makeTypePool({ isMist: true }),
  };

  for (const p of Object.values(pools)) {
    scene.add(p.mesh);
  }

  const dummy = new THREE.Object3D();
  let currentWorld = null;
  let waterRefHeight = 0;

  function apply(world) {
    currentWorld = world;
    if (world?.lakes?.length) {
      waterRefHeight = world.lakes[0].waterLevel;
    } else {
      waterRefHeight = 0;
    }

    const { prefix } = resolveActivePreset(config, world);
    const g = (sub, fb) => config.get(`${prefix}.${sub}`) ?? fb;

    const specs = [
      ['dust', 'dust', 0.9, 0.05, 0.4],
      ['ash', 'ash', 0.4, -0.85, 0.3],
      ['embers', 'embers', 0.3, 0.9, 0.25],
      ['mist', 'mist', 0.85, 0.0, 0.45],
    ];

    for (const [name, key, dx, dy, dz] of specs) {
      const p = pools[name];
      p.enabled = Boolean(g(`particles.${key}Enabled`, false));
      p.count = p.enabled ? Math.min(MAX_PER_TYPE, Math.max(0, Math.round(g(`particles.${key}Count`, 80)))) : 0;
      p.size = g(`particles.${key}Size`, 0.15);
      p.speed = g(`particles.${key}Speed`, 2.0);
      p.mesh.material.color.set(g(`particles.${key}Color`, '#ffffff'));
      p.driftX = dx;
      p.driftY = dy;
      p.driftZ = dz;
      p.mesh.visible = p.enabled && p.count > 0;
      p.mesh.count = p.count;
    }
  }

  function wrap(v, half) {
    const span = half * 2;
    let r = ((v + half) % span + span) % span - half;
    return r;
  }

  function update(dtSec, cameraPos, timeSec) {
    for (const name of Object.keys(pools)) {
      const p = pools[name];
      if (!p.mesh.visible || p.count === 0) continue;

      const halfXZ = (p.isMist ? MIST_XZ : BOX_XZ) * 0.5;
      const halfY = (p.isMist ? MIST_Y : BOX_Y) * 0.5;

      for (let i = 0; i < p.count; i++) {
        p.ox[i] = wrap(p.ox[i] + p.driftX * p.speed * dtSec, halfXZ);
        p.oz[i] = wrap(p.oz[i] + p.driftZ * p.speed * dtSec, halfXZ);
        p.oy[i] = wrap(p.oy[i] + p.driftY * p.speed * dtSec, halfY);

        const wx = cameraPos.x + p.ox[i];
        const wz = cameraPos.z + p.oz[i];
        let wy = cameraPos.y + p.oy[i];
        let scale = p.size;

        if (p.isMist && currentWorld) {
          const isW = currentWorld.isWater(wx, wz);
          const gh = currentWorld.heightAt(wx, wz);
          if (!isW && gh > waterRefHeight + 2.2) {
            scale = 0;
          } else {
            wy = Math.max(gh, waterRefHeight) + 0.55 + Math.sin(timeSec * 0.8 + p.phase[i]) * 0.25;
          }
        } else {
          wy += Math.sin(timeSec * 1.4 + p.phase[i]) * 0.25;
        }

        dummy.position.set(wx, wy, wz);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        p.mesh.setMatrixAt(i, dummy.matrix);
      }
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return { apply, update };
}
