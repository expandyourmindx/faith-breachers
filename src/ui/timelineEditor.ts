import { GameplayConfig } from '../game/gameConfig';
import { RunState } from '../game/runState';
import { cloneTimeline, DEFAULT_TIMELINE, TIMELINE_COLUMNS, TimelineRow } from '../game/timeline';
import { WaveDirector } from '../game/waveDirector';

/** Live stats are averaged over this many seconds. */
const WINDOW_SEC = 30;

export interface TimelineEditorDeps {
  config: GameplayConfig;
  run: RunState;
  director: WaveDirector;
  /** Walkers and wheels alive right now. */
  alive: () => { walkers: number; wheels: number };
  onSave: () => Promise<string>;
  /** The run was skipped ahead, or the table changed. */
  onUsed: () => void;
}

/** Dev Mode: the clock as a table, a time skip, and what the run is doing right now. Opens with the Run Tuning panel. */
export class TimelineEditor {
  private readonly root = document.createElement('div');
  private readonly body = document.createElement('tbody');
  private readonly stats = document.createElement('p');
  private readonly samples: Array<{ t: number; kills: number; xp: number; lost: number }> = [];
  private xpTotal = 0;
  private lostTotal = 0;
  private wait = 0;

  constructor(private readonly deps: TimelineEditorDeps) {
    this.root.id = 'timeline-editor';
    this.root.hidden = true;
    this.root.innerHTML = `
      <p class="tl-live"></p>
      <div class="tl-skip">Skip time
        <button type="button" data-skip="1">+1 min</button><button type="button" data-skip="3">+3 min</button>
        ${[5, 9, 12].map((m) => `<button type="button" data-goto="${m}">Go to ${m}:00</button>`).join('')}
      </div>
      <table><thead><tr>${TIMELINE_COLUMNS.map((c) => `<th>${c.label}</th>`).join('')}<th></th></tr></thead></table>
      <div class="tl-skip"><button type="button" data-do="add">Add row</button><button type="button" data-do="reset">Reset table</button><button type="button" data-do="save">Save tuning</button></div>`;
    this.root.querySelector('.tl-live')!.replaceWith(this.stats);
    this.stats.className = 'tl-live';
    this.root.querySelector('table')!.appendChild(this.body);
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => this.onClick(e.target as HTMLElement));
    this.root.addEventListener('change', (e) => this.onEdit(e.target as HTMLInputElement));
    this.rebuild();
  }

  public setOpen(open: boolean): void {
    this.root.hidden = !open;
    if (open) this.rebuild();
  }

  /** Call when the player collects XP or loses health. */
  public addXp(amount: number): void {
    this.xpTotal += amount;
  }
  public addLost(hp: number): void {
    this.lostTotal += hp;
  }

  public rebuild(): void {
    const rows = this.deps.config.timeline;
    this.body.innerHTML = rows
      .map((r, i) => `<tr data-row="${i}">${TIMELINE_COLUMNS.map(
        (c) => `<td><input type="number" min="0" step="${c.step}" value="${Number(r[c.key].toFixed(2))}" data-key="${c.key}" aria-label="${c.label}, row ${i + 1}"></td>`
      ).join('')}<td><button type="button" data-do="remove" aria-label="Remove row ${i + 1}">×</button></td></tr>`)
      .join('');
  }

  private onEdit(input: HTMLInputElement): void {
    const tr = input.closest<HTMLElement>('[data-row]');
    const key = input.dataset.key as keyof TimelineRow | undefined;
    if (!tr || !key) return;
    const rows = this.deps.config.timeline;
    this.deps.onUsed();
    const row = rows[Number(tr.dataset.row)];
    const value = Number(input.value);
    if (input.value === '' || !Number.isFinite(value) || value < 0) {
      input.value = String(row[key]);
      return;
    }
    row[key] = value;
    if (key !== 'minute') return;
    rows.sort((a, b) => a.minute - b.minute);
    this.rebuild();
  }

  private onClick(el: HTMLElement): void {
    const { config, run } = this.deps;
    const { skip, goto: to, do: action } = el.dataset;
    if (skip) {
      run.timeSec += Number(skip) * 60;
      run.hordeSec += Number(skip) * 60;
    } else if (to) run.timeSec = run.hordeSec = Number(to) * 60;
    else if (action === 'save') {
      void this.deps.onSave().then((text) => {
        el.textContent = text;
        window.setTimeout(() => (el.textContent = 'Save tuning'), 1600);
      });
      return;
    } else if (action === 'add') {
      const last = config.timeline[config.timeline.length - 1] ?? DEFAULT_TIMELINE[0];
      config.timeline.push({ ...last, minute: last.minute + 1 });
    } else if (action === 'reset') config.timeline = cloneTimeline(DEFAULT_TIMELINE);
    else if (action === 'remove' && config.timeline.length > 1) config.timeline.splice(Number(el.closest<HTMLElement>('[data-row]')!.dataset.row), 1);
    if (skip || to || action) this.deps.onUsed();
    if (skip || to) this.samples.length = 0;
    if (action) this.rebuild();
  }

  /** Runs all the time, so the averages are ready when the table is opened. Touches the page twice a second at most. */
  public update(dt: number): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.5;
    const { run, director } = this.deps;
    const { samples } = this;
    const last = samples[samples.length - 1];
    if (last && run.timeSec < last.t) samples.length = 0;
    samples.push({ t: run.timeSec, kills: run.kills, xp: this.xpTotal, lost: this.lostTotal });
    while (samples.length > 2 && samples[0].t < run.timeSec - WINDOW_SEC) samples.shift();
    if (this.root.hidden) return;

    const a = samples[0];
    const b = samples[samples.length - 1];
    const perMin = 60 / Math.max(1, b.t - a.t);
    const alive = this.deps.alive();
    const n = director.now;
    this.stats.textContent =
      `${Math.floor(run.hordeSec / 60)}:${String(Math.floor(run.hordeSec % 60)).padStart(2, '0')} · level ${run.level} · ` +
      `alive ${alive.walkers} / ${director.maxActive}, wheels ${alive.wheels} / ${n.wheels} · ` +
      `${director.spawnRate > 0 ? `spawning ${director.spawnRate.toFixed(1)}/s` : 'breather'} · ` +
      `last ${WINDOW_SEC} s, per minute: ${Math.round((b.kills - a.kills) * perMin)} kills, ` +
      `${Math.round((b.xp - a.xp) * perMin)} XP, ${Math.round((b.lost - a.lost) * perMin)} HP lost`;
    const rows = this.deps.config.timeline;
    let current = 0;
    while (current < rows.length - 1 && rows[current + 1].minute * 60 <= run.hordeSec) current++;
    this.body.querySelectorAll('tr').forEach((tr, i) => tr.classList.toggle('now', i === current));
  }
}
