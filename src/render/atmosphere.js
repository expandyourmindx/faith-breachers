import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function resolveActivePreset(config, world) {
  const ovPreset = config.get('atmosphere.override.preset');
  const ovVar = config.get('atmosphere.override.variant');
  const preset = ovPreset && ovPreset !== 'auto' ? ovPreset : world?.atmospherePreset ?? 'shattered_basalt_spires';
  const variant = ovVar && ovVar !== 'auto' ? ovVar : String(world?.atmosphereVariant ?? 0);
  const variantKey = `variant${variant}`;
  const biomePrefix = `biomes.${preset}.atmosphere.${variantKey}`;
  const prefix = config.get(`${biomePrefix}.sky.horizonColor`) !== undefined ? biomePrefix : `atmosphere.${preset}.${variantKey}`;
  return { preset, variant, variantKey, prefix };
}

function buildSkyDome() {
  const geom = new THREE.SphereGeometry(1400, 24, 16);
  const uniforms = {
    uHorizon: { value: new THREE.Color('#242b33') },
    uMiddle: { value: new THREE.Color('#1a222b') },
    uTop: { value: new THREE.Color('#0e131a') },
    uCloudColor: { value: new THREE.Color('#555555') },
    uCloudDensity: { value: 0.0 },
    uCloudOffset: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uHorizon;
      uniform vec3 uMiddle;
      uniform vec3 uTop;
      uniform vec3 uCloudColor;
      uniform float uCloudDensity;
      uniform float uCloudOffset;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        v += 0.55 * noise(p);
        v += 0.30 * noise(p * 2.1 + 1.7);
        v += 0.15 * noise(p * 4.3 + 5.2);
        return v;
      }

      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 sky = h < 0.32
          ? mix(uHorizon, uMiddle, h / 0.32)
          : mix(uMiddle, uTop, (h - 0.32) / 0.68);

        if (uCloudDensity > 0.01 && vDir.y > 0.02) {
          vec2 uv = vDir.xz / (vDir.y + 0.18);
          float n = fbm(uv * 1.4 + vec2(uCloudOffset, uCloudOffset * 0.35));
          float band = smoothstep(0.46 - uCloudDensity * 0.18, 0.78, n);
          float horizonFade = smoothstep(0.02, 0.22, vDir.y);
          sky = mix(sky, uCloudColor, band * horizonFade * uCloudDensity * 0.85);
        }
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  return { mesh: new THREE.Mesh(geom, mat), uniforms };
}

function buildSunDisc() {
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

function buildCloudSeeds(count) {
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
      yOff: (rand() - 0.5) * 20,
      sx: 55 + rand() * 95,
      sy: 7 + rand() * 10,
      sz: 38 + rand() * 75,
      rotY: rand() * Math.PI * 2,
    });
  }
  return seeds;
}

function buildChunkyCloudGeometry() {
  const g1 = new THREE.IcosahedronGeometry(0.45, 0);
  g1.scale(1.2, 0.7, 1.0);
  const g2 = new THREE.IcosahedronGeometry(0.36, 0);
  g2.scale(1.0, 0.6, 0.9);
  g2.translate(-0.38, -0.08, 0.1);
  const g3 = new THREE.IcosahedronGeometry(0.34, 0);
  g3.scale(1.0, 0.58, 0.9);
  g3.translate(0.36, -0.1, -0.08);
  return mergeGeometries([g1, g2, g3]);
}

function buildClouds() {
  const count = 42;
  const seeds = buildCloudSeeds(count);

  const slabMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const slabMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), slabMat, count);

  const chunkyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  });
  const chunkyMesh = new THREE.InstancedMesh(buildChunkyCloudGeometry(), chunkyMat, count);

  return { slabMesh, chunkyMesh, seeds, count };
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
  const sky = buildSkyDome();
  const sunDisc = buildSunDisc();
  const stars = buildStars();
  const clouds = buildClouds();
  const flashMesh = buildHorizonFlash();
  const hemi = new THREE.HemisphereLight(0x7d8fa3, 0x3d3024, 0.55);
  const sun = new THREE.DirectionalLight(0xffe0b5, 1.5);

  scene.add(sky.mesh, sunDisc, stars, clouds.slabMesh, clouds.chunkyMesh, flashMesh, hemi, sun);

  const dummy = new THREE.Object3D();
  let cloudMode = 'chunky';
  let cloudHeight = 160;
  let cloudDriftSpeed = 6;
  let cloudShaderOffset = 0;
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

  function apply(world, { reviewMode = false } = {}) {
    if (reviewMode) {
      const horizon = '#dbe6f0';
      sky.uniforms.uHorizon.value.set(horizon);
      sky.uniforms.uMiddle.value.set('#e8f0f7');
      sky.uniforms.uTop.value.set('#c5d6e8');
      scene.background = new THREE.Color(horizon);

      const elev = (68 * Math.PI) / 180;
      const azim = (-35 * Math.PI) / 180;
      const dirX = Math.cos(elev) * Math.sin(azim);
      const dirY = Math.sin(elev);
      const dirZ = Math.cos(elev) * Math.cos(azim);
      sun.position.set(dirX * 140, dirY * 140, dirZ * 140);
      sun.color.set('#ffffff');
      sun.intensity = 1.65;
      sunDisc.position.set(dirX * 1150, dirY * 1150, dirZ * 1150);
      sunDisc.scale.setScalar(25);
      sunDisc.material.color.set('#ffffff');
      sunDisc.lookAt(0, 0, 0);

      stars.visible = false;
      clouds.slabMesh.visible = false;
      clouds.chunkyMesh.visible = false;
      sky.uniforms.uCloudDensity.value = 0.0;
      flashEnabled = false;
      flashMesh.material.opacity = 0;

      hemi.color.set('#ffffff');
      hemi.groundColor.set('#90949a');
      hemi.intensity = 1.25;
      renderer.toneMappingExposure = 1.0;
      scene.fog = new THREE.FogExp2(horizon, 0.0007);
      return;
    }

    const { prefix } = resolveActivePreset(config, world);
    const g = (sub, fb) => config.get(`${prefix}.${sub}`) ?? fb;

    const horizon = g('sky.horizonColor', '#242b33');
    const middle = g('sky.middleColor', '#1a222b');
    const top = g('sky.topColor', '#0e131a');
    sky.uniforms.uHorizon.value.set(horizon);
    sky.uniforms.uMiddle.value.set(middle);
    sky.uniforms.uTop.value.set(top);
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

    // Clouds: 3 modes ('shader', 'chunky', 'slabs')
    const cDens = g('sky.cloudDensity', 0.5);
    const cColor = g('sky.cloudColor', '#555555');
    cloudMode = g('sky.cloudMode', 'chunky');
    cloudHeight = g('sky.cloudHeight', 160);
    cloudDriftSpeed = g('sky.cloudDriftSpeed', 6);

    const showGeom = cDens > 0.01;
    clouds.slabMesh.visible = showGeom && cloudMode === 'slabs';
    clouds.slabMesh.material.color.set(cColor);
    clouds.slabMesh.material.opacity = Math.min(0.85, cDens * 0.72);

    clouds.chunkyMesh.visible = showGeom && cloudMode === 'chunky';
    clouds.chunkyMesh.material.color.set(cColor);

    sky.uniforms.uCloudColor.value.set(cColor);
    sky.uniforms.uCloudDensity.value = cloudMode === 'shader' ? cDens : 0.0;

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
    sky.mesh.position.copy(cameraPos);
    stars.position.copy(cameraPos);

    if (cloudMode === 'shader') {
      cloudShaderOffset += cloudDriftSpeed * 0.003 * dtSec;
      sky.uniforms.uCloudOffset.value = cloudShaderOffset;
    }

    const activeCloudMesh =
      clouds.chunkyMesh.visible ? clouds.chunkyMesh : clouds.slabMesh.visible ? clouds.slabMesh : null;

    if (activeCloudMesh) {
      const span = 1200;
      const half = 600;
      for (let i = 0; i < clouds.count; i++) {
        const s = clouds.seeds[i];
        s.x += cloudDriftSpeed * dtSec;
        if (s.x > half) s.x -= span;
        dummy.position.set(cameraPos.x + s.x, cloudHeight + s.yOff, cameraPos.z + s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(s.sx, s.sy * (cloudMode === 'chunky' ? 2.4 : 1.0), s.sz);
        dummy.updateMatrix();
        activeCloudMesh.setMatrixAt(i, dummy.matrix);
      }
      activeCloudMesh.instanceMatrix.needsUpdate = true;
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
