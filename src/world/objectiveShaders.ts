import * as THREE from 'three';

/** Brightness of the Obelisk's beam and of its reflection: low while it sleeps, above 1 for a moment as it wakes. */
export const BEAM_WAKE = { value: 1 };

/** Shared unlit, additive objective effects (altar ring, breach ring, beacons, relic halo). */

const RING_VERTEX = /* glsl */ `
  varying vec2 vP;
  uniform float uRadius;
  void main() {
    // Unit disc scaled to the live radius (+margin) so line widths stay constant in meters
    vP = position.xy * (uRadius + 0.5);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, position.z, 1.0);
  }
`;

const RING_FRAGMENT = /* glsl */ `
  uniform float uRadius;
  uniform float uProgress;
  uniform float uIntensity;
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vP;
  void main() {
    float r = length(vP);
    float aa = fwidth(r) + 0.03;
    float line = 1.0 - smoothstep(0.13, 0.13 + aa, abs(r - uRadius));
    float inner = 1.0 - smoothstep(0.03, 0.03 + aa, abs(r - uRadius + 1.35));
    float band = smoothstep(uRadius - 1.15 - aa, uRadius - 1.15, r) * (1.0 - smoothstep(uRadius - 0.35, uRadius - 0.35 + aa, r));
    float ang = atan(vP.x, vP.y) / 6.2831853 + 0.5;
    float ticks = step(0.14, fract(ang * 48.0));
    float filled = step(ang, uProgress);
    float pulse = 0.88 + 0.12 * sin(uTime * 2.6);
    float wash = smoothstep(uRadius * 0.35, uRadius, r) * step(r, uRadius) * 0.07;
    float a = (line * 0.9 + inner * 0.35 + band * ticks * mix(0.1, 1.0, filled) + wash) * uIntensity * pulse;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function createRingMaterial(color: string, radius: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    uniforms: {
      uRadius: { value: radius },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Ground ring. Geometry is a unit disc; the shader scales it, so culling must stay off. */
export function createRingMesh(mat: THREE.ShaderMaterial): THREE.Mesh {
  const geo = new THREE.RingGeometry(0, 1, 160, 16);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

/** Drapes a ring over the terrain. `yaw` is its parent's rotation.y, `y` its parent's height. */
export function drapeRing(
  mesh: THREE.Mesh, x: number, y: number, z: number, yaw: number, radius: number, heightAt: (x: number, z: number) => number
): void {
  const pos = mesh.geometry.attributes.position;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let i = 0; i < pos.count; i++) {
    // The mesh lies on its back: local x/y become the ground plane, local z points up
    const lx = pos.getX(i) * (radius + 0.5);
    const lz = -pos.getY(i) * (radius + 0.5);
    pos.setZ(i, heightAt(x + lx * c + lz * s, z - lx * s + lz * c) - y);
  }
  pos.needsUpdate = true;
}

const COLUMN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const COLUMN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uBottomFade;
  uniform float uTopFade;
  uniform float uEdgePow;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float bot = uBottomFade > 0.0 ? smoothstep(0.0, uBottomFade, vUv.y) : 1.0;
    float top = pow(max(1e-4, 1.0 - vUv.y), uTopFade);
    float edge = uEdgePow > 0.0 ? pow(max(1e-4, abs(dot(normalize(vN), normalize(vV)))), uEdgePow) : 1.0;
    float shimmer = 0.9 + 0.1 * sin(uTime * 2.2 - vUv.y * 40.0);
    float a = bot * top * edge * shimmer * uOpacity;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

/** Vertical light column / curtain material for open cylinders and spheres. Ignores scene fog. */
export function createColumnMaterial(
  color: string,
  opacity: number,
  opts: { bottomFade: number; topFade: number; edgePow: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: COLUMN_VERTEX,
    fragmentShader: COLUMN_FRAGMENT,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uBottomFade: { value: opts.bottomFade },
      uTopFade: { value: opts.topFade },
      uEdgePow: { value: opts.edgePow },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
