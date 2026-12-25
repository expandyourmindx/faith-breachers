import {
  AtmosphereConfig,
  DEFAULT_ATMOSPHERE_CONFIGS,
  MOOD_IDS,
  MOOD_NAMES,
  MistQualityId,
  SavedAtmosphereData,
  mergeAtmosphereConfig,
} from '../world/atmosphereConfig';
import { AtmospherePresetId } from '../world/types';

const STORAGE_KEY = 'fb-atmosphere-saved-v1';

interface SliderDef {
  key: keyof AtmosphereConfig;
  label: string;
  min: number;
  max: number;
  step: number;
}

interface ColorDef {
  key: keyof AtmosphereConfig;
  label: string;
}

const SECTIONS: Array<{
  title: string;
  colors?: ColorDef[];
  toggles?: Array<{ key: 'sunEnabled' | 'eclipse' | 'mistEnabled'; label: string }>;
  selects?: Array<{ key: 'mistQuality'; label: string; options: Array<{ value: string; label: string }> }>;
  sliders?: SliderDef[];
}> = [
  {
    title: 'Sky & Fog',
    toggles: [
      { key: 'sunEnabled', label: 'Sun / Eclipse Enabled' },
      { key: 'eclipse', label: 'Eclipse Mode (when sun on)' },
    ],
    colors: [
      { key: 'skyTop', label: 'Sky Top' },
      { key: 'skyHorizon', label: 'Sky Horizon' },
      { key: 'fogColor', label: 'Fog Color' },
      { key: 'beaconColor', label: 'Beacon Glow' },
    ],
    sliders: [
      { key: 'fogDensity', label: 'Fog Density', min: 0.001, max: 0.025, step: 0.0002 },
      { key: 'exposure', label: 'Exposure', min: 0.4, max: 2.2, step: 0.02 },
    ],
  },
  {
    title: 'Lighting & Shadows',
    colors: [
      { key: 'ambientColor', label: 'Ambient' },
      { key: 'hemiSky', label: 'Hemi Sky' },
      { key: 'hemiGround', label: 'Hemi Ground' },
      { key: 'beaconLightColor', label: 'Beacon Key' },
      { key: 'sunLightColor', label: 'Sun Key' },
    ],
    sliders: [
      { key: 'ambientIntensity', label: 'Ambient Int.', min: 0, max: 1.5, step: 0.01 },
      { key: 'hemiIntensity', label: 'Hemi Int.', min: 0, max: 1.5, step: 0.01 },
      { key: 'beaconLightIntensity', label: 'Beacon Key Int.', min: 0, max: 6, step: 0.05 },
      { key: 'beaconElevation', label: 'Shadow Height', min: 15, max: 180, step: 1 },
      { key: 'sunLightIntensity', label: 'Sun Key Int.', min: 0, max: 4, step: 0.05 },
    ],
  },
  {
    title: 'Water, Mist & Mountains',
    toggles: [{ key: 'mistEnabled', label: 'Mist Pass Enabled' }],
    selects: [
      {
        key: 'mistQuality',
        label: 'Mist Quality',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'low', label: 'Low (20 banks, 1/4 res)' },
          { value: 'high', label: 'High (36 banks, 1/2 res)' },
        ],
      },
    ],
    colors: [{ key: 'waterColor', label: 'Water Base' }],
    sliders: [
      { key: 'beamReflectionStrength', label: 'Water Beam Refl.', min: 0, max: 3, step: 0.05 },
      { key: 'mistOpacity', label: 'Mist Amount', min: 0, max: 2.5, step: 0.05 },
      { key: 'mistScatter', label: 'Mist Backlight', min: 0, max: 3, step: 0.05 },
      { key: 'mistSize', label: 'Mist Size', min: 0.4, max: 2.5, step: 0.05 },
      { key: 'mistHeight', label: 'Mist Height', min: 0.4, max: 2.5, step: 0.05 },
      { key: 'mistWindSpeed', label: 'Mist Wind Speed', min: 0, max: 4.0, step: 0.05 },
      { key: 'mistFadeStart', label: 'Mist Fade Start', min: 20, max: 200, step: 2 },
      { key: 'mistFadeEnd', label: 'Mist Fade End', min: 5, max: 140, step: 2 },
      { key: 'mountainRimStrength', label: 'Mountain Rim', min: 0, max: 2, step: 0.02 },
      { key: 'mountainHaze', label: 'Mountain Haze', min: 0, max: 1, step: 0.02 },
      { key: 'skyFlare', label: 'Sky Flare', min: 0, max: 0.5, step: 0.01 },
      { key: 'terrainScatterStrength', label: 'Terrain Haze', min: 0, max: 3, step: 0.05 },
      { key: 'obeliskHaze', label: 'Obelisk Haze', min: 0, max: 1.0, step: 0.02 },
    ],
  },
  {
    title: 'Post-Processing',
    sliders: [
      { key: 'bloomStrength', label: 'Bloom Strength', min: 0, max: 1.6, step: 0.02 },
      { key: 'bloomRadius', label: 'Bloom Radius', min: 0, max: 1.2, step: 0.02 },
      { key: 'bloomThreshold', label: 'Bloom Threshold', min: 0.1, max: 1.5, step: 0.02 },
      { key: 'godRayStrength', label: 'God Rays', min: 0, max: 2.0, step: 0.02 },
      { key: 'contrast', label: 'Contrast', min: 0, max: 0.75, step: 0.01 },
      { key: 'vignette', label: 'Vignette', min: 0, max: 0.85, step: 0.01 },
      { key: 'grain', label: 'Film Grain', min: 0, max: 0.1, step: 0.002 },
      { key: 'chromaticAberration', label: 'Chromatic Ab.', min: 0, max: 0.02, step: 0.0005 },
    ],
  },
  {
    title: 'Gun / Viewmodel',
    sliders: [
      { key: 'gunBeaconMult', label: 'Beacon Mult', min: 0, max: 3.0, step: 0.05 },
      { key: 'gunFillMult', label: 'Fill Mult', min: 0, max: 3.0, step: 0.05 },
      { key: 'gunReflectionMult', label: 'Reflection Mult', min: 0, max: 3.0, step: 0.05 },
      { key: 'recoilStrength', label: 'Recoil Strength', min: 0, max: 3.0, step: 0.05 },
      { key: 'recoilRecovery', label: 'Recoil Recovery', min: 4, max: 35, step: 0.5 },
    ],
  },
];

export type MistDebugView = 'final' | 'world' | 'depth' | 'mist';

export interface AtmosphereStudioCallbacks {
  getPreset: () => AtmospherePresetId;
  setPreset: (preset: AtmospherePresetId) => void;
  onChange: (preset: AtmospherePresetId, cfg: AtmosphereConfig) => void;
  onDebugViewChange?: (view: MistDebugView) => void;
  onToggle?: (open: boolean) => void;
}

export class AtmosphereStudio {
  public open = false;
  private root: HTMLDivElement;
  private statusEl: HTMLSpanElement;
  private presetSelect: HTMLSelectElement;
  private saved: SavedAtmosphereData;
  private currentPreset: AtmospherePresetId;
  private currentConfig: AtmosphereConfig;
  private callbacks: AtmosphereStudioCallbacks;
  private inputs = new Map<keyof AtmosphereConfig, HTMLInputElement>();
  private selects = new Map<keyof AtmosphereConfig, HTMLSelectElement>();
  private valueLabels = new Map<keyof AtmosphereConfig, HTMLSpanElement>();

  constructor(
    initialSaved: SavedAtmosphereData,
    initialPreset: AtmospherePresetId,
    callbacks: AtmosphereStudioCallbacks
  ) {
    this.callbacks = callbacks;
    this.saved = { ...initialSaved };
    try {
      const local = localStorage.getItem(STORAGE_KEY);
      if (local) {
        const parsed = JSON.parse(local) as SavedAtmosphereData;
        for (const id of MOOD_IDS) {
          if (parsed[id]) {
            this.saved[id] = { ...(this.saved[id] ?? {}), ...parsed[id] };
          }
        }
      }
    } catch {
      // Ignore invalid localStorage
    }

    this.currentPreset = initialPreset;
    this.currentConfig = mergeAtmosphereConfig(initialPreset, this.saved[initialPreset]);

    this.injectStyles();

    this.root = document.createElement('div');
    this.root.id = 'atmo-studio';
    this.root.className = 'atmo-hidden';

    const header = document.createElement('div');
    header.className = 'atmo-header';
    header.innerHTML = `<span class="atmo-title">ATMOSPHERE STUDIO <small>F4</small></span>`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'atmo-btn-sm';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.setOpen(false));
    header.appendChild(closeBtn);
    this.root.appendChild(header);

    const presetRow = document.createElement('div');
    presetRow.className = 'atmo-preset-row';
    presetRow.innerHTML = `<label>Preset</label>`;
    this.presetSelect = document.createElement('select');
    this.presetSelect.innerHTML = MOOD_IDS.map((id) => `<option value="${id}">${MOOD_NAMES[id]}</option>`).join('');
    this.presetSelect.value = this.currentPreset;
    this.presetSelect.addEventListener('change', () => {
      const next = this.presetSelect.value as AtmospherePresetId;
      this.show(next);
      this.callbacks.setPreset(next);
    });
    presetRow.appendChild(this.presetSelect);
    this.root.appendChild(presetRow);

    if (this.callbacks.onDebugViewChange) {
      const debugRow = document.createElement('div');
      debugRow.className = 'atmo-preset-row';
      debugRow.innerHTML = `<label>Debug View</label>`;
      const debugSelect = document.createElement('select');
      debugSelect.innerHTML = `
        <option value="final">Final</option>
        <option value="world">World Only</option>
        <option value="depth">Depth</option>
        <option value="mist">Mist Only</option>
      `;
      debugSelect.value = 'final';
      debugSelect.addEventListener('change', () => {
        this.callbacks.onDebugViewChange?.(debugSelect.value as MistDebugView);
      });
      debugRow.appendChild(debugSelect);
      this.root.appendChild(debugRow);
    }

    const body = document.createElement('div');
    body.className = 'atmo-body';

    for (const section of SECTIONS) {
      const secEl = document.createElement('details');
      secEl.className = 'atmo-section';
      secEl.open = true;
      const sum = document.createElement('summary');
      sum.textContent = section.title;
      secEl.appendChild(sum);

      if (section.toggles) {
        for (const t of section.toggles) {
          const row = document.createElement('label');
          row.className = 'atmo-toggle';
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.checked = Boolean(this.currentConfig[t.key]);
          input.addEventListener('change', () => {
            (this.currentConfig[t.key] as boolean) = input.checked;
            this.emitChange();
          });
          row.appendChild(input);
          const span = document.createElement('span');
          span.textContent = t.label;
          row.appendChild(span);
          secEl.appendChild(row);
          this.inputs.set(t.key, input);
        }
      }

      if (section.selects) {
        for (const sel of section.selects) {
          const row = document.createElement('div');
          row.className = 'atmo-preset-row';
          row.style.padding = '3px 0 6px';
          row.style.borderBottom = 'none';
          const lbl = document.createElement('label');
          lbl.textContent = sel.label;
          lbl.style.fontSize = '10px';
          lbl.style.color = '#d6c5bf';
          const select = document.createElement('select');
          for (const opt of sel.options) {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.label;
            select.appendChild(o);
          }
          select.value = String(this.currentConfig[sel.key]);
          select.addEventListener('change', () => {
            (this.currentConfig[sel.key] as MistQualityId) = select.value as MistQualityId;
            this.emitChange();
          });
          row.appendChild(lbl);
          row.appendChild(select);
          secEl.appendChild(row);
          this.selects.set(sel.key, select);
        }
      }

      if (section.colors) {
        const grid = document.createElement('div');
        grid.className = 'atmo-color-grid';
        for (const c of section.colors) {
          const cell = document.createElement('label');
          cell.className = 'atmo-color-cell';
          const input = document.createElement('input');
          input.type = 'color';
          input.value = String(this.currentConfig[c.key]);
          input.addEventListener('input', () => {
            (this.currentConfig[c.key] as string) = input.value;
            this.emitChange();
          });
          const lbl = document.createElement('span');
          lbl.textContent = c.label;
          cell.appendChild(input);
          cell.appendChild(lbl);
          grid.appendChild(cell);
          this.inputs.set(c.key, input);
        }
        secEl.appendChild(grid);
      }

      if (section.sliders) {
        for (const s of section.sliders) {
          const row = document.createElement('div');
          row.className = 'atmo-slider-row';
          const top = document.createElement('div');
          top.className = 'atmo-slider-top';
          const lbl = document.createElement('span');
          lbl.textContent = s.label;
          const val = document.createElement('span');
          val.className = 'atmo-val';
          val.textContent = this.formatNumber(Number(this.currentConfig[s.key]), s.step);
          top.appendChild(lbl);
          top.appendChild(val);

          const input = document.createElement('input');
          input.type = 'range';
          input.min = String(s.min);
          input.max = String(s.max);
          input.step = String(s.step);
          input.value = String(this.currentConfig[s.key]);
          input.addEventListener('input', () => {
            const num = parseFloat(input.value);
            (this.currentConfig[s.key] as number) = num;
            val.textContent = this.formatNumber(num, s.step);
            this.emitChange();
          });

          row.appendChild(top);
          row.appendChild(input);
          secEl.appendChild(row);
          this.inputs.set(s.key, input);
          this.valueLabels.set(s.key, val);
        }
      }

      body.appendChild(secEl);
    }

    this.root.appendChild(body);

    const footer = document.createElement('div');
    footer.className = 'atmo-footer';

    const btnRow = document.createElement('div');
    btnRow.className = 'atmo-btn-row';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'atmo-btn atmo-btn-primary';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => void this.save());

    const resetBtn = document.createElement('button');
    resetBtn.className = 'atmo-btn';
    resetBtn.textContent = 'Reset';
    resetBtn.addEventListener('click', () => this.resetCurrent());

    const copyBtn = document.createElement('button');
    copyBtn.className = 'atmo-btn';
    copyBtn.textContent = 'Copy JSON';
    copyBtn.addEventListener('click', () => void this.copyJson());

    btnRow.appendChild(saveBtn);
    btnRow.appendChild(resetBtn);
    btnRow.appendChild(copyBtn);
    footer.appendChild(btnRow);

    this.statusEl = document.createElement('span');
    this.statusEl.className = 'atmo-status';
    this.statusEl.textContent = 'Ready';
    footer.appendChild(this.statusEl);
    this.root.appendChild(footer);

    document.body.appendChild(this.root);

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code === 'F4') {
        e.preventDefault();
        this.setOpen(!this.open);
      }
    });
  }

  public getConfig(presetId: AtmospherePresetId): AtmosphereConfig {
    return mergeAtmosphereConfig(presetId, this.saved[presetId]);
  }

  /** Puts the sliders on a mood without changing or saving anything. */
  public show(presetId: AtmospherePresetId): void {
    this.currentPreset = presetId;
    this.presetSelect.value = presetId;
    this.currentConfig = mergeAtmosphereConfig(presetId, this.saved[presetId]);
    this.syncInputs();
  }

  public setOpen(next: boolean): void {
    this.open = next;
    this.root.classList.toggle('atmo-hidden', !next);
    if (next && document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.callbacks.onToggle?.(next);
  }

  private emitChange(): void {
    this.saved[this.currentPreset] = { ...this.currentConfig };
    this.callbacks.onChange(this.currentPreset, this.currentConfig);
    this.setStatus('● Unsaved changes');
  }

  private syncInputs(): void {
    for (const section of SECTIONS) {
      if (section.toggles) {
        for (const t of section.toggles) {
          const el = this.inputs.get(t.key);
          if (el) el.checked = Boolean(this.currentConfig[t.key]);
        }
      }
      if (section.selects) {
        for (const sel of section.selects) {
          const el = this.selects.get(sel.key);
          if (el) el.value = String(this.currentConfig[sel.key]);
        }
      }
      if (section.colors) {
        for (const c of section.colors) {
          const el = this.inputs.get(c.key);
          if (el) el.value = String(this.currentConfig[c.key]);
        }
      }
      if (section.sliders) {
        for (const s of section.sliders) {
          const el = this.inputs.get(s.key);
          const lbl = this.valueLabels.get(s.key);
          const num = Number(this.currentConfig[s.key]);
          if (el) el.value = String(num);
          if (lbl) lbl.textContent = this.formatNumber(num, s.step);
        }
      }
    }
  }

  private formatNumber(v: number, step: number): string {
    if (step < 0.001) return v.toFixed(4);
    if (step < 0.01) return v.toFixed(3);
    if (step < 1) return v.toFixed(2);
    return String(Math.round(v));
  }

  private resetCurrent(): void {
    this.currentConfig = { ...DEFAULT_ATMOSPHERE_CONFIGS[this.currentPreset] };
    delete this.saved[this.currentPreset];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // ignore
    }
    this.syncInputs();
    this.callbacks.onChange(this.currentPreset, this.currentConfig);
    this.setStatus(`Reset ${this.currentPreset}`);
  }

  private async save(): Promise<void> {
    this.saved[this.currentPreset] = { ...this.currentConfig };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // ignore
    }
    try {
      const res = await fetch('/__atmosphere-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.saved),
      });
      if (res.ok) {
        this.setStatus('Saved to savedAtmosphere.json');
      } else {
        this.setStatus('Saved locally (dev save unavailable)');
      }
    } catch {
      this.setStatus('Saved locally (localStorage)');
    }
  }

  private async copyJson(): Promise<void> {
    try {
      await navigator.clipboard.writeText(JSON.stringify(this.saved, null, 2));
      this.setStatus('Copied JSON');
    } catch {
      this.setStatus('Clipboard blocked');
    }
  }

  private setStatus(msg: string): void {
    this.statusEl.textContent = msg;
  }

  private injectStyles(): void {
    if (document.getElementById('atmo-studio-styles')) return;
    const style = document.createElement('style');
    style.id = 'atmo-studio-styles';
    style.textContent = `
      #atmo-studio {
        position: fixed;
        top: 16px;
        left: 16px;
        width: 288px;
        max-height: calc(100vh - 80px);
        display: flex;
        flex-direction: column;
        background: rgba(12, 10, 14, 0.88);
        border: 1px solid rgba(255, 118, 72, 0.32);
        border-radius: 6px;
        color: #f0e4df;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        z-index: 40;
        backdrop-filter: blur(8px);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
      }
      #atmo-studio.atmo-hidden { display: none; }
      .atmo-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 10px;
        border-bottom: 1px solid rgba(255, 118, 72, 0.22);
      }
      .atmo-title { font-weight: 700; letter-spacing: 0.08em; color: #ff9c6e; }
      .atmo-title small { color: #b89890; font-weight: 400; margin-left: 4px; }
      .atmo-btn-sm {
        background: transparent; border: none; color: #d8c2bc; font-size: 16px;
        cursor: pointer; line-height: 1; padding: 0 4px;
      }
      .atmo-btn-sm:hover { color: #fff; }
      .atmo-preset-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 7px 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .atmo-preset-row select {
        background: #1c1518; color: #f5eae6; border: 1px solid rgba(255, 118, 72, 0.3);
        border-radius: 3px; padding: 3px 6px; font: inherit; flex: 1;
      }
      .atmo-body { overflow-y: auto; padding: 6px 10px; flex: 1; }
      .atmo-section {
        margin-bottom: 6px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
        padding-bottom: 6px;
      }
      .atmo-section summary {
        cursor: pointer; text-transform: uppercase; letter-spacing: 0.07em;
        color: #ff9a72; font-size: 10px; margin-bottom: 6px; user-select: none;
      }
      .atmo-toggle {
        display: flex; align-items: center; gap: 7px; margin-bottom: 5px;
        cursor: pointer; color: #eadbd6;
      }
      .atmo-color-grid {
        display: grid; grid-template-columns: 1fr 1fr; gap: 5px 8px; margin-bottom: 6px;
      }
      .atmo-color-cell {
        display: flex; align-items: center; gap: 6px; color: #d6c5bf; font-size: 10px;
      }
      .atmo-color-cell input[type="color"] {
        width: 24px; height: 18px; border: 1px solid rgba(255,255,255,0.2);
        background: none; padding: 0; cursor: pointer; border-radius: 2px;
      }
      .atmo-slider-row { margin-bottom: 5px; }
      .atmo-slider-top { display: flex; justify-content: space-between; margin-bottom: 1px; color: #d6c5bf; font-size: 10px; }
      .atmo-val { color: #ffba98; }
      .atmo-slider-row input[type="range"] {
        width: 100%; accent-color: #ff7a48; height: 14px; cursor: pointer;
      }
      .atmo-footer {
        padding: 8px 10px; border-top: 1px solid rgba(255, 118, 72, 0.22);
        display: flex; flex-direction: column; gap: 5px;
      }
      .atmo-btn-row { display: flex; gap: 6px; }
      .atmo-btn {
        flex: 1; padding: 5px 6px; font: inherit; font-size: 10px; cursor: pointer;
        border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06);
        color: #f0e4df; border-radius: 3px;
      }
      .atmo-btn:hover { background: rgba(255, 255, 255, 0.14); }
      .atmo-btn-primary {
        border-color: rgba(255, 118, 72, 0.7); background: rgba(255, 96, 48, 0.28);
        color: #ffe2d4; font-weight: 700;
      }
      .atmo-btn-primary:hover { background: rgba(255, 96, 48, 0.45); }
      .atmo-status { font-size: 10px; color: #bfa69e; text-align: center; }
    `;
    document.head.appendChild(style);
  }
}
