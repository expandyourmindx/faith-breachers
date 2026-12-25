import type { GameplayConfig } from '../game/gameConfig';

/** Sides that can be marked at once. */
const SLOTS = 6;
/** Fades over the last part of its time, so a fresh hit reads at full strength. */
const FADE_FROM = 0.6;

interface Mark {
  el: SVGPathElement;
  /** Towards what hit the player, in the world, flat and unit length. */
  x: number;
  z: number;
  left: number;
  /** What is drawn now, so the DOM is only touched when it changes. */
  shownDeg: number;
  shownAlpha: number;
}

/** Arcs around the crosshair that point at whatever just hit the player, and stay on it while the player turns. */
export class HitMarks {
  private readonly marks: Mark[] = [];

  constructor(private readonly cfg: GameplayConfig) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.id = 'hit-marks';
    svg.setAttribute('viewBox', '-140 -140 280 280');
    for (let i = 0; i < SLOTS; i++) {
      const el = document.createElementNS(ns, 'path');
      // Straight ahead is up
      el.setAttribute('d', 'M-49-110Q0-162 49-110Q0-126-49-110Z');
      el.style.opacity = '0';
      svg.appendChild(el);
      this.marks.push({ el, x: 0, z: 0, left: 0, shownDeg: 0, shownAlpha: 0 });
    }
    document.getElementById('hud')!.appendChild(svg);
  }

  /** Something in the direction (x, z), flat and unit length, hit the player. */
  public add(x: number, z: number): void {
    const near = Math.cos((this.cfg.hitMarkMergeDeg * Math.PI) / 180);
    let best = near;
    let mark: Mark | null = null;
    let oldest = this.marks[0];
    for (const m of this.marks) {
      if (m.left < oldest.left) oldest = m;
      const dot = m.x * x + m.z * z;
      if (m.left > 0 && dot >= best) {
        best = dot;
        mark = m;
      }
    }
    // Full time left: set by the same blow, so point between the two bodies. An older mark moves to the new hit instead
    if (mark && mark.left === this.cfg.hitMarkSec) {
      const mx = mark.x + x;
      const mz = mark.z + z;
      const len = Math.hypot(mx, mz) || 1;
      mark.x = mx / len;
      mark.z = mz / len;
    } else {
      mark ??= oldest;
      mark.x = x;
      mark.z = z;
    }
    mark.left = this.cfg.hitMarkSec;
  }

  public clear(): void {
    for (const m of this.marks) {
      m.left = 0;
      this.draw(m, m.shownDeg, 0);
    }
  }

  /** `facing`: where the player looks, flat and unit length. */
  public update(dt: number, facing: { readonly x: number; readonly z: number }): void {
    for (const m of this.marks) {
      if (m.left <= 0) continue;
      m.left = Math.max(0, m.left - dt);
      const ahead = m.x * facing.x + m.z * facing.z;
      const right = m.z * facing.x - m.x * facing.z;
      const share = m.left / Math.max(0.01, this.cfg.hitMarkSec);
      this.draw(m, Math.round((Math.atan2(right, ahead) * 180) / Math.PI), Math.round(Math.min(1, share / FADE_FROM) * 20) / 20);
    }
  }

  private draw(m: Mark, deg: number, alpha: number): void {
    if (deg !== m.shownDeg) {
      m.shownDeg = deg;
      m.el.style.transform = `rotate(${deg}deg)`;
    }
    if (alpha !== m.shownAlpha) {
      m.shownAlpha = alpha;
      m.el.style.opacity = String(alpha);
    }
  }
}
