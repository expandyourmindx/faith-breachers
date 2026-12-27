import type { GameplayConfig } from '../game/gameConfig';
import { GasZone } from '../game/gasZone';
import type { HintDef } from '../game/hints';
import { Loadout } from '../game/loadout';
import { RunState } from '../game/runState';
import { RELICS, rarityOf } from '../game/relics';
import type { PlayerRelics } from '../player/relics';
import { AmmoTicks } from './ammoTicks';

const OBJECTIVE_TEXT: Record<RunState['phase'], string> = {
  menu: '',
  reliquary: 'Cross the breach',
  explore: 'Extract with the Relic',
  holdout: 'Kill inside the ring',
  relic_dropped: 'Take the Relic',
  extract: 'Run for the exit',
  victory: '',
  dead: '',
};

export interface PlayerHudFrame {
  /** The horde's clock waits for the first POI. */
  clockHeld: boolean;
  hp: number;
  /** Bloodied Grail's shield, on top of HP. */
  shield: number;
  maxHp: number;
  /** XP towards `xpToNext`. With a stat machine it can hold more than that. */
  xp: number;
  /** 0 when XP has nothing left to buy. */
  xpToNext: number;
  /** Within reach of a stat machine: XP still missing for a pull, percent chance of a wild roll, and which levers have anything left. */
  atMachine: boolean;
  pullMissing: number;
  pullChance: number;
  attackOpen: boolean;
  survivalOpen: boolean;
  /** The way to the closest stat machine, in eighths clockwise from ahead. -1 meters: there is none. */
  machineMeters: number;
  machineDir: number;
  /** Close enough to the exit for the relic to get better, how far that has come (0-1), and the chance of a Legendary by now. */
  inDare: boolean;
  held: number;
  legendary: number;
  /** POI ring in progress, or null. */
  poiName: string | null;
  poiProgress: number;
  poiInRing: boolean;
  /** Opened enough crates to know what a ring wants: the bar says it all. */
  ringKnown: boolean;
  /** The compass is there. It shows every way and distance, so the text does not have to. */
  compassOn: boolean;
  /** An arrow still leads to the first crates. */
  guided: boolean;
  /** While the Obelisk sleeps: what to do about it, instead of the usual objective. */
  crateGoal: 'first' | 'another' | null;
  prompt: string | null;
  /** Shown in place of the clock inside the Reliquary. */
  hqLine: string;
  targetDistance: number;
  /** Eighths clockwise from ahead, or -1 for no arrow. */
  targetDir: number;
  inZone: boolean;
}

const CRATE_GOAL_TEXT = { first: 'Open a weapon crate', another: 'Open another crate to wake the Obelisk' };
const IN_RING_TEXT = 'Stay in the ring and kill to open the crate';

/** From straight ahead, clockwise in eighths. */
const COMPASS_ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

/** In-run HUD shown in both modes. Only touches the DOM when a displayed value changes. */
export class PlayerHud {
  private readonly els: Record<string, HTMLElement> = {};
  private readonly last = new Map<string, string | number | boolean>();

  private readonly ticks: AmmoTicks;
  /** When the objective last changed, in seconds of the run, and how long the gun's name still shows. */
  private objectiveAt = 0;
  private nameFor = 0;
  /** The objective is on the screen. */
  public objectiveShown = true;

  constructor(private readonly cfg: GameplayConfig) {
    const root = document.createElement('div');
    root.id = 'player-hud';
    root.innerHTML = `
      <div id="ph-top">
        <div id="ph-objective"><span data-el="objective"></span><span data-el="distance"></span></div>
        <div data-el="clock" id="ph-clock"></div>
        <div data-el="odds" id="ph-odds"><span data-el="oddsNow"></span><small>LEGENDARY</small></div>
        <div data-el="bar" id="ph-bar"><i data-el="barFill"></i></div>
        <div data-el="barLabel" id="ph-bar-label"></div>
        <div data-el="gas" id="ph-gas"></div>
      </div>
      <div data-el="prompt" id="ph-prompt"><span class="kbd">E</span><span data-el="promptText"></span></div>
      <div data-el="levers" id="ph-levers">
        <div><span data-el="leverQ"><span class="kbd">Q</span> Attack</span><span data-el="leverE"><span class="kbd">E</span> Survival</span></div>
        <small data-el="leverNote"></small>
      </div>
      <div data-el="hint" id="ph-hint"><span class="kbd" data-el="hintKey"></span><span data-el="hintText"></span></div>
      <div id="ph-vitals">
        <div class="ph-line"><span data-el="hp"></span></div>
        <div class="ph-track ph-hp"><i data-el="hpFill"></i><b data-el="shieldFill"></b></div>
        <div class="ph-line"><span data-el="xp"></span></div>
        <div class="ph-track ph-xp"><i data-el="xpFill"></i></div>
      </div>
      <div id="ph-weapon">
        <div data-el="relic" id="ph-relic"></div>
        <div data-el="weaponName" id="ph-weapon-name"></div>
        <div data-el="ammo" id="ph-ammo"></div>
      </div>`;
    document.getElementById('hud')!.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => {
      this.els[el.dataset.el!] = el;
    });
    this.ticks = new AmmoTicks(this.els.ammo);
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
        exit: `Gas ${value} m`,
      };
      this.els.gas.textContent = text[stage];
    }
    if (this.changed('gasWarn', warn)) this.els.gas.classList.toggle('warning', warn);
  }

  /** The text stays while it fades out. */
  public updateHint(hint: HintDef | null): void {
    if (!this.changed('hint', hint?.id ?? '')) return;
    this.els.hint.classList.toggle('on', hint !== null);
    if (!hint) return;
    this.els.hintKey.textContent = hint.key;
    this.els.hintText.textContent = hint.text;
  }

  /** The magazine was filled at once. */
  public flashAmmo(): void {
    this.ticks.flash();
  }

  /**
   * The relics in effect, with what each is doing. Only rebuilt when something shown changes.
   * `crateMeters` and `crateDir` (eighths clockwise from ahead) are for the Compass; -1 meters is no crate.
   */
  public updateRelics(r: PlayerRelics, live: boolean, crateMeters: number, crateDir: number): void {
    let mask = 0;
    if (live) for (let i = 0; i < RELICS.length; i++) if (r.active[RELICS[i].id]) mask |= 1 << i;
    const setChanged = this.changed('relicMask', mask);
    const ophChanged = this.changed('relicOph', Math.ceil(r.ophanimLeft));
    const trumpetChanged = this.changed('relicTrumpet', Math.floor(r.trumpetCharge * 100));
    const meters = r.active.pilgrimCompass && crateMeters >= 0 ? Math.round(crateMeters / 5) * 5 : -1;
    // One number for everything else shown, so nothing is built while nothing changes
    const small = this.changed(
      'relicSmall',
      ((((meters + 1) * 8 + crateDir) * 200 + Math.ceil(r.testamentWait)) * 100 + Math.ceil(r.filterLeft)) * 2 + (r.rosaryUsed ? 1 : 0)
    );
    if (!(this.changed('relicHalo', r.haloReady) || setChanged || ophChanged || trumpetChanged || small)) return;
    const lines: string[] = [];
    for (let i = 0; i < RELICS.length; i++) {
      if (!(mask & (1 << i))) continue;
      const def = RELICS[i];
      let state = '';
      if (def.id === 'ophanim' && r.ophanimLeft > 0) state = ` · ${Math.ceil(r.ophanimLeft)} s`;
      if (def.id === 'severedHalo') state = r.haloReady ? ' · G ready' : ' · out';
      if (def.id === 'lastTrumpet') state = r.trumpetCharge >= 1 ? ' · G ready' : ` · ${Math.floor(r.trumpetCharge * 100)}%`;
      if (def.id === 'pocketTestament') state = r.testamentWait > 0 ? ` · ${Math.ceil(r.testamentWait)} s` : ' · ready';
      if (def.id === 'gasMaskFilter') state = ` · ${Math.ceil(r.filterLeft)} s`;
      if (def.id === 'trenchRosary') state = r.rosaryUsed ? ' · spent' : ' · ready';
      if (def.id === 'pilgrimCompass' && meters >= 0) state = ` · crate ${COMPASS_ARROWS[crateDir]} ${meters} m`;
      lines.push(`<div style="color:${rarityOf(def).color}">${def.name}${state}</div>`);
    }
    this.els.relic.innerHTML = lines.join('');
  }

  public updateWeapon(gun: Loadout, dt: number): void {
    const e = this.els;
    const { def, rarity } = gun.weapon;
    if (this.changed('gun', def.id) || this.changed('gunRarity', rarity.id)) {
      this.changed('gunRarity', rarity.id);
      this.nameFor = this.cfg.weaponNameSec;
      e.weaponName.textContent = `${rarity.name} ${def.name}`;
      e.weaponName.style.color = rarity.color;
    }
    this.nameFor = Math.max(0, this.nameFor - dt);
    if (this.changed('nameOn', this.nameFor > 0)) e.weaponName.classList.toggle('on', this.nameFor > 0);
    const reloading = gun.reloadLeft > 0;
    // Rounds past the magazine are gold anyway
    const tearing = !reloading && gun.ammo > 0 && gun.tearsAll;
    if (this.changed('tearing', tearing)) e.ammo.classList.toggle('tearing', tearing);
    this.ticks.update(gun);
  }

  public update(run: RunState, f: PlayerHudFrame): void {
    const e = this.els;
    const holdout = run.phase === 'holdout';
    // The horde's clock, so the player sees it jump and race once the altar is lit. Nothing to show while it is held
    const sec = !f.clockHeld && run.isLive && run.phase !== 'reliquary' ? Math.floor(run.hordeSec) : -1;
    if (this.changed('clockRacing', run.heavenAwake)) e.clock.classList.toggle('racing', run.heavenAwake);
    const hq = run.phase === 'reliquary' ? f.hqLine : '';
    const hqChanged = this.changed('hqLine', hq);
    if (this.changed('clock', sec) || hqChanged) e.clock.textContent = sec < 0 ? hq : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const extracting = run.phase === 'extract' && run.extractProgress > 0;

    // At the exit: a dare. Leave, or hold on for a better relic
    const daring = run.phase === 'extract' && run.exitReached;
    if (this.changed('daring', daring)) e.odds.classList.toggle('on', daring);
    if (daring) {
      const chance = Math.round(f.legendary * 100);
      if (this.changed('legendary', chance)) e.oddsNow.textContent = `${chance}%`;
      if (this.changed('darePaused', !f.inDare)) e.odds.classList.toggle('paused', !f.inDare);
    }
    const atPoi = !holdout && !extracting && f.poiName !== null;
    const loud = atPoi || holdout;
    if (this.changed('loud', loud)) e.objective.parentElement!.classList.toggle('loud', loud);
    if (this.changed('objective', holdout && !f.inZone ? 'Return to the ring' : atPoi ? (f.poiInRing ? (f.ringKnown ? '' : IN_RING_TEXT) : 'Go back into the ring') : daring ? (f.held >= 1 ? 'Get out!' : f.inDare ? 'Leave, or hold out' : 'Back to the exit') : f.crateGoal ? CRATE_GOAL_TEXT[f.crateGoal] : OBJECTIVE_TEXT[run.phase])) {
      e.objective.textContent = String(this.last.get('objective'));
      this.objectiveAt = run.timeSec;
    }
    if (this.changed('compassOn', f.compassOn)) e.objective.parentElement!.parentElement!.classList.toggle('with-compass', f.compassOn);
    // Once the compass shows the way, it only has to be read once
    this.objectiveShown = loud || daring || extracting || f.guided || !f.compassOn || run.timeSec - this.objectiveAt < this.cfg.objectiveSec;
    if (this.changed('objectiveShown', this.objectiveShown)) e.objective.parentElement!.classList.toggle('gone', !this.objectiveShown);

    const meters = f.targetDistance > 0 && !f.compassOn && !f.inZone && !holdout ? Math.round(f.targetDistance) : -1;
    const dir = meters < 0 ? -1 : f.targetDir;
    if (this.changed('distance', meters * 10 + dir)) e.distance.textContent = meters < 0 ? '' : `${dir < 0 ? '' : `${COMPASS_ARROWS[dir]} `}${meters} m`;

    const poi = atPoi;
    const holding = daring && !extracting;
    const barOn = holdout || extracting || poi || holding;
    const barInside = poi ? f.poiInRing : holding ? f.inDare : f.inZone;
    if (this.changed('barOn', barOn)) e.bar.classList.toggle('on', barOn);
    if (this.changed('barLabelOn', barOn)) e.barLabel.classList.toggle('on', barOn);
    if (barOn) {
      const p = Math.round((holdout ? run.captureProgress : poi ? f.poiProgress : holding ? f.held : run.extractProgress) * 1000);
      if (this.changed('barP', p)) e.barFill.style.transform = `scaleX(${p / 1000})`;
      if (this.changed('barKind', extracting)) e.bar.classList.toggle('extract', extracting);
      if (this.changed('barDare', holding)) e.bar.classList.toggle('dare', holding);
      if (this.changed('barDecay', !barInside)) e.bar.classList.toggle('decay', !barInside);
      const kindChanged = this.changed('barName', extracting ? 'Extracting' : poi ? f.poiName! : holding ? 'Held' : 'Capture');
      if (this.changed('barPct', Math.floor(p / 10)) || kindChanged) {
        // The big number above says it all
        e.barLabel.textContent = holding ? '' : `${this.last.get('barName')} ${Math.floor(p / 10)}%`;
      }
    }

    if (this.changed('atMachine', f.atMachine)) e.levers.classList.toggle('on', f.atMachine);
    if (f.atMachine) {
      const poor = f.pullMissing > 0;
      if (this.changed('leverQ', !poor && f.attackOpen)) e.leverQ.classList.toggle('off', poor || !f.attackOpen);
      if (this.changed('leverE', !poor && f.survivalOpen)) e.leverE.classList.toggle('off', poor || !f.survivalOpen);
      const done = !f.attackOpen && !f.survivalOpen;
      if (this.changed('leverNote', done ? 'done' : poor ? -f.pullMissing : f.xpToNext * 101 + f.pullChance)) {
        e.leverNote.textContent = done ? 'Empty. Try another machine' : poor ? `${f.pullMissing} more XP needed` : `${f.xpToNext} XP${f.pullChance > 0 ? ` · ${f.pullChance}% chance of a wild roll` : ''}`;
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
    const xpChanged = this.changed('xp', f.xp);
    // Enough for a pull: say where, until the compass does
    const ready = f.machineMeters >= 0 && run.phase !== 'extract' && f.xpToNext > 0 && f.xp >= f.xpToNext;
    const way = ready && f.compassOn ? -2 : ready ? Math.round(f.machineMeters / 5) * 8 + f.machineDir : -1;
    const wayChanged = this.changed('machineWay', way);
    if (this.changed('machineReady', ready)) e.xp.classList.toggle('ready', ready);
    if (this.changed('xpNext', f.xpToNext) || xpChanged || wayChanged) {
      const max = f.xpToNext <= 0;
      if (max) e.xp.textContent = 'Max level';
      else if (ready && f.compassOn) e.xp.textContent = `${f.xp} XP to spend`;
      else if (ready) e.xp.textContent = `${f.xp} XP to spend ${COMPASS_ARROWS[f.machineDir]} ${Math.round(f.machineMeters / 5) * 5} m`;
      else e.xp.textContent = `${f.xp} / ${f.xpToNext} XP`;
      e.xpFill.style.transform = `scaleX(${max ? 1 : Math.min(1, f.xp / f.xpToNext)})`;
    }
  }
}
