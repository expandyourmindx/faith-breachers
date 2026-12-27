import type { GameplayConfig } from '../game/gameConfig';
import type { Loadout } from '../game/loadout';
import { POWERS } from '../game/powers';
import { UPGRADES } from '../game/upgrades';
import { WILDS, WildId } from '../game/wilds';
import { buildIcon } from './buildIcons';

/** Multipliers at which a number gets bigger and hotter. */
const STEPS = [1.5, 2.5, 4, 7];

interface Tile {
  el: HTMLElement;
  fill: HTMLElement | null;
  have: number;
}

/**
 * What the player has become, for one glance in the middle of a fight, above their health: a red row for attack and a
 * green one for survival, each starting with how many times stronger that is than at the start of the run, and their
 * powers in gold with the key that uses them. Longer rows and bigger numbers are the message. No sentences. The icons of
 * the stats only show when they matter (`tick`): the number says the same in a fight. Powers and wild rolls always do.
 */
export class BuildHud {
  private readonly tiles = new Map<string, Tile>();
  private readonly totals: Record<'offense' | 'survival', { el: HTMLElement; text: string }>;
  private readonly rows: Record<'offense' | 'survival' | 'power', HTMLElement>;
  private version = -1;
  private readonly root = document.createElement('div');
  /** Seconds the stat icons still show. */
  private statsFor = 0;

  private statsOn = false;

  constructor(private readonly cfg: GameplayConfig) {
    const { root } = this;
    root.id = 'build-hud';
    root.innerHTML = `
      <div class="bh-row bh-power"></div>
      <div class="bh-row bh-offense"><b></b></div>
      <div class="bh-row bh-survival"><b></b></div>`;
    document.getElementById('ph-vitals')!.prepend(root);
    const row = (kind: string): HTMLElement => root.querySelector(`.bh-${kind}`)!;
    this.rows = { offense: row('offense'), survival: row('survival'), power: row('power') };
    this.totals = {
      offense: { el: row('offense').querySelector('b')!, text: '' },
      survival: { el: row('survival').querySelector('b')!, text: '' },
    };
  }

  /** Only does something after the loadout changed. */
  public update(gun: Loadout): void {
    if (gun.version === this.version) return;
    this.version = gun.version;
    this.setTotal('offense', gun.firepower);
    this.setTotal('survival', gun.toughness);
    for (const u of UPGRADES) this.setTile(u.id, u.kind, gun.stacks[u.id], this.cfg[u.maxKey], '');
    for (const w of WILDS) this.setTile(w.id, w.kind, gun.wilds[w.id], this.cfg.wildMaxRank, '', true);
    for (const p of POWERS) this.setTile(p.id, 'power', !gun.powers[p.id] ? 0 : gun.hasEvolved(p.id) ? 2 : 1, 0, p.key ?? '');
  }

  /** Every frame. `hold`: the stat icons are wanted now, at a machine or while paused. */
  public tick(dt: number, hold: boolean): void {
    this.statsFor = Math.max(0, this.statsFor - dt);
    const on = hold || this.statsFor > 0;
    if (on !== this.statsOn) this.root.classList.toggle('stats-on', (this.statsOn = on));
  }

  /** Dims a wild roll while it cannot work again yet. */
  public setCharging(id: WildId, charging: boolean): void {
    this.tiles.get(id)?.el.classList.toggle('charging', charging);
  }

  /** Where an icon sits on the screen, or null. */
  public placeOf(id: string): DOMRect | null {
    return this.tiles.get(id)?.el.getBoundingClientRect() ?? null;
  }

  private setTotal(kind: 'offense' | 'survival', value: number): void {
    const t = this.totals[kind];
    const text = `×${value >= 9.95 ? Math.round(value) : value.toFixed(1)}`;
    if (text === t.text) return;
    const better = t.text !== '' && value > Number(t.text.slice(1));
    t.text = t.el.textContent = text;
    // Nothing to say until it has grown
    t.el.hidden = value < 1.05;
    t.el.dataset.step = String(STEPS.filter((s) => value >= s).length);
    if (better) t.el.animate([{ transform: 'scale(1.3)', color: '#ffffff' }, { transform: 'scale(1)' }], { duration: 600, easing: 'ease-out' });
  }

  private setTile(id: Parameters<typeof buildIcon>[0], kind: 'offense' | 'survival' | 'power', have: number, max: number, key: string, wild = false): void {
    let tile = this.tiles.get(id);
    if (have <= 0) {
      tile?.el.remove();
      this.tiles.delete(id);
      return;
    }
    if (tile && tile.have === have) return;
    if (!tile) {
      const el = document.createElement('div');
      el.className = wild ? 'bh-tile bh-wild' : 'bh-tile';
      el.innerHTML = buildIcon(id) + (key ? `<kbd>${key}</kbd>` : '') + (max > 0 ? '<i><u></u></i>' : '');
      this.rows[kind].append(el);
      tile = { el, fill: el.querySelector('u'), have: 0 };
      this.tiles.set(id, tile);
    }
    tile.have = have;
    if (max > 0 && !wild) this.statsFor = this.cfg.statIconSec;
    if (tile.fill) tile.fill.style.width = `${Math.min(100, (have / max) * 100)}%`;
    tile.el.classList.toggle('max', max > 0 ? have >= max : have > 1);
    tile.el.animate([{ transform: 'scale(2)', filter: 'brightness(2.5)' }, { transform: 'scale(1)', filter: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,1.6,.4,1)' });
  }
}
