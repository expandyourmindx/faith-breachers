import * as THREE from 'three';
import {
  AUDIO_BUS_IDS,
  ALL_AUDIO_EVENTS,
  AudioBusId,
  AudioSystemConfig,
  EventSoundConfig,
  eventToFolder,
} from './config';
import { audioBus, Vec3Like } from './events';
import { AcousticSpaceSnapshot } from './spaceProbe';

const MAX_OVERLAPPING_ECHOES = 10;
/** Time constants (s) of the ambience and portal hum fading in and out at the crossing: about 3x to arrive. */
const PLACE_FADE_IN = 0.6;
const PLACE_FADE_OUT = 0.35;

/** A loop that plays while the player is in one place (see setPlace). */
interface PlaceLoop {
  id: string;
  spatial: boolean;
  want: boolean;
  src: AudioBufferSourceNode | null;
  gain: GainNode | null;
  panner: PannerNode | null;
  x: number;
  y: number;
  z: number;
}

function newPlaceLoop(id: string, spatial: boolean): PlaceLoop {
  return { id, spatial, want: false, src: null, gain: null, panner: null, x: 0, y: 0, z: 0 };
}

interface ActiveVoice {
  id: string;
  priority: number;
  startTime: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: PannerNode | null;
  filter: BiquadFilterNode | null;
}

/**
 * One gun's shot split into layers, one folder each: `player_fire_<weapon id>_<layer>`.
 * Every shot picks a file from each layer on its own, at its own pitch.
 * Layers ending in `_tail` fade out when the next shot fires, so only the last one rings out.
 */
interface GunLayers {
  heads: AudioBuffer[][];
  tails: AudioBuffer[][];
  folders: string[];
}

/** A file picked for one layer of one shot, played the same by the close and the report path. */
interface ShotPick {
  buffer: AudioBuffer;
  rate: number;
  tail: boolean;
}

interface WheelLoopVoice {
  source: AudioBufferSourceNode | null;
  gain: GainNode;
  panner: PannerNode;
  filter: BiquadFilterNode;
  active: boolean;
}

export interface WheelAudioSource {
  x: number;
  y: number;
  z: number;
  spinSpeed: number;
  distSq: number;
}

export interface DebugEventLogEntry {
  time: number;
  event: string;
  status: 'played' | 'empty' | 'cooldown' | 'muted';
  variant?: string;
}

export class GameAudioEngine {
  public config: AudioSystemConfig;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private busGains = new Map<Exclude<AudioBusId, 'master'>, GainNode>();

  // Shared convolution reverb pair (NO reverb per voice!)
  private tightReverb: ConvolverNode | null = null;
  private wideReverb: ConvolverNode | null = null;
  private reverbBusIn: GainNode | null = null;
  private reverbPreDelay: DelayNode | null = null;
  private tightWetGain: GainNode | null = null;
  private wideWetGain: GainNode | null = null;
  private reverbHpFilter: BiquadFilterNode | null = null;
  private reverbToneFilter: BiquadFilterNode | null = null;
  private echoBusIn: GainNode | null = null;
  private dryBusTap: GainNode | null = null;

  // Live level meters (0..1)
  private dryAnalyser: AnalyserNode | null = null;
  private reverbAnalyser: AnalyserNode | null = null;
  private echoAnalyser: AnalyserNode | null = null;
  private readonly meterBuf = new Float32Array(256);
  public dryMeter = 0;
  public reverbMeter = 0;
  public echoMeter = 0;

  private activeEchoCount = 0;
  private latestSpace: AcousticSpaceSnapshot | null = null;

  public soloReverb: 'both' | 'tight' | 'wide' = 'both';
  public activeTightMix = 0;
  public activeWideMix = 0;
  public tightIrInfo = 'none';
  public wideIrInfo = 'none';

  private manifest: Record<string, string[]> = {};
  private buffers = new Map<string, AudioBuffer[]>(); // folderName -> AudioBuffer[]
  private lastVariantIdx = new Map<string, number>();
  private lastTriggerTime = new Map<string, number>();
  private activeVoices: ActiveVoice[] = [];

  // Layered gunshots (GunLayers): found once per weapon, forgotten when the files reload
  private gunLayers = new Map<string, GunLayers | null>();
  private lastShotAt = -Infinity; // audio-clock time the last layered shot was scheduled
  private lastShotWeapon = '';
  private lastShotDelayed = false;
  private openTails: { gain: GainNode; src: AudioBufferSourceNode }[] = [];

  // Continuous loop nodes
  // Loops that follow where the player is (setPlace): the ambience bed outdoors, the portal's hum
  // from the breach inside the Reliquary, the menu music on the main menu
  private readonly ambience: PlaceLoop = newPlaceLoop('loop:ambience', false);
  private readonly portalHum: PlaceLoop = newPlaceLoop('loop:portal_hum', true);
  private readonly menuMusic: PlaceLoop = newPlaceLoop('loop:menu_music', false);
  private readonly placeLoops: PlaceLoop[] = [this.ambience, this.portalHum, this.menuMusic];
  private beaconSrc: AudioBufferSourceNode | null = null;
  private beaconGain: GainNode | null = null;
  private beaconPanner: PannerNode | null = null;
  private beaconFilter: BiquadFilterNode | null = null;
  private wheelVoices: WheelLoopVoice[] = [];
  private loopsStarted = false;

  private readonly userVolumes = { master: 1, sfx: 1, music: 1 };

  // Ducking state
  private duckLevel = 1.0;
  private wasInGas = false;

  // Debug & perf telemetry
  public readonly eventLog: DebugEventLogEntry[] = [];
  public lastCpuMs = 0;
  public loadedFolderCount = 0;
  public loadedClipCount = 0;

  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private unsubs: Array<() => void> = [];

  constructor(config: AudioSystemConfig) {
    this.config = config;
    this.bindEvents();
  }

  public get activeVoiceCount(): number {
    let count = this.activeVoices.length + this.activeEchoCount;
    for (const l of this.placeLoops) if (l.src) count++;
    if (this.beaconSrc) count++;
    for (const w of this.wheelVoices) if (w.active && w.source) count++;
    return count;
  }

  /** Lazily initializes or resumes AudioContext on the first user gesture. */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);

      this.duckGain = this.ctx.createGain();
      this.duckGain.gain.value = 1.0;

      // Two shared convolution reverbs (Tight / Wide) with pre-delay, HP/LP return chain, and meters
      this.reverbBusIn = this.ctx.createGain();
      this.reverbBusIn.gain.value = 1.0;
      this.reverbPreDelay = this.ctx.createDelay(0.12);
      this.reverbPreDelay.delayTime.value = Math.max(0, Math.min(0.08, this.config.reverbPreDelayMs / 1000));
      this.tightReverb = this.ctx.createConvolver();
      this.wideReverb = this.ctx.createConvolver();
      this.tightWetGain = this.ctx.createGain();
      this.wideWetGain = this.ctx.createGain();
      this.tightWetGain.gain.value = 0;
      this.wideWetGain.gain.value = 0;
      this.reverbHpFilter = this.ctx.createBiquadFilter();
      this.reverbHpFilter.type = 'highpass';
      this.reverbHpFilter.frequency.value = this.config.reverbHpHz;
      this.reverbToneFilter = this.ctx.createBiquadFilter();
      this.reverbToneFilter.type = 'lowpass';
      this.reverbToneFilter.frequency.value = this.config.reverbLpHz;

      this.reverbAnalyser = this.ctx.createAnalyser();
      this.reverbAnalyser.fftSize = 256;
      this.dryAnalyser = this.ctx.createAnalyser();
      this.dryAnalyser.fftSize = 256;
      this.echoAnalyser = this.ctx.createAnalyser();
      this.echoAnalyser.fftSize = 256;

      this.dryBusTap = this.ctx.createGain();
      this.dryBusTap.gain.value = 1.0;
      this.dryBusTap.connect(this.dryAnalyser);

      this.echoBusIn = this.ctx.createGain();
      this.echoBusIn.gain.value = 1.0;
      this.echoBusIn.connect(this.echoAnalyser);

      this.reverbBusIn.connect(this.reverbPreDelay);
      this.reverbPreDelay.connect(this.tightReverb);
      this.reverbPreDelay.connect(this.wideReverb);
      this.tightReverb.connect(this.tightWetGain);
      this.wideReverb.connect(this.wideWetGain);
      this.tightWetGain.connect(this.reverbHpFilter);
      this.wideWetGain.connect(this.reverbHpFilter);
      this.reverbHpFilter.connect(this.reverbToneFilter);
      this.reverbToneFilter.connect(this.reverbAnalyser);
      this.reverbAnalyser.connect(this.masterGain);

      for (const bus of AUDIO_BUS_IDS) {
        if (bus === 'master') continue;
        const g = this.ctx.createGain();
        if (bus === 'ambience') {
          g.connect(this.duckGain);
          this.duckGain.connect(this.masterGain);
        } else {
          g.connect(this.masterGain);
        }
        this.busGains.set(bus, g);
      }
      const sfxBus = this.busGains.get('sfx');
      if (sfxBus) {
        this.echoBusIn.connect(sfxBus);
      }

      this.applyBusVolumes();
      void this.reloadManifestAndBuffers();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  /** Player volume sliders (0..1), multiplied on top of the tuned bus mix from the Sound Studio. */
  public setUserVolumes(master: number, sfx: number, music: number): void {
    this.userVolumes.master = master;
    this.userVolumes.sfx = sfx;
    this.userVolumes.music = music;
    this.applyBusVolumes();
  }

  public applyBusVolumes(): void {
    if (!this.ctx || !this.masterGain) return;
    const anySolo = AUDIO_BUS_IDS.some((id) => id !== 'master' && this.config.buses[id].solo);
    const masterMuted = this.config.buses.master.muted;
    this.masterGain.gain.setTargetAtTime(masterMuted ? 0 : this.config.buses.master.volume * this.userVolumes.master, this.ctx.currentTime, 0.015);

    // Reverb sends tap voices before their bus, so the wet path needs the SFX slider too
    this.reverbBusIn?.gain.setTargetAtTime(this.userVolumes.sfx, this.ctx.currentTime, 0.015);

    for (const id of AUDIO_BUS_IDS) {
      if (id === 'master') continue;
      const node = this.busGains.get(id);
      if (!node) continue;
      const b = this.config.buses[id];
      const audible = !b.muted && (!anySolo || b.solo);
      const user = id === 'music' || id === 'ambience' ? this.userVolumes.music : this.userVolumes.sfx;
      node.gain.setTargetAtTime(audible ? b.volume * user : 0, this.ctx.currentTime, 0.015);
    }
  }

  public applyPanningModel(): void {
    const model = this.config.panningModel;
    for (const v of this.activeVoices) {
      if (v.panner) v.panner.panningModel = model;
    }
    if (this.beaconPanner) this.beaconPanner.panningModel = model;
    for (const w of this.wheelVoices) {
      w.panner.panningModel = model;
    }
  }

  /** Fetches `GET /__audio-manifest` and reloads all discovered audio files with zero rebuild. */
  public async reloadManifestAndBuffers(): Promise<string> {
    try {
      const res = await fetch(`/__audio-manifest?t=${Date.now()}`);
      if (!res.ok) return 'Manifest unavailable';
      const data = (await res.json()) as { folders?: Record<string, string[]> };
      this.manifest = data.folders ?? {};
    } catch {
      return 'No manifest (static build)';
    }

    if (!this.ctx) {
      this.loadedFolderCount = Object.keys(this.manifest).length;
      return `Found ${this.loadedFolderCount} folders (click game to unlock audio)`;
    }

    const nextBuffers = new Map<string, AudioBuffer[]>();
    let clipTotal = 0;

    const ctx = this.ctx;
    const loadClip = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const resp = await fetch(`${encodeURI(url)}?t=${Date.now()}`);
        if (resp.ok) return await ctx.decodeAudioData(await resp.arrayBuffer());
        console.warn(`[Audio] HTTP ${resp.status} loading ${url}`);
      } catch (err) {
        console.warn(`[Audio] Failed to decode ${url}:`, err);
      }
      return null;
    };
    await Promise.all(
      Object.entries(this.manifest).map(async ([folder, urls]) => {
        const list = (await Promise.all(urls.map(loadClip))).filter((b): b is AudioBuffer => b !== null);
        clipTotal += list.length;
        if (list.length > 0) nextBuffers.set(folder, list);
      })
    );

    this.buffers = nextBuffers;
    this.gunLayers.clear();
    this.loadedFolderCount = nextBuffers.size;
    this.loadedClipCount = clipTotal;

    // Bind impulse responses to the two shared convolution reverbs if provided & log full metadata
    const tightIr = this.buffers.get('ir_tight')?.[0];
    const wideIr = this.buffers.get('ir_wide')?.[0];
    const tightFile = this.manifest['ir_tight']?.[0] ?? 'none';
    const wideFile = this.manifest['ir_wide']?.[0] ?? 'none';

    if (this.tightReverb && tightIr) {
      this.tightReverb.buffer = tightIr;
      this.tightIrInfo = `${tightFile.split('/').pop()} · ${tightIr.duration.toFixed(2)}s · ${tightIr.numberOfChannels}ch · ${tightIr.sampleRate}Hz`;
      console.info(`[Audio IR] Tight loaded: ${this.tightIrInfo}`);
    } else {
      this.tightIrInfo = 'none';
      console.info('[Audio IR] Tight: none found in public/audio/ir_tight/');
    }

    if (this.wideReverb && wideIr) {
      this.wideReverb.buffer = wideIr;
      this.wideIrInfo = `${wideFile.split('/').pop()} · ${wideIr.duration.toFixed(2)}s · ${wideIr.numberOfChannels}ch · ${wideIr.sampleRate}Hz`;
      console.info(`[Audio IR] Wide loaded: ${this.wideIrInfo}`);
    } else {
      this.wideIrInfo = 'none';
      console.info('[Audio IR] Wide: none found in public/audio/ir_wide/');
    }

    this.restartLoops();
    return `Loaded ${clipTotal} clips in ${nextBuffers.size} folders`;
  }

  private restartLoops(): void {
    this.stopLoops();
    if (!this.ctx) return;

    // 1. The ambience bed, portal hum and menu music start in syncPlaceLoop(), from where the player is

    // 2. Beacon drone (3D loop anchored at Obelisk)
    const bFolder = eventToFolder('loop:beacon_drone');
    const bClips = this.buffers.get(bFolder);
    if (bClips && bClips.length > 0) {
      const cfg = this.config.events['loop:beacon_drone'];
      const busNode = this.busGains.get(cfg?.bus ?? 'ambience');
      if (busNode) {
        const src = this.ctx.createBufferSource();
        src.buffer = bClips[0];
        src.loop = true;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 18000;
        const panner = this.ctx.createPanner();
        panner.panningModel = this.config.panningModel;
        panner.distanceModel = cfg?.falloff ?? 'exponential';
        panner.refDistance = cfg?.minDist ?? 28;
        panner.maxDistance = cfg?.maxDist ?? 260;
        const g = this.ctx.createGain();
        g.gain.value = cfg?.volume ?? 0.7;
        src.connect(filter);
        filter.connect(panner);
        panner.connect(g);
        g.connect(busNode);
        src.start();
        this.beaconSrc = src;
        this.beaconFilter = filter;
        this.beaconPanner = panner;
        this.beaconGain = g;
      }
    }

    // 3. Wheel hum pool (only nearest N wheels play their hum)
    this.ensureWheelLoopPool();
    this.loopsStarted = true;
  }

  private ensureWheelLoopPool(): void {
    if (!this.ctx) return;
    const cfg = this.config.events['loop:wheel_hum'];
    const clips = this.buffers.get(eventToFolder('loop:wheel_hum'));
    const desired = Math.max(0, Math.min(12, Math.round(this.config.wheelHumMaxVoices)));
    const busNode = this.busGains.get(cfg?.bus ?? 'enemies');
    if (!clips || clips.length === 0 || !busNode) return;

    while (this.wheelVoices.length < desired) {
      const src = this.ctx.createBufferSource();
      src.buffer = clips[this.wheelVoices.length % clips.length];
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 14000;
      const panner = this.ctx.createPanner();
      panner.panningModel = this.config.panningModel;
      panner.distanceModel = cfg?.falloff ?? 'inverse';
      panner.refDistance = cfg?.minDist ?? 4;
      panner.maxDistance = cfg?.maxDist ?? 65;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(panner);
      panner.connect(gain);
      gain.connect(busNode);
      src.start(0, Math.random() * src.buffer.duration);
      this.wheelVoices.push({ source: src, gain, panner, filter, active: false });
    }
  }

  /**
   * Says where the player is. Outdoors (past the breach) starts the ambience bed from its first second,
   * a portal position plays the portal's hum from there, and the main menu plays the menu music.
   * Each fades out when it no longer applies. Called every frame: it only stores values, and the loops
   * follow in update().
   */
  public setPlace(outdoors: boolean, portal: Vec3Like | null, mainMenu: boolean): void {
    this.ambience.want = outdoors;
    this.portalHum.want = portal !== null;
    if (portal) {
      this.portalHum.x = portal.x;
      this.portalHum.y = portal.y;
      this.portalHum.z = portal.z;
    }
    this.menuMusic.want = mainMenu;
  }

  /** Starts a place loop from its top at zero gain, or fades it out, and keeps its gain and position. */
  private syncPlaceLoop(l: PlaceLoop, now: number): void {
    if (!this.ctx) return;
    const cfg = this.config.events[l.id];
    if (l.want && !l.src) {
      const clips = this.buffers.get(eventToFolder(l.id));
      const bus = this.busGains.get(cfg?.bus ?? 'ambience');
      if (!clips || clips.length === 0 || !bus) return;
      const src = this.ctx.createBufferSource();
      src.buffer = clips[0];
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      if (l.spatial) {
        const panner = this.ctx.createPanner();
        panner.panningModel = this.config.panningModel;
        panner.distanceModel = cfg?.falloff ?? 'inverse';
        panner.refDistance = cfg?.minDist ?? 6;
        panner.maxDistance = cfg?.maxDist ?? 60;
        src.connect(panner);
        panner.connect(gain);
        l.panner = panner;
      } else {
        src.connect(gain);
      }
      gain.connect(bus);
      src.start();
      l.src = src;
      l.gain = gain;
    } else if (!l.want && l.src) {
      if (l.gain) {
        l.gain.gain.cancelScheduledValues(now);
        l.gain.gain.setTargetAtTime(0, now, PLACE_FADE_OUT);
      }
      try { l.src.stop(now + PLACE_FADE_OUT * 6); } catch { /* ignore */ }
      l.src = null;
      l.gain = null;
      l.panner = null;
      return;
    }
    if (!l.gain) return;
    if (l.panner) {
      l.panner.positionX.setValueAtTime(l.x, now);
      l.panner.positionY.setValueAtTime(l.y, now);
      l.panner.positionZ.setValueAtTime(l.z, now);
    }
    l.gain.gain.setTargetAtTime(cfg?.volume ?? 0.6, now, PLACE_FADE_IN);
  }

  private stopLoops(): void {
    for (const l of this.placeLoops) {
      try { l.src?.stop(); } catch { /* ignore */ }
      l.src = null;
      l.gain = null;
      l.panner = null;
    }
    try { this.beaconSrc?.stop(); } catch { /* ignore */ }
    this.beaconSrc = null;
    this.beaconGain = null;
    this.beaconPanner = null;
    this.beaconFilter = null;
    for (const w of this.wheelVoices) {
      try { w.source?.stop(); } catch { /* ignore */ }
    }
    this.wheelVoices = [];
    this.loopsStarted = false;
  }

  private bindEvents(): void {
    this.unsubs.push(audioBus.on('player:foley', (p) => this.playEvent(p.sound, p.position)));
    for (const ev of ALL_AUDIO_EVENTS) {
      const unsub = audioBus.on(ev, (payload) => {
        const p = payload as { position?: Vec3Like; origin?: Vec3Like; pitch?: number; weapon?: string; interval?: number; phase?: string; slam?: boolean; active?: boolean; inside?: boolean };
        const pos = p?.position ?? p?.origin;
        if (ev === 'player:fire') {
          this.triggerWeaponDuck();
          this.playLayeredShot(pos, 0, p.weapon, p.interval ?? 0);
          return;
        }
        if (ev === 'player:gas') {
          // Fired on every small change: only stepping into the gas makes a sound
          if (p.inside && !this.wasInGas) this.playEvent(ev, pos);
          this.wasInGas = p.inside === true;
          return;
        }
        if (ev === 'player:slide' && !p.active) return;
        let id: string = ev;
        if (ev === 'player:reload' && p.phase === 'end') id = 'player:reload_end';
        else if (ev === 'player:land' && p.slam) id = 'player:slam';
        this.playEvent(id, pos, p?.pitch);
      });
      this.unsubs.push(unsub);
    }
  }

  /**
   * Plays a gunshot split into `shot_close` (dry, light reverb send) and
   * `shot_report` (distant body, heavy reverb send + reused for slapback echoes).
   * For distant/enemy/other-player shots (`distance > 0`), balance shifts from close -> report.
   */
  public playLayeredShot(pos: Vec3Like | undefined, distance = 0, weapon = '', interval = 0): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const distT = Math.max(0, Math.min(1, distance / 85));
    const closeScale = (1 - distT) * (1 - distT);
    const reportScale = 0.55 + distT * 0.45;

    // A gun with layer folders builds each shot from them (GunLayers)
    const layers = weapon ? this.getGunLayers(weapon) : null;
    if (layers) {
      this.playGunLayers(layers, pos, distance, weapon, interval, closeScale, reportScale);
      this.playShotEchoes();
      return;
    }

    // A gun with its own folder, `player_fire_<weapon id>`, uses that. The rest share `player_fire`
    const own = `player_fire_${weapon}`;

    // 1. Close layer (independent dry level & light reverb send)
    if (closeScale > 0.02) {
      this.playLayerWithSend(
        'shot:close',
        [own, 'shot_close', 'player_fire'],
        pos,
        closeScale,
        this.config.closeDry,
        this.config.closeReverbSend,
        distance > 1
      );
    }

    // 2. Report layer (independent dry level & heavy reverb send -> convolved with Tight/Wide IRs)
    this.playLayerWithSend(
      'shot:report',
      [own, 'shot_report', 'shot_close', 'player_fire'],
      pos,
      reportScale,
      this.config.reportDry,
      this.config.reportReverbSend,
      distance > 1
    );

    // 3. Echoes reuse shot_report
    this.playShotEchoes();
  }

  /** The layer folders of a gun, or null if it has none. */
  private getGunLayers(weapon: string): GunLayers | null {
    const known = this.gunLayers.get(weapon);
    if (known !== undefined) return known;
    const prefix = `player_fire_${weapon}_`;
    const found: GunLayers = { heads: [], tails: [], folders: [] };
    for (const [folder, clips] of this.buffers) {
      if (!folder.startsWith(prefix) || clips.length === 0) continue;
      (folder.endsWith('_tail') ? found.tails : found.heads).push(clips);
      found.folders.push(folder.slice(prefix.length));
    }
    const result = found.heads.length + found.tails.length > 0 ? found : null;
    this.gunLayers.set(weapon, result);
    return result;
  }

  /** Picks a file from a layer, never the one it played last time. */
  private pickClip(key: string, clips: AudioBuffer[]): AudioBuffer {
    let idx = 0;
    if (clips.length > 1) {
      const prev = this.lastVariantIdx.get(key) ?? -1;
      idx = Math.floor(Math.random() * clips.length);
      if (idx === prev) idx = (idx + 1 + Math.floor(Math.random() * (clips.length - 1))) % clips.length;
    }
    this.lastVariantIdx.set(key, idx);
    return clips[idx];
  }

  /**
   * One shot of a gun with layer folders. Each layer gets its own file and pitch. In automatic fire,
   * shots after the first keep the gun's exact rhythm on the audio clock (`shotSteadyMs` late at most),
   * and the last shot's tails fade out over `tailChokeMs` as this one starts.
   */
  private playGunLayers(
    layers: GunLayers,
    pos: Vec3Like | undefined,
    distance: number,
    weapon: string,
    interval: number,
    closeScale: number,
    reportScale: number
  ): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const steady = Math.max(0, this.config.shotSteadyMs) / 1000;
    let when = now;
    const inBurst = interval > 0 && weapon === this.lastShotWeapon && now - this.lastShotAt < interval * 1.5 + steady;
    if (inBurst && steady > 0) {
      const due = this.lastShotAt + interval + (this.lastShotDelayed ? 0 : steady);
      when = Math.max(now, Math.min(now + steady, due));
    }
    this.lastShotDelayed = when > now + 0.001;
    this.lastShotAt = when;
    this.lastShotWeapon = weapon;

    // The last shot's tails make room for this one
    const choke = Math.max(0.005, this.config.tailChokeMs / 1000);
    for (const t of this.openTails) {
      t.gain.gain.setTargetAtTime(0, when, choke / 3);
      try { t.src.stop(when + choke * 2); } catch { /* already ended */ }
    }
    this.openTails.length = 0;

    const pitchRand = this.config.events['shot:close']?.pitchRand ?? 0;
    const picks: ShotPick[] = [];
    const add = (group: AudioBuffer[][], tail: boolean, key: number) => {
      for (let i = 0; i < group.length; i++) {
        const jitter = pitchRand > 0 ? (Math.random() * 2 - 1) * pitchRand : 0;
        picks.push({ buffer: this.pickClip(`${weapon}#${key + i}`, group[i]), rate: Math.max(0.25, 1 + jitter), tail });
      }
    };
    add(layers.heads, false, 0);
    add(layers.tails, true, layers.heads.length);

    if (closeScale > 0.02) {
      this.playPicksWithSend('shot:close', picks, when, pos, closeScale, this.config.closeDry, this.config.closeReverbSend, distance > 1);
    }
    this.playPicksWithSend('shot:report', picks, when, pos, reportScale, this.config.reportDry, this.config.reportReverbSend, distance > 1);
  }

  private playLayerWithSend(
    eventId: string,
    folderPriority: string[],
    pos: Vec3Like | undefined,
    gainScale: number,
    dryLevel: number,
    reverbSend: number,
    forceSpatial: boolean
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const cfg = this.config.events[eventId];
    if (!cfg) return;

    let chosenFolder = folderPriority[0];
    let clips: AudioBuffer[] | undefined;
    for (const f of folderPriority) {
      const c = this.buffers.get(f);
      if (c && c.length > 0) {
        chosenFolder = f;
        clips = c;
        break;
      }
    }
    if (!clips || clips.length === 0) {
      this.logEvent(eventId, 'empty');
      return;
    }
    const pitchJitter = cfg.pitchRand > 0 ? (Math.random() * 2 - 1) * cfg.pitchRand : 0;
    const pick: ShotPick = { buffer: this.pickClip(chosenFolder, clips), rate: Math.max(0.25, 1 + pitchJitter), tail: false };
    this.playPicksWithSend(eventId, [pick], this.ctx.currentTime, pos, gainScale, dryLevel, reverbSend, forceSpatial);
  }

  /**
   * Plays the files of one shot layer together at `when`, through one dry path and one reverb send.
   * Tail picks get their own gain, kept in `openTails` for the next shot to fade.
   */
  private playPicksWithSend(
    eventId: string,
    picks: ShotPick[],
    when: number,
    pos: Vec3Like | undefined,
    gainScale: number,
    dryLevel: number,
    reverbSend: number,
    forceSpatial: boolean
  ): void {
    if (!this.ctx || picks.length === 0) return;
    const cfg = this.config.events[eventId];
    if (!cfg) return;
    const busNode = this.busGains.get(cfg.bus);
    if (!busNode) return;

    const gain = this.ctx.createGain();
    const volJitter = cfg.volRand > 0 ? (Math.random() * 2 - 1) * cfg.volRand : 0;
    const baseLayerGain = Math.max(0, cfg.volume * gainScale * (1 + volJitter));
    gain.gain.value = baseLayerGain * Math.max(0, dryLevel);

    // Every file of the shot meets here, before the shared filter, panner and sends
    const mix = this.ctx.createGain();
    let tail: AudioNode = mix;
    let panner: PannerNode | null = null;
    let filter: BiquadFilterNode | null = null;

    if ((cfg.spatial || forceSpatial) && pos) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const dist = this.ctx.listener.positionX
        ? Math.hypot(
            pos.x - this.ctx.listener.positionX.value,
            pos.y - this.ctx.listener.positionY.value,
            pos.z - this.ctx.listener.positionZ.value
          )
        : 0;
      const t = Math.max(0, Math.min(1, (dist - cfg.minDist) / Math.max(1, cfg.maxDist - cfg.minDist)));
      filter.frequency.value = Math.max(420, 20000 * Math.pow(0.04, t * cfg.lowpassWithDist));

      panner = this.ctx.createPanner();
      panner.panningModel = this.config.panningModel;
      panner.distanceModel = cfg.falloff;
      panner.refDistance = cfg.minDist;
      panner.maxDistance = cfg.maxDist;
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y;
      panner.positionZ.value = pos.z;

      tail.connect(filter);
      filter.connect(panner);
      tail = panner;
    }

    tail.connect(gain);
    gain.connect(busNode);
    if (this.dryBusTap) gain.connect(this.dryBusTap);

    // Independent reverb send (unaffected by dry level slider!)
    if (reverbSend > 0.001 && this.reverbBusIn && (this.tightReverb?.buffer || this.wideReverb?.buffer)) {
      const sendGain = this.ctx.createGain();
      sendGain.gain.value = baseLayerGain * reverbSend;
      tail.connect(sendGain);
      sendGain.connect(this.reverbBusIn);
    }

    for (const pick of picks) {
      const src = this.ctx.createBufferSource();
      src.buffer = pick.buffer;
      src.playbackRate.value = pick.rate;
      if (pick.tail) {
        const tailGain = this.ctx.createGain();
        src.connect(tailGain);
        tailGain.connect(mix);
        this.openTails.push({ gain: tailGain, src });
      } else {
        src.connect(mix);
      }
      const voice: ActiveVoice = { id: eventId, priority: cfg.priority, startTime: when, source: src, gain, panner, filter };
      this.activeVoices.push(voice);
      src.onended = () => {
        const i = this.activeVoices.indexOf(voice);
        if (i !== -1) this.activeVoices.splice(i, 1);
      };
      src.start(when);
    }
    this.logEvent(eventId, 'played', picks.length > 1 ? `${picks.length} layers` : undefined);
  }

  /** Plays up to `echoCount` delayed, filtered, directional slapback echoes reusing `shot_report`. */
  private playShotEchoes(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.latestSpace) return;
    const count = Math.max(0, Math.min(4, Math.round(this.config.echoCount)));
    if (count === 0 || this.config.echoVolume <= 0.001) return;

    const echoClips = this.buffers.get('shot_report') ?? this.buffers.get('shot_close') ?? this.buffers.get('player_fire');
    if (!echoClips || echoClips.length === 0) return;
    const busNode = this.busGains.get(this.config.events['shot:report']?.bus ?? 'sfx');
    if (!busNode) return;

    const hits = this.latestSpace.echoHits;
    const speed = Math.max(300, Math.min(400, this.config.speedOfSound));
    const maxDist = Math.max(40, this.config.maxEchoDist);
    const layerVol = (this.config.events['shot:report']?.volume ?? 0.78) * this.config.echoVolume;

    for (let i = 0; i < Math.min(count, hits.length); i++) {
      if (this.activeEchoCount >= MAX_OVERLAPPING_ECHOES) break;
      const h = hits[i];
      if (h.distance > maxDist || h.distance < 4) continue;

      const treeD = this.latestSpace.treeDensity ?? 0;
      const delaySec = Math.min(2.2, (h.distance / speed) * (1 - treeD * 0.18));
      const distNorm = Math.max(0, Math.min(1, h.distance / maxDist));
      const gainVal = layerVol * h.strength * (1 - distNorm * 0.68);
      if (gainVal <= 0.01) continue;

      const src = this.ctx.createBufferSource();
      src.buffer = echoClips[Math.floor(Math.random() * echoClips.length)];
      src.playbackRate.value = 0.94 + Math.random() * 0.1;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const darkFactor = Math.min(1.3, distNorm * this.config.echoFiltering + treeD * 0.45);
      const cutoff = 16000 * Math.pow(0.055, darkFactor);
      filter.frequency.value = Math.max(380, cutoff);

      const panner = this.ctx.createPanner();
      panner.panningModel = this.config.panningModel;
      panner.distanceModel = 'linear';
      panner.refDistance = 12;
      panner.maxDistance = maxDist + 60;
      panner.positionX.value = h.hitX;
      panner.positionY.value = h.hitY;
      panner.positionZ.value = h.hitZ;

      const g = this.ctx.createGain();
      g.gain.value = gainVal;

      src.connect(filter);
      filter.connect(panner);
      panner.connect(g);
      if (this.echoBusIn) g.connect(this.echoBusIn);
      else g.connect(busNode);
      if (this.reverbBusIn && (this.tightReverb?.buffer || this.wideReverb?.buffer)) {
        g.connect(this.reverbBusIn);
      }

      this.activeEchoCount++;
      src.onended = () => {
        this.activeEchoCount = Math.max(0, this.activeEchoCount - 1);
      };
      src.start(this.ctx.currentTime + delaySec);
    }
  }

  private triggerWeaponDuck(): void {
    this.duckLevel = Math.max(0.05, 1.0 - this.config.weaponDuckAmount);
  }

  private logEvent(event: string, status: DebugEventLogEntry['status'], variant?: string): void {
    this.eventLog.unshift({ time: performance.now(), event, status, variant });
    if (this.eventLog.length > 14) this.eventLog.pop();
  }

  /** Plays a one-shot event folder (missing folders fail silently). */
  public playEvent(eventId: string, pos?: Vec3Like, pitch = 1): void {
    const cfg: EventSoundConfig | undefined = this.config.events[eventId];
    if (!cfg) return;

    const nowMs = performance.now();
    const lastMs = this.lastTriggerTime.get(eventId) ?? -Infinity;
    if (cfg.cooldown > 0 && nowMs - lastMs < cfg.cooldown * 1000) {
      this.logEvent(eventId, 'cooldown');
      return;
    }

    const folder = eventToFolder(eventId);
    const clips = this.buffers.get(folder);
    if (!this.ctx || this.ctx.state !== 'running') {
      this.logEvent(eventId, 'muted', 'ctx');
      return;
    }
    if (!clips || clips.length === 0) {
      this.logEvent(eventId, 'empty');
      return;
    }

    const busNode = this.busGains.get(cfg.bus);
    if (!busNode) return;

    // Enforce max voices with priority voice stealing
    const sameEventVoices = this.activeVoices.filter((v) => v.id === eventId);
    if (sameEventVoices.length >= Math.max(1, cfg.maxVoices)) {
      sameEventVoices.sort((a, b) => a.priority - b.priority || a.startTime - b.startTime);
      const victim = sameEventVoices[0];
      if (victim.priority > cfg.priority) return;
      try { victim.source.stop(); } catch { /* ignore */ }
      this.activeVoices = this.activeVoices.filter((v) => v !== victim);
    }

    // Random variation without repeating the previous index
    let idx = 0;
    if (clips.length > 1) {
      const prev = this.lastVariantIdx.get(folder) ?? -1;
      idx = Math.floor(Math.random() * clips.length);
      if (idx === prev) idx = (idx + 1 + Math.floor(Math.random() * (clips.length - 1))) % clips.length;
    }
    this.lastVariantIdx.set(folder, idx);
    this.lastTriggerTime.set(eventId, nowMs);

    const src = this.ctx.createBufferSource();
    src.buffer = clips[idx];
    const pitchJitter = cfg.pitchRand > 0 ? (Math.random() * 2 - 1) * cfg.pitchRand : 0;
    src.playbackRate.value = Math.max(0.25, pitch * (1 + pitchJitter));

    const gain = this.ctx.createGain();
    const volJitter = cfg.volRand > 0 ? (Math.random() * 2 - 1) * cfg.volRand : 0;
    gain.gain.value = Math.max(0, cfg.volume * (1 + volJitter));

    let panner: PannerNode | null = null;
    let filter: BiquadFilterNode | null = null;
    let tail: AudioNode = src;

    if (cfg.spatial && pos) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const dist = this.ctx.listener.positionX
        ? Math.hypot(
            pos.x - this.ctx.listener.positionX.value,
            pos.y - this.ctx.listener.positionY.value,
            pos.z - this.ctx.listener.positionZ.value
          )
        : cfg.minDist;
      const t = Math.max(0, Math.min(1, (dist - cfg.minDist) / Math.max(1, cfg.maxDist - cfg.minDist)));
      const cutoff = 20000 * Math.pow(0.035, t * cfg.lowpassWithDist);
      filter.frequency.value = Math.max(400, cutoff);

      panner = this.ctx.createPanner();
      panner.panningModel = this.config.panningModel;
      panner.distanceModel = cfg.falloff;
      panner.refDistance = cfg.minDist;
      panner.maxDistance = cfg.maxDist;
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y;
      panner.positionZ.value = pos.z;

      tail.connect(filter);
      filter.connect(panner);
      tail = panner;
    }

    tail.connect(gain);
    gain.connect(busNode);

    // Route impacts and enemy sounds into the two shared convolution reverbs
    const sendsToReverb =
      eventId === 'player:impact' ||
      eventId.startsWith('enemy:');
    if (sendsToReverb && this.reverbBusIn && (this.tightReverb?.buffer || this.wideReverb?.buffer)) {
      gain.connect(this.reverbBusIn);
    }

    const voice: ActiveVoice = {
      id: eventId,
      priority: cfg.priority,
      startTime: this.ctx.currentTime,
      source: src,
      gain,
      panner,
      filter,
    };
    this.activeVoices.push(voice);
    src.onended = () => {
      const i = this.activeVoices.indexOf(voice);
      if (i !== -1) this.activeVoices.splice(i, 1);
    };
    src.start();
    this.logEvent(eventId, 'played', `#${idx + 1}`);
  }

  /** Updates camera AudioListener, weapon ducking, Obelisk drone, and nearest wheel hums. */
  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    obeliskPos: THREE.Vector3,
    nearestWheels: WheelAudioSource[],
    space?: AcousticSpaceSnapshot
  ): void {
    const t0 = performance.now();
    this.latestSpace = space ?? null;
    if (!this.ctx || this.ctx.state !== 'running') {
      this.lastCpuMs = 0;
      return;
    }

    const now = this.ctx.currentTime;
    const listener = this.ctx.listener;

    // Crossfade shared Tight/Wide convolution reverbs with separate return levels, pre-delay, HP & LP
    if (this.reverbPreDelay) {
      this.reverbPreDelay.delayTime.setTargetAtTime(Math.max(0, Math.min(0.08, this.config.reverbPreDelayMs / 1000)), now, 0.02);
    }
    if (this.reverbHpFilter) {
      this.reverbHpFilter.frequency.setTargetAtTime(Math.max(20, Math.min(600, this.config.reverbHpHz)), now, 0.04);
    }
    if (space && this.tightWetGain && this.wideWetGain) {
      const enc = space.enclosure;
      const masterReturn = Math.max(0, Math.min(2.0, this.config.tailMix));
      const tRet = Math.max(0, Math.min(2.0, this.config.tightReturn));
      const wRet = Math.max(0, Math.min(2.0, this.config.wideReturn));
      const tGain = this.soloReverb === 'wide' ? 0 : this.soloReverb === 'tight' ? masterReturn * tRet : masterReturn * tRet * enc;
      const wGain = this.soloReverb === 'tight' ? 0 : this.soloReverb === 'wide' ? masterReturn * wRet : masterReturn * wRet * (1 - enc);
      this.activeTightMix = tGain;
      this.activeWideMix = wGain;
      this.tightWetGain.gain.setTargetAtTime(tGain, now, 0.06);
      this.wideWetGain.gain.setTargetAtTime(wGain, now, 0.06);

      // Reverb return LP slider darkened further by nearby tree density
      if (this.reverbToneFilter) {
        const baseLp = Math.max(1000, Math.min(18000, this.config.reverbLpHz));
        const treeCut = baseLp * Math.pow(0.28, space.treeDensity ?? 0);
        this.reverbToneFilter.frequency.setTargetAtTime(Math.max(600, treeCut), now, 0.08);
      }
    }

    // Update live peak meters for Dry, Reverb Return, and Echoes
    this.dryMeter = this.samplePeak(this.dryAnalyser, this.dryMeter);
    this.reverbMeter = this.samplePeak(this.reverbAnalyser, this.reverbMeter);
    this.echoMeter = this.samplePeak(this.echoAnalyser, this.echoMeter);

    // 1. Spatial listener follows camera
    camera.getWorldDirection(this.tmpFwd);
    this.tmpUp.copy(camera.up).applyQuaternion(camera.quaternion);
    if (listener.positionX) {
      listener.positionX.setValueAtTime(camera.position.x, now);
      listener.positionY.setValueAtTime(camera.position.y, now);
      listener.positionZ.setValueAtTime(camera.position.z, now);
      listener.forwardX.setValueAtTime(this.tmpFwd.x, now);
      listener.forwardY.setValueAtTime(this.tmpFwd.y, now);
      listener.forwardZ.setValueAtTime(this.tmpFwd.z, now);
      listener.upX.setValueAtTime(this.tmpUp.x, now);
      listener.upY.setValueAtTime(this.tmpUp.y, now);
      listener.upZ.setValueAtTime(this.tmpUp.z, now);
    }

    // 2. Smooth weapon-fire ducking recovery on ambience bus
    if (this.duckLevel < 1.0 && this.duckGain) {
      const rel = Math.max(0.05, this.config.weaponDuckRelease);
      this.duckLevel = Math.min(1.0, this.duckLevel + (dt / rel) * this.config.weaponDuckAmount);
      this.duckGain.gain.setTargetAtTime(this.duckLevel, now, 0.02);
    }

    // 3. Keep loop gains/positions synced
    if (this.loopsStarted) for (const l of this.placeLoops) this.syncPlaceLoop(l, now);
    if (this.beaconPanner && this.beaconGain && this.beaconFilter) {
      const cfg = this.config.events['loop:beacon_drone'];
      this.beaconPanner.positionX.setValueAtTime(obeliskPos.x, now);
      this.beaconPanner.positionY.setValueAtTime(obeliskPos.y + 40, now);
      this.beaconPanner.positionZ.setValueAtTime(obeliskPos.z, now);
      this.beaconGain.gain.setTargetAtTime(cfg?.volume ?? 0.7, now, 0.05);
      const dist = Math.hypot(camera.position.x - obeliskPos.x, camera.position.z - obeliskPos.z);
      const t = Math.max(0, Math.min(1, (dist - (cfg?.minDist ?? 28)) / Math.max(1, (cfg?.maxDist ?? 260) - (cfg?.minDist ?? 28))));
      this.beaconFilter.frequency.setTargetAtTime(Math.max(400, 20000 * Math.pow(0.04, t * (cfg?.lowpassWithDist ?? 0.55))), now, 0.06);
    }

    // 4. Nearest N wheels hum (pitch & volume follow spin speed)
    if (this.loopsStarted && this.wheelVoices.length > 0) {
      const cfg = this.config.events['loop:wheel_hum'];
      const baseVol = cfg?.volume ?? 0.45;
      for (let i = 0; i < this.wheelVoices.length; i++) {
        const v = this.wheelVoices[i];
        const w = nearestWheels[i];
        if (!w || !v.source) {
          v.active = false;
          v.gain.gain.setTargetAtTime(0, now, 0.08);
          continue;
        }
        v.active = true;
        v.panner.positionX.setValueAtTime(w.x, now);
        v.panner.positionY.setValueAtTime(w.y, now);
        v.panner.positionZ.setValueAtTime(w.z, now);
        const speedNorm = Math.min(3.5, Math.abs(w.spinSpeed));
        const targetPitch = 0.65 + speedNorm * 0.42;
        const targetVol = baseVol * Math.min(1.2, 0.15 + speedNorm * 0.45);
        v.source.playbackRate.setTargetAtTime(targetPitch, now, 0.06);
        v.gain.gain.setTargetAtTime(targetVol, now, 0.06);
        const dist = Math.sqrt(w.distSq);
        const t = Math.max(0, Math.min(1, (dist - (cfg?.minDist ?? 4)) / Math.max(1, (cfg?.maxDist ?? 65) - (cfg?.minDist ?? 4))));
        v.filter.frequency.setTargetAtTime(Math.max(400, 18000 * Math.pow(0.04, t * (cfg?.lowpassWithDist ?? 0.7))), now, 0.06);
      }
    }

    const ms = performance.now() - t0;
    this.lastCpuMs = this.lastCpuMs === 0 ? ms : this.lastCpuMs * 0.85 + ms * 0.15;
  }

  private samplePeak(node: AnalyserNode | null, prev: number): number {
    if (!node) return 0;
    node.getFloatTimeDomainData(this.meterBuf);
    let peak = 0;
    for (let i = 0; i < this.meterBuf.length; i++) {
      const a = Math.abs(this.meterBuf[i]);
      if (a > peak) peak = a;
    }
    return Math.max(peak, prev * 0.86);
  }

  public dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.stopLoops();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
