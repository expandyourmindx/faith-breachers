import { RunState } from '../game/runState';

const OBJECTIVE_TEXT: Record<RunState['phase'], string> = {
  menu: '',
  reliquary: 'Cross the breach',
  explore: 'Reach the Obelisk',
  holdout: 'Hold the ring',
  relic_dropped: 'Take the Relic',
  extract: 'Reach the exit breach',
  victory: '',
  dead: '',
};

export interface PlayerHudFrame {
  hp: number;
  maxHp: number;
  xpToNext: number;
  prompt: string | null;
  targetDistance: number;
  inZone: boolean;
}

/** In-run HUD shown in both modes. Only touches the DOM when a displayed value changes. */
export class PlayerHud {
  private readonly els: Record<string, HTMLElement> = {};
  private readonly last = new Map<string, string | number | boolean>();

  constructor() {
    const root = document.createElement('div');
    root.id = 'player-hud';
    root.innerHTML = `
      <div id="ph-top">
        <div id="ph-objective"><span data-el="objective"></span><span data-el="distance"></span></div>
        <div data-el="bar" id="ph-bar"><i data-el="barFill"></i></div>
        <div data-el="barLabel" id="ph-bar-label"></div>
        <div data-el="gas" id="ph-gas"></div>
      </div>
      <div data-el="prompt" id="ph-prompt"><span class="kbd">E</span><span data-el="promptText"></span></div>
      <div id="ph-vitals">
        <div class="ph-line"><span>HP</span><span data-el="hp"></span></div>
        <div class="ph-track ph-hp"><i data-el="hpFill"></i></div>
        <div class="ph-line"><span data-el="level"></span><span data-el="xp"></span></div>
        <div class="ph-track ph-xp"><i data-el="xpFill"></i></div>
      </div>`;
    document.getElementById('hud')!.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => {
      this.els[el.dataset.el!] = el;
    });
    this.setGasStatus(null);
  }

  private changed(key: string, value: string | number | boolean): boolean {
    if (this.last.get(key) === value) return false;
    this.last.set(key, value);
    return true;
  }

  /** Slot for the upcoming gas wall timer / warning. `null` shows the idle placeholder. */
  public setGasStatus(text: string | null, warning = false): void {
    if (this.changed('gas', text ?? '')) this.els.gas.textContent = text ?? 'Gas  --:--';
    if (this.changed('gasWarn', warning)) this.els.gas.classList.toggle('warning', warning);
  }

  public update(run: RunState, f: PlayerHudFrame): void {
    const e = this.els;
    const holdout = run.phase === 'holdout';
    const extracting = run.phase === 'extract' && run.extractProgress > 0;

    const objective = holdout && !f.inZone ? 'Return to the ring' : OBJECTIVE_TEXT[run.phase];
    if (this.changed('objective', objective)) e.objective.textContent = objective;

    const meters = f.targetDistance > 0 && !f.inZone && !holdout ? Math.round(f.targetDistance) : -1;
    if (this.changed('distance', meters)) e.distance.textContent = meters < 0 ? '' : `${meters} m`;

    const barOn = holdout || extracting;
    if (this.changed('barOn', barOn)) {
      e.bar.classList.toggle('on', barOn);
      e.barLabel.classList.toggle('on', barOn);
    }
    if (barOn) {
      const p = Math.round((holdout ? run.captureProgress : run.extractProgress) * 1000);
      if (this.changed('barP', p)) e.barFill.style.transform = `scaleX(${p / 1000})`;
      if (this.changed('barKind', extracting)) e.bar.classList.toggle('extract', extracting);
      if (this.changed('barDecay', !f.inZone)) e.bar.classList.toggle('decay', !f.inZone);
      if (this.changed('barPct', Math.floor(p / 10) + (extracting ? 1000 : 0))) {
        e.barLabel.textContent = `${extracting ? 'Extracting' : 'Capture'} ${Math.floor(p / 10)}%`;
      }
    }

    if (this.changed('prompt', f.prompt ?? '')) {
      e.prompt.classList.toggle('on', f.prompt !== null);
      if (f.prompt) e.promptText.textContent = f.prompt;
    }

    const hp = Math.max(0, Math.ceil(f.hp));
    if (this.changed('hp', hp)) {
      e.hp.textContent = `${hp} / ${f.maxHp}`;
      e.hpFill.style.transform = `scaleX(${hp / f.maxHp})`;
      e.hpFill.classList.toggle('low', hp <= f.maxHp * 0.3);
    }
    if (this.changed('level', run.level)) e.level.textContent = `Level ${run.level}`;
    if (this.changed('xp', run.xp) || this.changed('xpNext', f.xpToNext)) {
      e.xp.textContent = `${run.xp} / ${f.xpToNext} XP`;
      e.xpFill.style.transform = `scaleX(${Math.min(1, run.xp / f.xpToNext)})`;
    }
  }
}
