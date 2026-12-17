import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { config } from './config/config.js';
import { createDevPanel } from './config/devPanel.js';

async function init() {
  await config.load();
  createDevPanel(config);

  const fogColor = config.get('world.atmosphere.fogColor') ?? '#182028';
  const fogDensity = config.get('world.atmosphere.fogDensity') ?? 0.015;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, fogDensity);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);
  camera.position.set(8, 6, 12);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  controls.update();

  const ambient = new THREE.AmbientLight(0xffffff, 0.45);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xfff4e0, 1.2);
  sun.position.set(12, 20, 10);
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x3b444b, roughness: 0.9 })
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0xc26d3a, roughness: 0.6 })
  );
  cube.position.set(0, 1, 0);
  scene.add(cube);

  config.onChange('world.atmosphere.fogDensity', (density) => {
    scene.fog.density = density;
  });

  config.onChange('world.atmosphere.fogColor', (color) => {
    scene.fog.color.set(color);
    scene.background.set(color);
  });

  config.onApply('regen', () => {
    console.info('[config] Apply "regen" triggered.');
  });

  config.onApply('restart', () => {
    console.info('[config] Apply "restart" triggered.');
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();
}

init();
