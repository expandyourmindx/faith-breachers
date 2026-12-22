import { GameplayConfig } from '../game/gameConfig';
import { UpgradeDef, UpgradeStacks } from '../game/upgrades';

/** Ignores input this long after opening, so held fire can't pick a card by accident. */
const INPUT_DELAY_MS = 350;

/** Level-up screen: three upgrades, pick one by click or with 1 / 2 / 3. */
export class UpgradeDraft {
  public open = false;
  private readonly root = document.createElement('div');
  private options: UpgradeDef[] = [];
  private openedAt = 0;
  private onPick: ((u: UpgradeDef) => void) | null = null;

  constructor() {
    this.root.id = 'draft';
    this.root.hidden = true;
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (card) this.pick(Number(card.dataset.i));
    });
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.repeat) return;
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (i < 0) return;
      e.stopImmediatePropagation(); // 1-3 are also Dev Mode hotkeys
      this.pick(i);
    }, true);
  }

  public show(level: number, options: UpgradeDef[], stacks: UpgradeStacks, cfg: GameplayConfig, onPick: (u: UpgradeDef) => void): void {
    this.options = options;
    this.onPick = onPick;
    this.open = true;
    this.openedAt = performance.now();
    this.root.innerHTML = `
      <h2>Level ${level}</h2>
      <div class="draft-cards">${options
        .map((u, i) => `
        <button type="button" data-i="${i}" class="${u.kind}">
          <span class="kbd">${i + 1}</span>
          <strong>${u.name}</strong>
          <span class="draft-effect">${u.describe(cfg)}</span>
          <span class="draft-count">${stacks[u.id]} of ${cfg[u.maxKey]} taken</span>
        </button>`)
        .join('')}</div>`;
    this.root.hidden = false;
  }

  public close(): void {
    this.open = false;
    this.root.hidden = true;
    this.onPick = null;
  }

  private pick(i: number): void {
    const u = this.options[i];
    if (!this.open || !u || performance.now() - this.openedAt < INPUT_DELAY_MS) return;
    const cb = this.onPick;
    this.close();
    cb?.(u);
  }
}
