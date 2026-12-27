import * as THREE from 'three';
import { PowerId, POWERS } from '../game/powers';
import { iconImage } from '../ui/buildIcons';

/** Two over each of the six POIs. */
const MAX_ICONS = 12;
/** The picture holds every power twice: as it is, and with the + of an evolution. */
const COLS = 4;
const ROWS = Math.ceil((POWERS.length * 2) / COLS);
const CELL = 256;
const GOLD = '#e0a634';
const DARK = '#15100c';
/** The most fog may cover of them, or nobody could see from afar what a POI offers. */
const MAX_FOG = 0.35;

const VERTEX = /* glsl */ `
  attribute vec2 aCell;
  varying vec2 vUv;
  varying float vDist;
  void main() {
    vUv = (aCell + uv) / vec2(${COLS.toFixed(1)}, ${ROWS.toFixed(1)});
    // Always faces the camera: the matrix only holds where it is and how large
    vec4 mv = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
    mv.xy += position.xy * instanceMatrix[0].x;
    vDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uFog;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vDist;
  void main() {
    vec4 c = texture2D(uAtlas, vUv);
    if (c.a < 0.02) discard;
    float fog = min(${MAX_FOG.toFixed(2)}, 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist));
    // Stays under the bloom threshold (0.82)
    gl_FragColor = vec4(mix(c.rgb * 0.95, uFog, fog), c.a);
  }
`;

const M = new THREE.Matrix4();

/** The powers over the POIs, as large gold coins that always face the player. One draw call. */
export class PowerIcons {
  private readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly cells = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ICONS * 2), 2);
  private readonly atlas: THREE.CanvasTexture;

  constructor(scene: THREE.Scene) {
    const canvas = document.createElement('canvas');
    canvas.width = COLS * CELL;
    canvas.height = ROWS * CELL;
    this.atlas = new THREE.CanvasTexture(canvas);
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.atlas.anisotropy = 4;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uAtlas: { value: this.atlas }, uFog: { value: new THREE.Color() }, uFogDensity: { value: 0 } },
      transparent: true,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute('aCell', this.cells);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_ICONS);
    this.mesh.name = 'PowerIcons';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
    for (let i = 0; i < MAX_ICONS; i++) this.hide(i);
    scene.add(this.mesh);
  }

  /** Paints them. Call before the warm-up frame. */
  public async draw(): Promise<void> {
    const c = (this.atlas.image as HTMLCanvasElement).getContext('2d')!;
    for (const [i, p] of POWERS.entries()) {
      const img = await iconImage(p.id, GOLD, 140);
      for (const evolved of [0, 1]) {
        const k = i + evolved * POWERS.length;
        c.save();
        c.translate(((k % COLS) + 0.5) * CELL, (Math.floor(k / COLS) + 0.5) * CELL);
        const disc = (x: number, y: number, r: number, color: string): void => {
          c.fillStyle = color;
          c.beginPath();
          c.arc(x, y, r, 0, Math.PI * 2);
          c.fill();
        };
        disc(0, 0, 120, GOLD);
        disc(0, 0, 107, DARK);
        c.drawImage(img, -70, -70, 140, 140);
        if (evolved) {
          disc(80, -80, 42, DARK);
          disc(80, -80, 36, GOLD);
          c.fillStyle = DARK;
          c.fillRect(56, -86, 48, 12);
          c.fillRect(74, -104, 12, 48);
        }
        c.restore();
      }
    }
    this.atlas.needsUpdate = true;
  }

  public show(i: number, id: PowerId, evolved: boolean, x: number, y: number, z: number, size: number): void {
    const k = POWERS.findIndex((p) => p.id === id) + (evolved ? POWERS.length : 0);
    // Rows run from the bottom of the picture up
    this.cells.setXY(i, k % COLS, ROWS - 1 - Math.floor(k / COLS));
    this.mesh.setMatrixAt(i, M.makeScale(size, size, size).setPosition(x, y, z));
  }

  public hide(i: number): void {
    this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0));
  }

  /** Call after the last `show` or `hide` of a frame. */
  public commit(fog: THREE.FogExp2 | null): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cells.needsUpdate = true;
    const u = this.mesh.material.uniforms;
    if (fog) (u.uFog.value as THREE.Color).copy(fog.color);
    u.uFogDensity.value = fog?.density ?? 0;
  }
}
