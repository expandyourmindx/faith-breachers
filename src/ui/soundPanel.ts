import {
  ALL_SOUND_IDS,
  AUDIO_BUS_IDS,
  AudioBusId,
  AudioFalloff,
  AudioPanningModel,
  AudioSystemConfig,
  createDefaultAudioConfig,
  eventToFolder,
} from '../audio/config';
import { GameAudioEngine } from '../audio/engine';
import { AcousticSpaceSnapshot } from '../audio/spaceProbe';

const STORAGE_KEY = 'fb-audio-saved-v1';

export class SoundPanel {
  public open = false;
  private readonly root: HTMLDivElement;
  private readonly engine: GameAudioEngine;
  private readonly statusEl: HTMLSpanElement;
  private readonly debugStatsEl: HTMLDivElement;
  private readonly logEl: HTMLDivElement;
  private selectedId = 'player:fire';
  private dirty = false;

  // Event field refs
  private evSelect!: HTMLSelectElement;
  private evFolderEl!: HTMLSpanElement;
  private evVol!: HTMLInputElement;
  private evPitchR!: HTMLInputElement;
  private evVolR!: HTMLInputElement;
  private evBus!: HTMLSelectElement;
  private evSpatial!: HTMLInputElement;
  private evMinD!: HTMLInputElement;
  private evMaxD!: HTMLInputElement;
  private evFalloff!: HTMLSelectElement;
  private evLp!: HTMLInputElement;
  private evMaxV!: HTMLInputElement;
  private evPrio!: HTMLInputElement;
  private evCd!: HTMLInputElement;
  private evValLabels = new Map<string, HTMLSpanElement>();
  private debugTimer = 0;

  constructor(engine: GameAudioEngine) {
    this.engine = engine;
    this.injectStyles();

    this.root = document.createElement('div');
    this.root.id = 'sound-panel';
    this.root.className = 'snd-hidden';

    const header = document.createElement('div');
    header.className = 'snd-header';
    header.innerHTML = `<span class="snd-title">SOUND STUDIO <small>F5</small></span>`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'snd-btn-sm';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.setOpen(false));
    header.appendChild(closeBtn);
    this.root.appendChild(header);

    const body = document.createElement('div');
    body.className = 'snd-body';

    // --- 1. Debug & Spatial Header ---
    const dbgSec = document.createElement('details');
    dbgSec.className = 'snd-sec';
    dbgSec.open = true;
    dbgSec.innerHTML = `<summary>Debug & Spatial</summary>`;
    this.debugStatsEl = document.createElement('div');
    this.debugStatsEl.className = 'snd-debug-stats';
    dbgSec.appendChild(this.debugStatsEl);

    const panRow = document.createElement('div');
    panRow.className = 'snd-row';
    panRow.innerHTML = `<label>Spatial Panning</label>`;
    const panSel = document.createElement('select');
    panSel.innerHTML = `<option value="equalpower">Cheap (equalpower)</option><option value="HRTF">HRTF (high quality)</option>`;
    panSel.value = engine.config.panningModel;
    panSel.addEventListener('change', () => {
      engine.config.panningModel = panSel.value as AudioPanningModel;
      engine.applyPanningModel();
      this.markDirty();
    });
    panRow.appendChild(panSel);
    dbgSec.appendChild(panRow);

    const reloadBtn = document.createElement('button');
    reloadBtn.className = 'snd-btn';
    reloadBtn.style.width = '100%';
    reloadBtn.style.marginTop = '6px';
    reloadBtn.textContent = 'Reload Sounds (public/audio/)';
    reloadBtn.addEventListener('click', async () => {
      engine.unlock();
      const msg = await engine.reloadManifestAndBuffers();
      this.setStatus(msg, this.dirty);
    });
    dbgSec.appendChild(reloadBtn);

    this.logEl = document.createElement('div');
    this.logEl.className = 'snd-log';
    dbgSec.appendChild(this.logEl);
    body.appendChild(dbgSec);

    // --- 2. Buses (Mute / Solo / Volume) ---
    const busSec = document.createElement('details');
    busSec.className = 'snd-sec';
    busSec.open = true;
    busSec.innerHTML = `<summary>Buses & Ducking</summary>`;

    for (const busId of AUDIO_BUS_IDS) {
      const b = engine.config.buses[busId];
      const row = document.createElement('div');
      row.className = 'snd-bus-row';

      const name = document.createElement('span');
      name.className = 'snd-bus-name';
      name.textContent = busId.toUpperCase();

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '1.5';
      slider.step = '0.02';
      slider.value = String(b.volume);
      slider.addEventListener('input', () => {
        b.volume = parseFloat(slider.value);
        engine.applyBusVolumes();
        this.markDirty();
      });

      const muteBtn = document.createElement('button');
      muteBtn.className = `snd-chip${b.muted ? ' active-mute' : ''}`;
      muteBtn.textContent = 'M';
      muteBtn.title = `Mute ${busId}`;
      muteBtn.addEventListener('click', () => {
        b.muted = !b.muted;
        muteBtn.classList.toggle('active-mute', b.muted);
        engine.applyBusVolumes();
        this.markDirty();
      });

      const soloBtn = document.createElement('button');
      soloBtn.className = `snd-chip${b.solo ? ' active-solo' : ''}`;
      soloBtn.textContent = 'S';
      soloBtn.title = `Solo ${busId}`;
      soloBtn.disabled = busId === 'master';
      soloBtn.addEventListener('click', () => {
        b.solo = !b.solo;
        soloBtn.classList.toggle('active-solo', b.solo);
        engine.applyBusVolumes();
        this.markDirty();
      });

      row.appendChild(name);
      row.appendChild(slider);
      row.appendChild(muteBtn);
      row.appendChild(soloBtn);
      busSec.appendChild(row);
    }

    const addGlobalSlider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
      const wrap = document.createElement('div');
      wrap.className = 'snd-slider-wrap';
      const top = document.createElement('div');
      top.className = 'snd-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = 'snd-val';
      val.textContent = fmt(get());
      top.appendChild(lbl);
      top.appendChild(val);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(get());
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        set(v);
        val.textContent = fmt(v);
        this.markDirty();
      });
      wrap.appendChild(top);
      wrap.appendChild(inp);
      busSec.appendChild(wrap);
    };

    addGlobalSlider('Fire Duck Ambience', 0, 1, 0.05, () => engine.config.weaponDuckAmount, (v) => { engine.config.weaponDuckAmount = v; }, (v) => `${Math.round(v * 100)}%`);
    addGlobalSlider('Duck Release', 0.05, 2.5, 0.05, () => engine.config.weaponDuckRelease, (v) => { engine.config.weaponDuckRelease = v; }, (v) => `${v.toFixed(2)}s`);
    addGlobalSlider('Wheel Hum Voices', 1, 12, 1, () => engine.config.wheelHumMaxVoices, (v) => { engine.config.wheelHumMaxVoices = Math.round(v); }, (v) => `${Math.round(v)}`);
    body.appendChild(busSec);

    // --- 2b. Space Acoustics & Echoes ---
    const spSec = document.createElement('details');
    spSec.className = 'snd-sec';
    spSec.open = true;
    spSec.innerHTML = `<summary>Space Acoustics & Echoes</summary>`;
    const addSpaceSlider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
      const wrap = document.createElement('div');
      wrap.className = 'snd-slider-wrap';
      const top = document.createElement('div');
      top.className = 'snd-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = 'snd-val';
      val.textContent = fmt(get());
      top.appendChild(lbl);
      top.appendChild(val);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(get());
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        set(v);
        val.textContent = fmt(v);
        this.markDirty();
      });
      wrap.appendChild(top);
      wrap.appendChild(inp);
      spSec.appendChild(wrap);
    };
    const fmtDb = (g: number) => (g <= 0.001 ? '-∞ dB' : `${(20 * Math.log10(g)).toFixed(1)} dB`);
    const fmtEchoCut = (f: number) => `${Math.round(Math.max(380, 16000 * Math.pow(0.055, f)))} Hz`;

    addSpaceSlider('Enclosure Sensitivity', 0.2, 2.5, 0.05, () => engine.config.enclosureSensitivity, (v) => { engine.config.enclosureSensitivity = v; }, (v) => `${v.toFixed(2)}×`);
    addSpaceSlider('Reverb Return (wet)', 0, 2.0, 0.02, () => engine.config.tailMix, (v) => { engine.config.tailMix = v; }, (v) => `${v.toFixed(2)} (${fmtDb(v)})`);
    addSpaceSlider('Tight Return', 0, 2.0, 0.02, () => engine.config.tightReturn, (v) => { engine.config.tightReturn = v; }, (v) => `${v.toFixed(2)} (${fmtDb(v)})`);
    addSpaceSlider('Wide Return', 0, 2.0, 0.02, () => engine.config.wideReturn, (v) => { engine.config.wideReturn = v; }, (v) => `${v.toFixed(2)} (${fmtDb(v)})`);
    addSpaceSlider('Close Dry Level', 0, 2.0, 0.02, () => engine.config.closeDry, (v) => { engine.config.closeDry = v; }, (v) => `${v.toFixed(2)} (${fmtDb(v)})`);
    addSpaceSlider('Report Dry Level', 0, 2.0, 0.02, () => engine.config.reportDry, (v) => { engine.config.reportDry = v; }, (v) => `${v.toFixed(2)} (${fmtDb(v)})`);
    addSpaceSlider('Close Reverb Send', 0, 1.5, 0.02, () => engine.config.closeReverbSend, (v) => { engine.config.closeReverbSend = v; }, (v) => `${Math.round(v * 100)}%`);
    addSpaceSlider('Report Reverb Send', 0, 1.5, 0.02, () => engine.config.reportReverbSend, (v) => { engine.config.reportReverbSend = v; }, (v) => `${Math.round(v * 100)}%`);
    addSpaceSlider('Reverb Pre-Delay', 0, 80, 1, () => engine.config.reverbPreDelayMs, (v) => { engine.config.reverbPreDelayMs = v; }, (v) => `${Math.round(v)} ms`);
    addSpaceSlider('Reverb High-Pass', 20, 600, 10, () => engine.config.reverbHpHz, (v) => { engine.config.reverbHpHz = v; }, (v) => `${Math.round(v)} Hz`);
    addSpaceSlider('Reverb Low-Pass', 1000, 18000, 100, () => engine.config.reverbLpHz, (v) => { engine.config.reverbLpHz = v; }, (v) => `${Math.round(v)} Hz`);
    addSpaceSlider('Echo Count', 0, 4, 1, () => engine.config.echoCount, (v) => { engine.config.echoCount = Math.round(v); }, (v) => `${Math.round(v)}`);
    addSpaceSlider('Echo Volume', 0, 1.5, 0.02, () => engine.config.echoVolume, (v) => { engine.config.echoVolume = v; }, (v) => v.toFixed(2));
    addSpaceSlider('Echo Filtering', 0, 1, 0.02, () => engine.config.echoFiltering, (v) => { engine.config.echoFiltering = v; }, (v) => `${Math.round(v * 100)}% (${fmtEchoCut(v)})`);
    addSpaceSlider('Max Echo Distance', 60, 500, 10, () => engine.config.maxEchoDist, (v) => { engine.config.maxEchoDist = v; }, (v) => `${Math.round(v)}m`);
    addSpaceSlider('Speed of Sound', 300, 400, 1, () => engine.config.speedOfSound, (v) => { engine.config.speedOfSound = v; }, (v) => `${Math.round(v)} m/s`);

    const soloRow = document.createElement('div');
    soloRow.className = 'snd-btn-row';
    soloRow.style.marginTop = '6px';
    const makeSoloBtn = (mode: 'both' | 'tight' | 'wide', label: string) => {
      const b = document.createElement('button');
      b.className = `snd-btn${engine.soloReverb === mode ? ' snd-btn-primary' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        engine.soloReverb = mode;
        Array.from(soloRow.children).forEach((el) => el.classList.remove('snd-btn-primary'));
        b.classList.add('snd-btn-primary');
      });
      return b;
    };
    soloRow.appendChild(makeSoloBtn('both', 'Both IR'));
    soloRow.appendChild(makeSoloBtn('tight', 'Solo Tight'));
    soloRow.appendChild(makeSoloBtn('wide', 'Solo Wide'));
    spSec.appendChild(soloRow);
    body.appendChild(spSec);

    // --- 3. Per-Event Editor ---
    const evSec = document.createElement('details');
    evSec.className = 'snd-sec';
    evSec.open = true;
    evSec.innerHTML = `<summary>Per-Event Settings</summary>`;

    this.evSelect = document.createElement('select');
    this.evSelect.style.width = '100%';
    for (const id of ALL_SOUND_IDS) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      this.evSelect.appendChild(opt);
    }
    this.evSelect.value = this.selectedId;
    this.evSelect.addEventListener('change', () => {
      this.selectedId = this.evSelect.value;
      this.syncEventFields();
    });
    evSec.appendChild(this.evSelect);

    this.evFolderEl = document.createElement('span');
    this.evFolderEl.className = 'snd-folder-hint';
    evSec.appendChild(this.evFolderEl);

    const makeEvSlider = (key: string, label: string, min: number, max: number, step: number, fmt: (v: number) => string, onVal: (v: number) => void) => {
      const wrap = document.createElement('div');
      wrap.className = 'snd-slider-wrap';
      const top = document.createElement('div');
      top.className = 'snd-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = 'snd-val';
      top.appendChild(lbl);
      top.appendChild(val);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        onVal(v);
        val.textContent = fmt(v);
        this.markDirty();
      });
      wrap.appendChild(top);
      wrap.appendChild(inp);
      evSec.appendChild(wrap);
      this.evValLabels.set(key, val);
      return inp;
    };

    const busRow = document.createElement('div');
    busRow.className = 'snd-row';
    busRow.innerHTML = `<label>Bus</label>`;
    this.evBus = document.createElement('select');
    for (const b of AUDIO_BUS_IDS) {
      if (b === 'master') continue;
      const o = document.createElement('option');
      o.value = b;
      o.textContent = b;
      this.evBus.appendChild(o);
    }
    this.evBus.addEventListener('change', () => {
      const cfg = this.engine.config.events[this.selectedId];
      if (cfg) { cfg.bus = this.evBus.value as Exclude<AudioBusId, 'master'>; this.markDirty(); }
    });
    busRow.appendChild(this.evBus);
    evSec.appendChild(busRow);

    const spRow = document.createElement('label');
    spRow.className = 'snd-check';
    this.evSpatial = document.createElement('input');
    this.evSpatial.type = 'checkbox';
    this.evSpatial.addEventListener('change', () => {
      const cfg = this.engine.config.events[this.selectedId];
      if (cfg) { cfg.spatial = this.evSpatial.checked; this.markDirty(); }
    });
    spRow.appendChild(this.evSpatial);
    spRow.appendChild(document.createTextNode(' 3D Spatial Audio (unchecked = 2D)'));
    evSec.appendChild(spRow);

    const fallRow = document.createElement('div');
    fallRow.className = 'snd-row';
    fallRow.innerHTML = `<label>Falloff Curve</label>`;
    this.evFalloff = document.createElement('select');
    this.evFalloff.innerHTML = `<option value="linear">linear</option><option value="inverse">inverse</option><option value="exponential">exponential</option>`;
    this.evFalloff.addEventListener('change', () => {
      const cfg = this.engine.config.events[this.selectedId];
      if (cfg) { cfg.falloff = this.evFalloff.value as AudioFalloff; this.markDirty(); }
    });
    fallRow.appendChild(this.evFalloff);
    evSec.appendChild(fallRow);

    this.evVol = makeEvSlider('vol', 'Volume', 0, 1.5, 0.02, (v) => v.toFixed(2), (v) => { this.engine.config.events[this.selectedId].volume = v; });
    this.evPitchR = makeEvSlider('pr', 'Pitch Rand ±', 0, 0.5, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => { this.engine.config.events[this.selectedId].pitchRand = v; });
    this.evVolR = makeEvSlider('vr', 'Volume Rand ±', 0, 0.5, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => { this.engine.config.events[this.selectedId].volRand = v; });
    this.evMinD = makeEvSlider('mind', 'Min Distance', 1, 100, 1, (v) => `${Math.round(v)}m`, (v) => { this.engine.config.events[this.selectedId].minDist = v; });
    this.evMaxD = makeEvSlider('maxd', 'Max Distance', 10, 800, 5, (v) => `${Math.round(v)}m`, (v) => { this.engine.config.events[this.selectedId].maxDist = v; });
    this.evLp = makeEvSlider('lp', 'Distance Low-Pass', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => { this.engine.config.events[this.selectedId].lowpassWithDist = v; });
    this.evMaxV = makeEvSlider('maxv', 'Max Voices', 1, 16, 1, (v) => `${Math.round(v)}`, (v) => { this.engine.config.events[this.selectedId].maxVoices = Math.round(v); });
    this.evPrio = makeEvSlider('prio', 'Priority', 1, 10, 1, (v) => `${Math.round(v)}`, (v) => { this.engine.config.events[this.selectedId].priority = Math.round(v); });
    this.evCd = makeEvSlider('cd', 'Cooldown', 0, 2, 0.02, (v) => `${v.toFixed(2)}s`, (v) => { this.engine.config.events[this.selectedId].cooldown = v; });

    const testBtn = document.createElement('button');
    testBtn.className = 'snd-btn';
    testBtn.style.width = '100%';
    testBtn.style.marginTop = '6px';
    testBtn.textContent = 'Test Play Event';
    testBtn.addEventListener('click', () => {
      this.engine.unlock();
      this.engine.playEvent(this.selectedId, { x: 0, y: 2, z: 0 });
    });
    evSec.appendChild(testBtn);
    body.appendChild(evSec);

    this.root.appendChild(body);

    const footer = document.createElement('div');
    footer.className = 'snd-footer';
    const btnRow = document.createElement('div');
    btnRow.className = 'snd-btn-row';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'snd-btn snd-btn-primary';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => void this.save());
    const resetBtn = document.createElement('button');
    resetBtn.className = 'snd-btn';
    resetBtn.textContent = 'Reset Defaults';
    resetBtn.addEventListener('click', () => this.resetDefaults());
    btnRow.appendChild(saveBtn);
    btnRow.appendChild(resetBtn);
    footer.appendChild(btnRow);

    this.statusEl = document.createElement('span');
    this.statusEl.className = 'snd-status';
    this.statusEl.textContent = 'Ready (F5 to toggle)';
    footer.appendChild(this.statusEl);
    this.root.appendChild(footer);

    document.body.appendChild(this.root);
    this.syncEventFields();

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code === 'F5') {
        e.preventDefault();
        this.setOpen(!this.open);
      }
    });
  }

  public setOpen(next: boolean): void {
    this.open = next;
    this.root.classList.toggle('snd-hidden', !next);
    if (next && document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  private markDirty(): void {
    this.dirty = true;
    this.setStatus('● Unsaved changes', true);
  }

  private setStatus(text: string, isDirty = false): void {
    this.statusEl.textContent = text;
    this.statusEl.style.color = isDirty ? '#ffb347' : 'rgba(235,228,220,0.75)';
  }

  private syncEventFields(): void {
    const cfg = this.engine.config.events[this.selectedId];
    if (!cfg) return;
    this.evFolderEl.textContent = `Folder: public/audio/${eventToFolder(this.selectedId)}/`;
    this.evBus.value = cfg.bus;
    this.evSpatial.checked = cfg.spatial;
    this.evFalloff.value = cfg.falloff;
    this.evVol.value = String(cfg.volume);
    this.evPitchR.value = String(cfg.pitchRand);
    this.evVolR.value = String(cfg.volRand);
    this.evMinD.value = String(cfg.minDist);
    this.evMaxD.value = String(cfg.maxDist);
    this.evLp.value = String(cfg.lowpassWithDist);
    this.evMaxV.value = String(cfg.maxVoices);
    this.evPrio.value = String(cfg.priority);
    this.evCd.value = String(cfg.cooldown);

    this.evValLabels.get('vol')!.textContent = cfg.volume.toFixed(2);
    this.evValLabels.get('pr')!.textContent = `${Math.round(cfg.pitchRand * 100)}%`;
    this.evValLabels.get('vr')!.textContent = `${Math.round(cfg.volRand * 100)}%`;
    this.evValLabels.get('mind')!.textContent = `${Math.round(cfg.minDist)}m`;
    this.evValLabels.get('maxd')!.textContent = `${Math.round(cfg.maxDist)}m`;
    this.evValLabels.get('lp')!.textContent = `${Math.round(cfg.lowpassWithDist * 100)}%`;
    this.evValLabels.get('maxv')!.textContent = `${Math.round(cfg.maxVoices)}`;
    this.evValLabels.get('prio')!.textContent = `${Math.round(cfg.priority)}`;
    this.evValLabels.get('cd')!.textContent = `${cfg.cooldown.toFixed(2)}s`;
  }

  public updateDebug(dt: number, space?: AcousticSpaceSnapshot): void {
    if (!this.open) return;
    this.debugTimer += dt;
    if (this.debugTimer < 0.15) return;
    this.debugTimer = 0;

    const totalCpu = this.engine.lastCpuMs + (space?.probeCpuMs ?? 0);
    const bar = (label: string, val: number, col: string) => {
      const pct = Math.min(100, Math.round(val * 100));
      return `<div style="display:grid;grid-template-columns:46px 1fr 34px;gap:4px;align-items:center;margin-top:2px;">` +
        `<span>${label}</span>` +
        `<div style="height:6px;background:rgba(255,255,255,0.08);"><div style="height:100%;width:${pct}%;background:${col};"></div></div>` +
        `<span style="text-align:right;">${val.toFixed(2)}</span></div>`;
    };
    const encLine = space
      ? `<br/>Enclosure: <b>${space.enclosure.toFixed(2)}</b> (sky <b>${space.skyOpenness.toFixed(2)}</b>) · Trees: <b>${(space.treeDensity * 100).toFixed(0)}%</b>` +
        `<br/>IR Mix: Tight <b>${Math.round(this.engine.activeTightMix * 100)}%</b> / Wide <b>${Math.round(this.engine.activeWideMix * 100)}%</b>` +
        `<br/>Tight IR: <b>${this.engine.tightIrInfo}</b>` +
        `<br/>Wide IR: <b>${this.engine.wideIrInfo}</b>` +
        `<br/>Echoes (${space.echoHits.length}): <b>${
          space.echoHits
            .slice(0, 4)
            .map((h) => `${h.label}:${Math.round(h.distance)}m`)
            .join(' ') || 'none'
        }</b>` +
        bar('DRY', this.engine.dryMeter, '#a8e6cf') +
        bar('REVERB', this.engine.reverbMeter, '#ffb347') +
        bar('ECHO', this.engine.echoMeter, '#8be9fd')
      : '';

    this.debugStatsEl.innerHTML =
      `Voices: <b>${this.engine.activeVoiceCount}</b> · ` +
      `Clips: <b>${this.engine.loadedClipCount}</b> (${this.engine.loadedFolderCount} folders) · ` +
      `Audio CPU: <b>${totalCpu.toFixed(2)} ms</b> (${this.engine.config.panningModel})` +
      encLine;

    this.logEl.innerHTML = this.engine.eventLog
      .map((entry) => {
        const col = entry.status === 'played' ? '#8be9fd' : entry.status === 'cooldown' ? '#ffb86c' : 'rgba(200,195,190,0.45)';
        return `<div style="color:${col};">${entry.event} <span>[${entry.status}${entry.variant ? ' ' + entry.variant : ''}]</span></div>`;
      })
      .join('');
  }

  private async save(): Promise<void> {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.engine.config));
    } catch { /* ignore */ }
    try {
      const res = await fetch('/__audio-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.engine.config),
      });
      this.dirty = false;
      this.setStatus(res.ok ? 'Saved to savedAudio.json' : 'Saved locally (localStorage)', false);
    } catch {
      this.dirty = false;
      this.setStatus('Saved locally (localStorage)', false);
    }
  }

  private resetDefaults(): void {
    const fresh: AudioSystemConfig = createDefaultAudioConfig();
    Object.assign(this.engine.config, fresh);
    this.engine.applyBusVolumes();
    this.engine.applyPanningModel();
    this.syncEventFields();
    this.markDirty();
    this.setStatus('Reset to defaults (unsaved)', true);
  }

  private injectStyles(): void {
    if (document.getElementById('snd-studio-styles')) return;
    const style = document.createElement('style');
    style.id = 'snd-studio-styles';
    style.textContent = `
      #sound-panel {
        position: fixed; top: 16px; left: 16px; width: 320px; max-height: calc(100vh - 32px);
        background: rgba(14, 12, 12, 0.92); border: 1px solid rgba(255, 255, 255, 0.14);
        color: #f0ebe4; font: 11px/1.35 ui-monospace, SFMono-Regular, monospace;
        display: flex; flex-direction: column; z-index: 45; backdrop-filter: blur(8px);
      }
      #sound-panel.snd-hidden { display: none; }
      .snd-header { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.1); }
      .snd-title { font-weight: 700; letter-spacing: 0.08em; color: #ff8c66; }
      .snd-body { padding: 8px 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
      .snd-sec { border: 1px solid rgba(255,255,255,0.08); padding: 6px 8px; }
      .snd-sec summary { cursor: pointer; font-weight: 700; margin-bottom: 6px; letter-spacing: 0.05em; text-transform: uppercase; font-size: 10px; color: #ddd; }
      .snd-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-top: 4px; }
      .snd-bus-row { display: grid; grid-template-columns: 62px 1fr 24px 24px; gap: 5px; align-items: center; margin-top: 4px; }
      .snd-bus-name { font-size: 10px; font-weight: 700; color: #ccc; }
      .snd-chip { height: 20px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.06); color: #eee; cursor: pointer; font-size: 10px; font-weight: 700; }
      .snd-chip.active-mute { background: #a83226; border-color: #e0523c; }
      .snd-chip.active-solo { background: #c49020; border-color: #ffd166; color: #111; }
      .snd-slider-wrap input[type=range], .snd-bus-row input[type=range] { width: 100%; }
      .snd-val { color: #ffd166; }
      .snd-folder-hint { display: block; font-size: 10px; opacity: 0.65; margin: 4px 0 6px; word-break: break-all; }
      .snd-check { display: flex; align-items: center; gap: 4px; margin-top: 6px; cursor: pointer; }
      .snd-debug-stats { font-size: 10px; padding: 4px 6px; background: rgba(255,255,255,0.04); margin-bottom: 4px; }
      .snd-log { max-height: 92px; overflow-y: auto; margin-top: 6px; font-size: 10px; background: rgba(0,0,0,0.35); padding: 4px 6px; border: 1px solid rgba(255,255,255,0.08); }
      .snd-footer { padding: 8px 10px; border-top: 1px solid rgba(255,255,255,0.1); display: flex; flex-direction: column; gap: 4px; }
      .snd-btn-row { display: flex; gap: 6px; }
      .snd-btn { flex: 1; padding: 5px 8px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08); color: #fff; cursor: pointer; font-size: 11px; }
      .snd-btn-primary { background: #c94430; border-color: #e0523c; font-weight: 700; }
      .snd-btn-sm { background: transparent; border: none; color: #ccc; font-size: 16px; cursor: pointer; }
      .snd-status { font-size: 10px; }
      #sound-panel select { background: #1c1818; color: #eee; border: 1px solid rgba(255,255,255,0.2); padding: 2px 4px; font-size: 10px; }
    `;
    document.head.appendChild(style);
  }
}
