import * as THREE from 'three';

/** Where the arrow runs when its target is off screen, as shares of the screen from its center. Clear of the cards below. */
const EDGE_X = 0.4;
const EDGE_UP = 0.3;
const EDGE_DOWN = 0.2;
/** Along the bottom it keeps this far from the middle, where the key hints are. */
const BOTTOM_ASIDE = 0.17;
/** On screen, the arrow floats this far above the crate. Meters. */
const LIFT = 7;

/** Points at the closest crate still closed: floats over it while it is in view, and runs along the edge while it is not. */
export class PoiMarker {
  private readonly root = document.createElement('div');
  private readonly arrow: HTMLElement;
  private readonly name: HTMLElement;
  private readonly meters: HTMLElement;
  private readonly at = new THREE.Vector3();
  private shownName = '';
  private shownMeters = -1;
  /** Which side of the hints it is on: 1 right, -1 left. */
  private side = 1;
  private lastX = NaN;
  private lastY = NaN;
  private lastTurn = NaN;
  private lastOpacity = '';

  constructor() {
    this.root.id = 'poi-marker';
    this.root.hidden = true;
    this.root.innerHTML = '<svg viewBox="-20 -20 40 40"><path d="M17 0 L-11 -14 L-4 0 L-11 14 Z"/></svg><strong></strong><span></span>';
    this.arrow = this.root.querySelector('svg') as unknown as HTMLElement;
    this.name = this.root.querySelector('strong')!;
    this.meters = this.root.querySelector('span')!;
    document.getElementById('player-hud')!.appendChild(this.root);
  }

  public update(target: { name: string; crate: { position: THREE.Vector3 } } | null, camera: THREE.PerspectiveCamera, opacity: number): void {
    if (this.root.hidden !== !target) this.root.hidden = !target;
    if (!target) return;
    const shown = opacity.toFixed(2);
    if (shown !== this.lastOpacity) this.root.style.opacity = this.lastOpacity = shown;
    const p = target.crate.position;
    const dist = Math.round(Math.hypot(p.x - camera.position.x, p.z - camera.position.z));
    if (target.name !== this.shownName) this.name.textContent = this.shownName = target.name;
    if (dist !== this.shownMeters) {
      this.shownMeters = dist;
      this.meters.textContent = `Weapon crate · ${dist} m`;
    }

    // In the camera's space: x right, y up, -z ahead
    const v = this.at.set(p.x, p.y + LIFT, p.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = v.z > -0.1;
    // Half the height of the view at that depth
    const half = Math.max(0.1, -v.z) * Math.tan((camera.fov * Math.PI) / 360);
    let x = behind ? 0 : (v.x / (half * camera.aspect)) * 0.5;
    let y = behind ? 0 : (v.y / half) * 0.5;
    let turn = 90; // pointing down at it
    const reach = y > 0 ? EDGE_UP : EDGE_DOWN;
    if (behind || Math.hypot(x / EDGE_X, y / reach) > 1) {
      // Straight behind is the bottom of the screen
      const dx = behind ? v.x : x;
      const dy = behind ? -Math.max(0.1, v.z) : y;
      const edge = dy > 0 ? EDGE_UP : EDGE_DOWN;
      const k = 1 / Math.hypot(dx / EDGE_X, dy / edge);
      x = dx * k;
      y = dy * k;
      turn = Math.round((Math.atan2(-y / edge, x / EDGE_X) * 180) / Math.PI);
      if (y < 0 && Math.abs(x) < BOTTOM_ASIDE) {
        // Straight behind it stays where it was, or it would jump from side to side
        if (Math.abs(x) > 0.03) this.side = Math.sign(x);
        x = this.side * BOTTOM_ASIDE;
      }
    }
    const px = Math.round((0.5 + x) * window.innerWidth);
    const py = Math.round((0.5 - y) * window.innerHeight);
    if (px !== this.lastX || py !== this.lastY) {
      this.lastX = px;
      this.lastY = py;
      this.root.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%)`;
    }
    if (turn !== this.lastTurn) {
      this.lastTurn = turn;
      this.arrow.style.transform = `rotate(${turn}deg)`;
    }
  }
}
