import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const modelCache = new Map();

export async function loadPropsManifest() {
  const res = await fetch('/props/props.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to load /props/props.json: HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data?.props) ? data.props : [];
}

export async function loadVignettesManifest() {
  const res = await fetch('/props/vignettes.json', { cache: 'no-store' });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.vignettes) ? data.vignettes : [];
}

export function buildPartGeometry(shape, size = [1, 1, 1]) {
  const [w = 1, h = 1, d = 1] = size;
  switch (shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(w, w, h, 8);
    case 'cone':
      return new THREE.ConeGeometry(w, h, 7);
    case 'tapered_monolith':
      return new THREE.CylinderGeometry(w * 0.25, w * 0.55, h, 4);
    case 'torus_arch':
      return new THREE.TorusGeometry(w * 0.5, d * 0.45, 7, 16, Math.PI);
    case 'octahedron':
      return new THREE.OctahedronGeometry(w * 0.5, 0);
    case 'sphere':
      return new THREE.SphereGeometry(w * 0.5, 8, 6);
    case 'box':
    default:
      return new THREE.BoxGeometry(w, h, d);
  }
}

function buildPartMaterial(part) {
  return new THREE.MeshStandardMaterial({
    color: part.color ?? '#888888',
    roughness: 0.82,
    flatShading: true,
    emissive: part.emissive ? new THREE.Color(part.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: part.emissive ? 0.42 : 0,
  });
}

function buildPlaceholderObject(entry) {
  const ph = entry.placeholder ?? { shape: 'box', dimensions: [1, 1, 1], color: '#888888' };
  const group = new THREE.Group();

  if (Array.isArray(ph.parts) && ph.parts.length > 0) {
    for (const part of ph.parts) {
      const geom = buildPartGeometry(part.shape, part.size ?? [1, 1, 1]);
      const mat = buildPartMaterial(part);
      const mesh = new THREE.Mesh(geom, mat);
      const [ox = 0, oy = 0, oz = 0] = part.offset ?? [0, 0, 0];
      const [rx = 0, ry = 0, rz = 0] = part.rotation ?? [0, 0, 0];
      mesh.position.set(ox, oy, oz);
      mesh.rotation.set(rx, ry, rz);
      group.add(mesh);
    }
  } else {
    const [, h = 1] = ph.dimensions ?? [1, 1, 1];
    const geom = buildPartGeometry(ph.shape, ph.dimensions ?? [1, 1, 1]);
    const mat = buildPartMaterial(ph);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = ph.shape === 'torus_arch' ? 0.2 : h * 0.5;
    group.add(mesh);
  }

  if (ph.skyBeam) {
    const beamGeom = new THREE.CylinderGeometry(0.45, 1.4, 240, 10, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 34 + 120;
    group.add(beam);
  }

  return group;
}

export async function createPropObject(entry) {
  if (entry?.file) {
    if (!modelCache.has(entry.file)) {
      modelCache.set(entry.file, loader.loadAsync(entry.file));
    }
    const gltf = await modelCache.get(entry.file);
    return gltf.scene.clone();
  }
  return buildPlaceholderObject(entry);
}
