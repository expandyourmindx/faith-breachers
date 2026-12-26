export interface TrayCard {
  /** What it does in a few words, to be read in the middle of a fight. */
  headline: string;
  name: string;
  kind: 'offense' | 'survival' | 'power';
  /** One sentence, for powers. */
  detail?: string;
  warning?: string;
}

/** Cards on offer. Compared by reference: a new object is a new hand. */
export interface CardOffer {
  title: string;
  cards: TrayCard[];
  pick: (index: number) => void;
  /** It uses up a level that is waiting for its cards. */
  forLevel?: boolean;
}

/** Said in words: a new player took the colors to mean that some cards help and others hurt. */
const KIND_LABEL: Record<TrayCard['kind'], string> = { offense: 'Attack', survival: 'Survival', power: 'Power' };
/** A new hand ignores keys this long, so a double press cannot take a card nobody has seen. */
const INPUT_DELAY_MS = 300;

/** The cards on offer, along the bottom of the screen. The game never stops for them: 1-4 picks one whenever the player likes. */
export class CardTray {
  private readonly root = document.createElement('div');
  private offer: CardOffer | null = null;
  private more = -1;
  private shownAt = 0;

  constructor() {
    this.root.id = 'card-tray';
    this.root.hidden = true;
    document.getElementById('player-hud')!.appendChild(this.root);
  }

  /** Call every frame. `more`: hands still waiting behind this one. */
  public show(offer: CardOffer | null, more: number): void {
    if (offer !== this.offer) {
      this.offer = offer;
      this.more = -1;
      this.root.hidden = !offer;
      if (!offer) return;
      this.shownAt = performance.now();
      const keys = offer.cards.map((_, i) => i + 1);
      const last = keys.pop();
      this.root.innerHTML = `
        <div class="ct-title"><strong>${offer.title}</strong><span>Press ${keys.length > 0 ? `${keys.join(', ')} or ` : ''}${last}</span><span class="ct-more"></span></div>
        <div class="ct-cards">${offer.cards
          .map((c, i) => `
          <div class="ct-card ${c.kind}">
            <span class="ct-key">${i + 1}</span>
            <div>
              <span class="ct-kind">${KIND_LABEL[c.kind]}</span>
              <strong>${c.headline}</strong>
              ${c.detail ? `<p>${c.detail}</p>` : ''}
              ${c.warning ? `<em>${c.warning}</em>` : ''}
              <span class="ct-name">${c.name}</span>
            </div>
          </div>`)
          .join('')}</div>`;
    }
    if (!offer || more === this.more) return;
    this.more = more;
    this.root.querySelector('.ct-more')!.textContent = more > 0 ? `${more} more after this` : '';
  }

  /** True if `code` belongs to a card on show, so nothing else should use the key. */
  public key(code: string): boolean {
    const i = code.startsWith('Digit') ? Number(code.slice(5)) - 1 : -1;
    const offer = this.offer;
    if (!offer || i < 0 || i >= offer.cards.length) return false;
    if (performance.now() - this.shownAt >= INPUT_DELAY_MS) offer.pick(i);
    return true;
  }
}
