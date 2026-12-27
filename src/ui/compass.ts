import type * as THREE from 'three';

/** Pixels across, and the degrees they show. */
const WIDTH = 460;
const SPAN = 180;
const PX = WIDTH / SPAN;
/** Degrees drawn past a full turn on each side, so the strip never ends. */
const EXTRA = SPAN / 2 + 15;
/** Pixels between the ends and a mark that is held there because it lies behind the player. */
const END = 12;
const DEG = 180 / Math.PI;
/** How much larger than on the compass a mark is as it sets off. */
const FLY_SCALE = 2.4;

export type MarkKind = 'crate' | 'machine' | 'obelisk' | 'exit';
/** `call`: what the player should think of next. It stays in view at the end of the compass and shows its distance. */
export type MarkLook = 'dim' | 'on' | 'call';

const SHAPES: Record<MarkKind, string> = {
  crate: '<path d="M2 9H22V21H2ZM3.500 3H20.500L22 7.500H2Z"/>',
  machine: '<path fill-rule="evenodd" d="M12 1A11 11 0 1 1 11.990 1ZM12 5L13.900 9.700L19 10L15 13.200L16.400 18.200L12 15.300L7.600 18.200L9 13.200L5 10L10.100 9.700Z"/>',
  obelisk: '<path d="M12 0L16 5L17.500 21H6.500L8 5ZM3.500 21.500H20.500V24H3.500Z"/>',
  exit: '<path fill-rule="evenodd" d="M3 23V10A9 9 0 0 1 21 10V23ZM8 23H16V10.500A4 4 0 0 0 8 10.500Z"/>',
};
const ARROW = '<svg viewBox="-20 -20 40 40"><path d="M0 17 L-14 -11 L0 -4 L14 -11 Z"/></svg>';

interface Mark {
  el: HTMLElement;
  meters: HTMLElement;
  used: boolean;
  kind: MarkKind | null;
  look: MarkLook | null;
  shownMeters: number;
  x: number;
  shownX: number;
  opacity: string;
  /** Degrees to the right of straight ahead. */
  angle: number;
}

/**
 * The strip at the top of the screen with everything there is to walk to. It is not there at first: an arrow in the
 * world shows the way, and when its crate opens, the arrow flies up here (`receive`), so the player sees where to look
 * from now on. Call `begin`, `mark` for each place, then `end`, every frame.
 */
export class Compass {
  private readonly root = document.createElement('div');
  private readonly strip: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly flyer = document.createElement('div');
  private readonly marks: Mark[] = [];
  private on = false;
  /** The mark the player looks at: it shows its distance too. -1: none. */
  public aimed = -1;
  private heading = 0;
  private eyeX = 0;
  private eyeZ = 0;
  private lastStrip = NaN;
  private shownDetail = NaN;
  private detailOn = false;
  /** On its way up: which mark, from where, and how far it has come, 0 to 1. -1: none. */
  private flying = -1;
  private flight = 0;
  private fromX = 0;
  private fromY = 0;
  private readonly to = { x: 0, y: 0 };

  constructor(slots: number) {
    this.root.id = 'compass';
    let ticks = '';
    for (let d = -EXTRA; d <= 360 + EXTRA; d += 15) {
      const x = (d + EXTRA) * PX;
      const name = ['N', 'E', 'S', 'W'][((d + 360) % 360) / 90];
      ticks += name ? `<b style="left:${x}px">${name}</b>` : `<i style="left:${x}px"${d % 45 === 0 ? ' class="half"' : ''}></i>`;
    }
    this.root.innerHTML = `<div class="cp-window"><div class="cp-strip">${ticks}</div></div><div class="cp-marks"></div><div class="cp-detail"></div>`;
    this.root.style.width = `${WIDTH}px`;
    this.strip = this.root.querySelector('.cp-strip')!;
    this.detail = this.root.querySelector('.cp-detail')!;
    const holder = this.root.querySelector('.cp-marks')!;
    for (let i = 0; i < slots; i++) {
      const el = document.createElement('div');
      el.innerHTML = '<svg viewBox="0 0 24 24"></svg><span></span>';
      holder.append(el);
      this.marks.push({ el, meters: el.querySelector('span')!, used: false, kind: null, look: null, shownMeters: -1, x: 0, shownX: NaN, opacity: '', angle: 180 });
    }
    this.flyer.id = 'compass-flyer';
    this.flyer.hidden = true;
    document.getElementById('player-hud')!.append(this.root, this.flyer);
  }

  /** A new run: gone until it is needed again. */
  public reset(): void {
    this.flying = -1;
    this.flyer.hidden = true;
    this.show(false);
  }

  public show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('on', on);
  }

  public get visible(): boolean {
    return this.on;
  }

  /** An arrow is on its way up. */
  public get receiving(): boolean {
    return this.flying >= 0;
  }

  public begin(camera: THREE.PerspectiveCamera): void {
    const e = camera.matrixWorld.elements;
    this.heading = (Math.atan2(-e[8], e[10]) * DEG + 360) % 360;
    this.eyeX = camera.position.x;
    this.eyeZ = camera.position.z;
    for (const m of this.marks) m.used = false;
  }

  /** `far`: may show its distance. */
  public mark(slot: number, kind: MarkKind, x: number, z: number, look: MarkLook, far = true): void {
    const m = this.marks[slot];
    const dx = x - this.eyeX;
    const dz = z - this.eyeZ;
    m.used = true;
    m.angle = ((Math.atan2(dx, -dz) * DEG - this.heading + 540) % 360) - 180;
    if (kind !== m.kind) {
      m.kind = kind;
      m.el.querySelector('svg')!.innerHTML = SHAPES[kind];
      m.look = null;
    }
    if (look !== m.look) {
      m.look = look;
      m.el.className = `cp-${kind} cp-${look}`;
    }
    const shown = far && (look === 'call' || slot === this.aimed) ? Math.round(Math.hypot(dx, dz)) : -1;
    if (shown !== m.shownMeters) {
      m.shownMeters = shown;
      m.meters.textContent = shown < 0 ? '' : `${shown} m`;
    }
  }

  /** The mark closest to straight ahead, within `degrees`, or -1. */
  public ahead(degrees: number): number {
    let best = -1;
    let bestAngle = degrees;
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i];
      const angle = Math.abs(m.angle);
      if (!m.used || angle >= bestAngle || i === this.flying) continue;
      bestAngle = angle;
      best = i;
    }
    return best;
  }

  /** What stands under the compass about the place ahead. `key` stands for `html`, so ask `needsDetail` before building it. */
  public needsDetail(key: number): boolean {
    return key !== this.shownDetail;
  }

  public setDetail(key: number, html: string): void {
    this.shownDetail = key;
    this.detail.innerHTML = html;
  }

  public showDetail(on: boolean): void {
    if (on === this.detailOn) return;
    this.detailOn = on;
    this.detail.classList.toggle('on', on);
  }

  /** The arrow at (x, y) on the screen flies up and becomes the mark in `slot`. */
  public receive(slot: number, kind: MarkKind, x: number, y: number): void {
    this.show(true);
    const box = this.root.getBoundingClientRect();
    this.to.x = box.left;
    this.to.y = box.top;
    this.fromX = x;
    this.fromY = y;
    this.flying = slot;
    this.flight = 0;
    this.flyer.innerHTML = `${ARROW}<svg viewBox="0 0 24 24">${SHAPES[kind]}</svg>`;
    this.flyer.hidden = false;
  }

  /** `flySec`: how long an arrow takes to get here. */
  public end(dt: number, flySec: number): void {
    if (!this.on) return;
    const at = -Math.round((this.heading + EXTRA - SPAN / 2) * PX * 2) / 2;
    if (at !== this.lastStrip) this.strip.style.transform = `translateX(${this.lastStrip = at}px)`;
    if (this.flying >= 0) this.fly(dt, flySec);
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i];
      const held = m.look === 'call';
      const raw = WIDTH / 2 + m.angle * PX;
      m.x = held ? Math.max(END, Math.min(WIDTH - END, raw)) : raw;
      // Fades out towards the ends, unless it is held there
      const edge = Math.min(raw, WIDTH - raw);
      const opacity = !m.used || i === this.flying ? 0 : held ? (edge < END ? 0.75 : 1) : Math.max(0, Math.min(1, edge / 40));
      const text = opacity.toFixed(2);
      if (text !== m.opacity) m.el.style.opacity = m.opacity = text;
      const x = Math.round(m.x * 2) / 2;
      if (opacity > 0 && x !== m.shownX) m.el.style.transform = `translateX(${m.shownX = x}px)`;
    }
  }

  private fly(dt: number, flySec: number): void {
    const m = this.marks[this.flying];
    this.flight += dt / Math.max(0.05, flySec);
    if (this.flight >= 1) {
      this.flyer.hidden = true;
      this.flying = -1;
      m.el.querySelector('svg')!.animate([{ transform: 'scale(2.2)', filter: 'brightness(2)' }, { transform: 'scale(1)', filter: 'none' }], { duration: 500, easing: 'ease-out' });
      return;
    }
    // Swells where it is for a moment, then sets off slowly and lands softly
    const start = 0.25;
    const t = Math.max(0, (this.flight - start) / (1 - start));
    const k = t * t * (3 - 2 * t);
    const swell = 1 + 0.35 * Math.sin(Math.min(1, this.flight / start) * Math.PI);
    const x = this.fromX + (this.to.x + m.x - this.fromX) * k;
    const y = this.fromY + (this.to.y + this.markY - this.fromY) * k;
    const scale = (FLY_SCALE + (1 - FLY_SCALE) * k) * swell;
    this.flyer.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    this.flyer.style.setProperty('--turn', k.toFixed(3));
  }

  /** Pixels from the top of the compass to the middle of its marks. */
  private readonly markY = 34;
}
