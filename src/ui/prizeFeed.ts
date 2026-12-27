import type { SlotPrize, SlotSize } from '../game/slots';
import type { GameplayConfig } from '../game/gameConfig';
import type { BuildHud } from './buildHud';
import type { PowerDef } from '../game/powers';
import type { WildRanks } from '../game/wilds';
import { buildIcon } from './buildIcons';

const MAX_LINES = 3;
const RANKS = ['', '', ' II', ' III', ' IV', ' V', ' VI'];
/** Seconds a line stays. */
const STAY_SEC: Record<SlotSize, number> = { small: 1.4, medium: 1.7, large: 2.4, jackpot: 4 };
const POWER_SEC = 5;
const FLY_MS = 480;

/**
 * What the stat machine paid, above the crosshair: an icon, a number and a word or two, the bigger the better the
 * prize. A copy of the icon then flies to its place on the HUD, so the player learns where to look for it.
 */
export class PrizeFeed {
  private readonly root = document.createElement('div');

  constructor(private readonly build: BuildHud) {
    this.root.id = 'prize-feed';
    document.getElementById('player-hud')!.appendChild(this.root);
  }

  /** Call once the loadout has it and `BuildHud` was updated. */
  public add({ size, upgrade, wild, amount }: SlotPrize, cfg: GameplayConfig, wilds: WildRanks): void {
    let text = '';
    if (upgrade) text = `<strong>${upgrade.gain(cfg, amount)}</strong><span>${upgrade.tag}</span>`;
    if (wild) text = `<strong>${wild.cue}</strong><span>${wild.name}${RANKS[wilds[wild.id]] ?? ''} · ${wild.gain(cfg, wilds[wild.id])}</span>`;
    this.show((wild ?? upgrade!).id, `pf-${size} pf-${(wild ?? upgrade!).kind}`, text, STAY_SEC[size]);
  }

  /** A power, new or evolved. The same rules. */
  public addPower(power: PowerDef, evolved: boolean): void {
    const key = power.key ? `<kbd>${power.key}</kbd>` : '';
    this.show(power.id, 'pf-jackpot pf-power', `<strong>${evolved ? power.evolvedCue : power.cue}${evolved ? '' : key}</strong><span>${power.name}${evolved ? '\u00a0+' : ''}</span>`, POWER_SEC);
  }

  private show(id: Parameters<typeof buildIcon>[0], look: string, text: string, seconds: number): void {
    const line = document.createElement('div');
    line.className = `pf-line ${look}`;
    line.innerHTML = `${buildIcon(id)}<div>${text}</div>`;
    this.root.prepend(line);
    // The oldest goes first, but a power or wild roll stays until it could be read
    while (this.root.children.length > MAX_LINES) {
      const old = [...this.root.children].slice(1).reverse();
      (old.find((el) => !el.matches('.pf-jackpot')) ?? old[0]).remove();
    }
    const ms = seconds * 1000;
    line.animate(
      [
        { opacity: 0, transform: 'scale(2)' },
        { opacity: 1, transform: 'scale(1)', offset: Math.min(0.2, 130 / ms) },
        { opacity: 1, offset: 0.8 },
        { opacity: 0 },
      ],
      { duration: ms, easing: 'ease-out', fill: 'forwards' }
    ).onfinish = () => line.remove();
    this.fly(id, line);
  }

  private fly(id: Parameters<typeof buildIcon>[0], line: HTMLElement): void {
    const to = this.build.placeOf(id);
    const from = this.root.getBoundingClientRect();
    if (!to || to.width === 0) return;
    const icon = document.createElement('div');
    icon.className = `pf-flying ${line.className.split(' ').pop()}`;
    icon.innerHTML = buildIcon(id);
    document.getElementById('player-hud')!.appendChild(icon);
    const at = (x: number, y: number, scale: number): string => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    icon.animate(
      [
        { opacity: 0.9, transform: at(from.left + from.width / 2, from.top + 30, 1.6) },
        { opacity: 1, transform: at(to.left + to.width / 2, to.top + to.height / 2, 0.7) },
      ],
      { duration: FLY_MS, delay: 160, easing: 'ease-in', fill: 'backwards' }
    ).onfinish = () => icon.remove();
  }

  public clear(): void {
    this.root.replaceChildren();
  }
}
