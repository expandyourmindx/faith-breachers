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

function buildPlaceholderGeometry(ph) {
  const [w = 1, h = 1, d = 1] = ph.dimensions ?? [1, 1, 1];
  switch (ph.shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(w, w, h, 10);
    case 'cone':
      return new THREE.ConeGeometry(w, h, 8);
    case 'tapered_monolith':
      return new THREE.CylinderGeometry(w * 0.25, w * 0.55, h, 4);
    case 'torus_arch':
      return new THREE.TorusGeometry(w * 0.5, d * 0.45, 8, 20, Math.PI);
    case 'box':
    default:
      return new THREE.BoxGeometry(w, h, d);
  }
}

function buildPlaceholderObject(entry) {
  const ph = entry.placeholder ?? { shape: 'box', dimensions: [1, 1, 1], color: '#888888' };
  const [, h = 1] = ph.dimensions ?? [1, 1, 1];
  const group = new THREE.Group();

  const geom = buildPlaceholderGeometry(ph);
  const mat = new THREE.MeshStandardMaterial({
    color: ph.color ?? '#888888',
    roughness: 0.8,
    flatShading: true,
    emissive: ph.emissive ? new THREE.Color(ph.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: ph.emissive ? 0.35 : 0,
  });

  const mesh = new THREE.Mesh(geom, mat);
  if (ph.shape === 'torus_arch') {
    mesh.position.y = 0.2;
  } else {
    mesh.position.y = h * 0.5;
  }
  group.add(mesh);

  if (ph.skyBeam) {
    const beamGeom = new THREE.CylinderGeometry(0.45, 1.4, 240, 12, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: ph.emissive ?? '#4fd1ff',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = h + 120;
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
