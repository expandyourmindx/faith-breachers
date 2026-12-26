import * as THREE from 'three';
import { audioBus } from '../audio/events';
import type { GameplayConfig } from '../game/gameConfig';
import { TITLE_IDS, type TitleId, TITLES } from '../game/titles';
import type { AtmosphereConfig } from './atmosphereConfig';
import type { WorldSampler } from './biomes';
import type { CollisionWorld } from './collision';
import type { WorldParams } from './types';

const FONT = 'Anton';
const FONT_URL = '/fonts/Anton-Regular.ttf';
/** Pixels per letter height of the first line, and the empty edge around the text. */
const LETTER_PX = 240;
const EDGE_PX = 12;
/** Space between two lines, as a share of the letters above it. */
const LINE_GAP = 0.2;
/** Meters between ground samples. */
const STEP = 3;
/** Kept free between the text and the walls of a gorge or street, and the smallest its letters ever get. Meters. */
const WALL_GAP = 2;
const MIN_LETTERS = 1.2;
/** Shares of its distance it may stand at, and how much larger it has to look from there. */
const CLOSER = [1, 0.85, 0.7, 0.6];
const CLOSER_GAIN = 1.1;
/** The narrow setting is used where its letters come out this much larger. */
const NARROW_GAIN = 1.1;
/** Share of the gap between walls it fills at most. */
const FILL = 0.92;
/** Meters of the Obelisk's foot it may cover: a quarter of it. */
const OBELISK_FOOT = 50;
/** Trunks closer than this to the line to the Obelisk do not count: there is no fitting beside them. */
const TRUNK_LANE = 5;
/** Nothing stands closer to the Obelisk's middle than this. */
const OBELISK_RADIUS = 27;
/**
 * Where something stands in the way it turns aside, in steps of this many degrees. Each step costs this share of the
 * text's width, so it only turns as far as is worth it. There are twice this many lines of sight, and one in the middle.
 */
const TURN_DEG = 7.5;
const TURN_COST = 0.04;
const SIGHTS = 3;
/** Things that end this far above the eyes do not count: it is seen over them. A line of sight must reach this share of the distance. */
const LOOK_OVER = 2;
const CLEAR_VIEW = 0.7;
const MIN_DIST = 16;
/** Up close it is gone by `titleNear`, but never farther away than this share of the distance it stood at. */
const NEAR_SHARE = 0.4;
/** Seconds in which it appears. */
const APPEAR_SEC = 0.35;
/** Brightness of the letters. Below the bloom threshold (0.82), so they never glow. */
const BRIGHT = 0.78;
/** How much of the mood's light color they take on, and the most fog may cover of them. */
const TINT = 0.5;
const MAX_FOG = 0.3;

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uText;
  uniform vec3 uColor;
  uniform vec3 uFog;
  uniform float uFogDensity;
  uniform float uOpacity;
  uniform float uNear;
  varying vec2 vUv;
  varying vec3 vView;
  void main() {
    // Per pixel: the whole text is one plane, much wider than it is far away
    float dist = length(vView);
    float ink = texture2D(uText, vUv).r;
    // One pixel wide edge at any distance
    float a = clamp((ink - 0.5) / max(fwidth(ink), 1e-3) + 0.5, 0.0, 1.0);
    // Gone before it could stand between the player and an enemy
    a *= uOpacity * smoothstep(uNear, uNear * 2.0, dist);
    if (a < 0.004) discard;
    float fog = min(${MAX_FOG.toFixed(2)}, 1.0 - exp(-uFogDensity * uFogDensity * dist * dist));
    gl_FragColor = vec4(mix(uColor, uFog, fog), a);
  }
`;

/** One way to set a title. Width and height of the whole block are in letter heights of the first line. */
interface Setting {
  texture: THREE.Texture | null;
  width: number;
  height: number;
}

interface Title {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  wide: Setting;
  narrow: Setting;
  /** Seconds since it appeared, on screen so far, and since it began to fade. -1: not yet, or not shown. */
  age: number;
  seen: number;
  fading: number;
  /** Meters from where it was read first. */
  dist: number;
}

const BLANK: Setting = { texture: null, width: 1, height: 1 };

/** Huge flat letters that stand in the world for a moment: `TITLES`. */
export class WorldTitles {
  /** Resolves once the font is there and every text is drawn. */
  public readonly ready: Promise<void>;
  private readonly titles = {} as Record<TitleId, Title>;
  private readonly color = { value: new THREE.Color(BRIGHT, BRIGHT, BRIGHT) };
  private readonly fogColor = { value: new THREE.Color() };
  private readonly fogDensity = { value: 0 };
  /** Looks for the place of a title that is to appear, a little each frame. */
  private pending: { id: TitleId; search: Generator<void> } | null = null;
  /** How strongly the title in view shows, 0 to 1. Nothing should be drawn over it. */
  public strength = 0;
  private readonly point = new THREE.Vector3();
  private readonly touch = { x: 0, z: 0, nx: 0, nz: 0 };
  private readonly tint = new THREE.Color();

  constructor(scene: THREE.Scene, private readonly cfg: GameplayConfig) {
    for (const id of TITLE_IDS) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uText: { value: null }, uColor: this.color, uFog: this.fogColor, uFogDensity: this.fogDensity,
          uOpacity: { value: 0 }, uNear: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), mat);
      mesh.name = `Title ${id}`;
      mesh.visible = false;
      scene.add(mesh);
      this.titles[id] = { mesh, wide: BLANK, narrow: BLANK, age: -1, seen: 0, fading: -1, dist: 1 };
    }
    this.ready = this.draw();
  }

  private async draw(): Promise<void> {
    try {
      document.fonts.add(await new FontFace(FONT, `url(${FONT_URL})`).load());
    } catch (e) {
      console.warn('[Titles] Font missing, using a stand-in', e);
    }
    for (const id of TITLE_IDS) {
      const t = this.titles[id];
      const { lines, narrow } = TITLES[id];
      t.wide = this.set(lines);
      t.narrow = narrow ? this.set(narrow) : t.wide;
      t.mesh.material.uniforms.uText.value = t.wide.texture;
    }
  }

  private set(lines: string[]): Setting {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const font = (px: number): string => `${px}px ${FONT}, Impact, sans-serif`;
    ctx.font = font(100);
    const cap = ctx.measureText('H').actualBoundingBoxAscent / 100;
    const boxes = lines.map((l) => {
      const m = ctx.measureText(l);
      return { left: m.actualBoundingBoxLeft / 100, width: (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) / 100 };
    });
    // Font size of each line that makes it as wide as the first
    const width = (boxes[0].width * LETTER_PX) / cap;
    const sizes = boxes.map((b) => width / b.width);
    let height = 0;
    const baselines = sizes.map((s, i) => {
      if (i > 0) height += sizes[i - 1] * cap * LINE_GAP;
      return (height += s * cap);
    });
    canvas.width = Math.ceil(width) + EDGE_PX * 2;
    canvas.height = Math.ceil(height) + EDGE_PX * 2;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    lines.forEach((l, i) => {
      ctx.font = font(sizes[i]);
      ctx.fillText(l, EDGE_PX + boxes[i].left * sizes[i], EDGE_PX + baselines[i]);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 8;
    return { texture, width: canvas.width / LETTER_PX, height: canvas.height / LETTER_PX };
  }

  /** Puts every text on the graphics card. The shader is warmed up with the scene. */
  public warmUp(renderer: THREE.WebGLRenderer): void {
    for (const id of TITLE_IDS) {
      const { wide, narrow } = this.titles[id];
      if (wide.texture) renderer.initTexture(wide.texture);
      if (narrow.texture) renderer.initTexture(narrow.texture);
    }
  }

  /** The letters take on the light of the mood. */
  public setMood(cfg: AtmosphereConfig): void {
    const c = this.color.value.set(cfg.ambientColor).multiplyScalar(cfg.ambientIntensity);
    c.add(this.tint.set(cfg.hemiSky).multiplyScalar(cfg.hemiIntensity));
    c.add(this.tint.set(cfg.beaconLightColor).multiplyScalar(cfg.beaconLightIntensity));
    c.multiplyScalar(1 / Math.max(c.r, c.g, c.b, 1e-3));
    c.lerp(this.tint.setRGB(1, 1, 1), 1 - TINT).multiplyScalar(BRIGHT);
  }

  /**
   * Finds the place of a title, facing someone whose eyes are at (x, eyeY, z) and who looks along the flat direction
   * given. Between walls it shrinks to fit, or stands closer, where the same gap looks wider. Reads a lot of ground, so
   * not in the moment it is to appear.
   */
  public place(id: TitleId, x: number, eyeY: number, z: number, dirX: number, dirZ: number, sampler: WorldSampler, params: WorldParams): void {
    for (const _ of this.search(id, x, eyeY, z, dirX, dirZ, 0, null, sampler, params));
  }

  /** The same in the middle of a run: spread over a few frames, then it appears. It may turn aside up to `turn` degrees for a clear view. */
  public appear(
    id: TitleId, x: number, eyeY: number, z: number, dirX: number, dirZ: number, turn: number, collisions: CollisionWorld,
    sampler: WorldSampler, params: WorldParams
  ): void {
    this.pending = { id, search: this.search(id, x, eyeY, z, dirX, dirZ, turn, collisions, sampler, params) };
  }

  private *search(
    id: TitleId, x: number, eyeY: number, z: number, dirX: number, dirZ: number, turn: number, collisions: CollisionWorld | null,
    sampler: WorldSampler, params: WorldParams
  ): Generator<void> {
    const t = this.titles[id];
    const def = TITLES[id];
    let farthest = this.cfg[def.distKey] as number;
    const wanted = this.cfg[def.sizeKey] as number;
    const ground = (along: number, side: number): number =>
      Math.max(sampler.groundHeight(x + dirX * along - dirZ * side, z + dirZ * along + dirX * side, params), params.waterLevel);
    const blocked = this.blocker(x, z, farthest * 2, sampler);
    if (collisions) {
      // Several lines of sight, spread over the width of the text
      const half = Math.atan((wanted * t.wide.width) / 2 / farthest);
      const sight = (angle: number): number => {
        const [dx, dz] = [dirX * Math.cos(angle) - dirZ * Math.sin(angle), dirX * Math.sin(angle) + dirZ * Math.cos(angle)];
        let d = STEP;
        while (d < farthest && !blocked(x + dx * d, z + dz * d) && !collisions.pushOut(x + dx * d, z + dz * d, 1, eyeY + LOOK_OVER, this.touch)) d += STEP;
        return Math.min(d, farthest);
      };
      let best = -Infinity;
      let aim = 0;
      let reach = farthest;
      for (let k = 0; k * TURN_DEG <= turn; k++) {
        for (const side of k > 0 ? [1, -1] : [1]) {
          const a = (k * side * TURN_DEG * Math.PI) / 180;
          let clear = 0;
          let shortest = farthest;
          for (let r = -SIGHTS; r <= SIGHTS; r++) {
            const s = sight(a + (r / SIGHTS) * half);
            // Its middle has to show in any case
            if (s < farthest * CLEAR_VIEW) clear -= r === 0 ? SIGHTS * 2 : 0;
            else {
              clear++;
              shortest = Math.min(shortest, s);
            }
          }
          const score = clear / (SIGHTS * 2 + 1) - k * TURN_COST;
          if (score <= best) continue;
          [best, aim, reach] = [score, a, shortest];
        }
        if (k % 3 === 2) yield;
      }
      [dirX, dirZ] = [dirX * Math.cos(aim) - dirZ * Math.sin(aim), dirX * Math.sin(aim) + dirZ * Math.cos(aim)];
      if (reach < farthest) farthest = Math.max(MIN_DIST, reach - STEP);
      yield;
    }
    const free = (along: number, side: number): boolean => !blocked(x + dirX * along - dirZ * side, z + dirZ * along + dirX * side);
    const trunks = sampler.trunks
      .map((k) => ({ d: (k.x - x) * dirX + (k.z - z) * dirZ, w: Math.abs((k.z - z) * dirX - (k.x - x) * dirZ) }))
      .filter(({ d, w }) => d > 0 && d < farthest && w > TRUNK_LANE);
    const ob = sampler.layout!.obeliskPos;
    const obDist = Math.hypot(ob.x - x, ob.z - z);
    const footSlope = (Math.max(sampler.groundHeight(ob.x, ob.z, params), params.waterLevel) + OBELISK_FOOT - eyeY) / obDist;
    const underObelisk = ((ob.x - x) * dirX + (ob.z - z) * dirZ) / obDist > 0.9;

    let best = 0;
    for (const share of CLOSER) {
      const dist = farthest * share;
      const size = wanted * share;
      // Walls on the way there hide its ends just as well as walls beside it
      let room = (size * t.wide.width) / 2 / FILL;
      for (let d = dist; d > dist * 0.25; d -= STEP * 2) {
        for (const side of [-1, 1]) for (let w = 0; w < (room * d) / dist; w++) if (!free(d, w * side)) room = (w * dist) / d;
      }
      // In a forest it fits between the trunks. Single trees elsewhere may stand in front of it
      for (const { d, w } of trunks) if (d > dist * 0.25 && d < dist) room = Math.min(room, (w * dist) / d);
      room *= FILL;
      let base = -Infinity;
      for (let w = -room; w <= room; w += STEP) base = Math.max(base, ground(dist, w));
      // Lifted where the ground in front would hide its foot
      for (let d = STEP; d < dist; d += STEP) base = Math.max(base, eyeY + ((ground(d, 0) - eyeY) * dist) / d);
      const tallest = underObelisk && obDist > dist ? eyeY + footSlope * dist - base : Infinity;
      const fit = (s: Setting): number => Math.min(size, (room * 2) / s.width, tallest / s.height);
      const text = fit(t.narrow) > fit(t.wide) * NARROW_GAIN ? t.narrow : t.wide;
      const letters = Math.max(MIN_LETTERS, fit(text));
      // Farther away is better, unless closer makes the letters look clearly larger
      yield;
      if (letters / dist < best * CLOSER_GAIN) continue;
      best = letters / dist;
      t.dist = dist;
      t.mesh.position.set(x + dirX * dist, base, z + dirZ * dist);
      t.mesh.scale.set(letters * text.width, letters * text.height, 1);
      t.mesh.material.uniforms.uText.value = text.texture;
    }
    t.mesh.rotation.y = Math.atan2(-dirX, -dirZ);
  }

  /** Whether something solid and wide stands at a spot: rock, houses, the robes of the statues. */
  private blocker(x: number, z: number, reach: number, sampler: WorldSampler): (px: number, pz: number) => boolean {
    const houses = (sampler.land?.houses ?? []).filter((h) => Math.hypot(h.x - x, h.z - z) < reach);
    const ob = sampler.layout!.obeliskPos;
    // Whoever stands closer to it than that must still see something
    const keepOff = Math.min(OBELISK_RADIUS, Math.hypot(x - ob.x, z - ob.z) - 2);
    return (px, pz) =>
      (sampler.walls?.distance(px, pz) ?? Infinity) < WALL_GAP ||
      Math.hypot(px - ob.x, pz - ob.z) < keepOff ||
      (sampler.megaStatues?.inRobes(px, pz) ?? false) ||
      houses.some((h) => {
        const [ux, uz] = [Math.cos(h.angle), Math.sin(h.angle)];
        const [hx, hz] = [px - h.x, pz - h.z];
        return Math.abs(hx * ux + hz * uz) < h.halfDepth + WALL_GAP && Math.abs(hz * ux - hx * uz) < h.halfWidth + WALL_GAP;
      });
  }

  /** Stands a placed title up. */
  public show(id: TitleId): void {
    const t = this.titles[id];
    t.age = 0;
    t.seen = 0;
    t.fading = -1;
    t.mesh.visible = true;
    audioBus.emit(`title:${id}`, { position: t.mesh.position });
  }

  /** Whether a title stands and has not begun to fade: nothing should be drawn over it. */
  public holds(id: TitleId): boolean {
    const t = this.titles[id];
    return t.age >= 0 && t.fading < 0;
  }

  public clear(): void {
    this.pending = null;
    for (const id of TITLE_IDS) this.hide(this.titles[id]);
  }

  private hide(t: Title): void {
    t.age = -1;
    t.mesh.visible = false;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, fog: THREE.FogExp2): void {
    const { cfg, point } = this;
    if (this.pending && dt > 0 && this.pending.search.next().done) {
      const { id } = this.pending;
      this.pending = null;
      this.show(id);
    }
    this.strength = 0;
    this.fogColor.value.copy(fog.color);
    this.fogDensity.value = fog.density;
    for (const id of TITLE_IDS) {
      const t = this.titles[id];
      if (t.age < 0) continue;
      t.age += dt;
      const { mesh } = t;
      const near = Math.min(cfg.titleNear, t.dist * NEAR_SHARE);
      const yaw = mesh.rotation.y;
      const c = camera.position;
      // Only what is read counts, but whoever walks past has had their chance
      const passed = (c.x - mesh.position.x) * Math.sin(yaw) + (c.z - mesh.position.z) * Math.cos(yaw) < near;
      point.copy(mesh.position);
      point.y += mesh.scale.y / 2;
      point.project(camera);
      const inView = point.z < 1 && Math.abs(point.x) < 0.6 && Math.abs(point.y) < 0.9;
      if (inView) t.seen += dt;
      if (t.fading < 0 && (passed || t.seen >= cfg.titleSeenSec)) t.fading = 0;
      if (t.fading >= 0) t.fading += dt;
      const left = 1 - Math.max(0, t.fading) / cfg.titleFadeSec;
      if (left <= 0) {
        this.hide(t);
        continue;
      }
      const u = mesh.material.uniforms;
      u.uNear.value = near;
      u.uOpacity.value = Math.min(1, t.age / APPEAR_SEC) * left;
      if (inView) this.strength = Math.max(this.strength, u.uOpacity.value);
    }
  }
}
