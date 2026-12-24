import { GasZone } from '../game/gasZone';
import { POWERS } from '../game/powers';
import { Loadout } from '../game/loadout';
import { RunState } from '../game/runState';
import { RELICS, rarityOf } from '../game/relics';
import type { PlayerRelics } from '../player/relics';

const OBJECTIVE_TEXT: Record<RunState['phase'], string> = {
  menu: '',
  reliquary: 'Cross the breach',
  explore: 'Reach the Obelisk',
  holdout: 'Kill inside the ring',
  relic_dropped: 'Take the Relic',
  extract: 'Reach the exit breach',
  victory: '',
  dead: '',
};

export interface PlayerHudFrame {
  hp: number;
  /** Bloodied Grail's shield, on top of HP. */
  shield: number;
  maxHp: number;
  /** 0 at the level cap. */
  xpToNext: number;
  /** POI ring in progress, or null. */
  poiName: string | null;
  poiProgress: number;
  poiInRing: boolean;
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
        <div data-el="clock" id="ph-clock"></div>
        <div data-el="bar" id="ph-bar"><i data-el="barFill"></i></div>
        <div data-el="barLabel" id="ph-bar-label"></div>
        <div data-el="gas" id="ph-gas"></div>
      </div>
      <div data-el="prompt" id="ph-prompt"><span class="kbd">E</span><span data-el="promptText"></span></div>
      <div id="ph-vitals">
        <div class="ph-line"><span>HP</span><span data-el="hp"></span></div>
        <div class="ph-track ph-hp"><i data-el="hpFill"></i><b data-el="shieldFill"></b></div>
        <div class="ph-line"><span data-el="level"></span><span data-el="xp"></span></div>
        <div class="ph-track ph-xp"><i data-el="xpFill"></i></div>
      </div>
      <div id="ph-weapon">
        <div data-el="relic" id="ph-relic"></div>
        <div data-el="powers" id="ph-powers"></div>
        <div data-el="weaponName" id="ph-weapon-name"></div>
        <div data-el="ammo" id="ph-ammo"><span data-el="ammoNow"></span><span data-el="ammoMax"></span></div>
      </div>`;
    document.getElementById('hud')!.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => {
      this.els[el.dataset.el!] = el;
    });
  }

  private changed(key: string, value: string | number | boolean): boolean {
    if (this.last.get(key) === value) return false;
    this.last.set(key, value);
    return true;
  }

  /** Gas countdown, then the distance to its edge. */
  public updateGas(gas: GasZone, warnDistance: number, live: boolean): void {
    const warn = live && (gas.inside || gas.edgeDistance <= warnDistance);
    // One number carries everything that is displayed, so text is only built when it changes
    const value = gas.stage === 'grace' && !warn ? Math.ceil(gas.countdown) : Math.round(gas.edgeDistance);
    const stage = !live ? 'off' : gas.inside ? 'inside' : (gas.stage === 'grace' || gas.stage === 'idle') && warn ? 'edge' : gas.stage;
    const stageChanged = this.changed('gasStage', stage);
    if (this.changed('gasValue', value) || stageChanged) {
      const text: Record<typeof stage, string> = {
        off: '',
        idle: '',
        inside: 'In the gas. Get out!',
        edge: `Gas ${value} m`,
        grace: `Gas closes in ${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`,
        closing: `Gas closing, ${value} m`,
        holdout: `Gas closing, ${value} m`,
        hold: `Gas holding, ${value} m`,
        exit: `Gas closing on the exit, ${value} m`,
      };
      this.els.gas.textContent = text[stage];
    }
    if (this.changed('gasWarn', warn)) this.els.gas.classList.toggle('warning', warn);
  }

  /** Last Rites filled the magazine: the count jumps. */
  public flashAmmo(): void {
    this.els.ammoNow.animate([{ transform: 'scale(1.7)', color: '#ffffff' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
  }

  /** The relics in effect, with what each is doing. Only rebuilt when something shown changes. */
  public updateRelics(r: PlayerRelics, live: boolean): void {
    let mask = 0;
    if (live) for (let i = 0; i < RELICS.length; i++) if (r.active[RELICS[i].id]) mask |= 1 << i;
    const setChanged = this.changed('relicMask', mask);
    const ophChanged = this.changed('relicOph', Math.ceil(r.ophanimLeft));
    const trumpetChanged = this.changed('relicTrumpet', Math.floor(r.trumpetCharge * 100));
    if (!(this.changed('relicHalo', r.haloReady) || setChanged || ophChanged || trumpetChanged)) return;
    const lines: string[] = [];
    for (let i = 0; i < RELICS.length; i++) {
      if (!(mask & (1 << i))) continue;
      const def = RELICS[i];
      let state = '';
      if (def.id === 'ophanim' && r.ophanimLeft > 0) state = ` · ${Math.ceil(r.ophanimLeft)} s`;
      if (def.id === 'severedHalo') state = r.haloReady ? ' · G ready' : ' · out';
      if (def.id === 'lastTrumpet') state = r.trumpetCharge >= 1 ? ' · G ready' : ` · ${Math.floor(r.trumpetCharge * 100)}%`;
      lines.push(`<div style="color:${rarityOf(def).color}">${def.name}${state}</div>`);
    }
    this.els.relic.innerHTML = lines.join('');
  }

  public updateWeapon(gun: Loadout): void {
    const e = this.els;
    if (this.changed('gunVersion', gun.version)) {
      const { def, rarity } = gun.weapon;
      e.weaponName.textContent = `${rarity.name} ${def.name}`;
      e.weaponName.style.color = rarity.color;
      e.powers.textContent = POWERS.filter((p) => gun.powers[p.id]).map((p) => (gun.hasEvolved(p.id) ? `${p.name} +` : p.name)).join(' · ');
      e.ammoMax.textContent = `/ ${gun.stats.magazine}`;
    }
    const reloading = gun.reloadLeft > 0;
    if (this.changed('tearing', !reloading && gun.ammo > 0 && gun.tearing)) e.ammo.classList.toggle('tearing', !reloading && gun.ammo > 0 && gun.tearing);
    if (this.changed('ammo', reloading ? -1 : gun.ammo)) {
      e.ammoNow.textContent = reloading ? 'Reloading' : String(gun.ammo);
      e.ammo.classList.toggle('low', reloading || gun.ammo <= gun.stats.magazine * 0.25);
    }
  }

  public update(run: RunState, f: PlayerHudFrame): void {
    const e = this.els;
    const holdout = run.phase === 'holdout';
    const sec = run.isLive && run.phase !== 'reliquary' ? Math.floor(run.timeSec) : -1;
    if (this.changed('clock', sec)) e.clock.textContent = sec < 0 ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const extracting = run.phase === 'extract' && run.extractProgress > 0;

    const objective = holdout && !f.inZone ? 'Return to the ring' : OBJECTIVE_TEXT[run.phase];
    if (this.changed('objective', objective)) e.objective.textContent = objective;

    const meters = f.targetDistance > 0 && !f.inZone && !holdout ? Math.round(f.targetDistance) : -1;
    if (this.changed('distance', meters)) e.distance.textContent = meters < 0 ? '' : `${meters} m`;

    const poi = !holdout && !extracting && f.poiName !== null;
    const barOn = holdout || extracting || poi;
    const barInside = poi ? f.poiInRing : f.inZone;
    if (this.changed('barOn', barOn)) {
      e.bar.classList.toggle('on', barOn);
      e.barLabel.classList.toggle('on', barOn);
    }
    if (barOn) {
      const p = Math.round((holdout ? run.captureProgress : poi ? f.poiProgress : run.extractProgress) * 1000);
      if (this.changed('barP', p)) e.barFill.style.transform = `scaleX(${p / 1000})`;
      if (this.changed('barKind', extracting)) e.bar.classList.toggle('extract', extracting);
      if (this.changed('barDecay', !barInside)) e.bar.classList.toggle('decay', !barInside);
      const kindChanged = this.changed('barName', extracting ? 'Extracting' : poi ? f.poiName! : 'Capture');
      if (this.changed('barPct', Math.floor(p / 10)) || kindChanged) {
        e.barLabel.textContent = `${this.last.get('barName')} ${Math.floor(p / 10)}%`;
      }
    }

    if (this.changed('prompt', f.prompt ?? '')) {
      e.prompt.classList.toggle('on', f.prompt !== null);
      if (f.prompt) e.promptText.textContent = f.prompt;
    }

    const hp = Math.max(0, Math.ceil(f.hp));
    const shield = Math.ceil(f.shield);
    const hpChanged = this.changed('hp', hp);
    const shieldChanged = this.changed('shield', shield);
    if (shieldChanged || this.changed('maxHp', f.maxHp) || hpChanged) {
      e.hp.textContent = shield > 0 ? `${hp} / ${f.maxHp}  +${shield}` : `${hp} / ${f.maxHp}`;
      e.shieldFill.style.transform = `scaleX(${Math.min(1, shield / f.maxHp)})`;
      e.hpFill.style.transform = `scaleX(${hp / f.maxHp})`;
      e.hpFill.classList.toggle('low', hp <= f.maxHp * 0.3);
    }
    if (this.changed('level', run.level)) e.level.textContent = `Level ${run.level}`;
    const xpChanged = this.changed('xp', run.xp);
    if (this.changed('xpNext', f.xpToNext) || xpChanged) {
      const max = f.xpToNext <= 0;
      e.xp.textContent = max ? 'Max level' : `${run.xp} / ${f.xpToNext} XP`;
      e.xpFill.style.transform = `scaleX(${max ? 1 : Math.min(1, run.xp / f.xpToNext)})`;
    }
  }
}
