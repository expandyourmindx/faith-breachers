import * as THREE from 'three';
import { computeWeaponStats, Loadout, WeaponStats } from '../game/loadout';
import { GameplayConfig } from '../game/gameConfig';
import { WeaponDrop } from '../game/weapons';

/** Cosine of the angle from the crosshair within which the gun counts as looked at. */
const LOOK_COS = 0.9;
const EDGE_MARGIN = 16;

const ROWS: Array<{ label: string; key: keyof WeaponStats; lowerIsBetter?: boolean; fmt: (v: number) => string }> = [
  { label: 'Fire rate', key: 'fireRate', fmt: (v) => `${v.toFixed(1)}/s` },
  { label: 'Magazine', key: 'magazine', fmt: (v) => String(v) },
  { label: 'Reload', key: 'reload', lowerIsBetter: true, fmt: (v) => `${v.toFixed(2)} s` },
];

/** Floating pickup card beside a crate's gun, comparing it with the one in hand. */
export class WeaponCard {
  public visible = false;
  private readonly root = document.createElement('div');
  private readonly tmp = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private shownDrop: WeaponDrop | null = null;
  private shownVersion = -1;
  private shownHint = '';
  private width = 0;
  private height = 0;
  private lastX = NaN;
  private lastY = NaN;

  constructor() {
    this.root.id = 'weapon-card';
    this.root.hidden = true;
    document.getElementById('hud')!.appendChild(this.root);
  }

  private render(drop: WeaponDrop, loadout: Loadout, cfg: GameplayConfig, hint: string): void {
    const next = computeWeaponStats(cfg, drop, loadout.stacks);
    const held = loadout.stats;
    const { def, rarity } = drop;
    const bonus = rarity.damageKey ? cfg[rarity.damageKey] : 0;
    const damage = (s: WeaponStats): string => (s.pellets > 1 ? `${s.damage.toFixed(1)} × ${s.pellets}` : s.damage.toFixed(1));
    const change = next.damage * next.pellets - held.damage * held.pellets;
    const dmgRow = `<tr class="${Math.abs(change) < 0.05 ? '' : change > 0 ? 'up' : 'down'}"><th>Damage</th><td>${damage(next)}</td><td>${Math.abs(change) < 0.05 ? '' : change > 0 ? '▲' : '▼'}</td><td>${damage(held)}</td></tr>`;
    const rows = dmgRow + ROWS.map((r) => {
      const a = r.fmt(next[r.key]);
      const b = r.fmt(held[r.key]);
      const better = r.lowerIsBetter ? next[r.key] < held[r.key] : next[r.key] > held[r.key];
      const cls = a === b ? '' : better ? 'up' : 'down';
      const mark = a === b ? '' : better ? '▲' : '▼';
      return `<tr class="${cls}"><th>${r.label}</th><td>${a}</td><td>${mark}</td><td>${b}</td></tr>`;
    }).join('');
    // Damage per second says little between guns that hit a crowd differently
    const comparable = def.scatter === loadout.weapon.def.scatter && def.piercingWidthKey === loadout.weapon.def.piercingWidthKey;
    const diff = Math.round((next.sustainedDps / held.sustainedDps - 1) * 100);
    const verdict = diff === 0 ? 'Same as yours' : `${Math.abs(diff)}% ${diff > 0 ? 'stronger' : 'weaker'}`;
    this.root.style.setProperty('--rarity', rarity.color);
    this.root.innerHTML = `
      <header><strong>${def.name}</strong><span>${rarity.name}</span></header>
      <p>${def.action}${def.trait ? ` · ${def.trait}` : ''}${bonus > 0 ? ` · +${Math.round(bonus * 100)}% damage` : ''}</p>
      <table><thead><tr><td></td><td>This</td><td></td><td>Yours</td></tr></thead><tbody>${rows}</tbody></table>
      ${comparable ? `<div class="wc-total ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}"><span>Overall</span><b>${verdict}</b></div>` : ''}
      <footer><span class="kbd">E</span> Swap</footer>${hint}`;
  }

  public update(
    drop: WeaponDrop | null, worldPos: THREE.Vector3 | null, camera: THREE.PerspectiveCamera, loadout: Loadout, cfg: GameplayConfig,
    evolve: 'ready' | 'noPower' | 'none'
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
    const hint =
      evolve === 'ready' ? '<footer class="wc-evolve"><span class="kbd">Q</span> Evolve a power instead</footer>'
      : evolve === 'noPower' ? '<footer class="wc-hint">Come back with a power to evolve it here</footer>' : '';
    if (drop !== this.shownDrop || loadout.version !== this.shownVersion || hint !== this.shownHint) {
      this.shownHint = hint;
      this.shownDrop = drop;
      this.shownVersion = loadout.version;
      this.render(drop, loadout, cfg, hint);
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
