import type { Loadout } from '../game/loadout';

/** Rounds side by side before a new row starts on top. */
const PER_ROW = 24;
/** Magazines up to this size get larger ticks. */
const BIG_UP_TO = 4;
const MEDIUM_UP_TO = 14;
/** A round that is partly in is drawn in this many steps. */
const PARTS = 12;

/**
 * The magazine as one small tick per round: lit while it is there, hollow once it is fired. They run out from the left,
 * the right end is the last round. Rounds past the magazine (You're Worth More as Ammo) grow on as gold ones.
 */
export class AmmoTicks {
  private readonly ticks: HTMLElement[] = [];
  private shown = -1;
  private size = -1;
  private lit = 0;
  private loading = false;

  constructor(private readonly root: HTMLElement) {
    root.style.setProperty('--per-row', String(PER_ROW));
  }

  public update(gun: Loadout): void {
    const magazine = gun.stats.magazine;
    const loading = gun.reloadLeft > 0;
    const loaded = Math.round(gun.loaded * PARTS) / PARTS;
    if (loaded === this.shown && magazine === this.size && loading === this.loading) return;
    if (magazine !== this.size) {
      this.root.dataset.size = magazine <= BIG_UP_TO ? 'big' : magazine <= MEDIUM_UP_TO ? 'medium' : 'small';
      this.size = magazine;
      this.lit = -1;
    }
    // All of them change their look at once when a reload ends
    if (loading !== this.loading) this.lit = -1;
    this.loading = loading;
    this.shown = loaded;
    this.root.classList.toggle('loading', loading);
    this.root.classList.toggle('low', !loading && gun.ammo <= magazine * 0.25);

    const count = Math.max(magazine, Math.ceil(loaded));
    while (this.ticks.length < count) this.root.append(this.ticks[this.ticks.length] = document.createElement('i'));
    const full = Math.floor(loaded);
    // Only what lies between the last count and this one has changed
    const from = this.lit < 0 ? 0 : Math.max(0, Math.min(this.lit, full) - 1);
    for (let i = from; i < this.ticks.length; i++) {
      const t = this.ticks[i];
      t.hidden = i >= count;
      t.classList.toggle('extra', i >= magazine);
      t.classList.toggle('lit', i < full);
      const part = i === full ? loaded - full : 0;
      t.style.setProperty('--part', `${Math.round(part * 100)}%`);
    }
    this.lit = full;
  }

  /** The magazine was filled at once: it jumps. */
  public flash(): void {
    this.root.animate([{ transform: 'scale(1.35)', filter: 'brightness(1.8)' }, { transform: 'scale(1)', filter: 'none' }], { duration: 380, easing: 'ease-out' });
  }
}
