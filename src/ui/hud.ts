import { ATMOSPHERE_PRESETS } from '../world/atmosphere';
import { AtmospherePresetId, BiomeId, WorldParams } from '../world/types';
import { DEFAULT_VIEWMODEL_CONFIG, DEFAULT_WEAPON_FIT, ViewmodelSystem } from '../player/viewmodel';
import { ThroneAngelConfig } from '../enemies/throneAngel';
import { PlayerMovementState, PlayerMovementStats } from './controls';

export interface RenderOptSettings {
  renderScale: number;
  dprCap15: boolean;
  autoRenderScale: boolean;
  halfResGodRays: boolean;
  halfResBloom: boolean;
  smartShadows: boolean;
  cullSmallProps: boolean;
  precompileShaders: boolean;
}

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
  onRenderOptChange?: (opts: RenderOptSettings) => void;
  onSaveRenderOpts?: (opts: RenderOptSettings) => Promise<string>;
  onResetRenderOpts?: () => RenderOptSettings;
  onEnemyConfigChange?: (cfg: ThroneAngelConfig) => void;
  onSaveEnemyConfig?: (cfg: ThroneAngelConfig) => Promise<string>;
  onResetEnemyConfig?: () => ThroneAngelConfig;
  onSaveWorldParams?: (params: WorldParams) => Promise<string>;
  onResetWorldParams?: () => WorldParams;
  onMovementStatsChange?: (stats: PlayerMovementStats) => void;
  onSaveMovementStats?: (stats: PlayerMovementStats) => Promise<string>;
  onResetMovementStats?: () => PlayerMovementStats;
  onSpawnEnemies?: (count: number, forceHunt?: boolean) => void;
  onSpawnPatrols?: () => void;
  onClearEnemies?: () => void;
  onPlayerRespawn?: () => void;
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
  private staminaHudEl: HTMLElement | null = null;
  private staminaFillEl: HTMLElement | null = null;
  private staminaPctEl: HTMLElement | null = null;
  private controlsPanelEl: HTMLElement;
  private hudRootEl: HTMLElement;
  private crosshairEl: HTMLElement;
  private gasVignetteEl: HTMLElement;
  private gasWarningEl: HTMLElement;
  private lastDashBarCount = 0;
  private renderScaleInput: HTMLInputElement | null = null;
  private renderScaleValEl: HTMLElement | null = null;
  private renderResValEl: HTMLElement | null = null;
  private compileValEl: HTMLElement | null = null;
  private enemyStatsEl: HTMLElement | null = null;
  private enemyCpuEl: HTMLElement | null = null;
  private playerHpEl: HTMLElement | null = null;
  private damageFlashEl: HTMLElement | null = null;
  private portalFlashEl: HTMLElement | null = null;
  private countdownEl: HTMLElement | null = null;
  private godBadgeEl: HTMLElement | null = null;
  private collapseBtnEl: HTMLButtonElement | null = null;
  private damageFlashAlpha = 0;
  private portalFlashAlpha = 0;

  constructor(
    container: HTMLElement,
    params: WorldParams,
    callbacks: HudCallbacks,
    viewmodel?: ViewmodelSystem,
    renderOpts?: RenderOptSettings,
    enemyCfg?: ThroneAngelConfig,
    movementStats?: PlayerMovementStats
  ) {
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
          <div class="telemetry-row"><span>HP</span><span id="hud-hp">100 / 100</span></div>
          <div id="hud-god-badge" style="display:none;color:#ffd166;font-size:10px;font-weight:700;letter-spacing:0.1em;margin-top:2px;">★ GOD MODE</div>
          <div id="gas-warning">⚠ MUSTARD GAS PERIMETER</div>
        </div>
        <div id="hud-hotkeys" style="position:fixed;left:16px;bottom:14px;padding:6px 10px;background:rgba(12,10,10,0.68);border:1px solid rgba(255,255,255,0.12);border-radius:6px;font:11px/1.4 monospace;color:rgba(240,235,228,0.86);pointer-events:none;z-index:12;letter-spacing:0.03em;">
          <b>[1]</b> +5 Wheels &nbsp; <b>[2]</b> +100 Hosts &nbsp; <b>[3]</b> Kill All &nbsp; <b>[4]</b> Full HP &nbsp; <b>[5]</b> God Mode &nbsp; <b>[K]</b> Respawn
        </div>
        <div id="spawn-countdown" style="display:none;position:fixed;inset:0;align-items:center;justify-content:center;font:800 96px/1 sans-serif;color:#fff4df;text-shadow:0 6px 28px rgba(0,0,0,0.85);pointer-events:none;z-index:25;"></div>
        <div id="damage-flash" style="position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,transparent 38%,rgba(190,22,12,0.72) 100%);opacity:0;z-index:20;"></div>
        <div id="portal-flash" style="position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,rgba(140,235,255,0.14) 15%,rgba(55,195,255,0.78) 100%);opacity:0;z-index:21;"></div>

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
              movementStats
                ? `
            <details class="hud-section">
              <summary>Sprint & Stamina</summary>
              <div class="hud-section-body">
                <div class="control-label"><span>Sprint × Walk</span><span id="val-mv-sspd" class="val">${movementStats.sprintSpeedMult.toFixed(2)}×</span></div>
                <input id="rng-mv-sspd" type="range" min="1.05" max="2.2" step="0.02" value="${movementStats.sprintSpeedMult}" />
                <div class="control-label"><span>Stamina Capacity</span><span id="val-mv-scap" class="val">${Math.round(movementStats.staminaCapacity)}</span></div>
                <input id="rng-mv-scap" type="range" min="20" max="250" step="5" value="${movementStats.staminaCapacity}" />
                <div class="control-label"><span>Drain Rate</span><span id="val-mv-sdrain" class="val">${Math.round(movementStats.staminaDrainRate)}/s</span></div>
                <input id="rng-mv-sdrain" type="range" min="5" max="80" step="1" value="${movementStats.staminaDrainRate}" />
                <div class="control-label"><span>Refill Rate</span><span id="val-mv-srefill" class="val">${Math.round(movementStats.staminaRefillRate)}/s</span></div>
                <input id="rng-mv-srefill" type="range" min="5" max="80" step="1" value="${movementStats.staminaRefillRate}" />
                <div class="control-label"><span>Refill Delay</span><span id="val-mv-sdelay" class="val">${movementStats.staminaRefillDelay.toFixed(2)}s</span></div>
                <input id="rng-mv-sdelay" type="range" min="0" max="2.5" step="0.05" value="${movementStats.staminaRefillDelay}" />
                <div class="control-label"><span>Exhausted Threshold</span><span id="val-mv-sexh" class="val">${Math.round(movementStats.staminaExhaustedThreshold * 100)}%</span></div>
                <input id="rng-mv-sexh" type="range" min="0.1" max="0.8" step="0.02" value="${movementStats.staminaExhaustedThreshold}" />
                <div class="control-label"><span>Gun Raise Time</span><span id="val-mv-raise" class="val">${movementStats.gunRaiseTime.toFixed(2)}s</span></div>
                <input id="rng-mv-raise" type="range" min="0.04" max="0.5" step="0.01" value="${movementStats.gunRaiseTime}" />
                <div class="control-label"><span>Sprint FOV Boost</span><span id="val-mv-sfov" class="val">+${movementStats.fovSprintBoost.toFixed(1)}°</span></div>
                <input id="rng-mv-sfov" type="range" min="0" max="16" step="0.5" value="${movementStats.fovSprintBoost}" />
                <div class="control-label"><span>Sprint Cam Bob</span><span id="val-mv-sbob" class="val">${movementStats.sprintBobAmp.toFixed(3)}</span></div>
                <input id="rng-mv-sbob" type="range" min="0" max="0.08" step="0.002" value="${movementStats.sprintBobAmp}" />
                <div class="control-label"><span>Air Control</span><span id="val-mv-air" class="val">${Math.round(movementStats.airAccel)}</span></div>
                <input id="rng-mv-air" type="range" min="0" max="60" step="1" value="${movementStats.airAccel}" />
                <div class="control-label"><span>Steepest Walkable Slope</span><span id="val-mv-slope" class="val">${Math.round(movementStats.maxSlopeAngleDeg)}°</span></div>
                <input id="rng-mv-slope" type="range" min="35" max="65" step="1" value="${movementStats.maxSlopeAngleDeg}" />
                <div class="control-label"><span>Slide Off Steep Rock</span><span id="val-mv-slide" class="val">${Math.round(movementStats.slopeSlideSpeed)} m/s</span></div>
                <input id="rng-mv-slide" type="range" min="2" max="30" step="1" value="${movementStats.slopeSlideSpeed}" />
                <div class="btn-grid" style="margin-top:6px;">
                  <button id="btn-mv-save" class="btn" type="button">Save</button>
                  <button id="btn-mv-reset" class="btn btn-subtle" type="button">Reset Defaults</button>
                </div>
                <div id="status-mv-save" style="font-size:10px;opacity:0.8;margin-top:3px;">Saved</div>
              </div>
            </details>
            `
                : ''
            }

            ${
              enemyCfg
                ? `
            <details class="hud-section" open>
              <summary>Throne Angel Horde</summary>
              <div class="hud-section-body">
                <div class="control-label"><span>Squad / State</span><span id="val-enemy-stats" class="val">0 / 0 · IDLE</span></div>
                <div class="control-label"><span>Enemy CPU / Rings</span><span id="val-enemy-cpu" class="val">0.00 ms · 0 rings</span></div>
                <div class="btn-grid">
                  <button id="btn-enemy-patrol" class="btn btn-subtle" type="button">Patrol POIs</button>
                  <button id="btn-enemy-spawn5" class="btn btn-subtle" type="button">Spawn 5</button>
                  <button id="btn-enemy-spawn40" class="btn btn-subtle" type="button">Spawn 40</button>
                  <button id="btn-enemy-spawn80" class="btn btn-subtle" type="button">Spawn 80</button>
                  <button id="btn-enemy-spawn150" class="btn btn-subtle" type="button">Spawn 150</button>
                  <button id="btn-enemy-spawn300" class="btn btn-subtle" type="button">Spawn 300</button>
                  <button id="btn-enemy-clear" class="btn btn-subtle" type="button">Clear</button>
                  <button id="btn-player-respawn" class="btn btn-subtle" type="button">Respawn (K)</button>
                </div>
                <div class="control-label"><span>Patrol Speed</span><span id="val-en-pspd" class="val">${enemyCfg.patrolSpeed.toFixed(1)}</span></div>
                <input id="rng-en-pspd" type="range" min="0.5" max="10" step="0.1" value="${enemyCfg.patrolSpeed}" />
                <div class="control-label"><span>Notice Range</span><span id="val-en-notice" class="val">${enemyCfg.noticeRange}m</span></div>
                <input id="rng-en-notice" type="range" min="8" max="120" step="1" value="${enemyCfg.noticeRange}" />
                <div class="control-label"><span>Alarm Spread</span><span id="val-en-spread" class="val">${enemyCfg.alarmSpreadSpeed} m/s</span></div>
                <input id="rng-en-spread" type="range" min="8" max="120" step="2" value="${enemyCfg.alarmSpreadSpeed}" />
                <div class="control-label"><span>Stare Time</span><span id="val-en-stare" class="val">${enemyCfg.stareTime.toFixed(1)}s</span></div>
                <input id="rng-en-stare" type="range" min="0.2" max="4.0" step="0.1" value="${enemyCfg.stareTime}" />
                <div class="control-label"><span>Hunt × Walk</span><span id="val-en-hspd" class="val">${enemyCfg.huntSpeedMult.toFixed(2)}×</span></div>
                <input id="rng-en-hspd" type="range" min="0.6" max="2.2" step="0.02" value="${enemyCfg.huntSpeedMult}" />
                <div class="control-label"><span>Hunt Min × Walk</span><span id="val-en-hmin" class="val">${enemyCfg.huntMultMin.toFixed(2)}×</span></div>
                <input id="rng-en-hmin" type="range" min="0.5" max="2.0" step="0.01" value="${enemyCfg.huntMultMin}" />
                <div class="control-label"><span>Hunt Max × Walk</span><span id="val-en-hmax" class="val">${enemyCfg.huntMultMax.toFixed(2)}×</span></div>
                <input id="rng-en-hmax" type="range" min="0.6" max="2.5" step="0.01" value="${enemyCfg.huntMultMax}" />
                <div class="control-label"><span>Turn Rate</span><span id="val-en-turn" class="val">${enemyCfg.turnRate.toFixed(1)} rad/s</span></div>
                <input id="rng-en-turn" type="range" min="0.4" max="8.0" step="0.1" value="${enemyCfg.turnRate}" />
                <div class="control-label"><span>Spacing</span><span id="val-en-space" class="val">${enemyCfg.spacing.toFixed(1)}m</span></div>
                <input id="rng-en-space" type="range" min="1.5" max="12" step="0.2" value="${enemyCfg.spacing}" />
                <div class="control-label"><span>Waiting Circle</span><span id="val-en-stand" class="val">${enemyCfg.standoff.toFixed(1)}m</span></div>
                <input id="rng-en-stand" type="range" min="5" max="30" step="0.5" value="${enemyCfg.standoff}" />
                <div class="control-label"><span>Ram Range</span><span id="val-en-rrange" class="val">${enemyCfg.ramRange.toFixed(0)}m</span></div>
                <input id="rng-en-rrange" type="range" min="6" max="40" step="1" value="${enemyCfg.ramRange}" />
                <div class="control-label"><span>Ram Wind-up</span><span id="val-en-rwind" class="val">${enemyCfg.windupTime.toFixed(2)}s</span></div>
                <input id="rng-en-rwind" type="range" min="0.1" max="2" step="0.05" value="${enemyCfg.windupTime}" />
                <div class="control-label"><span>Ram Aim Lock</span><span id="val-en-rlock" class="val">${enemyCfg.ramLock.toFixed(2)}s</span></div>
                <input id="rng-en-rlock" type="range" min="0" max="1" step="0.02" value="${enemyCfg.ramLock}" />
                <div class="control-label"><span>Ram Speed</span><span id="val-en-rspd" class="val">${enemyCfg.ramSpeed.toFixed(0)} m/s</span></div>
                <input id="rng-en-rspd" type="range" min="10" max="70" step="1" value="${enemyCfg.ramSpeed}" />
                <div class="control-label"><span>Ram Aim Ahead</span><span id="val-en-rlead" class="val">${enemyCfg.ramLead.toFixed(2)}×</span></div>
                <input id="rng-en-rlead" type="range" min="0" max="1.2" step="0.05" value="${enemyCfg.ramLead}" />
                <div class="control-label"><span>Ram Overshoot</span><span id="val-en-rover" class="val">${enemyCfg.ramOvershoot.toFixed(1)}m</span></div>
                <input id="rng-en-rover" type="range" min="0" max="25" step="0.5" value="${enemyCfg.ramOvershoot}" />
                <div class="control-label"><span>Ram Stun</span><span id="val-en-rstun" class="val">${enemyCfg.stunTime.toFixed(2)}s</span></div>
                <input id="rng-en-rstun" type="range" min="0.1" max="4" step="0.05" value="${enemyCfg.stunTime}" />
                <div class="control-label"><span>Enemy Damage</span><span id="val-en-edmg" class="val">${enemyCfg.damage}</span></div>
                <input id="rng-en-edmg" type="range" min="1" max="50" step="1" value="${enemyCfg.damage}" />
                <div class="control-label"><span>Grunt Health</span><span id="val-enemy-hp" class="val">${enemyCfg.maxHealth}</span></div>
                <input id="rng-enemy-hp" type="range" min="1" max="200" step="1" value="${enemyCfg.maxHealth}" />
                <div class="control-label"><span>Spin: Patrol</span><span id="val-en-spidle" class="val">${enemyCfg.spinIdle.toFixed(2)}×</span></div>
                <input id="rng-en-spidle" type="range" min="0" max="4" step="0.05" value="${enemyCfg.spinIdle}" />
                <div class="control-label"><span>Spin: Hunt</span><span id="val-en-sphunt" class="val">${enemyCfg.spinHunt.toFixed(2)}×</span></div>
                <input id="rng-en-sphunt" type="range" min="0" max="5" step="0.05" value="${enemyCfg.spinHunt}" />
                <div class="control-label"><span>Spin: Ram</span><span id="val-en-spatk" class="val">${enemyCfg.spinAttack.toFixed(2)}×</span></div>
                <input id="rng-en-spatk" type="range" min="0" max="6" step="0.05" value="${enemyCfg.spinAttack}" />
                <div class="control-label"><span>Spin Blend</span><span id="val-en-blend" class="val">${enemyCfg.transitionSpeed.toFixed(1)}</span></div>
                <input id="rng-en-blend" type="range" min="0.5" max="20" step="0.5" value="${enemyCfg.transitionSpeed}" />
                <div class="btn-grid" style="margin-top:6px;">
                  <button id="btn-enemy-save" class="btn" type="button">Save</button>
                  <button id="btn-enemy-reset" class="btn btn-subtle" type="button">Reset Defaults</button>
                </div>
                <div id="status-enemy-save" style="font-size:10px;opacity:0.8;margin-top:3px;">Saved</div>
              </div>
            </details>
            `
                : ''
            }

            ${
              renderOpts
                ? `
            <details class="hud-section" open>
              <summary>Performance & Resolution</summary>
              <div class="hud-section-body">
                <div class="control-group">
                  <div class="control-label"><span>Render Scale</span><span id="val-opt-scale" class="val">${renderOpts.renderScale.toFixed(2)}×</span></div>
                  <input id="rng-opt-scale" type="range" min="0.5" max="1.0" step="0.05" value="${renderOpts.renderScale}" />
                </div>
                <div class="control-label"><span>3D Target</span><span id="val-opt-res" class="val">—</span></div>
                <div class="control-group" style="display:flex;flex-direction:column;gap:4px;margin-top:4px;font-size:11px;">
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-dpr15" type="checkbox" ${renderOpts.dprCap15 ? 'checked' : ''} />
                    <span>Cap DPR at 1.5× (vs 2.0×)</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-auto" type="checkbox" ${renderOpts.autoRenderScale ? 'checked' : ''} />
                    <span>Auto Render Scale (GPU budget)</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-godrays" type="checkbox" ${renderOpts.halfResGodRays ? 'checked' : ''} />
                    <span>Half-Res God Rays</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-bloom" type="checkbox" ${renderOpts.halfResBloom ? 'checked' : ''} />
                    <span>Half-Res Bloom</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-shadows" type="checkbox" ${renderOpts.smartShadows ? 'checked' : ''} />
                    <span>Smart Shadow Updates (6m move)</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-cull" type="checkbox" ${renderOpts.cullSmallProps ? 'checked' : ''} />
                    <span>Distance-Cull Grass & Stakes</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                    <input id="chk-opt-precompile" type="checkbox" ${renderOpts.precompileShaders ? 'checked' : ''} />
                    <span>Precompile Shaders (reload)</span>
                  </label>
                </div>
                <div class="control-label" style="margin-top:4px;"><span>Precompile</span><span id="val-opt-compile" class="val">—</span></div>
                <div class="btn-grid" style="margin-top:6px;">
                  <button id="btn-perf-save" class="btn" type="button">Save</button>
                  <button id="btn-perf-reset" class="btn btn-subtle" type="button">Reset Defaults</button>
                </div>
                <div id="status-perf-save" style="font-size:10px;opacity:0.8;margin-top:3px;">Saved</div>
              </div>
            </details>
            `
                : ''
            }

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
                  <div class="control-label"><span>Rock Wall Coverage</span><span id="val-walls" class="val">${params.wallCoverage.toFixed(2)}</span></div>
                  <input id="rng-walls" type="range" min="0" max="0.2" step="0.01" value="${params.wallCoverage}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Rock Wall Height</span><span id="val-wallh" class="val">${params.wallHeight.toFixed(2)}</span></div>
                  <input id="rng-wallh" type="range" min="0.3" max="2" step="0.05" value="${params.wallHeight}" />
                </div>

                <div class="control-group">
                  <div class="control-label"><span>Rolling Hills</span><span id="val-relief" class="val">${params.groundRelief.toFixed(2)}</span></div>
                  <input id="rng-relief" type="range" min="0" max="2.5" step="0.05" value="${params.groundRelief}" />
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
                <div class="btn-grid" style="margin-top:6px;">
                  <button id="btn-world-save" class="btn" type="button">Save</button>
                  <button id="btn-world-reset" class="btn btn-subtle" type="button">Reset Defaults</button>
                </div>
                <div id="status-world-save" style="font-size:10px;opacity:0.8;margin-top:3px;">Saved</div>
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
          <span><span class="kbd">\`</span> Run Tuning</span>
          <span><span class="kbd">F1</span> Panel</span>
          <span><span class="kbd">F2</span> HUD</span>
          <span><span class="kbd">F3</span> Rig Studio</span>
          <span><span class="kbd">F4</span> Atmosphere</span>
          <span><span class="kbd">F5</span> Sound</span>
        </div>

        <div id="stamina-hud" class="panel full">
          <div class="dash-header">
            <span class="dash-label">STAMINA</span>
            <span id="stamina-pct" class="dash-count">100%</span>
          </div>
          <div class="stamina-bar-track">
            <div id="stamina-fill" class="stamina-bar-fill"></div>
          </div>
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
    this.staminaHudEl = container.querySelector('#stamina-hud');
    this.staminaFillEl = container.querySelector('#stamina-fill');
    this.staminaPctEl = container.querySelector('#stamina-pct');
    this.hudRootEl = container.querySelector('#hud')!;
    this.controlsPanelEl = container.querySelector('#controls')!;
    this.crosshairEl = container.querySelector('#crosshair')!;
    this.gasVignetteEl = container.querySelector('#gas-vignette')!;
    this.gasWarningEl = container.querySelector('#gas-warning')!;
    this.playerHpEl = container.querySelector('#hud-hp');
    this.damageFlashEl = container.querySelector('#damage-flash');
    this.portalFlashEl = container.querySelector('#portal-flash');
    this.countdownEl = container.querySelector('#spawn-countdown');
    this.godBadgeEl = container.querySelector('#hud-god-badge');

    const controlsPanel = this.controlsPanelEl;
    const collapseBtn = container.querySelector('#btn-collapse') as HTMLButtonElement;
    this.collapseBtnEl = collapseBtn;
    collapseBtn.addEventListener('click', () => {
      controlsPanel.classList.toggle('collapsed');
      collapseBtn.textContent = controlsPanel.classList.contains('collapsed') ? 'Controls' : 'Hide';
    });

    if (renderOpts) {
      const scaleRng = container.querySelector('#rng-opt-scale') as HTMLInputElement;
      const scaleVal = container.querySelector('#val-opt-scale') as HTMLElement;
      const resVal = container.querySelector('#val-opt-res') as HTMLElement;
      const dprChk = container.querySelector('#chk-opt-dpr15') as HTMLInputElement;
      const autoChk = container.querySelector('#chk-opt-auto') as HTMLInputElement;
      const godChk = container.querySelector('#chk-opt-godrays') as HTMLInputElement;
      const bloomChk = container.querySelector('#chk-opt-bloom') as HTMLInputElement;
      const shadowChk = container.querySelector('#chk-opt-shadows') as HTMLInputElement;
      const cullChk = container.querySelector('#chk-opt-cull') as HTMLInputElement;
      const precompileChk = container.querySelector('#chk-opt-precompile') as HTMLInputElement;
      this.renderScaleInput = scaleRng;
      this.renderScaleValEl = scaleVal;
      this.renderResValEl = resVal;
      this.compileValEl = container.querySelector('#val-opt-compile') as HTMLElement;

      const perfStatus = container.querySelector('#status-perf-save') as HTMLElement | null;
      const setPerfStatus = (msg: string, dirty = false) => {
        if (!perfStatus) return;
        perfStatus.textContent = msg;
        perfStatus.style.color = dirty ? '#ffb347' : '';
      };

      const emit = () => {
        setPerfStatus('● Unsaved changes', true);
        callbacks.onRenderOptChange?.({ ...renderOpts });
      };
      scaleRng.addEventListener('input', () => {
        renderOpts.renderScale = parseFloat(scaleRng.value);
        scaleVal.textContent = `${renderOpts.renderScale.toFixed(2)}×`;
        emit();
      });
      dprChk.addEventListener('change', () => {
        renderOpts.dprCap15 = dprChk.checked;
        emit();
      });
      autoChk.addEventListener('change', () => {
        renderOpts.autoRenderScale = autoChk.checked;
        emit();
      });
      godChk.addEventListener('change', () => {
        renderOpts.halfResGodRays = godChk.checked;
        emit();
      });
      bloomChk.addEventListener('change', () => {
        renderOpts.halfResBloom = bloomChk.checked;
        emit();
      });
      shadowChk.addEventListener('change', () => {
        renderOpts.smartShadows = shadowChk.checked;
        emit();
      });
      cullChk.addEventListener('change', () => {
        renderOpts.cullSmallProps = cullChk.checked;
        emit();
      });
      precompileChk.addEventListener('change', () => {
        renderOpts.precompileShaders = precompileChk.checked;
        emit();
      });
      container.querySelector('#btn-perf-save')?.addEventListener('click', async () => {
        const msg = (await callbacks.onSaveRenderOpts?.({ ...renderOpts })) ?? 'Saved';
        setPerfStatus(msg, false);
      });
      container.querySelector('#btn-perf-reset')?.addEventListener('click', () => {
        const def = callbacks.onResetRenderOpts?.();
        if (def) {
          Object.assign(renderOpts, def);
          scaleRng.value = String(renderOpts.renderScale);
          scaleVal.textContent = `${renderOpts.renderScale.toFixed(2)}×`;
          dprChk.checked = renderOpts.dprCap15;
          autoChk.checked = renderOpts.autoRenderScale;
          godChk.checked = renderOpts.halfResGodRays;
          bloomChk.checked = renderOpts.halfResBloom;
          shadowChk.checked = renderOpts.smartShadows;
          cullChk.checked = renderOpts.cullSmallProps;
          precompileChk.checked = renderOpts.precompileShaders;
          setPerfStatus('Reset to defaults (unsaved)', true);
        }
      });
    }

    if (movementStats) {
      const mvStatus = container.querySelector('#status-mv-save') as HTMLElement | null;
      const setMvStatus = (msg: string, dirty = false) => {
        if (!mvStatus) return;
        mvStatus.textContent = msg;
        mvStatus.style.color = dirty ? '#ffb347' : '';
      };
      const emitMv = () => {
        setMvStatus('● Unsaved changes', true);
        callbacks.onMovementStatsChange?.({ ...movementStats });
      };
      const mvBinders: Array<{ sel: string; valSel: string; get: () => number; fmt: (v: number) => string; set: (v: number) => void }> = [
        { sel: '#rng-mv-sspd', valSel: '#val-mv-sspd', get: () => movementStats.sprintSpeedMult, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { movementStats.sprintSpeedMult = v; } },
        { sel: '#rng-mv-scap', valSel: '#val-mv-scap', get: () => movementStats.staminaCapacity, fmt: (v) => `${Math.round(v)}`, set: (v) => { movementStats.staminaCapacity = v; } },
        { sel: '#rng-mv-sdrain', valSel: '#val-mv-sdrain', get: () => movementStats.staminaDrainRate, fmt: (v) => `${Math.round(v)}/s`, set: (v) => { movementStats.staminaDrainRate = v; } },
        { sel: '#rng-mv-srefill', valSel: '#val-mv-srefill', get: () => movementStats.staminaRefillRate, fmt: (v) => `${Math.round(v)}/s`, set: (v) => { movementStats.staminaRefillRate = v; } },
        { sel: '#rng-mv-sdelay', valSel: '#val-mv-sdelay', get: () => movementStats.staminaRefillDelay, fmt: (v) => `${v.toFixed(2)}s`, set: (v) => { movementStats.staminaRefillDelay = v; } },
        { sel: '#rng-mv-sexh', valSel: '#val-mv-sexh', get: () => movementStats.staminaExhaustedThreshold, fmt: (v) => `${Math.round(v * 100)}%`, set: (v) => { movementStats.staminaExhaustedThreshold = v; } },
        { sel: '#rng-mv-raise', valSel: '#val-mv-raise', get: () => movementStats.gunRaiseTime, fmt: (v) => `${v.toFixed(2)}s`, set: (v) => { movementStats.gunRaiseTime = v; } },
        { sel: '#rng-mv-sfov', valSel: '#val-mv-sfov', get: () => movementStats.fovSprintBoost, fmt: (v) => `+${v.toFixed(1)}°`, set: (v) => { movementStats.fovSprintBoost = v; } },
        { sel: '#rng-mv-sbob', valSel: '#val-mv-sbob', get: () => movementStats.sprintBobAmp, fmt: (v) => v.toFixed(3), set: (v) => { movementStats.sprintBobAmp = v; } },
        { sel: '#rng-mv-air', valSel: '#val-mv-air', get: () => movementStats.airAccel, fmt: (v) => `${Math.round(v)}`, set: (v) => { movementStats.airAccel = v; } },
        { sel: '#rng-mv-slope', valSel: '#val-mv-slope', get: () => movementStats.maxSlopeAngleDeg, fmt: (v) => `${Math.round(v)}°`, set: (v) => { movementStats.maxSlopeAngleDeg = v; } },
        { sel: '#rng-mv-slide', valSel: '#val-mv-slide', get: () => movementStats.slopeSlideSpeed, fmt: (v) => `${Math.round(v)} m/s`, set: (v) => { movementStats.slopeSlideSpeed = v; } },
      ];
      for (const b of mvBinders) {
        const rng = container.querySelector(b.sel) as HTMLInputElement;
        const val = container.querySelector(b.valSel) as HTMLElement;
        rng.addEventListener('input', () => {
          const v = parseFloat(rng.value);
          b.set(v);
          val.textContent = b.fmt(v);
          emitMv();
        });
      }
      container.querySelector('#btn-mv-save')?.addEventListener('click', async () => {
        const msg = (await callbacks.onSaveMovementStats?.({ ...movementStats })) ?? 'Saved';
        setMvStatus(msg, false);
      });
      container.querySelector('#btn-mv-reset')?.addEventListener('click', () => {
        const def = callbacks.onResetMovementStats?.();
        if (def) {
          Object.assign(movementStats, def);
          for (const b of mvBinders) {
            const rng = container.querySelector(b.sel) as HTMLInputElement;
            const val = container.querySelector(b.valSel) as HTMLElement;
            const v = b.get();
            rng.value = String(v);
            val.textContent = b.fmt(v);
          }
          setMvStatus('Reset to defaults (unsaved)', true);
        }
      });
    }

    if (enemyCfg) {
      this.enemyStatsEl = container.querySelector('#val-enemy-stats') as HTMLElement;
      this.enemyCpuEl = container.querySelector('#val-enemy-cpu') as HTMLElement;
      const enemyStatus = container.querySelector('#status-enemy-save') as HTMLElement | null;
      const setEnemyStatus = (msg: string, dirty = false) => {
        if (!enemyStatus) return;
        enemyStatus.textContent = msg;
        enemyStatus.style.color = dirty ? '#ffb347' : '';
      };

      const emitEnemy = () => {
        setEnemyStatus('● Unsaved changes', true);
        callbacks.onEnemyConfigChange?.({ ...enemyCfg });
      };
      container.querySelector('#btn-enemy-patrol')?.addEventListener('click', () => callbacks.onSpawnPatrols?.());
      container.querySelector('#btn-enemy-spawn5')?.addEventListener('click', () => callbacks.onSpawnEnemies?.(5, false));
      container.querySelector('#btn-enemy-spawn40')?.addEventListener('click', () => callbacks.onSpawnEnemies?.(40, true));
      container.querySelector('#btn-enemy-spawn80')?.addEventListener('click', () => callbacks.onSpawnEnemies?.(80, true));
      container.querySelector('#btn-enemy-spawn150')?.addEventListener('click', () => callbacks.onSpawnEnemies?.(150, true));
      container.querySelector('#btn-enemy-spawn300')?.addEventListener('click', () => callbacks.onSpawnEnemies?.(300, true));
      container.querySelector('#btn-enemy-clear')?.addEventListener('click', () => callbacks.onClearEnemies?.());
      container.querySelector('#btn-player-respawn')?.addEventListener('click', () => callbacks.onPlayerRespawn?.());

      const enemyBinders: Array<{ sel: string; valSel: string; get: () => number; fmt: (v: number) => string; set: (v: number) => void }> = [
        { sel: '#rng-en-pspd', valSel: '#val-en-pspd', get: () => enemyCfg.patrolSpeed, fmt: (v) => v.toFixed(1), set: (v) => { enemyCfg.patrolSpeed = v; } },
        { sel: '#rng-en-notice', valSel: '#val-en-notice', get: () => enemyCfg.noticeRange, fmt: (v) => `${Math.round(v)}m`, set: (v) => { enemyCfg.noticeRange = v; } },
        { sel: '#rng-en-spread', valSel: '#val-en-spread', get: () => enemyCfg.alarmSpreadSpeed, fmt: (v) => `${Math.round(v)} m/s`, set: (v) => { enemyCfg.alarmSpreadSpeed = v; } },
        { sel: '#rng-en-stare', valSel: '#val-en-stare', get: () => enemyCfg.stareTime, fmt: (v) => `${v.toFixed(1)}s`, set: (v) => { enemyCfg.stareTime = v; } },
        { sel: '#rng-en-hspd', valSel: '#val-en-hspd', get: () => enemyCfg.huntSpeedMult, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.huntSpeedMult = v; } },
        { sel: '#rng-en-hmin', valSel: '#val-en-hmin', get: () => enemyCfg.huntMultMin, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.huntMultMin = v; } },
        { sel: '#rng-en-hmax', valSel: '#val-en-hmax', get: () => enemyCfg.huntMultMax, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.huntMultMax = v; } },
        { sel: '#rng-en-turn', valSel: '#val-en-turn', get: () => enemyCfg.turnRate, fmt: (v) => `${v.toFixed(1)} rad/s`, set: (v) => { enemyCfg.turnRate = v; } },
        { sel: '#rng-en-space', valSel: '#val-en-space', get: () => enemyCfg.spacing, fmt: (v) => `${v.toFixed(1)}m`, set: (v) => { enemyCfg.spacing = v; } },
        { sel: '#rng-en-stand', valSel: '#val-en-stand', get: () => enemyCfg.standoff, fmt: (v) => `${v.toFixed(1)}m`, set: (v) => { enemyCfg.standoff = v; } },
        { sel: '#rng-en-rrange', valSel: '#val-en-rrange', get: () => enemyCfg.ramRange, fmt: (v) => `${v.toFixed(0)}m`, set: (v) => { enemyCfg.ramRange = v; } },
        { sel: '#rng-en-rwind', valSel: '#val-en-rwind', get: () => enemyCfg.windupTime, fmt: (v) => `${v.toFixed(2)}s`, set: (v) => { enemyCfg.windupTime = v; } },
        { sel: '#rng-en-rlock', valSel: '#val-en-rlock', get: () => enemyCfg.ramLock, fmt: (v) => `${v.toFixed(2)}s`, set: (v) => { enemyCfg.ramLock = v; } },
        { sel: '#rng-en-rspd', valSel: '#val-en-rspd', get: () => enemyCfg.ramSpeed, fmt: (v) => `${v.toFixed(0)} m/s`, set: (v) => { enemyCfg.ramSpeed = v; } },
        { sel: '#rng-en-rlead', valSel: '#val-en-rlead', get: () => enemyCfg.ramLead, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.ramLead = v; } },
        { sel: '#rng-en-rover', valSel: '#val-en-rover', get: () => enemyCfg.ramOvershoot, fmt: (v) => `${v.toFixed(1)}m`, set: (v) => { enemyCfg.ramOvershoot = v; } },
        { sel: '#rng-en-rstun', valSel: '#val-en-rstun', get: () => enemyCfg.stunTime, fmt: (v) => `${v.toFixed(2)}s`, set: (v) => { enemyCfg.stunTime = v; } },
        { sel: '#rng-en-edmg', valSel: '#val-en-edmg', get: () => enemyCfg.damage, fmt: (v) => `${Math.round(v)}`, set: (v) => { enemyCfg.damage = v; } },
        { sel: '#rng-enemy-hp', valSel: '#val-enemy-hp', get: () => enemyCfg.maxHealth, fmt: (v) => `${Math.round(v)}`, set: (v) => { enemyCfg.maxHealth = v; } },
        { sel: '#rng-en-spidle', valSel: '#val-en-spidle', get: () => enemyCfg.spinIdle, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.spinIdle = v; } },
        { sel: '#rng-en-sphunt', valSel: '#val-en-sphunt', get: () => enemyCfg.spinHunt, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.spinHunt = v; } },
        { sel: '#rng-en-spatk', valSel: '#val-en-spatk', get: () => enemyCfg.spinAttack, fmt: (v) => `${v.toFixed(2)}×`, set: (v) => { enemyCfg.spinAttack = v; } },
        { sel: '#rng-en-blend', valSel: '#val-en-blend', get: () => enemyCfg.transitionSpeed, fmt: (v) => v.toFixed(1), set: (v) => { enemyCfg.transitionSpeed = v; } },
      ];
      for (const b of enemyBinders) {
        const rng = container.querySelector(b.sel) as HTMLInputElement;
        const val = container.querySelector(b.valSel) as HTMLElement;
        rng.addEventListener('input', () => {
          const v = parseFloat(rng.value);
          b.set(v);
          val.textContent = b.fmt(v);
          emitEnemy();
        });
      }
      container.querySelector('#btn-enemy-save')?.addEventListener('click', async () => {
        const msg = (await callbacks.onSaveEnemyConfig?.({ ...enemyCfg })) ?? 'Saved';
        setEnemyStatus(msg, false);
      });
      container.querySelector('#btn-enemy-reset')?.addEventListener('click', () => {
        const def = callbacks.onResetEnemyConfig?.();
        if (def) {
          Object.assign(enemyCfg, def);
          for (const b of enemyBinders) {
            const rng = container.querySelector(b.sel) as HTMLInputElement;
            const val = container.querySelector(b.valSel) as HTMLElement;
            const v = b.get();
            rng.value = String(v);
            val.textContent = b.fmt(v);
          }
          setEnemyStatus('Reset to defaults (unsaved)', true);
        }
      });
    }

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

    const worldStatus = container.querySelector('#status-world-save') as HTMLElement | null;
    const setWorldStatus = (msg: string, dirty = false) => {
      if (!worldStatus) return;
      worldStatus.textContent = msg;
      worldStatus.style.color = dirty ? '#ffb347' : '';
    };
    container.querySelector('#btn-world-save')?.addEventListener('click', async () => {
      const msg = (await callbacks.onSaveWorldParams?.({ ...params })) ?? 'Saved';
      setWorldStatus(msg, false);
    });
    container.querySelector('#btn-world-reset')?.addEventListener('click', () => {
      const def = callbacks.onResetWorldParams?.();
      if (def) {
        Object.assign(params, def);
        setWorldStatus('Reset to defaults (unsaved)', true);
        callbacks.onParamsChange(true);
      }
    });

    const seedInput = container.querySelector('#inp-seed') as HTMLInputElement;
    const randBtn = container.querySelector('#btn-rand-seed') as HTMLButtonElement;
    seedInput.addEventListener('change', () => {
      setWorldStatus('● Unsaved changes', true);
      callbacks.onSeedChange(seedInput.value.trim() || 'faith-breachers');
    });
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

    this.bindRebuildSlider(container, '#rng-walls', '#val-walls', (v) => {
      params.wallCoverage = v;
      return v.toFixed(2);
    }, callbacks);

    this.bindRebuildSlider(container, '#rng-wallh', '#val-wallh', (v) => {
      params.wallHeight = v;
      return v.toFixed(2);
    }, callbacks);

    this.bindRebuildSlider(container, '#rng-relief', '#val-relief', (v) => {
      params.groundRelief = v;
      return v.toFixed(2);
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

  public syncFlyButton(flyMode: boolean): void {
    const btn = this.hudRootEl.querySelector('#btn-fly');
    if (btn) btn.textContent = flyMode ? 'Mode: Fly' : 'Mode: Walk';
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

  public updateRenderScaleDisplay(scale: number, width: number, height: number, auto = false): void {
    if (this.renderScaleInput) {
      this.renderScaleInput.value = String(scale);
    }
    if (this.renderScaleValEl) {
      this.renderScaleValEl.textContent = auto ? `${scale.toFixed(2)}× (auto)` : `${scale.toFixed(2)}×`;
    }
    if (this.renderResValEl) {
      this.renderResValEl.textContent = `${width}×${height}`;
    }
  }

  public setCompileTimeDisplay(text: string): void {
    if (this.compileValEl) {
      this.compileValEl.textContent = text;
    }
  }

  public setEnemyStatsDisplay(alive: number, total: number, hordeState = 'IDLE'): void {
    if (this.enemyStatsEl) {
      this.enemyStatsEl.textContent = `${alive} / ${total} · ${hordeState}`;
    }
  }

  public setEnemyCpuDisplay(cpuMs: number, ringsCount: number, hosts: number): void {
    if (this.enemyCpuEl) {
      this.enemyCpuEl.textContent = `${cpuMs.toFixed(2)} ms · ${hosts} hosts · ${ringsCount} rings`;
    }
  }

  public setPlayerHealthDisplay(hp: number, maxHp: number, godMode = false): void {
    if (this.playerHpEl) {
      this.playerHpEl.textContent = godMode ? `${Math.max(0, Math.ceil(hp))} / ${maxHp} (GOD)` : `${Math.max(0, Math.ceil(hp))} / ${maxHp}`;
    }
    if (this.godBadgeEl) {
      this.godBadgeEl.style.display = godMode ? 'block' : 'none';
    }
  }

  public collapseControlsPanel(): void {
    this.controlsPanelEl.classList.add('collapsed');
    if (this.collapseBtnEl) this.collapseBtnEl.textContent = 'Controls';
  }

  public setCountdown(text: string | null): void {
    if (!this.countdownEl) return;
    if (text === null) {
      this.countdownEl.style.display = 'none';
      this.countdownEl.textContent = '';
    } else {
      this.countdownEl.style.display = 'flex';
      this.countdownEl.textContent = text;
    }
  }

  public triggerDamageFlash(intensity = 1.0): void {
    this.damageFlashAlpha = Math.min(1, Math.max(this.damageFlashAlpha, intensity));
  }

  public updateDamageFlash(dt: number): void {
    if (this.damageFlashEl) {
      if (this.damageFlashAlpha > 0.005) {
        this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 2.8);
        this.damageFlashEl.style.opacity = this.damageFlashAlpha.toFixed(3);
      } else if (this.damageFlashEl.style.opacity !== '0') {
        this.damageFlashEl.style.opacity = '0';
      }
    }
    if (this.portalFlashEl) {
      if (this.portalFlashAlpha > 0.005) {
        this.portalFlashAlpha = Math.max(0, this.portalFlashAlpha - dt * 2.6);
        this.portalFlashEl.style.opacity = this.portalFlashAlpha.toFixed(3);
      } else if (this.portalFlashEl.style.opacity !== '0') {
        this.portalFlashEl.style.opacity = '0';
      }
    }
  }

  public triggerPortalFlash(intensity = 0.92): void {
    this.portalFlashAlpha = Math.min(1, Math.max(this.portalFlashAlpha, intensity));
  }

  /** A dash was given back. */
  public flashDash(): void {
    this.dashBarsEl.animate([{ transform: 'scaleY(1.9)', filter: 'brightness(2.4)' }, { transform: 'none', filter: 'none' }], { duration: 380, easing: 'ease-out' });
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
      if (this.staminaHudEl && this.staminaFillEl && this.staminaPctEl) {
        const frac = movement.maxStamina > 0 ? Math.max(0, Math.min(1, movement.stamina / movement.maxStamina)) : 1;
        this.staminaFillEl.style.width = `${(frac * 100).toFixed(1)}%`;
        this.staminaPctEl.textContent = movement.staminaExhausted ? 'EXHAUSTED' : `${Math.round(frac * 100)}%`;
        this.staminaHudEl.classList.toggle('exhausted', movement.staminaExhausted);
        this.staminaHudEl.classList.toggle('full', frac >= 0.999 && !movement.staminaExhausted);
      }
    }
    this.gasVignetteEl.style.opacity = String(Math.min(1, Math.max(0, gasIntensity)));
    this.gasVignetteEl.classList.toggle('inside', gasIntensity > 0.05);
    this.gasWarningEl.classList.toggle('active', gasIntensity > 0.05);
  }
}
