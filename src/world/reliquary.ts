import * as THREE from 'three';
import { CollisionWorld } from './collision';
import { SharedPropAssets } from './props';

interface SavedStencilState {
  stencilWrite: boolean;
  stencilRef: number;
  stencilFunc: THREE.StencilFunc;
  stencilFail: THREE.StencilOp;
  stencilZFail: THREE.StencilOp;
  stencilZPass: THREE.StencilOp;
}

export interface ReliquaryPlacement {
  thresholdX: number;
  thresholdY: number;
  thresholdZ: number;
  forwardX: number;
  forwardZ: number;
}

export const PORTAL_FIELD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const PORTAL_FIELD_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Distance from vertical edges (0 at left/right border, 1 at center)
    float edgeDist = min(vUv.x, 1.0 - vUv.x) * 2.0;
    float edgeGlow = pow(1.0 - clamp(edgeDist, 0.0, 1.0), 3.1);
    float innerRim = pow(1.0 - clamp(edgeDist, 0.0, 1.0), 9.0);

    // Subtle top/bottom energy framing
    float tbDist = min(vUv.y, 1.0 - vUv.y) * 2.0;
    float tbGlow = pow(1.0 - clamp(tbDist, 0.0, 1.0), 4.5) * 0.55;

    // Cheap vertically scrolling sine ripple + 2D noise wisps
    float ripple = sin(vUv.y * 28.0 - uTime * 3.4 + sin(vUv.x * 11.0 + uTime * 1.1) * 1.4) * 0.5 + 0.5;
    float n1 = vnoise(vec2(vUv.x * 5.0, vUv.y * 9.0 - uTime * 1.25));
    float n2 = vnoise(vec2(vUv.x * 11.0 - uTime * 0.35, vUv.y * 18.0 - uTime * 2.1));
    float energy = n1 * 0.65 + n2 * 0.35;

    // Keep center mostly translucent (~10-15% opacity) so the obelisk reads crisply
    float centerVeil = 0.09 + 0.05 * ripple * energy;
    float borderIntensity = edgeGlow * (0.65 + 0.55 * energy) + innerRim * 1.15 + tbGlow * (0.6 + 0.4 * energy);

    vec3 deepCyan = vec3(0.14, 0.58, 0.92);
    vec3 brightCyan = vec3(0.58, 0.93, 1.0);
    vec3 whiteCore = vec3(0.92, 0.98, 1.0);

    vec3 col = mix(deepCyan, brightCyan, clamp(edgeGlow * 1.15 + energy * 0.25, 0.0, 1.0));
    col = mix(col, whiteCore, clamp(innerRim * 1.1, 0.0, 1.0));

    float alpha = clamp((centerVeil + borderIntensity) * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha * 1.35, alpha);
  }
`;

const FLAME_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv;
    float sway = sin(uTime * 5.2 + uSeed + p.y * 6.0) * 0.08 * p.y;
    float dx = abs((p.x - 0.5) + sway);
    float taper = mix(0.22, 0.015, pow(p.y, 0.72));
    float core = smoothstep(taper, taper * 0.15, dx);
    float halo = smoothstep(taper * 2.4, 0.0, dx) * 0.55;
    float vFade = smoothstep(0.0, 0.12, p.y) * (1.0 - smoothstep(0.68, 1.0, p.y));
    float flicker = 0.88 + 0.12 * sin(uTime * 11.7 + uSeed * 3.1);
    float a = (core + halo) * vFade * flicker;
    vec3 col = mix(vec3(0.18, 0.78, 0.95), vec3(0.92, 1.0, 1.0), core);
    gl_FragColor = vec4(col * a * 1.5, a);
  }
`;

/**
 * Seamless Stencil-Buffer Reliquary Entrance (Zero Loading Screen).
 *
 * Local coordinate system (threshold at origin, rotated to match world forward):
 *   +Z -> OUT into the outdoor battlefield (aligned to the Obelisk sightline)
 *   -Z -> INSIDE the vaulted gothic cathedral nave (back wall at z = -34)
 *   Y = 0 -> outdoor ground level at the breach threshold landing
 */
export class ReliquarySystem {
  public readonly reliquaryGroup = new THREE.Group();
  public readonly reliquaryLightsGroup = new THREE.Group();
  public readonly reliquaryColliders = new CollisionWorld();
  public readonly exitBarrierCollider = new CollisionWorld();
  public inReliquary = true;

  public portalMaskMesh!: THREE.Mesh;
  public portalFieldMesh!: THREE.Mesh;
  public exitRiftMesh!: THREE.Mesh;

  // Dimensions (cathedral scale matching reference art)
  private readonly roomWidth = 26;
  private readonly roomLength = 34; // z: -34 .. 0
  private readonly wallHeight = 25;
  private readonly breachWidth = 5.4;
  private readonly breachHeight = 17.5;
  private readonly stairStartZ = -19.0;
  private readonly stairEndZ = -4.6;
  private readonly naveFloorY = -3.6;

  // Placement vectors in world XZ
  private thresholdPos = new THREE.Vector3(0, 0, 0);
  private forwardXZ = new THREE.Vector2(0, 1);
  private rightXZ = new THREE.Vector2(1, 0);
  private yaw = 0;

  // Runtime state
  private fieldMat!: THREE.ShaderMaterial;
  private exitRiftMat!: THREE.ShaderMaterial;
  private exitRiftTimer = 0;
  private flameMats: THREE.ShaderMaterial[] = [];
  private portalSpillLight!: THREE.PointLight;
  private brazierLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];
  private dustPoints: THREE.Points | null = null;
  private dustBaseY: Float32Array | null = null;
  private savedStencils = new Map<THREE.Material, SavedStencilState>();
  private sceneRef: THREE.Scene;

  // Scratch vectors
  private readonly tmpVec = new THREE.Vector3();

  // Transition callback for FOV kick, flash, fog lerp
  public onCrossPortal?: () => void;

  constructor(scene: THREE.Scene, assets: SharedPropAssets) {
    this.sceneRef = scene;
    this.reliquaryGroup.name = 'ReliquaryGroup';
    this.reliquaryLightsGroup.name = 'ReliquaryLightsGroup';
    this.buildArchitecture(assets);
    scene.add(this.reliquaryGroup);
    scene.add(this.reliquaryLightsGroup);
    scene.add(this.portalMaskMesh);
    scene.add(this.portalFieldMesh);
    scene.add(this.exitRiftMesh);
  }

  /** Build the vaulted gothic cathedral nave, carved monolith doors, statues, braziers, and portal planes. */
  private buildArchitecture(assets: SharedPropAssets): void {
    const stoneDarkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#22272f'),
      map: assets.textures.stoneAlbedo,
      normalMap: assets.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: assets.textures.stoneRoughness,
      roughness: 0.96,
      metalness: 0.08,
      fog: false,
    });

    const stoneCarvedMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#343f4a'),
      map: assets.textures.stoneAlbedo,
      normalMap: assets.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: assets.textures.stoneRoughness,
      roughness: 0.88,
      metalness: 0.14,
      fog: false,
    });

    const statueMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3b4956'),
      map: assets.textures.stoneAlbedo,
      normalMap: assets.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.78,
      metalness: 0.16,
      fog: false,
    });

    const sentinelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#13171d'),
      roughness: 0.92,
      metalness: 0.12,
      fog: false,
    });

    const runeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8beaff'),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const breachRimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c8f6ff'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const halfW = this.roomWidth * 0.5;
    const halfB = this.breachWidth * 0.5;

    // --- 1. Nave Floor & Upper Threshold Landing ---
    const naveFloor = new THREE.Mesh(
      new THREE.BoxGeometry(this.roomWidth + 2, 1.2, Math.abs(-this.roomLength - this.stairStartZ) + 1.5),
      stoneDarkMat
    );
    naveFloor.position.set(0, this.naveFloorY - 0.6, (-this.roomLength + this.stairStartZ) * 0.5 - 0.5);
    naveFloor.receiveShadow = true;
    this.reliquaryGroup.add(naveFloor);

    const landingLen = Math.abs(this.stairEndZ);
    const landing = new THREE.Mesh(
      new THREE.BoxGeometry(this.roomWidth + 2, 1.4, landingLen + 0.6),
      stoneCarvedMat
    );
    landing.position.set(0, -0.7, this.stairEndZ * 0.5 - 0.15);
    landing.receiveShadow = true;
    this.reliquaryGroup.add(landing);

    // Subtle glowing floor trim leading eyes toward the breach
    const runnerLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 15.5), runeMat);
    runnerLeft.position.set(-halfB - 0.15, this.naveFloorY + 0.03, -26.5);
    this.reliquaryGroup.add(runnerLeft);
    const runnerRight = runnerLeft.clone();
    runnerRight.position.x = halfB + 0.15;
    this.reliquaryGroup.add(runnerRight);

    // --- 2. Wide Central Staircase (InstancedMesh for low draw calls) ---
    const stepCount = 14;
    const stairDepth = this.stairEndZ - this.stairStartZ;
    const stepDepth = stairDepth / stepCount;
    const stepRise = Math.abs(this.naveFloorY) / stepCount;
    const stepWidth = 15.6;
    const stepGeo = new THREE.BoxGeometry(stepWidth, stepRise + 0.25, stepDepth + 0.12);
    const stepsInst = new THREE.InstancedMesh(stepGeo, stoneCarvedMat, stepCount);
    stepsInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < stepCount; i++) {
      const z = this.stairStartZ + (i + 0.5) * stepDepth;
      const topY = this.naveFloorY + (i + 1) * stepRise;
      dummy.position.set(0, topY - (stepRise + 0.25) * 0.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stepsInst.setMatrixAt(i, dummy.matrix);
    }
    stepsInst.instanceMatrix.needsUpdate = true;
    this.reliquaryGroup.add(stepsInst);

    // Side stair cheek walls
    const cheekGeo = new THREE.BoxGeometry(5.6, Math.abs(this.naveFloorY) + 1.4, stairDepth + 1.5);
    const cheekL = new THREE.Mesh(cheekGeo, stoneDarkMat);
    cheekL.position.set(-(stepWidth * 0.5 + 2.8), this.naveFloorY * 0.5 - 0.1, (this.stairStartZ + this.stairEndZ) * 0.5);
    this.reliquaryGroup.add(cheekL);
    const cheekR = cheekL.clone();
    cheekR.position.x = -cheekL.position.x;
    this.reliquaryGroup.add(cheekR);

    // --- 3. Side Walls & Back Wall (with dark stone high contrast) ---
    const wallGeo = new THREE.BoxGeometry(1.8, this.wallHeight + 8, this.roomLength + 2);
    const wallL = new THREE.Mesh(wallGeo, stoneDarkMat);
    wallL.position.set(-halfW - 0.6, this.wallHeight * 0.5 - 2, -this.roomLength * 0.5);
    this.reliquaryGroup.add(wallL);
    const wallR = wallL.clone();
    wallR.position.x = -wallL.position.x;
    this.reliquaryGroup.add(wallR);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(this.roomWidth + 4, this.wallHeight + 10, 1.8),
      stoneDarkMat
    );
    backWall.position.set(0, this.wallHeight * 0.5 - 2, -this.roomLength - 0.4);
    this.reliquaryGroup.add(backWall);

    // --- 4. Front Wall & Massive Ornate Monolithic Breach Doors ---
    const sideFrontW = halfW - halfB + 1.5;
    const frontWallGeo = new THREE.BoxGeometry(sideFrontW, this.wallHeight + 10, 2.2);
    const frontL = new THREE.Mesh(frontWallGeo, stoneDarkMat);
    frontL.position.set(-(halfB + sideFrontW * 0.5), this.wallHeight * 0.5 - 2, 0.2);
    this.reliquaryGroup.add(frontL);
    const frontR = frontL.clone();
    frontR.position.x = -frontL.position.x;
    this.reliquaryGroup.add(frontR);

    // Upper lintel closing the top above the breach opening
    const lintelH = this.wallHeight + 10 - this.breachHeight;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(this.breachWidth + 4, lintelH, 2.4), stoneDarkMat);
    lintel.position.set(0, this.breachHeight + lintelH * 0.5 - 0.2, 0.2);
    this.reliquaryGroup.add(lintel);

    // Ornate carved monolithic door slabs flanking the vertical slit
    const doorGeo = new THREE.BoxGeometry(3.6, this.breachHeight + 1.8, 1.6);
    const doorL = new THREE.Mesh(doorGeo, stoneCarvedMat);
    doorL.position.set(-(halfB + 1.8), (this.breachHeight + 1.8) * 0.5 - 0.2, -0.55);
    this.reliquaryGroup.add(doorL);
    const doorR = doorL.clone();
    doorR.position.x = -doorL.position.x;
    this.reliquaryGroup.add(doorR);

    // Vertical glowing cyan-white breach rim molding
    const rimVertGeo = new THREE.BoxGeometry(0.24, this.breachHeight + 0.6, 0.35);
    const rimL = new THREE.Mesh(rimVertGeo, breachRimMat);
    rimL.position.set(-halfB - 0.08, this.breachHeight * 0.5, -0.2);
    this.reliquaryGroup.add(rimL);
    const rimR = rimL.clone();
    rimR.position.x = halfB + 0.08;
    this.reliquaryGroup.add(rimR);

    const rimTop = new THREE.Mesh(new THREE.BoxGeometry(this.breachWidth + 0.5, 0.32, 0.38), breachRimMat);
    rimTop.position.set(0, this.breachHeight + 0.1, -0.2);
    this.reliquaryGroup.add(rimTop);

    // Pointed gothic crest crowning the breach doorway (matching reference art)
    const crestGeo = new THREE.ConeGeometry(4.6, 5.2, 4);
    const crest = new THREE.Mesh(crestGeo, stoneCarvedMat);
    crest.position.set(0, this.breachHeight + 2.5, -0.55);
    crest.rotation.y = Math.PI * 0.25;
    crest.scale.set(1.15, 1.0, 0.35);
    this.reliquaryGroup.add(crest);

    // Subtle filigree ribs framing the outer door monoliths
    const ribGeo = new THREE.BoxGeometry(0.55, 1.2, 0.55);
    const trimCount = 12;
    const trimInst = new THREE.InstancedMesh(ribGeo, stoneCarvedMat, trimCount * 2);
    let tIdx = 0;
    for (let i = 0; i < trimCount; i++) {
      const y = 0.8 + i * 1.45;
      for (const side of [-1, 1]) {
        dummy.position.set(side * (halfB + 3.65), y, -1.25);
        dummy.rotation.set(0, 0, side * 0.18);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trimInst.setMatrixAt(tIdx++, dummy.matrix);
      }
    }
    trimInst.instanceMatrix.needsUpdate = true;
    this.reliquaryGroup.add(trimInst);

    // --- 5. Vaulted Gothic Ribbed Ceiling & Rune Bands (InstancedMesh) ---
    const archCount = 6;
    const segsPerArch = 16;
    const archRadius = halfW + 0.2;
    const springY = 12.2;
    const ribSegGeo = new THREE.BoxGeometry(1.15, 2.35, 1.15);
    const runeSegGeo = new THREE.BoxGeometry(0.18, 1.9, 0.22);

    const archRibInst = new THREE.InstancedMesh(ribSegGeo, stoneCarvedMat, archCount * segsPerArch);
    const archRuneInst = new THREE.InstancedMesh(runeSegGeo, runeMat, archCount * segsPerArch);
    const ceilingShell = new THREE.Mesh(
      new THREE.CylinderGeometry(archRadius + 1.0, archRadius + 1.0, this.roomLength + 2, 20, 1, true, 0, Math.PI),
      stoneDarkMat
    );
    ceilingShell.material = stoneDarkMat.clone();
    ceilingShell.material.side = THREE.BackSide;
    ceilingShell.rotation.z = Math.PI * 0.5;
    ceilingShell.rotation.y = Math.PI * 0.5;
    ceilingShell.position.set(0, springY, -this.roomLength * 0.5);
    this.reliquaryGroup.add(ceilingShell);

    let rIdx = 0;
    for (let a = 0; a < archCount; a++) {
      const z = -2.8 - a * 5.6;
      for (let s = 0; s < segsPerArch; s++) {
        const u = (s + 0.5) / segsPerArch;
        const ang = u * Math.PI;
        // Slight gothic point apex
        const x = Math.cos(ang) * (archRadius - 0.35);
        const y = springY + Math.sin(ang) * (archRadius * 0.96) + Math.pow(Math.sin(ang), 4) * 1.4;
        const rotZ = ang;

        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, rotZ);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        archRibInst.setMatrixAt(rIdx, dummy.matrix);

        // Glowing cyan rune band tracing the inner curve
        dummy.position.set(x * 0.94, y - Math.sin(ang) * 0.72, z);
        dummy.rotation.set(0, 0, rotZ);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        archRuneInst.setMatrixAt(rIdx, dummy.matrix);
        rIdx++;
      }
    }
    archRibInst.instanceMatrix.needsUpdate = true;
    archRuneInst.instanceMatrix.needsUpdate = true;
    this.reliquaryGroup.add(archRibInst);
    this.reliquaryGroup.add(archRuneInst);

    // Tall vertical buttress pilasters under every arch
    const pilasterGeo = new THREE.BoxGeometry(1.5, springY + 4.5, 1.5);
    const pilInst = new THREE.InstancedMesh(pilasterGeo, stoneCarvedMat, archCount * 2);
    let pIdx = 0;
    for (let a = 0; a < archCount; a++) {
      const z = -2.8 - a * 5.6;
      for (const side of [-1, 1]) {
        dummy.position.set(side * (halfW - 0.4), (springY - 3.6) * 0.5, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pilInst.setMatrixAt(pIdx++, dummy.matrix);
      }
    }
    pilInst.instanceMatrix.needsUpdate = true;
    this.reliquaryGroup.add(pilInst);

    // --- 6. Monumental Hooded Guardian Statues flanking the Breach Doorway ---
    const buildGuardianStatue = (side: number): THREE.Group => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 4.2), stoneDarkMat);
      base.position.y = 1.2;
      g.add(base);

      const robe = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 2.25, 9.6, 8), statueMat);
      robe.position.y = 7.0;
      g.add(robe);

      const shoulders = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.8, 2.7), statueMat);
      shoulders.position.set(0, 11.4, 0.2);
      g.add(shoulders);

      // Folded gauntleted arms across chest
      const arms = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.35, 1.75), stoneCarvedMat);
      arms.position.set(0, 10.2, 1.0);
      g.add(arms);

      // Deep cowl / hood leaning inward toward the portal seam
      const hood = new THREE.Mesh(new THREE.ConeGeometry(1.65, 3.6, 7), statueMat);
      hood.position.set(-side * 0.35, 14.0, 0.35);
      hood.rotation.z = side * 0.22;
      hood.rotation.x = 0.25;
      g.add(hood);

      const faceVoid = new THREE.Mesh(
        new THREE.SphereGeometry(0.75, 8, 8),
        sentinelMat
      );
      faceVoid.position.set(-side * 0.25, 13.0, 0.9);
      g.add(faceVoid);

      // Subtle lean inward for monumental framing
      g.rotation.z = side * 0.08;
      g.rotation.y = -side * 0.35;
      return g;
    };

    const guardianL = buildGuardianStatue(-1);
    guardianL.position.set(-halfB - 5.6, -0.35, -3.2);
    this.reliquaryGroup.add(guardianL);

    const guardianR = buildGuardianStatue(1);
    guardianR.position.set(halfB + 5.6, -0.35, -3.2);
    this.reliquaryGroup.add(guardianR);

    // --- 7. Foreground Silhouetted Sentinel Statues/Pillars flanking the lower approach stairs ---
    const buildSentinel = (side: number): THREE.Group => {
      const g = new THREE.Group();
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.2, 3.0), sentinelMat);
      plinth.position.y = 1.6;
      g.add(plinth);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.5, 8.2, 6), sentinelMat);
      body.position.y = 7.2;
      g.add(body);
      const helm = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.6, 5), sentinelMat);
      helm.position.set(-side * 0.15, 12.2, 0.15);
      helm.rotation.z = side * 0.12;
      g.add(helm);
      return g;
    };

    const sentL = buildSentinel(-1);
    sentL.position.set(-9.6, this.naveFloorY, -21.2);
    this.reliquaryGroup.add(sentL);

    const sentR = buildSentinel(1);
    sentR.position.set(9.6, this.naveFloorY, -21.2);
    this.reliquaryGroup.add(sentR);

    // --- 8. Tall Pedestal Braziers with Thin Vertical Cyan Flame Billboards ---
    const flameGeo = new THREE.PlaneGeometry(1.15, 3.1);
    for (const side of [-1, 1]) {
      const bx = side * 6.8;
      const bz = -6.8;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.35, 3.8, 7), stoneCarvedMat);
      base.position.set(bx, 1.4, bz);
      this.reliquaryGroup.add(base);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 0.72, 0.85, 8), stoneDarkMat);
      bowl.position.set(bx, 3.65, bz);
      this.reliquaryGroup.add(bowl);

      const fMat = new THREE.ShaderMaterial({
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: side > 0 ? 2.7 : 0.4 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.flameMats.push(fMat);

      const flameA = new THREE.Mesh(flameGeo, fMat);
      flameA.position.set(bx, 5.4, bz);
      this.reliquaryGroup.add(flameA);
      const flameB = flameA.clone();
      flameB.rotation.y = Math.PI * 0.5;
      this.reliquaryGroup.add(flameB);
    }

    // --- 9. Capped Dynamic Lights (kept in scene outside reliquaryGroup so light count never changes!) ---
    // Setting light.intensity = 0 on exit avoids Three.js recompiling every lit shader on the crossing frame.
    this.portalSpillLight = new THREE.PointLight('#8beeff', 42, 46, 1.35);
    this.portalSpillLight.position.set(0, 7.6, -2.8);
    this.reliquaryLightsGroup.add(this.portalSpillLight);

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const bLight = new THREE.PointLight('#4de2ff', 14, 18, 1.6);
      bLight.position.set(side * 6.8, 5.8, -6.8);
      this.reliquaryLightsGroup.add(bLight);
      this.brazierLights.push({ light: bLight, base: 14, phase: i * 2.3 });
    }

    // --- 10. Floating Cyan-Lit Dust Motes near the Doorway ---
    const dustCount = 90;
    const dustPositions = new Float32Array(dustCount * 3);
    this.dustBaseY = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3 + 0] = (Math.random() - 0.5) * 18;
      const y = -1.5 + Math.random() * 17;
      dustPositions[i * 3 + 1] = y;
      this.dustBaseY[i] = y;
      dustPositions[i * 3 + 2] = -1.2 - Math.random() * 24;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#a8f4ff',
      size: 0.16,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.reliquaryGroup.add(this.dustPoints);

    // --- 11. Stencil Portal Mask & Translucent Energy Membrane ---
    const maskGeo = new THREE.PlaneGeometry(this.breachWidth, this.breachHeight);
    const maskMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.ReplaceStencilOp,
    });
    this.portalMaskMesh = new THREE.Mesh(maskGeo, maskMat);
    this.portalMaskMesh.name = 'PortalMaskMesh';
    this.portalMaskMesh.renderOrder = -10;

    this.fieldMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_FIELD_VERTEX,
      fragmentShader: PORTAL_FIELD_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.portalFieldMesh = new THREE.Mesh(maskGeo, this.fieldMat);
    this.portalFieldMesh.name = 'PortalFieldMesh';
    this.portalFieldMesh.renderOrder = 25;

    // Fading one-way rift visible briefly behind the player after stepping out
    this.exitRiftMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_FIELD_VERTEX,
      fragmentShader: PORTAL_FIELD_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.exitRiftMesh = new THREE.Mesh(maskGeo, this.exitRiftMat);
    this.exitRiftMesh.name = 'ExitRiftMesh';
    this.exitRiftMesh.renderOrder = 25;
    this.exitRiftMesh.visible = false;
  }

  /**
   * Align the reliquary threshold directly with the Mega Statues canyon (or spawnPos)
   * looking straight along the player's forward sightline toward the Obelisk.
   */
  public place(p: ReliquaryPlacement): void {
    this.thresholdPos.set(p.thresholdX, p.thresholdY, p.thresholdZ);
    const fl = Math.hypot(p.forwardX, p.forwardZ) || 1;
    this.forwardXZ.set(p.forwardX / fl, p.forwardZ / fl);
    this.rightXZ.set(-this.forwardXZ.y, this.forwardXZ.x);
    this.yaw = Math.atan2(this.forwardXZ.x, this.forwardXZ.y);

    this.reliquaryGroup.position.copy(this.thresholdPos);
    this.reliquaryGroup.rotation.y = this.yaw;
    this.reliquaryLightsGroup.position.copy(this.thresholdPos);
    this.reliquaryLightsGroup.rotation.y = this.yaw;

    // Doorway mask sits exactly at local z = 0, y = breachHeight / 2
    this.portalMaskMesh.position.set(p.thresholdX, p.thresholdY + this.breachHeight * 0.5, p.thresholdZ);
    this.portalMaskMesh.rotation.y = this.yaw;

    // Energy membrane sits slightly inside (-0.06m along forward)
    this.portalFieldMesh.position.set(
      p.thresholdX - this.forwardXZ.x * 0.06,
      p.thresholdY + this.breachHeight * 0.5,
      p.thresholdZ - this.forwardXZ.y * 0.06
    );
    this.portalFieldMesh.rotation.y = this.yaw;

    // One-way exit rift behind the player
    this.exitRiftMesh.position.copy(this.portalMaskMesh.position);
    this.exitRiftMesh.rotation.y = this.yaw;

    this.rebuildColliders();
  }

  private toWorldXZ(localX: number, localZ: number): { x: number; z: number } {
    return {
      x: this.thresholdPos.x + this.rightXZ.x * localX + this.forwardXZ.x * localZ,
      z: this.thresholdPos.z + this.rightXZ.y * localX + this.forwardXZ.y * localZ,
    };
  }

  private rebuildColliders(): void {
    this.reliquaryColliders.clear();
    const topY = this.thresholdPos.y + this.wallHeight + 10;
    const halfW = this.roomWidth * 0.5;
    const halfB = this.breachWidth * 0.5;

    // Left & right nave walls
    for (const side of [-1, 1]) {
      const wp = this.toWorldXZ(side * (halfW - 0.1), -this.roomLength * 0.5);
      this.reliquaryColliders.addBox(wp.x, wp.z, 1.8, this.roomLength + 2, this.yaw, topY);
    }

    // Back wall
    const bp = this.toWorldXZ(0, -this.roomLength + 0.1);
    this.reliquaryColliders.addBox(bp.x, bp.z, this.roomWidth + 2, 1.8, this.yaw, topY);

    // Front wall flanks leaving the vertical breach opening clear
    const flankW = halfW - halfB + 1.0;
    for (const side of [-1, 1]) {
      const fp = this.toWorldXZ(side * (halfB + flankW * 0.5), -0.3);
      this.reliquaryColliders.addBox(fp.x, fp.z, flankW, 2.2, this.yaw, topY);
    }

    // Cheek walls flanking the central staircase
    const stairDepth = this.stairEndZ - this.stairStartZ;
    for (const side of [-1, 1]) {
      const cp = this.toWorldXZ(side * (7.8 + 2.8), (this.stairStartZ + this.stairEndZ) * 0.5);
      this.reliquaryColliders.addBox(cp.x, cp.z, 5.6, stairDepth + 0.8, this.yaw, this.thresholdPos.y + 4.5);
    }

    // Guardian statues near doorway
    for (const side of [-1, 1]) {
      const gp = this.toWorldXZ(side * (halfB + 5.6), -3.2);
      this.reliquaryColliders.addCircle(gp.x, gp.z, 2.4, this.thresholdPos.y + 18);
    }

    // Lower sentinel pillars
    for (const side of [-1, 1]) {
      const sp = this.toWorldXZ(side * 9.6, -21.2);
      this.reliquaryColliders.addCircle(sp.x, sp.z, 1.8, this.thresholdPos.y + 14);
    }

    // Brazier pedestals
    for (const side of [-1, 1]) {
      const brp = this.toWorldXZ(side * 6.8, -6.8);
      this.reliquaryColliders.addCircle(brp.x, brp.z, 1.35, this.thresholdPos.y + 5);
    }

    // One-way boundary barrier across the breach once player exits
    this.exitBarrierCollider.clear();
    const barrierP = this.toWorldXZ(0, -0.75);
    this.exitBarrierCollider.addBox(barrierP.x, barrierP.z, this.roomWidth + 4, 1.4, this.yaw, topY);
  }

  /** World spawn position inside the back of the nave looking straight up the stairs through the breach. */
  public getSpawnWorldPos(): THREE.Vector3 {
    const p = this.toWorldXZ(0, -25.5);
    return new THREE.Vector3(p.x, this.thresholdPos.y + this.naveFloorY + 2.15, p.z);
  }

  /**
   * Returns true if world (x, z) falls inside the reliquary footprint padded by
   * `sidePad` on the sides, `forwardPad` past the breach threshold, and `backPad` behind the nave.
   */
  public isInsideFootprint(
    worldX: number,
    worldZ: number,
    sidePad = 4,
    forwardPad = 10,
    backPad = 4
  ): boolean {
    const dx = worldX - this.thresholdPos.x;
    const dz = worldZ - this.thresholdPos.z;
    const localZ = dx * this.forwardXZ.x + dz * this.forwardXZ.y;
    const localX = dx * this.rightXZ.x + dz * this.rightXZ.y;
    return (
      Math.abs(localX) <= this.roomWidth * 0.5 + sidePad &&
      localZ >= -(this.roomLength + backPad) &&
      localZ <= forwardPad
    );
  }

  /** Smooth stair/nave floor height query while `inReliquary === true`. */
  public getFloorY(worldX: number, worldZ: number): number | null {
    if (!this.inReliquary) return null;
    const dx = worldX - this.thresholdPos.x;
    const dz = worldZ - this.thresholdPos.z;
    const localZ = dx * this.forwardXZ.x + dz * this.forwardXZ.y;
    const localX = dx * this.rightXZ.x + dz * this.rightXZ.y;

    if (Math.abs(localX) > this.roomWidth * 0.5 + 1.5) return null;
    if (localZ < -this.roomLength - 1.0 || localZ > 0.4) return null;

    if (localZ <= this.stairStartZ) {
      return this.thresholdPos.y + this.naveFloorY;
    }
    if (localZ >= this.stairEndZ) {
      return this.thresholdPos.y;
    }
    const t = (localZ - this.stairStartZ) / (this.stairEndZ - this.stairStartZ);
    return this.thresholdPos.y + this.naveFloorY * (1.0 - t);
  }

  /** Reset player back into the reliquary (e.g. respawn or seed change). */
  public enterReliquary(): void {
    this.inReliquary = true;
    this.reliquaryGroup.visible = true;
    this.portalMaskMesh.visible = true;
    this.portalFieldMesh.visible = true;
    this.exitRiftMesh.visible = false;
    this.exitRiftTimer = 0;
    this.portalSpillLight.intensity = 42;
    for (let i = 0; i < this.brazierLights.length; i++) {
      this.brazierLights[i].light.intensity = this.brazierLights[i].base;
    }
    this.syncWorldStencils();
  }

  /** Triggered when the player crosses from inside to outside across the breach plane. */
  public exitReliquary(): void {
    if (!this.inReliquary) return;
    // Pick up materials cloned since the last sync so the restore below covers them too
    this.syncWorldStencils();
    this.inReliquary = false;
    this.reliquaryGroup.visible = false;
    this.portalMaskMesh.visible = false;
    this.portalFieldMesh.visible = false;
    // Zero intensities while keeping lights visible so Three.js active light count stays constant (zero shader recompile hitch)
    this.portalSpillLight.intensity = 0;
    for (let i = 0; i < this.brazierLights.length; i++) {
      this.brazierLights[i].light.intensity = 0;
    }
    this.restoreWorldStencils();

    // Show fading one-way cyan rift behind the player
    this.exitRiftMesh.visible = true;
    this.exitRiftTimer = 1.6;
    this.exitRiftMat.uniforms.uOpacity.value = 0.95;

    this.onCrossPortal?.();
  }

  /** Apply stencil EqualStencilFunc == 1 to all outdoor materials so they render only inside the breach. */
  public syncWorldStencils(): void {
    if (!this.inReliquary) return;
    const skipRoots = new Set<THREE.Object3D>([
      this.reliquaryGroup,
      this.portalMaskMesh,
      this.portalFieldMesh,
      this.exitRiftMesh,
    ]);

    const applyToMaterial = (mat: THREE.Material) => {
      if (!this.savedStencils.has(mat)) {
        // A material cloned from an already-patched one inherits the portal stencil. Saving that as its
        // "original" would leave it invisible forever after the crossing, so save the defaults instead.
        const inherited = mat.stencilWrite && mat.stencilRef === 1 && mat.stencilFunc === THREE.EqualStencilFunc;
        this.savedStencils.set(mat, {
          stencilWrite: inherited ? false : mat.stencilWrite,
          stencilRef: inherited ? 0 : mat.stencilRef,
          stencilFunc: inherited ? THREE.AlwaysStencilFunc : mat.stencilFunc,
          stencilFail: mat.stencilFail,
          stencilZFail: mat.stencilZFail,
          stencilZPass: mat.stencilZPass,
        });
      }
      mat.stencilWrite = true;
      mat.stencilRef = 1;
      mat.stencilFunc = THREE.EqualStencilFunc;
      mat.stencilFail = THREE.KeepStencilOp;
      mat.stencilZFail = THREE.KeepStencilOp;
      mat.stencilZPass = THREE.KeepStencilOp;
    };

    const visit = (obj: THREE.Object3D) => {
      if (skipRoots.has(obj)) return;
      const mesh = obj as THREE.Mesh;
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          for (let i = 0; i < mesh.material.length; i++) applyToMaterial(mesh.material[i]);
        } else {
          applyToMaterial(mesh.material);
        }
      }
      const children = obj.children;
      for (let i = 0; i < children.length; i++) visit(children[i]);
    };
    visit(this.sceneRef);
  }

  /** Restore all outdoor materials to normal full-screen rendering (no stencil test). */
  public restoreWorldStencils(): void {
    for (const [mat, saved] of this.savedStencils.entries()) {
      mat.stencilWrite = saved.stencilWrite;
      mat.stencilRef = saved.stencilRef;
      mat.stencilFunc = saved.stencilFunc;
      mat.stencilFail = saved.stencilFail;
      mat.stencilZFail = saved.stencilZFail;
      mat.stencilZPass = saved.stencilZPass;
    }
    this.savedStencils.clear();
  }

  /** Per-frame update: animate energy membrane, flames, dust motes, and test doorway crossing plane. */
  public update(dt: number, elapsed: number, camPos: THREE.Vector3): void {
    if (this.inReliquary) {
      this.fieldMat.uniforms.uTime.value = elapsed;

      for (let i = 0; i < this.flameMats.length; i++) {
        this.flameMats[i].uniforms.uTime.value = elapsed;
      }

      for (let i = 0; i < this.brazierLights.length; i++) {
        const b = this.brazierLights[i];
        b.light.intensity = b.base + Math.sin(elapsed * 8.5 + b.phase) * 1.8 + Math.cos(elapsed * 14.3 + b.phase) * 0.9;
      }

      if (this.dustPoints && this.dustBaseY) {
        const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          attr.setY(i, this.dustBaseY[i] + Math.sin(elapsed * 0.65 + i * 1.37) * 0.45);
        }
        attr.needsUpdate = true;
      }

      // Threshold crossing check: signed distance along forward axis across local z = 0
      this.tmpVec.subVectors(camPos, this.thresholdPos);
      const signedDist = this.tmpVec.x * this.forwardXZ.x + this.tmpVec.z * this.forwardXZ.y;
      if (signedDist >= 0.08) {
        this.exitReliquary();
      }
    } else if (this.exitRiftTimer > 0) {
      this.exitRiftTimer = Math.max(0, this.exitRiftTimer - dt);
      this.exitRiftMat.uniforms.uTime.value = elapsed;
      const t = this.exitRiftTimer / 1.6;
      this.exitRiftMat.uniforms.uOpacity.value = t * t * 0.95;
      if (this.exitRiftTimer <= 0) {
        this.exitRiftMesh.visible = false;
      }
    }
  }
}
