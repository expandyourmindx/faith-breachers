import { ATMOSPHERE_PRESETS } from '../world/atmosphere';
import { AtmospherePresetId, BiomeId, WorldParams } from '../world/types';
import { DEFAULT_VIEWMODEL_CONFIG, DEFAULT_WEAPON_FIT, ViewmodelSystem } from '../player/viewmodel';
import { PlayerMovementState } from './controls';

export interface HudCallbacks {
  onParamsChange: (rebuildTerrain: boolean) => void;
  onSeedChange: (newSeed: string) => void;
  onTeleportBiome: (biome: BiomeId) => void;
  onTeleportMegaStatues: () => void;
  onTeleportRadarArray: () => void;
  onTeleportBattleLine: () => void;
  onTeleportCrashedAirship: () => void;
  onTeleportBombedTemple: () => void;
  onTeleportHangingTree: () => void;
  onTeleportTrainDepot: () => void;
  onTogglePointerLock: () => void;
}

const BIOME_LABELS: Record<BiomeId, string> = {
  tundra: 'Red Grass Tundra',
  burned: 'Burned Ash Forest',
  spikes: 'Shattered Spikes',
  trenches: 'Scarred Trenches',
};

export class WorldHud {
  private coordsEl: HTMLElement;
  private biomeEl: HTMLElement;
  private chunksEl: HTMLElement;
  private fpsEl: HTMLElement;
  private frameTimeEl: HTMLElement;
  private gpuTimeEl: HTMLElement;
  private speedEl: HTMLElement;
  private dashHudEl: HTMLElement;
  private dashBarsEl: HTMLElement;
  private dashCountEl: HTMLElement;
  private controlsPanelEl: HTMLElement;
  private hudRootEl: HTMLElement;
  private crosshairEl: HTMLElement;
  private gasVignetteEl: HTMLElement;
  private gasWarningEl: HTMLElement;
  private lastDashBarCount = 0;

  constructor(container: HTMLElement, params: WorldParams, callbacks: HudCallbacks, viewmodel?: ViewmodelSystem) {
    container.innerHTML = `
      <div id="hud">
        <div id="telemetry" class="panel">
          <h1>Faith Breachers // World Gen</h1>
          <div class="telemetry-row"><span>BIOME</span><span id="hud-biome">—</span></div>
          <div class="telemetry-row"><span>COORDS</span><span id="hud-coords">0, 0, 0</span></div>
          <div class="telemetry-row"><span>CHUNKS</span><span id="hud-chunks">0</span></div>
          <div class="telemetry-row"><span>FPS</span><span id="hud-fps">60</span></div>
          <div class="telemetry-row"><span>FRAME</span><span id="hud-frametime">—</span></div>
          <div class="telemetry-row"><span>GPU</span><span id="hud-gputime">—</span></div>
          <div class="telemetry-row"><span>SPEED</span><span id="hud-speed">0.0 m/s</span></div>
          <div id="gas-warning">⚠ MUSTARD GAS PERIMETER</div>
        </div>

        <div id="controls" class="panel">
          <div class="panel-header">
            <span class="panel-title">World Parameters</span>
            <button id="btn-collapse" class="icon-btn" type="button">Hide</button>
          </div>
          <div class="control-body">
            <details class="hud-section" open>
              <summary>Movement & Camera</summary>
              <div class="hud-section-body">
                <div class="btn-grid">
                  <button id="btn-fly" class="btn btn-subtle" type="button">${params.flyMode ? 'Mode: Fly' : 'Mode: Walk'}</button>
                  <button id="btn-lock" class="btn btn-subtle" type="button">FPS Look</button>
                </div>
              </div>
            </details>

            ${
              viewmodel
                ? `
            <details class="hud-section" open>
              <summary>Pistol Fit & Pose</summary>
              <div class="hud-section-body">
                <div class="btn-grid">
                  <button id="btn-vm-fire" class="btn btn-subtle" type="button">Fire</button>
                  <button id="btn-vm-reload" class="btn btn-subtle" type="button">Reload (R)</button>
                  <button id="btn-vm-melee" class="btn" type="button">Melee (F)</button>
                  <button id="btn-wf-reset" class="btn btn-subtle" type="button">Reset</button>
                </div>
                <div class="control-label"><span>Gun X</span><span id="val-wf-x" class="val">${viewmodel.weaponFit.offsetX.toFixed(2)}</span></div>
                <input id="rng-wf-x" type="range" min="-20" max="20" step="0.1" value="${viewmodel.weaponFit.offsetX}" />
                <div class="control-label"><span>Gun Y</span><span id="val-wf-y" class="val">${viewmodel.weaponFit.offsetY.toFixed(2)}</span></div>
                <input id="rng-wf-y" type="range" min="-20" max="20" step="0.1" value="${viewmodel.weaponFit.offsetY}" />
                <div class="control-label"><span>Gun Z</span><span id="val-wf-z" class="val">${viewmodel.weaponFit.offsetZ.toFixed(2)}</span></div>
                <input id="rng-wf-z" type="range" min="-20" max="20" step="0.1" value="${viewmodel.weaponFit.offsetZ}" />
                <div class="control-label"><span>Gun Rot X</span><span id="val-wf-rx" class="val">${viewmodel.weaponFit.rotX.toFixed(2)}</span></div>
                <input id="rng-wf-rx" type="range" min="-3.14" max="3.14" step="0.02" value="${viewmodel.weaponFit.rotX}" />
                <div class="control-label"><span>Gun Rot Y</span><span id="val-wf-ry" class="val">${viewmodel.weaponFit.rotY.toFixed(2)}</span></div>
                <input id="rng-wf-ry" type="range" min="-3.14" max="3.14" step="0.02" value="${viewmodel.weaponFit.rotY}" />
                <div class="control-label"><span>Gun Rot Z</span><span id="val-wf-rz" class="val">${viewmodel.weaponFit.rotZ.toFixed(2)}</span></div>
                <input id="rng-wf-rz" type="range" min="-3.14" max="3.14" step="0.02" value="${viewmodel.weaponFit.rotZ}" />
                <div class="control-label"><span>Gun Scale</span><span id="val-wf-s" class="val">${viewmodel.weaponFit.scale.toFixed(2)}</span></div>
                <input id="rng-wf-s" type="range" min="0.05" max="3.0" step="0.02" value="${viewmodel.weaponFit.scale}" />
                <div class="control-label"><span>R Arm Pitch</span><span id="val-wf-rp" class="val">${viewmodel.weaponFit.rArmPitch.toFixed(2)}</span></div>
                <input id="rng-wf-rp" type="range" min="-1.6" max="1.6" step="0.02" value="${viewmodel.weaponFit.rArmPitch}" />
                <div class="control-label"><span>R Arm Yaw</span><span id="val-wf-ryaw" class="val">${viewmodel.weaponFit.rArmYaw.toFixed(2)}</span></div>
                <input id="rng-wf-ryaw" type="range" min="-1.6" max="1.6" step="0.02" value="${viewmodel.weaponFit.rArmYaw}" />
                <div class="control-label"><span>R Arm Roll</span><span id="val-wf-rr" class="val">${viewmodel.weaponFit.rArmRoll.toFixed(2)}</span></div>
                <input id="rng-wf-rr" type="range" min="-1.6" max="1.6" step="0.02" value="${viewmodel.weaponFit.rArmRoll}" />
                <div class="control-label"><span>R Elbow</span><span id="val-wf-re" class="val">${viewmodel.weaponFit.rElbowPitch.toFixed(2)}</span></div>
                <input id="rng-wf-re" type="range" min="-1.6" max="1.6" step="0.02" value="${viewmodel.weaponFit.rElbowPitch}" />
                <div class="control-label"><span>Grip Curl</span><span id="val-wf-grip" class="val">${viewmodel.weaponFit.rGripCurl.toFixed(2)}</span></div>
                <input id="rng-wf-grip" type="range" min="-0.2" max="1.2" step="0.02" value="${viewmodel.weaponFit.rGripCurl}" />
                <div class="control-label"><span>L Arm Drop</span><span id="val-wf-ld" class="val">${viewmodel.weaponFit.lArmDrop.toFixed(2)}</span></div>
                <input id="rng-wf-ld" type="range" min="-1.0" max="1.6" step="0.02" value="${viewmodel.weaponFit.lArmDrop}" />
                <button id="btn-wf-copy" class="btn btn-subtle" type="button">Copy Pistol Config</button>
              </div>
            </details>

            <details class="hud-section">
              <summary>FP Arms Framing</summary>
              <div class="hud-section-body">
                <div class="control-label"><span>Offset X</span><span id="val-vm-x" class="val">${viewmodel.config.offsetX.toFixed(3)}</span></div>
                <input id="rng-vm-x" type="range" min="-1.5" max="1.5" step="0.01" value="${viewmodel.config.offsetX}" />
                <div class="control-label"><span>Offset Y</span><span id="val-vm-y" class="val">${viewmodel.config.offsetY.toFixed(3)}</span></div>
                <input id="rng-vm-y" type="range" min="-1.5" max="1.0" step="0.01" value="${viewmodel.config.offsetY}" />
                <div class="control-label"><span>Offset Z</span><span id="val-vm-z" class="val">${viewmodel.config.offsetZ.toFixed(3)}</span></div>
                <input id="rng-vm-z" type="range" min="-2.0" max="1.0" step="0.01" value="${viewmodel.config.offsetZ}" />
                <div class="control-label"><span>Pitch (rotX)</span><span id="val-vm-rx" class="val">${viewmodel.config.rotX.toFixed(2)}</span></div>
                <input id="rng-vm-rx" type="range" min="-3.14" max="3.14" step="0.01" value="${viewmodel.config.rotX}" />
                <div class="control-label"><span>Yaw (rotY)</span><span id="val-vm-ry" class="val">${viewmodel.config.rotY.toFixed(2)}</span></div>
                <input id="rng-vm-ry" type="range" min="-3.14" max="3.14" step="0.01" value="${viewmodel.config.rotY}" />
                <div class="control-label"><span>Roll (rotZ)</span><span id="val-vm-rz" class="val">${viewmodel.config.rotZ.toFixed(2)}</span></div>
                <input id="rng-vm-rz" type="range" min="-3.14" max="3.14" step="0.01" value="${viewmodel.config.rotZ}" />
                <div class="control-label"><span>Scale</span><span id="val-vm-s" class="val">${viewmodel.config.scale.toFixed(3)}</span></div>
                <input id="rng-vm-s" type="range" min="0.2" max="2.5" step="0.01" value="${viewmodel.config.scale}" />
                <div class="control-label"><span>VM FOV</span><span id="val-vm-fov" class="val">${viewmodel.config.fov.toFixed(0)}°</span></div>
                <input id="rng-vm-fov" type="range" min="35" max="100" step="1" value="${viewmodel.config.fov}" />
                <div class="control-label"><span>Idle Sway</span><span id="val-vm-idle" class="val">${viewmodel.config.idleSway.toFixed(2)}</span></div>
                <input id="rng-vm-idle" type="range" min="0" max="2" step="0.02" value="${viewmodel.config.idleSway}" />
                <div class="control-label"><span>Walk Bob</span><span id="val-vm-bob" class="val">${viewmodel.config.walkBob.toFixed(2)}</span></div>
                <input id="rng-vm-bob" type="range" min="0" max="2" step="0.02" value="${viewmodel.config.walkBob}" />
                <div class="control-label"><span>Look Sway</span><span id="val-vm-sway" class="val">${viewmodel.config.lookSway.toFixed(2)}</span></div>
                <input id="rng-vm-sway" type="range" min="0" max="2" step="0.02" value="${viewmodel.config.lookSway}" />
                <div class="btn-grid">
                  <button id="btn-vm-reset" class="btn btn-subtle" type="button">Reset Arms</button>
                  <button id="btn-vm-copy" class="btn btn-subtle" type="button">Copy Arms</button>
                </div>
              </div>
            </details>
            `
                : ''
            }

            <details class="hud-section">
              <summary>World & Atmosphere</summary>
              <div class="hud-section-body">
                <div class="control-group">
                  <div class="control-label"><span>World Seed</span></div>
                  <div class="seed-row">
                    <input id="inp-seed" type="text" value="${params.seed}" />
                    <button id="btn-rand-seed" class="btn" type="button">Random</button>
                  </div>
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Atmosphere Preset</span></div>
                  <select id="sel-atmo">
                    <option value="overcast" ${params.atmosphere === 'overcast' ? 'selected' : ''}>Overcast Bleak</option>
                    <option value="crimson" ${params.atmosphere === 'crimson' ? 'selected' : ''}>Crimson Miasma</option>
                    <option value="beacon" ${params.atmosphere === 'beacon' ? 'selected' : ''}>Beacon Dusk</option>
                  </select>
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Fog Density</span><span id="val-fog" class="val">${params.fogDensity.toFixed(4)}</span></div>
                  <input id="rng-fog" type="range" min="0.002" max="0.025" step="0.0005" value="${params.fogDensity}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Water / Creek Level</span><span id="val-water" class="val">${params.waterLevel.toFixed(1)}m</span></div>
                  <input id="rng-water" type="range" min="-4" max="4" step="0.2" value="${params.waterLevel}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Rock Spike Jaggedness</span><span id="val-spikes" class="val">${params.spikeIntensity.toFixed(2)}</span></div>
                  <input id="rng-spikes" type="range" min="0.2" max="2.2" step="0.05" value="${params.spikeIntensity}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>War Scars (Trenches/Craters)</span><span id="val-scars" class="val">${params.warScars.toFixed(2)}</span></div>
                  <input id="rng-scars" type="range" min="0" max="1.8" step="0.05" value="${params.warScars}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Foliage & Trees Density</span><span id="val-foliage" class="val">${params.foliageDensity.toFixed(2)}</span></div>
                  <input id="rng-foliage" type="range" min="0.1" max="2.0" step="0.05" value="${params.foliageDensity}" />
                </div>
              </div>
            </details>

            <details class="hud-section">
              <summary>Jump to Biome / POI</summary>
              <div class="hud-section-body">
                <div class="btn-grid">
                  <button class="btn btn-subtle" data-biome="tundra" type="button">Red Tundra</button>
                  <button class="btn btn-subtle" data-biome="burned" type="button">Burned Forest</button>
                  <button class="btn btn-subtle" data-biome="spikes" type="button">Shattered Spikes</button>
                  <button class="btn btn-subtle" data-biome="trenches" type="button">Trenches</button>
                </div>
                <button id="btn-mega-statues" class="btn btn-subtle" type="button">Spawn (Statues)</button>
                <button id="btn-radar-array" class="btn" type="button">POI: Radar Array</button>
                <button id="btn-battle-line" class="btn" type="button">POI: Battle Line</button>
                <button id="btn-crashed-airship" class="btn" type="button">POI: Crashed Airship</button>
                <button id="btn-bombed-temple" class="btn" type="button">POI: Bombed Temple</button>
                <button id="btn-hanging-tree" class="btn" type="button">POI: Hanging Tree</button>
                <button id="btn-train-depot" class="btn" type="button">POI: Train Depot</button>
              </div>
            </details>
          </div>
        </div>

        <div id="hint" class="panel">
          <span><span class="kbd">WASD</span> Move</span>
          <span><span class="kbd">Space</span> Jump ×2</span>
          <span><span class="kbd">Shift</span> Dash</span>
          <span><span class="kbd">C/Ctrl</span> Slide/Slam</span>
          <span><span class="kbd">F1</span> Panel</span>
          <span><span class="kbd">F2</span> HUD</span>
          <span><span class="kbd">F3</span> Rig Studio</span>
          <span><span class="kbd">F4</span> Atmosphere</span>
        </div>

        <div id="dash-hud" class="panel">
          <div class="dash-header">
            <span class="dash-label">DASH</span>
            <span id="dash-count" class="dash-count">2/2</span>
          </div>
          <div id="dash-bars" class="dash-bars"></div>
        </div>

        <div id="crosshair"></div>
        <div id="gas-vignette"></div>
      </div>
    `;

    this.coordsEl = container.querySelector('#hud-coords')!;
    this.biomeEl = container.querySelector('#hud-biome')!;
    this.chunksEl = container.querySelector('#hud-chunks')!;
    this.fpsEl = container.querySelector('#hud-fps')!;
    this.frameTimeEl = container.querySelector('#hud-frametime')!;
    this.gpuTimeEl = container.querySelector('#hud-gputime')!;
    this.speedEl = container.querySelector('#hud-speed')!;
    this.dashHudEl = container.querySelector('#dash-hud')!;
    this.dashBarsEl = container.querySelector('#dash-bars')!;
    this.dashCountEl = container.querySelector('#dash-count')!;
    this.hudRootEl = container.querySelector('#hud')!;
    this.controlsPanelEl = container.querySelector('#controls')!;
    this.crosshairEl = container.querySelector('#crosshair')!;
    this.gasVignetteEl = container.querySelector('#gas-vignette')!;
    this.gasWarningEl = container.querySelector('#gas-warning')!;

    const controlsPanel = this.controlsPanelEl;
    const collapseBtn = container.querySelector('#btn-collapse') as HTMLButtonElement;
    collapseBtn.addEventListener('click', () => {
      controlsPanel.classList.toggle('collapsed');
      collapseBtn.textContent = controlsPanel.classList.contains('collapsed') ? 'Controls' : 'Hide';
    });

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'F1') {
        e.preventDefault();
        this.toggleDevPanel();
      } else if (e.code === 'F2') {
        e.preventDefault();
        this.toggleHud();
      }
    });

    const seedInput = container.querySelector('#inp-seed') as HTMLInputElement;
    const randBtn = container.querySelector('#btn-rand-seed') as HTMLButtonElement;
    seedInput.addEventListener('change', () => callbacks.onSeedChange(seedInput.value.trim() || 'faith-breachers'));
    randBtn.addEventListener('click', () => {
      const next = `fb-${Math.random().toString(36).slice(2, 8)}`;
      seedInput.value = next;
      callbacks.onSeedChange(next);
    });

    const atmoSel = container.querySelector('#sel-atmo') as HTMLSelectElement;
    const fogRange = container.querySelector('#rng-fog') as HTMLInputElement;
    const fogVal = container.querySelector('#val-fog')!;
    atmoSel.addEventListener('change', () => {
      const id = atmoSel.value as AtmospherePresetId;
      params.atmosphere = id;
      params.fogDensity = ATMOSPHERE_PRESETS[id].defaultFogDensity;
      fogRange.value = String(params.fogDensity);
      fogVal.textContent = params.fogDensity.toFixed(4);
      callbacks.onParamsChange(false);
    });

    fogRange.addEventListener('input', () => {
      params.fogDensity = parseFloat(fogRange.value);
      fogVal.textContent = params.fogDensity.toFixed(4);
      callbacks.onParamsChange(false);
    });

    this.bindRebuildSlider(container, '#rng-water', '#val-water', (v) => {
      params.waterLevel = v;
      return `${v.toFixed(1)}m`;
    }, callbacks);

    this.bindRebuildSlider(container, '#rng-spikes', '#val-spikes', (v) => {
      params.spikeIntensity = v;
      return v.toFixed(2);
    }, callbacks);

    this.bindRebuildSlider(container, '#rng-scars', '#val-scars', (v) => {
      params.warScars = v;
      return v.toFixed(2);
    }, callbacks);

    this.bindRebuildSlider(container, '#rng-foliage', '#val-foliage', (v) => {
      params.foliageDensity = v;
      return v.toFixed(2);
    }, callbacks);

    const flyBtn = container.querySelector('#btn-fly') as HTMLButtonElement;
    flyBtn.addEventListener('click', () => {
      params.flyMode = !params.flyMode;
      flyBtn.textContent = params.flyMode ? 'Mode: Fly' : 'Mode: Walk';
    });

    const lockBtn = container.querySelector('#btn-lock') as HTMLButtonElement;
    lockBtn.addEventListener('click', () => callbacks.onTogglePointerLock());

    container.querySelectorAll<HTMLButtonElement>('[data-biome]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const biome = btn.dataset.biome as BiomeId;
        callbacks.onTeleportBiome(biome);
      });
    });

    const megaBtn = container.querySelector('#btn-mega-statues') as HTMLButtonElement;
    megaBtn.addEventListener('click', () => callbacks.onTeleportMegaStatues());

    const radarBtn = container.querySelector('#btn-radar-array') as HTMLButtonElement;
    radarBtn.addEventListener('click', () => callbacks.onTeleportRadarArray());

    const battleBtn = container.querySelector('#btn-battle-line') as HTMLButtonElement;
    battleBtn.addEventListener('click', () => callbacks.onTeleportBattleLine());

    const airshipBtn = container.querySelector('#btn-crashed-airship') as HTMLButtonElement;
    airshipBtn.addEventListener('click', () => callbacks.onTeleportCrashedAirship());

    const templeBtn = container.querySelector('#btn-bombed-temple') as HTMLButtonElement;
    templeBtn.addEventListener('click', () => callbacks.onTeleportBombedTemple());

    const treeBtn = container.querySelector('#btn-hanging-tree') as HTMLButtonElement;
    treeBtn.addEventListener('click', () => callbacks.onTeleportHangingTree());

    const depotBtn = container.querySelector('#btn-train-depot') as HTMLButtonElement;
    depotBtn.addEventListener('click', () => callbacks.onTeleportTrainDepot());

    if (viewmodel) {
      const vmBindings: Array<[string, string, () => number, (v: number) => string]> = [
        ['#rng-vm-x', '#val-vm-x', () => viewmodel.config.offsetX, (v) => { viewmodel.config.offsetX = v; return v.toFixed(3); }],
        ['#rng-vm-y', '#val-vm-y', () => viewmodel.config.offsetY, (v) => { viewmodel.config.offsetY = v; return v.toFixed(3); }],
        ['#rng-vm-z', '#val-vm-z', () => viewmodel.config.offsetZ, (v) => { viewmodel.config.offsetZ = v; return v.toFixed(3); }],
        ['#rng-vm-rx', '#val-vm-rx', () => viewmodel.config.rotX, (v) => { viewmodel.config.rotX = v; return v.toFixed(2); }],
        ['#rng-vm-ry', '#val-vm-ry', () => viewmodel.config.rotY, (v) => { viewmodel.config.rotY = v; return v.toFixed(2); }],
        ['#rng-vm-rz', '#val-vm-rz', () => viewmodel.config.rotZ, (v) => { viewmodel.config.rotZ = v; return v.toFixed(2); }],
        ['#rng-vm-s', '#val-vm-s', () => viewmodel.config.scale, (v) => { viewmodel.config.scale = v; return v.toFixed(4); }],
        ['#rng-vm-fov', '#val-vm-fov', () => viewmodel.config.fov, (v) => { viewmodel.config.fov = v; return `${v.toFixed(0)}°`; }],
        ['#rng-vm-idle', '#val-vm-idle', () => viewmodel.config.idleSway, (v) => { viewmodel.config.idleSway = v; return v.toFixed(2); }],
        ['#rng-vm-bob', '#val-vm-bob', () => viewmodel.config.walkBob, (v) => { viewmodel.config.walkBob = v; return v.toFixed(2); }],
        ['#rng-vm-sway', '#val-vm-sway', () => viewmodel.config.lookSway, (v) => { viewmodel.config.lookSway = v; return v.toFixed(2); }],
      ];
      const syncVmUi = () => {
        for (const [sel, valSel, getVal, fmt] of vmBindings) {
          const rng = container.querySelector(sel) as HTMLInputElement | null;
          const val = container.querySelector(valSel);
          if (rng && val) {
            const v = getVal();
            rng.value = String(v);
            val.textContent = fmt(v);
          }
        }
      };
      for (const [sel, valSel, , apply] of vmBindings) {
        const rng = container.querySelector(sel) as HTMLInputElement | null;
        const val = container.querySelector(valSel);
        if (!rng || !val) continue;
        rng.addEventListener('input', () => {
          val.textContent = apply(parseFloat(rng.value));
          viewmodel.applyConfig();
        });
      }

      container.querySelector('#btn-vm-reset')?.addEventListener('click', () => {
        Object.assign(viewmodel.config, DEFAULT_VIEWMODEL_CONFIG);
        syncVmUi();
        viewmodel.applyConfig();
      });

      const wfBindings: Array<[string, string, () => number, (v: number) => string]> = [
        ['#rng-wf-x', '#val-wf-x', () => viewmodel.weaponFit.offsetX, (v) => { viewmodel.weaponFit.offsetX = v; return v.toFixed(2); }],
        ['#rng-wf-y', '#val-wf-y', () => viewmodel.weaponFit.offsetY, (v) => { viewmodel.weaponFit.offsetY = v; return v.toFixed(2); }],
        ['#rng-wf-z', '#val-wf-z', () => viewmodel.weaponFit.offsetZ, (v) => { viewmodel.weaponFit.offsetZ = v; return v.toFixed(2); }],
        ['#rng-wf-rx', '#val-wf-rx', () => viewmodel.weaponFit.rotX, (v) => { viewmodel.weaponFit.rotX = v; return v.toFixed(2); }],
        ['#rng-wf-ry', '#val-wf-ry', () => viewmodel.weaponFit.rotY, (v) => { viewmodel.weaponFit.rotY = v; return v.toFixed(2); }],
        ['#rng-wf-rz', '#val-wf-rz', () => viewmodel.weaponFit.rotZ, (v) => { viewmodel.weaponFit.rotZ = v; return v.toFixed(2); }],
        ['#rng-wf-s', '#val-wf-s', () => viewmodel.weaponFit.scale, (v) => { viewmodel.weaponFit.scale = v; return v.toFixed(2); }],
        ['#rng-wf-rp', '#val-wf-rp', () => viewmodel.weaponFit.rArmPitch, (v) => { viewmodel.weaponFit.rArmPitch = v; return v.toFixed(2); }],
        ['#rng-wf-ryaw', '#val-wf-ryaw', () => viewmodel.weaponFit.rArmYaw, (v) => { viewmodel.weaponFit.rArmYaw = v; return v.toFixed(2); }],
        ['#rng-wf-rr', '#val-wf-rr', () => viewmodel.weaponFit.rArmRoll, (v) => { viewmodel.weaponFit.rArmRoll = v; return v.toFixed(2); }],
        ['#rng-wf-re', '#val-wf-re', () => viewmodel.weaponFit.rElbowPitch, (v) => { viewmodel.weaponFit.rElbowPitch = v; return v.toFixed(2); }],
        ['#rng-wf-grip', '#val-wf-grip', () => viewmodel.weaponFit.rGripCurl, (v) => { viewmodel.weaponFit.rGripCurl = v; return v.toFixed(2); }],
        ['#rng-wf-ld', '#val-wf-ld', () => viewmodel.weaponFit.lArmDrop, (v) => { viewmodel.weaponFit.lArmDrop = v; return v.toFixed(2); }],
      ];
      for (const [sel, valSel, , apply] of wfBindings) {
        const rng = container.querySelector(sel) as HTMLInputElement | null;
        const val = container.querySelector(valSel);
        if (!rng || !val) continue;
        rng.addEventListener('input', () => {
          val.textContent = apply(parseFloat(rng.value));
          viewmodel.applyWeaponFit();
        });
      }
      container.querySelector('#btn-wf-reset')?.addEventListener('click', () => {
        Object.assign(viewmodel.weaponFit, DEFAULT_WEAPON_FIT);
        for (const [sel, valSel, getVal, fmt] of wfBindings) {
          const rng = container.querySelector(sel) as HTMLInputElement | null;
          const val = container.querySelector(valSel);
          if (rng && val) {
            const v = getVal();
            rng.value = String(v);
            val.textContent = fmt(v);
          }
        }
        viewmodel.applyWeaponFit();
      });

      const wfCopyBtn = container.querySelector('#btn-wf-copy') as HTMLButtonElement | null;
      wfCopyBtn?.addEventListener('click', async () => {
        const w = viewmodel.weaponFit;
        const snippet = JSON.stringify(
          Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Number((v as number).toFixed(3))])),
          null,
          2
        );
        try {
          await navigator.clipboard.writeText(snippet);
          wfCopyBtn.textContent = 'Copied!';
          setTimeout(() => { wfCopyBtn.textContent = 'Copy Pistol Config'; }, 1400);
        } catch {
          window.prompt('Copy pistol config:', snippet);
        }
      });

      container.querySelector('#btn-vm-fire')?.addEventListener('click', () => viewmodel.playFire());
      container.querySelector('#btn-vm-reload')?.addEventListener('click', () => viewmodel.playReload());
      container.querySelector('#btn-vm-melee')?.addEventListener('click', () => viewmodel.playMelee());

      const copyBtn = container.querySelector('#btn-vm-copy') as HTMLButtonElement | null;
      copyBtn?.addEventListener('click', async () => {
        const c = viewmodel.config;
        const snippet = JSON.stringify(
          {
            offsetX: Number(c.offsetX.toFixed(3)),
            offsetY: Number(c.offsetY.toFixed(3)),
            offsetZ: Number(c.offsetZ.toFixed(3)),
            rotX: Number(c.rotX.toFixed(3)),
            rotY: Number(c.rotY.toFixed(4)),
            rotZ: Number(c.rotZ.toFixed(3)),
            scale: Number(c.scale.toFixed(4)),
            fov: Number(c.fov.toFixed(0)),
            idleSway: Number(c.idleSway.toFixed(2)),
            walkBob: Number(c.walkBob.toFixed(2)),
            lookSway: Number(c.lookSway.toFixed(2)),
          },
          null,
          2
        );
        try {
          await navigator.clipboard.writeText(snippet);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => {
            copyBtn.textContent = 'Copy Config';
          }, 1400);
        } catch {
          window.prompt('Copy viewmodel config:', snippet);
        }
      });
    }
  }

  private bindRebuildSlider(
    container: HTMLElement,
    rangeSel: string,
    valSel: string,
    assign: (v: number) => string,
    callbacks: HudCallbacks
  ): void {
    const rng = container.querySelector(rangeSel) as HTMLInputElement;
    const val = container.querySelector(valSel)!;
    rng.addEventListener('input', () => {
      val.textContent = assign(parseFloat(rng.value));
    });
    rng.addEventListener('change', () => {
      callbacks.onParamsChange(true);
    });
  }

  public toggleDevPanel(): void {
    this.hudRootEl.classList.toggle('dev-hidden');
  }

  public toggleHud(): void {
    this.hudRootEl.classList.toggle('hud-hidden');
  }

  public setPointerLocked(locked: boolean): void {
    this.crosshairEl.classList.toggle('active', locked);
  }

  private renderDashBars(maxCharges: number): void {
    if (this.lastDashBarCount === maxCharges) return;
    this.lastDashBarCount = maxCharges;
    this.dashBarsEl.innerHTML = '';
    for (let i = 0; i < maxCharges; i++) {
      const pip = document.createElement('div');
      pip.className = 'dash-pip';
      const fill = document.createElement('div');
      fill.className = 'dash-pip-fill';
      pip.appendChild(fill);
      this.dashBarsEl.appendChild(pip);
    }
  }

  public updateTelemetry(
    x: number,
    y: number,
    z: number,
    biome: BiomeId,
    chunks: number,
    fps: number,
    gasIntensity = 0,
    movement?: PlayerMovementState,
    avgFrameMs?: number,
    worstFrameMs?: number,
    gpuMs?: number | null
  ): void {
    this.coordsEl.textContent = `${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)}`;
    this.biomeEl.textContent = BIOME_LABELS[biome];
    this.chunksEl.textContent = String(chunks);
    this.fpsEl.textContent = String(Math.round(fps));
    if (avgFrameMs !== undefined && worstFrameMs !== undefined) {
      this.frameTimeEl.textContent = `${avgFrameMs.toFixed(1)} / ${worstFrameMs.toFixed(1)} ms`;
    }
    if (gpuMs !== undefined) {
      this.gpuTimeEl.textContent = gpuMs === null ? 'N/A' : `${gpuMs.toFixed(2)} ms`;
    }
    if (movement) {
      this.speedEl.textContent = `${movement.speed.toFixed(1)} m/s`;
      this.renderDashBars(movement.maxDashCharges);
      this.dashCountEl.textContent = `${movement.dashCharges}/${movement.maxDashCharges}`;
      this.dashHudEl.classList.toggle('dashing', movement.isDashing);
      const pips = this.dashBarsEl.children;
      for (let i = 0; i < pips.length; i++) {
        const pip = pips[i] as HTMLElement;
        const fill = pip.firstElementChild as HTMLElement;
        if (i < movement.dashCharges) {
          pip.classList.add('ready');
          fill.style.width = '100%';
        } else if (i === movement.dashCharges) {
          pip.classList.remove('ready');
          fill.style.width = `${Math.max(0, Math.min(100, movement.dashRechargeProgress * 100)).toFixed(1)}%`;
        } else {
          pip.classList.remove('ready');
          fill.style.width = '0%';
        }
      }
    }
    this.gasVignetteEl.style.opacity = String(Math.min(1, Math.max(0, gasIntensity)));
    this.gasWarningEl.classList.toggle('active', gasIntensity > 0.05);
  }
}
