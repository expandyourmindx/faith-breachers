import * as THREE from 'three';
import type { PowerId, PowerOffer } from '../game/powers';
import type { MachineDef } from '../game/slots';
import { UPGRADES } from '../game/upgrades';
import { buildIcon } from './buildIcons';

/** Where the arrow runs when its target is off screen, as shares of the screen from its center. Clear of the cards below. */
const EDGE_X = 0.4;
const EDGE_UP = 0.3;
const EDGE_DOWN = 0.2;
/** Along the bottom it keeps this far from the middle, where the key hints are. */
const BOTTOM_ASIDE = 0.17;
/** On screen, the arrow floats this far above the crate. Meters. */
const LIFT = 17;
/** The same above the exit: just over its arch. */
const EXIT_LIFT = 8;

/** A place's two powers, then the stats its machine pays. `owned`: a power the player has is there to evolve, and gets a +. */
export function lootIcons(offer: PowerOffer | null, def: MachineDef | undefined, owned: Readonly<Record<PowerId, boolean>>): string {
  const pays = (lever: 'offense' | 'survival'): string => def ? `<span class="pm-${lever}">${UPGRADES.filter((u) => u.kind === lever && def.upgrades.includes(u.id)).map((u) => buildIcon(u.id)).join('')}</span>` : '';
  const power = (id: PowerId | null): string => id ? `<b${owned[id] ? ' class="pm-evolve"' : ''}>${buildIcon(id)}</b>` : '';
  return power(offer?.[0] ?? null) + power(offer?.[1] ?? null) + pays('offense') + pays('survival');
}

export interface MarkerTarget {
  name: string;
  /** The Roadside Graves have no powers, and their machine runs from the start. */
  road: boolean;
  crate: { position: THREE.Vector3 };
  offer: PowerOffer;
  machine: { def: MachineDef } | null;
}

/** Points at the closest crate still closed, or at the exit: floats over it while it is in view, and runs along the edge while it is not. */
export class PoiMarker {
  private readonly root = document.createElement('div');
  private readonly arrow: HTMLElement;
  private readonly loot: HTMLElement;
  private shownLoot: string | null = null;
  private readonly name: HTMLElement;
  private readonly meters: HTMLElement;
  private readonly at = new THREE.Vector3();
  private shownName = '';
  private shownMeters = -1;
  private isExit = false;
  private readonly spot = { x: 0, y: 0, turn: 90 };
  /** Which side of the hints it is on: 1 right, -1 left. */
  private side = 1;
  private lastX = NaN;
  private lastY = NaN;
  private lastTurn = NaN;
  private lastOpacity = '';

  constructor() {
    this.root.id = 'poi-marker';
    this.root.hidden = true;
    this.root.innerHTML = '<svg viewBox="-20 -20 40 40"><path d="M17 0 L-11 -14 L-4 0 L-11 14 Z"/></svg><div></div><strong></strong><span></span>';
    this.arrow = this.root.querySelector('svg') as unknown as HTMLElement;
    this.loot = this.root.querySelector('div')!;
    this.name = this.root.querySelector('strong')!;
    this.meters = this.root.querySelector('span')!;
    document.getElementById('player-hud')!.appendChild(this.root);
  }

  /** The exit, or where to turn for it, over any crowd in front. `meters`: how far it still is. */
  public updateExit(p: THREE.Vector3, meters: number, camera: THREE.PerspectiveCamera, opacity: number): void {
    this.show(true, opacity);
    const dist = Math.round(meters);
    if (this.shownName !== 'Exit') this.name.textContent = this.shownName = 'Exit';
    if (this.shownLoot !== '') this.loot.innerHTML = this.shownLoot = '';
    if (dist !== this.shownMeters) {
      this.shownMeters = dist;
      this.meters.textContent = `${dist} m`;
    }
    this.point(p, EXIT_LIFT, camera);
  }

  private show(on: boolean, opacity: number, exit = on): void {
    if (this.root.hidden !== !on) this.root.hidden = !on;
    if (exit !== this.isExit) {
      this.isExit = exit;
      this.root.classList.toggle('pm-exit', exit);
      this.shownMeters = -1;
    }
    const shown = opacity.toFixed(2);
    if (shown !== this.lastOpacity) this.root.style.opacity = this.lastOpacity = shown;
  }

  /** `owned`: a power the player has is there to evolve, and gets a +. */
  public update(target: MarkerTarget | null, owned: Readonly<Record<PowerId, boolean>>, camera: THREE.PerspectiveCamera, opacity: number): void {
    this.show(target !== null, opacity, false);
    if (!target) return;
    const p = target.crate.position;
    const dist = Math.round(Math.hypot(p.x - camera.position.x, p.z - camera.position.z));
    if (target.name !== this.shownName) this.name.textContent = this.shownName = target.name;
    const [a, b] = target.offer;
    const kind = target.road ? undefined : target.machine?.def;
    const loot = `${a ?? ''}${a && owned[a] ? '+' : ''} ${b ?? ''}${b && owned[b] ? '+' : ''} ${kind?.id ?? ''}`;
    if (loot !== this.shownLoot) {
      this.shownLoot = loot;
      this.loot.innerHTML = lootIcons(target.offer, kind, owned);
    }
    if (dist !== this.shownMeters) {
      this.shownMeters = dist;
      this.meters.textContent = `Weapon crate · ${dist} m`;
    }

    this.point(p, LIFT, camera);
  }

  /** Where on the screen, in pixels, the arrow for `p` is or would be. */
  public locate(p: THREE.Vector3, lift: number, camera: THREE.PerspectiveCamera): Readonly<{ x: number; y: number; turn: number }> {
    // In the camera's space: x right, y up, -z ahead
    const v = this.at.set(p.x, p.y + lift, p.z).applyMatrix4(camera.matrixWorldInverse);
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
    this.spot.x = px;
    this.spot.y = py;
    this.spot.turn = turn;
    return this.spot;
  }

  private point(p: THREE.Vector3, lift: number, camera: THREE.PerspectiveCamera): void {
    const { x: px, y: py, turn } = this.locate(p, lift, camera);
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
