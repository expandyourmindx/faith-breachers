import * as THREE from 'three';
import { resolveActivePreset } from './atmosphere.js';

const MAX_PER_TYPE = 250;
const BOX_XZ = 72;
const BOX_Y = 24;
const MIST_XZ = 110;
const MIST_Y = 4;

function makeParticleShaderMaterial({ isMist }) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new THREE.Color('#ffffff') },
      uSize: { value: 0.15 },
      uOpacity: { value: isMist ? 0.16 : 0.72 },
      uSoft: { value: 1.0 },
      uMaxPx: { value: isMist ? 64.0 : 12.0 },
      uFadeNear: { value: isMist ? 3.5 : 1.5 },
      uFadeFar: { value: isMist ? 11.0 : 5.5 },
    },
    vertexShader: `
      uniform float uSize;
      uniform float uMaxPx;
      uniform float uFadeNear;
      uniform float uFadeFar;
      attribute float aScale;
      varying float vAlpha;

      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = -mvPos.z;
        vAlpha = smoothstep(uFadeNear, uFadeFar, dist) * step(0.01, aScale);
        float rawPx = (uSize * aScale * 360.0) / max(1.0, dist);
        gl_PointSize = min(uMaxPx, rawPx);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSoft;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.005) discard;
        float alpha = uOpacity * vAlpha;
        if (uSoft > 0.5) {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r2 = dot(d, d) * 4.0;
          if (r2 > 1.0) discard;
          alpha *= exp(-r2 * 2.8) * (1.0 - r2);
        }
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

function makeTypePool({ isMist = false }) {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(MAX_PER_TYPE * 3);
  const scales = new Float32Array(MAX_PER_TYPE);
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geom.setDrawRange(0, 0);

  const mat = makeParticleShaderMaterial({ isMist });
  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;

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
    points,
    geom,
    mat,
    positions,
    scales,
    ox,
    oy,
    oz,
    phase,
    isMist,
    enabled: false,
    count: 0,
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
    scene.add(p.points);
  }

  let currentWorld = null;
  let waterRefHeight = 0;

  function apply(world, { reviewMode = false } = {}) {
    currentWorld = world;
    if (reviewMode) {
      for (const name of Object.keys(pools)) {
        pools[name].points.visible = false;
      }
      return;
    }
    waterRefHeight = world?.lakes?.length ? world.lakes[0].waterLevel : 0;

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
      p.mat.uniforms.uSize.value = g(`particles.${key}Size`, 0.15);
      p.mat.uniforms.uColor.value.set(g(`particles.${key}Color`, '#ffffff'));
      p.mat.uniforms.uSoft.value = p.isMist ? 1.0 : g(`particles.${key}Soft`, true) ? 1.0 : 0.0;
      p.speed = g(`particles.${key}Speed`, 2.0);
      p.driftX = dx;
      p.driftY = dy;
      p.driftZ = dz;
      p.points.visible = p.enabled && p.count > 0;
      p.geom.setDrawRange(0, p.count);
    }
  }

  function wrap(v, half) {
    const span = half * 2;
    return (((v + half) % span) + span) % span - half;
  }

  function update(dtSec, cameraPos, timeSec) {
    for (const name of Object.keys(pools)) {
      const p = pools[name];
      if (!p.points.visible || p.count === 0) continue;

      const halfXZ = (p.isMist ? MIST_XZ : BOX_XZ) * 0.5;
      const halfY = (p.isMist ? MIST_Y : BOX_Y) * 0.5;

      for (let i = 0; i < p.count; i++) {
        p.ox[i] = wrap(p.ox[i] + p.driftX * p.speed * dtSec, halfXZ);
        p.oz[i] = wrap(p.oz[i] + p.driftZ * p.speed * dtSec, halfXZ);
        p.oy[i] = wrap(p.oy[i] + p.driftY * p.speed * dtSec, halfY);

        const wx = cameraPos.x + p.ox[i];
        const wz = cameraPos.z + p.oz[i];
        let wy = cameraPos.y + p.oy[i];
        let scale = 1.0;

        if (p.isMist && currentWorld) {
          const isW = currentWorld.isWater(wx, wz);
          const gh = currentWorld.heightAt(wx, wz);
          if (!isW && gh > waterRefHeight + 2.0) {
            scale = 0.0;
          } else {
            wy = Math.max(gh, waterRefHeight) + 0.6 + Math.sin(timeSec * 0.7 + p.phase[i]) * 0.2;
          }
        } else {
          wy += Math.sin(timeSec * 1.4 + p.phase[i]) * 0.25;
        }

        p.positions[i * 3] = wx;
        p.positions[i * 3 + 1] = wy;
        p.positions[i * 3 + 2] = wz;
        p.scales[i] = scale;
      }
      p.geom.attributes.position.needsUpdate = true;
      p.geom.attributes.aScale.needsUpdate = true;
    }
  }

  return { apply, update };
}
