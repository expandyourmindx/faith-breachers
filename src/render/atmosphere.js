import * as THREE from 'three';

export function resolveActivePreset(config, world) {
  const ovPreset = config.get('atmosphere.override.preset');
  const ovVar = config.get('atmosphere.override.variant');
  const preset = ovPreset && ovPreset !== 'auto' ? ovPreset : world?.atmospherePreset ?? 'trench_badlands';
  const variant = ovVar && ovVar !== 'auto' ? ovVar : String(world?.atmosphereVariant ?? 0);
  const variantKey = `variant${variant}`;
  return { preset, variant, variantKey, prefix: `atmosphere.${preset}.${variantKey}` };
}

function buildSkyDome() {
  const geom = new THREE.SphereGeometry(1400, 24, 16);
  const colors = new Float32Array(geom.attributes.position.count * 3);
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  return new THREE.Mesh(geom, mat);
}

function buildSunDisc() {
  // Concentric disc + soft halo using vertex alpha/color (1 draw call).
  const geom = new THREE.RingGeometry(0, 1, 24, 2);
  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    const alpha = r < 0.38 ? 1.0 : Math.max(0, 1 - (r - 0.38) / 0.62) * 0.45;
    colors[i * 4] = 1;
    colors[i * 4 + 1] = 1;
    colors[i * 4 + 2] = 1;
    colors[i * 4 + 3] = alpha;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geom, mat);
}

function buildStars() {
  const count = 320;
  const positions = new Float32Array(count * 3);
  let s = 1337;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.12 + rand() * 0.88);
    const R = 1320;
    positions[i * 3] = R * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = R * Math.cos(phi);
    positions[i * 3 + 2] = R * Math.sin(phi) * Math.sin(theta);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 3.5,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.6,
    fog: false,
    depthWrite: false,
  });
  return new THREE.Points(geom, mat);
}

function buildClouds() {
  const count = 42;
  const geom = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geom, mat, count);
  const seeds = [];
  let s = 9001;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    seeds.push({
      x: (rand() - 0.5) * 1200,
      z: (rand() - 0.5) * 1200,
      yOff: (rand() - 0.5) * 18,
      sx: 55 + rand() * 95,
      sy: 5 + rand() * 9,
      sz: 35 + rand() * 75,
    });
  }
  return { mesh, seeds, count };
}

function buildHorizonFlash() {
  const geom = new THREE.PlaneGeometry(260, 120);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffaa55,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geom, mat);
}

export function createAtmosphereSystem({ scene, renderer, config }) {
  const skyDome = buildSkyDome();
  const sunDisc = buildSunDisc();
  const stars = buildStars();
  const clouds = buildClouds();
  const flashMesh = buildHorizonFlash();
  const hemi = new THREE.HemisphereLight(0x7d8fa3, 0x3d3024, 0.55);
  const sun = new THREE.DirectionalLight(0xffe0b5, 1.5);

  scene.add(skyDome, sunDisc, stars, clouds.mesh, flashMesh, hemi, sun);

  const dummy = new THREE.Object3D();
  let cloudHeight = 160;
  let cloudDriftSpeed = 6;
  let flashEnabled = true;
  let flashFreq = 0.4;
  let flashBright = 1.5;
  let flashTimer = 1.2;
  let flashIntensity = 0;
  let flashRng = 4242;

  function nextFlashRand() {
    flashRng = (Math.imul(flashRng, 1664525) + 1013904223) >>> 0;
    return flashRng / 4294967296;
  }

  function updateSkyColors(horizonHex, middleHex, topHex) {
    const cHor = new THREE.Color(horizonHex);
    const cMid = new THREE.Color(middleHex);
    const cTop = new THREE.Color(topHex);
    const pos = skyDome.geometry.attributes.position;
    const col = skyDome.geometry.attributes.color;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, pos.getY(i) / 1400));
      if (t < 0.32) {
        c.copy(cHor).lerp(cMid, t / 0.32);
      } else {
        c.copy(cMid).lerp(cTop, (t - 0.32) / 0.68);
      }
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  function apply(world) {
    const { prefix } = resolveActivePreset(config, world);
    const g = (sub, fb) => config.get(`${prefix}.${sub}`) ?? fb;

    const horizon = g('sky.horizonColor', '#242b33');
    const middle = g('sky.middleColor', '#1a222b');
    const top = g('sky.topColor', '#0e131a');
    updateSkyColors(horizon, middle, top);
    scene.background = new THREE.Color(horizon);

    // Sun / moon disc + key directional light
    const elev = (g('sky.sunElevDeg', 18) * Math.PI) / 180;
    const azim = (g('sky.sunAzimDeg', -35) * Math.PI) / 180;
    const dirX = Math.cos(elev) * Math.sin(azim);
    const dirY = Math.sin(elev);
    const dirZ = Math.cos(elev) * Math.cos(azim);

    sun.position.set(dirX * 140, dirY * 140, dirZ * 140);
    sun.color.set(g('light.keyColor', '#ffe0b5'));
    sun.intensity = g('light.keyIntensity', 1.5);

    sunDisc.position.set(dirX * 1150, dirY * 1150, dirZ * 1150);
    const sz = g('sky.sunSize', 18) * (1 + g('sky.sunGlow', 0.8) * 0.5);
    sunDisc.scale.setScalar(sz * 3.5);
    sunDisc.material.color.set(g('sky.sunColor', '#ffaa66'));
    sunDisc.lookAt(0, 0, 0);

    // Stars
    stars.visible = Boolean(g('sky.starsEnabled', false));
    stars.material.opacity = Math.min(1, g('sky.starBrightness', 0.5));

    // Clouds
    const cDens = g('sky.cloudDensity', 0.5);
    clouds.mesh.visible = cDens > 0.01;
    clouds.mesh.material.color.set(g('sky.cloudColor', '#555555'));
    clouds.mesh.material.opacity = Math.min(0.85, cDens * 0.72);
    cloudHeight = g('sky.cloudHeight', 160);
    cloudDriftSpeed = g('sky.cloudDriftSpeed', 6);

    // Flashes
    flashEnabled = Boolean(g('flashes.enabled', false));
    flashFreq = g('flashes.frequency', 0.4);
    flashBright = g('flashes.brightness', 1.5);
    flashMesh.material.color.set(g('flashes.color', '#ff9944'));
    if (!flashEnabled) flashMesh.material.opacity = 0;

    // Hemisphere + exposure
    hemi.color.set(g('light.hemiSkyColor', '#7d8fa3'));
    hemi.groundColor.set(g('light.hemiGroundColor', '#33261d'));
    hemi.intensity = g('light.hemiIntensity', 0.55);
    renderer.toneMappingExposure = g('light.exposure', 1.0);

    // Fog synced to sky horizon color
    const fogMode = g('fog.mode', 'exp2');
    if (fogMode === 'linear') {
      scene.fog = new THREE.Fog(horizon, g('fog.start', 60), g('fog.end', 550));
    } else {
      scene.fog = new THREE.FogExp2(horizon, g('fog.density', 0.0042));
    }
  }

  function update(dtSec, cameraPos) {
    skyDome.position.copy(cameraPos);
    stars.position.copy(cameraPos);

    // Update drifting clouds around camera
    if (clouds.mesh.visible) {
      const span = 1200;
      const half = 600;
      for (let i = 0; i < clouds.count; i++) {
        const s = clouds.seeds[i];
        s.x += cloudDriftSpeed * dtSec;
        if (s.x > half) s.x -= span;
        dummy.position.set(cameraPos.x + s.x, cloudHeight + s.yOff, cameraPos.z + s.z);
        dummy.scale.set(s.sx, s.sy, s.sz);
        dummy.updateMatrix();
        clouds.mesh.setMatrixAt(i, dummy.matrix);
      }
      clouds.mesh.instanceMatrix.needsUpdate = true;
    }

    // Distant horizon flashes
    if (flashEnabled) {
      flashTimer -= dtSec;
      if (flashTimer <= 0) {
        flashTimer = (0.4 + nextFlashRand() * 1.4) / Math.max(0.05, flashFreq);
        flashIntensity = flashBright * (0.55 + nextFlashRand() * 0.45);
        const az = nextFlashRand() * Math.PI * 2;
        const dist = 1050;
        flashMesh.position.set(
          cameraPos.x + Math.cos(az) * dist,
          35 + nextFlashRand() * 25,
          cameraPos.z + Math.sin(az) * dist
        );
        flashMesh.lookAt(cameraPos.x, 35, cameraPos.z);
      }
      if (flashIntensity > 0.01) {
        flashIntensity *= Math.exp(-dtSec * 8.5);
        flashMesh.material.opacity = Math.min(0.95, flashIntensity * 0.45);
      } else {
        flashMesh.material.opacity = 0;
      }
    }
  }

  return { apply, update };
}
