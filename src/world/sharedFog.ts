import * as THREE from 'three';

/**
 * Single shared fog uniform set referenced by terrain, instanced props (trees,
 * rocks, spikes, stakes, grass), POIs, landmarks, and water.
 */
export const SHARED_FOG_UNIFORMS = {
  uSharedBeaconDir: { value: new THREE.Vector3(0.0, 0.9, -0.4).normalize() },
  uSharedBeaconColor: { value: new THREE.Color('#ff6a30') },
  uSharedScatterScale: { value: 1.0 },
  uSharedFogTime: { value: 0.0 },
};

export const OBELISK_SCATTER_MULT = { value: 0.25 };
const DEFAULT_LOCAL_MULT = { value: 1.0 };

/**
 * Shared GLSL function: beacon forward-scattering + low-ground pooling
 * broken up by slow, world-anchored drifting noise.
 */
export const SHARED_FOG_GLSL = /* glsl */ `
uniform vec3 uSharedBeaconDir;
uniform vec3 uSharedBeaconColor;
uniform float uSharedScatterScale;
uniform float uSharedLocalMult;
uniform float uSharedFogTime;

float _sfHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float _sfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = _sfHash(i);
  float b = _sfHash(i + vec2(1.0, 0.0));
  float c = _sfHash(i + vec2(0.0, 1.0));
  float d = _sfHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float _sfPoolNoise(vec2 worldXZ) {
  vec2 uv = worldXZ * 0.018 + vec2(uSharedFogTime * 0.014, -uSharedFogTime * 0.009);
  float n1 = _sfNoise(uv);
  float n2 = _sfNoise(uv * 2.13 - vec2(uSharedFogTime * 0.01, uSharedFogTime * 0.012));
  return n1 * 0.68 + n2 * 0.32;
}

vec3 applySharedBeaconFog(vec3 rgb, vec3 worldPos, vec3 camPos) {
  vec3 fragToCam = worldPos - camPos;
  float fDist = length(fragToCam);
  vec2 fXZ = normalize(fragToCam.xz + vec2(1e-5));
  vec2 bXZ = normalize(uSharedBeaconDir.xz + vec2(1e-5));
  float fwdScatter = pow(max(dot(fXZ, bXZ), 0.0), 4.0) * smoothstep(20.0, 240.0, fDist);
  float poolBase = (1.0 - smoothstep(0.5, 11.0, worldPos.y)) * smoothstep(15.0, 175.0, fDist);
  float poolBreakup = mix(0.42, 1.35, _sfPoolNoise(worldPos.xz));
  return rgb + uSharedBeaconColor * fwdScatter * (0.24 + poolBase * 0.22 * poolBreakup) * uSharedScatterScale * uSharedLocalMult;
}
`;

export function updateSharedFogUniforms(
  beaconDir?: THREE.Vector3,
  beaconColorHex?: string,
  scatterScale?: number,
  elapsed?: number
): void {
  if (beaconDir) SHARED_FOG_UNIFORMS.uSharedBeaconDir.value.copy(beaconDir);
  if (beaconColorHex !== undefined) SHARED_FOG_UNIFORMS.uSharedBeaconColor.value.set(beaconColorHex);
  if (scatterScale !== undefined) SHARED_FOG_UNIFORMS.uSharedScatterScale.value = scatterScale;
  if (elapsed !== undefined) SHARED_FOG_UNIFORMS.uSharedFogTime.value = elapsed;
}

/**
 * Patches any MeshStandardMaterial (including InstancedMesh materials and
 * materials with an existing `onBeforeCompile`) to use the shared beacon
 * forward-scatter and noise-broken low-ground pooling fog.
 */
export function patchMaterialWithSharedFog(
  mat: THREE.MeshStandardMaterial,
  localMultUniform: { value: number } = DEFAULT_LOCAL_MULT
): void {
  const prevCompile = (mat.userData.__sharedFogPrevCompile ?? mat.onBeforeCompile) as
    | THREE.MeshStandardMaterial['onBeforeCompile']
    | undefined;
  const prevCacheKey = (mat.userData.__sharedFogPrevKey ??
    (mat.customProgramCacheKey ? mat.customProgramCacheKey() : '')) as string;

  if (mat.userData.__sharedFogPatched && mat.userData.__sharedFogLocalMult === localMultUniform) {
    return;
  }
  mat.userData.__sharedFogPrevCompile = prevCompile;
  mat.userData.__sharedFogPrevKey = prevCacheKey;
  mat.userData.__sharedFogLocalMult = localMultUniform;
  mat.userData.__sharedFogPatched = true;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }

    shader.uniforms.uSharedBeaconDir = SHARED_FOG_UNIFORMS.uSharedBeaconDir;
    shader.uniforms.uSharedBeaconColor = SHARED_FOG_UNIFORMS.uSharedBeaconColor;
    shader.uniforms.uSharedScatterScale = SHARED_FOG_UNIFORMS.uSharedScatterScale;
    shader.uniforms.uSharedLocalMult = localMultUniform;
    shader.uniforms.uSharedFogTime = SHARED_FOG_UNIFORMS.uSharedFogTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSharedFogWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _sfWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _sfWp = instanceMatrix * _sfWp;
        #endif
        _sfWp = modelMatrix * _sfWp;
        vSharedFogWorldPos = _sfWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSharedFogWorldPos;
        ${SHARED_FOG_GLSL}`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        gl_FragColor.rgb = applySharedBeaconFog(gl_FragColor.rgb, vSharedFogWorldPos, cameraPosition);`
      );
  };

  mat.customProgramCacheKey = () => `${prevCacheKey}|shared-fog-v1`;
  mat.needsUpdate = true;
}

/**
 * Walks an Object3D subtree and patches every MeshStandardMaterial found.
 */
export function applySharedFogToGroup(
  root: THREE.Object3D,
  localMultUniform: { value: number } = DEFAULT_LOCAL_MULT
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        patchMaterialWithSharedFog(m, localMultUniform);
      }
    }
  });
}

export const PROP_CULL_ENABLED = { value: 1.0 };

/**
 * Patches an InstancedMesh MeshStandardMaterial so each instance smoothly shrinks
 * toward its local origin between `fadeStart` and `fadeEnd` meters from the camera.
 * Safe to stack with `patchMaterialWithSharedFog`.
 */
export function patchMaterialWithDistanceShrink(
  mat: THREE.MeshStandardMaterial,
  fadeStart: number,
  fadeEnd: number
): void {
  if (mat.userData.__distShrinkPatched) return;
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.userData.__distShrinkPatched = true;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }
    shader.uniforms.uCullEnabled = PROP_CULL_ENABLED;
    shader.uniforms.uCullStart = { value: fadeStart };
    shader.uniforms.uCullEnd = { value: fadeEnd };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCullEnabled;
        uniform float uCullStart;
        uniform float uCullEnd;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (uCullEnabled > 0.5) {
          #ifdef USE_INSTANCING
            vec3 _dcOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float _dcDist = distance(_dcOrigin.xz, cameraPosition.xz);
            float _dcScale = 1.0 - smoothstep(uCullStart, uCullEnd, _dcDist);
            transformed *= _dcScale;
          #endif
        }`
      );
  };

  mat.customProgramCacheKey = () => `${prevCacheKey}|dist-shrink-v1-${fadeStart}-${fadeEnd}`;
  mat.needsUpdate = true;
}
