/** Ignores input this long after opening, so held fire can't pick a card by accident. */
const INPUT_DELAY_MS = 350;

/** Said in words: a new player took the colors to mean that some cards help and others hurt. */
const KIND_LABEL: Record<DraftCard['kind'], string> = { offense: 'Attack', survival: 'Survival', power: 'Power' };

export interface DraftCard {
  name: string;
  kind: 'offense' | 'survival' | 'power';
  effect: string;
  /** Small print at the bottom. */
  note: string;
  warning?: string;
}

/** Level-up screen: up to four cards, pick one by click or with 1-4. */
export class UpgradeDraft {
  public open = false;
  private readonly root = document.createElement('div');
  private count = 0;
  private openedAt = 0;
  private onPick: ((index: number) => void) | null = null;
  private onBack: (() => void) | null = null;

  constructor() {
    this.root.id = 'draft';
    this.root.hidden = true;
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.draft-back')) return this.back();
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (card) this.pick(Number(card.dataset.i));
    });
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.repeat) return;
      if (e.code === 'KeyQ' && this.onBack) return this.back();
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (i < 0) return;
      e.stopImmediatePropagation(); // These are also Dev Mode hotkeys
      this.pick(i);
    }, true);
  }

  /** With `onBack`, the player may leave without picking. */
  public show(title: string, cards: DraftCard[], onPick: (index: number) => void, onBack?: () => void, backText = 'Back to the crate'): void {
    this.count = cards.length;
    this.onPick = onPick;
    this.onBack = onBack ?? null;
    this.open = true;
    this.openedAt = performance.now();
    this.root.innerHTML = `
      <h2>${title}</h2>
      <div class="draft-cards">${cards
        .map((c, i) => `
        <button type="button" data-i="${i}" class="${c.kind}">
          <span class="draft-top"><span class="kbd">${i + 1}</span><span class="draft-kind">${KIND_LABEL[c.kind]}</span></span>
          <strong>${c.name}</strong>
          <span class="draft-effect">${c.effect}</span>
          <span class="draft-count">${c.warning ? `<em>${c.warning}</em>` : ''}${c.note}</span>
        </button>`)
        .join('')}</div>${onBack ? `<button type="button" class="draft-back"><span class="kbd">Q</span> ${backText}</button>` : ''}`;
    this.root.hidden = false;
  }

  public close(): void {
    this.open = false;
    this.root.hidden = true;
    this.onPick = null;
    this.onBack = null;
  }

  private back(): void {
    if (!this.open || performance.now() - this.openedAt < INPUT_DELAY_MS) return;
    const cb = this.onBack;
    this.close();
    cb?.();
  }

  private pick(i: number): void {
    if (!this.open || !(i < this.count) || performance.now() - this.openedAt < INPUT_DELAY_MS) return;
    const cb = this.onPick;
    this.close();
    cb?.(i);
  }
}
