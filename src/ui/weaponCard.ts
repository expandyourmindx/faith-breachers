import * as THREE from 'three';
import { computeWeaponStats, Loadout } from '../game/loadout';
import { GameplayConfig } from '../game/gameConfig';
import { WeaponDrop } from '../game/weapons';

/** Cosine of the angle from the crosshair within which the gun counts as looked at. */
const LOOK_COS = 0.9;
const EDGE_MARGIN = 16;

/** Beside a crate's gun: its name, and how much stronger than the one in hand it is. Where that says nothing, what sets it apart. */
export class WeaponCard {
  public visible = false;
  private readonly root = document.createElement('div');
  private readonly tmp = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private shownDrop: WeaponDrop | null = null;
  private shownVersion = -1;
  private width = 0;
  private height = 0;
  private lastX = NaN;
  private lastY = NaN;

  constructor() {
    this.root.id = 'weapon-card';
    this.root.hidden = true;
    document.getElementById('hud')!.appendChild(this.root);
  }

  private render(drop: WeaponDrop, loadout: Loadout, cfg: GameplayConfig): void {
    const next = computeWeaponStats(cfg, drop, loadout.stacks);
    const held = loadout.stats;
    const { def, rarity } = drop;
    // Damage per second says little between guns that hit a crowd differently
    const comparable = def.scatter === loadout.weapon.def.scatter && def.piercingWidthKey === loadout.weapon.def.piercingWidthKey;
    const diff = Math.round((next.sustainedDps / held.sustainedDps - 1) * 100);
    const verdict = diff === 0 ? 'Same as yours' : `${Math.abs(diff)}% ${diff > 0 ? 'stronger' : 'weaker'}`;
    this.root.style.setProperty('--rarity', rarity.color);
    this.root.innerHTML = `
      <strong>${def.name}</strong>
      <b class="${!comparable || diff === 0 ? '' : diff > 0 ? 'up' : 'down'}">${comparable ? verdict : def.trait ?? def.action}</b>
      <footer><span class="kbd">E</span> Swap</footer>`;
  }

  public update(
    drop: WeaponDrop | null, worldPos: THREE.Vector3 | null, camera: THREE.PerspectiveCamera, loadout: Loadout, cfg: GameplayConfig
  ): void {
    let on = false;
    if (drop && worldPos) {
      camera.getWorldDirection(this.dir);
      on = this.tmp.copy(worldPos).sub(camera.position).normalize().dot(this.dir) > LOOK_COS;
    }
    if (on !== this.visible) {
      this.visible = on;
      this.root.hidden = !on;
    }
    if (!on || !drop || !worldPos) return;
    if (drop !== this.shownDrop || loadout.version !== this.shownVersion) {
      this.shownDrop = drop;
      this.shownVersion = loadout.version;
      this.render(drop, loadout, cfg);
      this.width = this.root.offsetWidth;
      this.height = this.root.offsetHeight;
    }
    // Just right of the gun: offset along the camera's own right axis, then clamped on screen
    this.tmp.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(1.35).add(worldPos).project(camera);
    const maxX = window.innerWidth - this.width - EDGE_MARGIN;
    const maxY = window.innerHeight - this.height - EDGE_MARGIN;
    const x = Math.round(Math.max(EDGE_MARGIN, Math.min(maxX, (this.tmp.x * 0.5 + 0.5) * window.innerWidth)));
    const y = Math.round(
      Math.max(EDGE_MARGIN, Math.min(maxY, (0.5 - this.tmp.y * 0.5) * window.innerHeight - this.height / 2))
    );
    if (x === this.lastX && y === this.lastY) return;
    this.lastX = x;
    this.lastY = y;
    this.root.style.transform = `translate(${x}px, ${y}px)`;
  }
}
