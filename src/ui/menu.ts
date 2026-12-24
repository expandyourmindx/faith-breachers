import { RunSummary } from '../game/runState';
import { RELICS, RelicCounts, RelicDef, RelicId, rarityOf } from '../game/relics';
import { FOV_RANGE, GameMode, GameSettings, SENSITIVITY_RANGE, SettingsStore } from '../game/settings';

export interface MenuCallbacks {
  onEnter: () => void;
  /** The relic to carry into the next run, or none. */
  onChooseRelic: (id: RelicId | null) => void;
  onResume: () => void;
  onReturnToMenu: () => void;
}

export type MenuScreen = 'main' | 'settings' | 'pause' | 'end' | 'none';

type SegmentedKey = 'resolution' | 'shadows' | 'postFx' | 'interiorSun' | 'grass';
type SliderKey = 'fov' | 'masterVolume' | 'sfxVolume' | 'musicVolume' | 'mouseSensitivity';

const SEGMENTS: Array<{ key: SegmentedKey; label: string; options: Array<[string | boolean, string]> }> = [
  { key: 'resolution', label: 'Resolution Scale', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
  { key: 'shadows', label: 'Shadows', options: [['off', 'Off'], ['low', 'Low'], ['high', 'High']] },
  { key: 'postFx', label: 'Valley Mist / Post-FX', options: [[false, 'Off'], [true, 'On']] },
  { key: 'interiorSun', label: 'Sunlight Indoors', options: [[false, 'Off'], [true, 'On']] },
  { key: 'grass', label: 'Grass Density', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
];

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const SLIDERS: Record<SliderKey, { label: string; min: number; max: number; step: number; fmt: (v: number) => string }> = {
  fov: { label: 'Field of View', ...FOV_RANGE, step: 1, fmt: (v) => `${Math.round(v)}°` },
  masterVolume: { label: 'Master Volume', min: 0, max: 1, step: 0.01, fmt: pct },
  sfxVolume: { label: 'SFX', min: 0, max: 1, step: 0.01, fmt: pct },
  musicVolume: { label: 'Music & Ambience', min: 0, max: 1, step: 0.01, fmt: pct },
  mouseSensitivity: { label: 'Mouse Sensitivity', ...SENSITIVITY_RANGE, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
};

const segmentRow = (s: (typeof SEGMENTS)[number]): string => `
  <div class="set-row" role="group" aria-label="${s.label}">
    <span class="set-label">${s.label}</span>
    <span class="seg">${s.options
      .map(([v, label]) => `<button type="button" data-set="${s.key}" data-value="${v}">${label}</button>`)
      .join('')}</span>
  </div>`;

const sliderRow = (key: SliderKey): string => {
  const s = SLIDERS[key];
  return `
  <label class="set-row">
    <span class="set-label">${s.label}</span>
    <span class="set-slider">
      <input type="range" data-slider="${key}" min="${s.min}" max="${s.max}" step="${s.step}" />
      <output data-out="${key}"></output>
    </span>
  </label>`;
};

/** Main menu, settings / pause panel, and the end-of-run summary. */
export class GameMenu {
  public screen: MenuScreen = 'main';
  private root: HTMLElement;
  private store: SettingsStore;
  private enterBtn: HTMLButtonElement;
  private busy = false;

  constructor(store: SettingsStore, cb: MenuCallbacks) {
    this.store = store;
    this.root = document.createElement('div');
    this.root.id = 'menu';
    this.root.innerHTML = `
      <section class="menu-main" data-for="main">
        <h1>Faith Breachers</h1>
        <div class="menu-relics" id="menu-relics"></div>
        <button type="button" class="menu-cta" id="menu-enter">Enter the Reliquary</button>
        <button type="button" class="menu-link" id="menu-settings">Settings</button>
        <div class="seg menu-mode" role="group" aria-label="Game mode">
          <button type="button" data-set="mode" data-value="player">Player Mode</button>
          <button type="button" data-set="mode" data-value="dev">Dev Mode</button>
        </div>
      </section>

      <section class="menu-card" data-for="settings pause">
        <h2 id="set-title">Settings</h2>
        <h3>Graphics</h3>
        ${SEGMENTS.map(segmentRow).join('')}
        ${sliderRow('fov')}
        <h3>Audio</h3>
        ${sliderRow('masterVolume')}
        ${sliderRow('sfxVolume')}
        ${sliderRow('musicVolume')}
        <h3>Controls</h3>
        ${sliderRow('mouseSensitivity')}
        <div class="menu-actions">
          <button type="button" class="menu-link" id="set-return" data-for="pause">Return to Menu</button>
          <button type="button" class="menu-cta" id="set-back">Back</button>
        </div>
      </section>

      <section class="menu-card menu-end" data-for="end">
        <h2 id="end-title"></h2>
        <dl>
          <div><dt>Time</dt><dd id="end-time"></dd></div>
          <div><dt>Kills</dt><dd id="end-kills"></dd></div>
          <div><dt>Level</dt><dd id="end-level"></dd></div>
        </dl>
        <div class="menu-relic" id="end-relic" hidden>
          <span class="menu-relic-tag" id="end-relic-tag">Relic found</span>
          <strong id="end-relic-name"></strong>
          <p id="end-relic-effect"></p>
        </div>
        <p class="menu-carried" id="end-carried" hidden></p>
        <div class="menu-actions">
          <button type="button" class="menu-cta" id="end-return">Return to Menu</button>
        </div>
      </section>`;
    document.body.appendChild(this.root);

    this.enterBtn = this.el('#menu-enter');
    this.enterBtn.addEventListener('click', () => {
      if (!this.busy) cb.onEnter();
    });
    this.el('#menu-settings').addEventListener('click', () => {
      if (!this.busy) this.show('settings');
    });
    this.el('#set-back').addEventListener('click', () => this.back(cb));
    this.el('#set-return').addEventListener('click', cb.onReturnToMenu);
    this.el('#end-return').addEventListener('click', cb.onReturnToMenu);
    this.el<HTMLDivElement>('#menu-relics').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-relic]');
      if (!btn || this.busy) return;
      cb.onChooseRelic(btn.dataset.relic ? (btn.dataset.relic as RelicId) : null);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.busy) return;
        const raw = btn.dataset.value!;
        const value = raw === 'true' ? true : raw === 'false' ? false : raw;
        store.set({ [btn.dataset.set as SegmentedKey | 'mode']: value } as Partial<GameSettings>);
        this.sync();
      });
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-slider]').forEach((input) => {
      input.addEventListener('input', () => {
        store.set({ [input.dataset.slider as SliderKey]: parseFloat(input.value) } as Partial<GameSettings>);
        this.sync();
      });
    });
    this.sync();
    this.show('main');
  }

  private el<T extends HTMLElement = HTMLButtonElement>(sel: string): T {
    return this.root.querySelector(sel) as T;
  }

  private back(cb: MenuCallbacks): void {
    if (this.screen === 'pause') cb.onResume();
    else this.show('main');
  }

  /** Reflects the store in every control. */
  private sync(): void {
    const v = this.store.values;
    this.root.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((btn) => {
      const on = String(v[btn.dataset.set as keyof GameSettings]) === btn.dataset.value;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    for (const key of Object.keys(SLIDERS) as SliderKey[]) {
      this.el<HTMLInputElement>(`[data-slider="${key}"]`).value = String(v[key]);
      this.el<HTMLOutputElement>(`[data-out="${key}"]`).textContent = SLIDERS[key].fmt(v[key]);
    }
  }

  public show(screen: MenuScreen): void {
    this.screen = screen;
    this.root.dataset.screen = screen;
    // A focused slider or button would swallow WASD / re-fire on Space once back in the game
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.root.querySelectorAll<HTMLElement>('[data-for]').forEach((el) => {
      el.hidden = !el.dataset.for!.split(' ').includes(screen);
    });
    this.root.hidden = screen === 'none';
    this.el('#set-title').textContent = screen === 'pause' ? 'Paused' : 'Settings';
    this.el('#set-back').textContent = screen === 'pause' ? 'Resume' : 'Back';
  }

  /**
   * The shelf, until the Reliquary has a real one: every relic owned, with how many, and which one goes into the next run.
   * Carrying one risks it: it is lost if the run is.
   */
  public setStash(counts: RelicCounts, chosen: RelicId | null): void {
    const owned = RELICS.filter((r) => counts[r.id] > 0);
    const el = this.el<HTMLDivElement>('#menu-relics');
    if (owned.length === 0) {
      el.innerHTML = '<span class="menu-relics-label">No relics on your shelf. Extract one to start.</span>';
      return;
    }
    const button = (id: string, label: string, color: string, on: boolean): string =>
      `<button type="button" data-relic="${id}" class="${on ? 'on' : ''}" style="--rarity:${color}">${label}</button>`;
    el.innerHTML = `<span class="menu-relics-label">Bring a relic. Lose the run and you lose it</span>
      <div class="menu-relics-list">${button('', 'Go in bare', '#8a857c', chosen === null)}${owned
        .map((r) => button(r.id, `${r.name} <i>×${counts[r.id]}</i>`, rarityOf(r).color, chosen === r.id))
        .join('')}</div>`;
  }

  /** What became of relics this run: the one the altar gave on a win, and the one carried in. */
  public showEnd(s: RunSummary, relics: { found: RelicDef | null; carried: RelicDef | null; effect: string }): void {
    const { found, carried } = relics;
    this.el('#end-relic').hidden = !found;
    if (found) {
      const rarity = rarityOf(found);
      this.el('#end-relic-tag').textContent = `${rarity.name} relic found`;
      this.el('#end-relic').style.setProperty('--rarity', rarity.color);
      this.el('#end-relic-name').textContent = found.name;
      this.el('#end-relic-effect').textContent = `${relics.effect}. It waits on your shelf.`;
    }
    const carriedEl = this.el<HTMLParagraphElement>('#end-carried');
    carriedEl.hidden = !carried;
    if (carried) carriedEl.textContent = s.result === 'victory' ? `${carried.name} came home with you.` : `${carried.name} is lost.`;
    const m = Math.floor(s.timeSec / 60);
    const sec = Math.floor(s.timeSec % 60);
    this.el('#end-title').textContent = s.result === 'victory' ? 'Relic Extracted' : 'You Have Fallen';
    this.el('#end-time').textContent = `${m}:${String(sec).padStart(2, '0')}`;
    this.el('#end-kills').textContent = String(s.kills);
    this.el('#end-level').textContent = String(s.level);
    this.show('end');
  }

  /** Locks the main menu while the one-time warm-up runs. */
  public setBusy(busy: boolean): void {
    this.busy = busy;
    this.root.classList.toggle('busy', busy);
    this.enterBtn.textContent = busy ? 'Breaching…' : 'Enter the Reliquary';
  }
}

export function applyModeClass(mode: GameMode): void {
  document.body.classList.toggle('mode-dev', mode === 'dev');
  document.body.classList.toggle('mode-player', mode === 'player');
}
