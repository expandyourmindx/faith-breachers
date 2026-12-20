import { ATMOSPHERE_PRESETS } from '../world/atmosphere';
import { AtmospherePresetId, BiomeId, WorldParams } from '../world/types';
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

  constructor(container: HTMLElement, params: WorldParams, callbacks: HudCallbacks) {
    container.innerHTML = `
      <div id="hud">
        <div id="telemetry" class="panel">
          <h1>Faith Breachers // World Gen</h1>
          <div class="telemetry-row"><span>BIOME</span><span id="hud-biome">—</span></div>
          <div class="telemetry-row"><span>COORDS</span><span id="hud-coords">0, 0, 0</span></div>
          <div class="telemetry-row"><span>CHUNKS</span><span id="hud-chunks">0</span></div>
          <div class="telemetry-row"><span>FPS</span><span id="hud-fps">60</span></div>
          <div class="telemetry-row"><span>SPEED</span><span id="hud-speed">0.0 m/s</span></div>
          <div id="gas-warning">⚠ MUSTARD GAS PERIMETER</div>
        </div>

        <div id="controls" class="panel">
          <div class="panel-header">
            <span class="panel-title">World Parameters</span>
            <button id="btn-collapse" class="icon-btn" type="button">Hide</button>
          </div>
          <div class="control-body">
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

            <div class="control-group">
              <div class="control-label"><span>Movement & Camera</span></div>
              <div class="btn-grid">
                <button id="btn-fly" class="btn btn-subtle" type="button">${params.flyMode ? 'Mode: Fly' : 'Mode: Walk'}</button>
                <button id="btn-lock" class="btn btn-subtle" type="button">FPS Look</button>
              </div>
            </div>

            <div class="control-group">
              <div class="control-label"><span>Jump to Biome / POI</span></div>
              <div class="btn-grid">
                <button class="btn btn-subtle" data-biome="tundra" type="button">Red Tundra</button>
                <button class="btn btn-subtle" data-biome="burned" type="button">Burned Forest</button>
                <button class="btn btn-subtle" data-biome="spikes" type="button">Shattered Spikes</button>
                <button class="btn btn-subtle" data-biome="trenches" type="button">Trenches</button>
              </div>
              <button id="btn-mega-statues" class="btn" type="button">POI: Mega Statues</button>
              <button id="btn-radar-array" class="btn" type="button">POI: Radar Array</button>
              <button id="btn-battle-line" class="btn" type="button">POI: Battle Line</button>
              <button id="btn-crashed-airship" class="btn" type="button">POI: Crashed Airship</button>
              <button id="btn-bombed-temple" class="btn" type="button">POI: Bombed Temple</button>
              <button id="btn-hanging-tree" class="btn" type="button">POI: Hanging Tree</button>
              <button id="btn-train-depot" class="btn" type="button">POI: Train Depot</button>
            </div>
          </div>
        </div>

        <div id="hint" class="panel">
          <span><span class="kbd">WASD</span> Move</span>
          <span><span class="kbd">Space</span> Jump ×2</span>
          <span><span class="kbd">Shift</span> Dash</span>
          <span><span class="kbd">C/Ctrl</span> Slide/Slam</span>
          <span><span class="kbd">F1</span> Panel</span>
          <span><span class="kbd">F2</span> HUD</span>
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
    this.controlsPanelEl.classList.toggle('hidden');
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
    movement?: PlayerMovementState
  ): void {
    this.coordsEl.textContent = `${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)}`;
    this.biomeEl.textContent = BIOME_LABELS[biome];
    this.chunksEl.textContent = String(chunks);
    this.fpsEl.textContent = String(Math.round(fps));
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
