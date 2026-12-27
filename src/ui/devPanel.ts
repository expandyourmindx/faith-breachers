import { GUI } from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { HOST_TYPES, HostTypeId } from '../game/enemyTypes';
import { POWERS, OwnedPowers } from '../game/powers';
import { RELICS, RelicId, RelicSet } from '../game/relics';
import { WILDS, WildRanks } from '../game/wilds';
import { RARITIES, WEAPONS, WeaponDrop } from '../game/weapons';
import { DEFAULT_GAMEPLAY_CONFIG, GAMEPLAY_SLIDERS, GameplayConfig } from '../game/gameConfig';

export interface DevPanelCallbacks {
  onSave: () => Promise<string>;
  onToggle: (open: boolean) => void;
  /** Everything went back to the defaults. */
  onReset: () => void;
  onSkipToHoldout: () => void;
  onInstantCapture: () => void;
  onRespawnBreach: () => void;
  onSetLevel: (level: number) => void;
  onOpenCrate: () => void;
  onSkipGasStage: () => void;
  onPullShards: () => void;
  onKillWheel: () => void;
  /** A crowd in front of the player. `type` null mixes every variant. */
  onSpawnCrowd: (count: number, type: HostTypeId | null) => void;
  onGiveGun: (gun: WeaponDrop) => void;
  /** Which powers the player has. Edited directly. */
  powers: OwnedPowers;
  /** Which of them are evolved. Edited directly. */
  evolved: OwnedPowers;
  /** Rank of each wild roll. Edited directly. */
  wilds: WildRanks;
  /** Relics in effect this run. Edited directly, then `onRelicsChange`. */
  relics: RelicSet;
  onRelicsChange: () => void;
  /** Puts one more of a relic on the shelf. */
  onGiveRelic: (id: RelicId) => void;
  onEmptyShelf: () => void;
  onResetAscension: () => void;
  /** Any tuning value changed. */
  onChange: () => void;
  getGodMode: () => boolean;
  setGodMode: (on: boolean) => void;
}

/** Dev Mode gameplay tuning panel (backquote). Hidden and inert in Player Mode. */
export class DevPanel {
  public open = false;
  private gui: GUI;
  private cheats: { godMode: boolean };
  private cb: DevPanelCallbacks;

  constructor(config: GameplayConfig, cb: DevPanelCallbacks) {
    this.cb = cb;
    this.gui = new GUI({ title: 'Run Tuning  ( ` )', width: 290 });
    this.gui.domElement.id = 'dev-gui';

    const tests = this.gui.addFolder('Quick Tests');
    tests.add({ fn: cb.onSkipToHoldout }, 'fn').name('Skip to holdout');
    tests.add({ fn: cb.onInstantCapture }, 'fn').name('Instant 100% capture');
    tests.add({ fn: cb.onRespawnBreach }, 'fn').name('Respawn exit breach');
    const level = { level: 2 };
    tests.add(level, 'level', 2, config.maxLevel, 1).name('Target level');
    tests.add({ fn: () => cb.onSetLevel(level.level) }, 'fn').name('Level up to target');
    tests.add({ fn: cb.onOpenCrate }, 'fn').name('Open nearest crate');
    tests.add({ fn: cb.onSkipGasStage }, 'fn').name('Skip gas stage');
    tests.add({ fn: cb.onPullShards }, 'fn').name('Pull in every shard');
    tests.add({ fn: cb.onKillWheel }, 'fn').name('Kill nearest wheel');
    const crowd = { count: 100, type: 'mixed' };
    const crowdFolder = this.gui.addFolder('Spawn Crowd');
    crowdFolder.add(crowd, 'count', 10, 500, 10).name('How many');
    crowdFolder
      .add(crowd, 'type', { Mixed: 'mixed', ...Object.fromEntries(HOST_TYPES.map((t) => [t.name, t.id])) })
      .name('Which');
    crowdFolder
      .add({ fn: () => cb.onSpawnCrowd(crowd.count, crowd.type === 'mixed' ? null : (crowd.type as HostTypeId)) }, 'fn')
      .name('Spawn crowd');
    const gun = { rarity: 0 };
    const gunFolder = this.gui.addFolder('Try a Gun');
    gunFolder.add(gun, 'rarity', Object.fromEntries(RARITIES.map((r, i) => [r.name, i]))).name('Rarity');
    for (const def of WEAPONS) gunFolder.add({ fn: () => cb.onGiveGun({ def, rarity: RARITIES[gun.rarity] }) }, 'fn').name(def.name);
    const powerFolder = this.gui.addFolder('Try a Power');
    for (const p of POWERS) powerFolder.add(cb.powers, p.id).name(p.name).onChange(cb.onChange);
    const wildFolder = this.gui.addFolder('Try a Wild Roll');
    for (const w of WILDS) wildFolder.add(cb.wilds, w.id, 0, config.wildMaxRank, 1).name(`${w.name} (rank)`).onChange(cb.onChange);
    const evolveFolder = this.gui.addFolder('Evolve It');
    for (const p of POWERS) {
      evolveFolder.add(cb.evolved, p.id).name(`${p.name} +`).onChange((on: boolean) => {
        if (on) cb.powers[p.id] = true;
        cb.onChange();
        this.refresh();
      });
    }
    const built = RELICS.filter((r) => r.built);
    const relicFolder = this.gui.addFolder('Try a Relic');
    for (const r of built) relicFolder.add(cb.relics, r.id).name(r.name).onChange(cb.onRelicsChange);
    const shelfFolder = this.gui.addFolder('Fill the Shelf');
    for (const r of built) shelfFolder.add({ fn: () => cb.onGiveRelic(r.id) }, 'fn').name(`+1 ${r.name}`);
    shelfFolder.add({ fn: cb.onEmptyShelf }, 'fn').name('Empty the shelf');
    shelfFolder.add({ fn: cb.onResetAscension }, 'fn').name('Back to the first layer');
    this.cheats = { godMode: cb.getGodMode() };
    tests.add(this.cheats, 'godMode').name('God mode').onChange((on: boolean) => cb.setGodMode(on));

    const folders = new Map<string, GUI>();
    for (const s of GAMEPLAY_SLIDERS) {
      let folder = folders.get(s.folder);
      if (!folder) {
        folder = this.gui.addFolder(s.folder);
        folders.set(s.folder, folder);
      }
      folder.add(config, s.key, s.min, s.max, s.step).name(s.label).onChange(cb.onChange);
    }
    folders.get('XP & Levels')?.add(config, 'killHealOn').name('Heal on kill').onChange(cb.onChange);
    folders.get('Stat Machine')?.add(config, 'statMachines').name('On (off: cards)').onChange(cb.onChange);
    folders.get('Closing Gas')?.add(config, 'gasMainRun').name('Also in the main run');
    folders.get('Hosts')?.add(config, 'hostSpawnInView').name('Only in view').onChange(cb.onChange);
    folders.get('Gates')?.add(config, 'hostGates').name('On (off: rise from the ground)').onChange(cb.onChange);
    folders.get('Run')?.add(config, 'exploreEnemyPatrols').name('POI patrols');

    const saveCtl = this.gui.add({ fn: () => void this.save(saveCtl) }, 'fn').name('Save tuning');
    this.gui
      .add(
        {
          fn: () => {
            Object.assign(config, DEFAULT_GAMEPLAY_CONFIG);
            cb.onReset();
            cb.onChange();
            this.refresh();
          },
        },
        'fn'
      )
      .name('Reset to defaults');
    for (const f of folders.values()) f.close();
    this.gui.hide();
  }

  private async save(ctl: { name: (n: string) => unknown }): Promise<void> {
    ctl.name(await this.cb.onSave());
    window.setTimeout(() => ctl.name('Save tuning'), 1600);
  }

  public refresh(): void {
    this.cheats.godMode = this.cb.getGodMode();
    for (const c of this.gui.controllersRecursive()) c.updateDisplay();
  }

  public setOpen(next: boolean): void {
    this.open = next;
    this.cb.onToggle(next);
    if (next) {
      this.refresh();
      this.gui.show();
    } else {
      this.gui.hide();
    }
  }
}
