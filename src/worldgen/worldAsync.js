import { clamp01 } from './math.js';
import { generateWorld } from './world.js';
import { sampleMaterialAt } from './geology/materials.js';

let worker = null;
let reqId = 0;

function attachQueries(world) {
  const { heights, lakeMask, riverMask, worldSize, gridResolution: res } = world;
  const half = worldSize * 0.5;
  const stride = res + 1;

  const walkableSurfaces = world.walkableSurfaces ?? [];
  world.heightAt = (x, z) => {
    const gx = clamp01((x + half) / worldSize) * res;
    const gz = clamp01((z + half) / worldSize) * res;
    const x0 = Math.min(res - 1, Math.floor(gx));
    const z0 = Math.min(res - 1, Math.floor(gz));
    const tx = gx - x0;
    const tz = gz - z0;
    const i00 = z0 * stride + x0;
    const h0 = heights[i00] + (heights[i00 + 1] - heights[i00]) * tx;
    const h1 = heights[i00 + stride] + (heights[i00 + stride + 1] - heights[i00 + stride]) * tx;
    let h = h0 + (h1 - h0) * tz;
    for (let i = 0; i < walkableSurfaces.length; i++) {
      const s = walkableSurfaces[i];
      const dx = x - s.x;
      const dz = z - s.z;
      if (dx * dx + dz * dz <= s.radius * s.radius && s.topY > h) {
        h = s.topY;
      }
    }
    return h;
  };

  world.isWater = (x, z) => {
    const gx = clamp01((x + half) / worldSize) * res;
    const gz = clamp01((z + half) / worldSize) * res;
    const ix = Math.min(res, Math.max(0, Math.floor(gx + 0.5)));
    const iz = Math.min(res, Math.max(0, Math.floor(gz + 0.5)));
    const idx = iz * stride + ix;
    return lakeMask[idx] === 1 || riverMask[idx] === 1;
  };
  world.materialAt = (x, z) => sampleMaterialAt(world, x, z);
  return world;
}

function collectConfigSnapshot(config) {
  const out = {};
  if (typeof config.getTrees === 'function') {
    const walk = (node) => {
      for (const k of Object.keys(node)) {
        const v = node[k];
        if (v && typeof v === 'object' && 'path' in v) out[v.path] = config.get(v.path);
        else if (v && typeof v === 'object') walk(v);
      }
    };
    for (const tree of config.getTrees().values()) walk(tree);
  }
  return out;
}

export function generateWorldAsync({ config, seed, propsManifest = [], vignettesManifest = [], debugForceVignette = null }) {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(generateWorld({ config, seed, propsManifest, vignettesManifest, debugForceVignette }));
  }
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  }
  const id = ++reqId;
  const configValues = collectConfigSnapshot(config);
  return new Promise((resolve, reject) => {
    const onMsg = (e) => {
      if (e.data?.id !== id) return;
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      resolve(attachQueries(e.data.world));
    };
    const onErr = (err) => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      reject(err);
    };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    worker.postMessage({ id, seed, configValues, propsManifest, vignettesManifest, debugForceVignette });
  });
}
