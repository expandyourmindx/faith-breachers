import { AudioEventName } from './events';

export type AudioBusId = 'master' | 'sfx' | 'enemies' | 'ambience' | 'music' | 'ui';
export type AudioFalloff = 'linear' | 'inverse' | 'exponential';
export type AudioPanningModel = 'equalpower' | 'HRTF';

export const AUDIO_BUS_IDS: AudioBusId[] = ['master', 'sfx', 'enemies', 'ambience', 'music', 'ui'];

export interface BusConfig {
  volume: number;
  muted: boolean;
  solo: boolean;
}

export interface EventSoundConfig {
  volume: number;
  pitchRand: number; // ± fraction (e.g. 0.08 = ±8%)
  volRand: number; // ± fraction (e.g. 0.1 = ±10%)
  bus: Exclude<AudioBusId, 'master'>;
  spatial: boolean; // true = 3D, false = 2D
  minDist: number;
  maxDist: number;
  falloff: AudioFalloff;
  lowpassWithDist: number; // 0..1 strength of distance low-pass filter
  maxVoices: number;
  priority: number; // 1 (lowest) .. 10 (highest)
  cooldown: number; // seconds between triggers
}

export interface AudioSystemConfig {
  panningModel: AudioPanningModel;
  weaponDuckAmount: number; // 0..1 (e.g. 0.55 ducks ambience down by 55%)
  weaponDuckRelease: number; // seconds
  wheelHumMaxVoices: number; // nearest N wheels play hum
  // Space acoustics & layered gunshots
  enclosureSensitivity: number;
  tailMix: number; // Reverb Return master wet gain (0..2.0, up to +6 dB)
  tightReturn: number; // Tight IR wet return gain (0..2.0)
  wideReturn: number; // Wide IR wet return gain (0..2.0)
  closeDry: number; // Dry level for shot_close (independent of send)
  reportDry: number; // Dry level for shot_report (independent of send)
  closeReverbSend: number; // small send from shot_close -> shared reverbs
  reportReverbSend: number; // heavy send from shot_report -> shared reverbs
  reverbPreDelayMs: number; // 0..80 ms
  reverbHpHz: number; // high-pass on reverb return (20..600 Hz)
  reverbLpHz: number; // low-pass on reverb return (1000..18000 Hz)
  echoCount: number; // 0..4 strongest surfaces
  echoVolume: number;
  echoFiltering: number; // 0..1 darkening with distance
  maxEchoDist: number; // meters (default 400)
  speedOfSound: number; // m/s clamped 300..400 (default 343)
  tailChokeMs: number; // layered guns: how fast the last shot's tail fades when the next fires
  shotSteadyMs: number; // layered guns: how late a shot in automatic fire may play to keep an even rhythm
  buses: Record<AudioBusId, BusConfig>;
  events: Record<string, EventSoundConfig>;
}

/**
 * Maps event names (`player:fire`) to filesystem-safe folder names
 * under `public/audio/` (`player_fire`) since Windows forbids `:`.
 */
export function eventToFolder(eventName: string): string {
  return eventName.replace(/:/g, '_');
}

export const ALL_AUDIO_EVENTS: AudioEventName[] = [
  'world:atmosphere',
  'world:seed',
  'player:biome',
  'player:gas',
  'player:step',
  'player:jump',
  'player:land',
  'player:dash',
  'player:slide',
  'player:fire',
  'player:shot',
  'player:impact',
  'player:reload',
  'player:melee',
  'player:damage',
  'player:death',
  'player:sprint_start',
  'player:sprint_stop',
  'player:stamina_low',
  'player:stamina_exhausted',
  'player:stamina_recovered',
  'airship:fire',
  'airship:impact',
  'artillery:flash',
  'enemy:patrol',
  'enemy:sighting',
  'enemy:alarm_spread',
  'enemy:hunt_start',
  'enemy:wheel_spawn',
  'enemy:windup',
  'enemy:lunge',
  'enemy:hit',
  'enemy:kill',
  'enemy:kill_wheel',
  'enemy:knockdown',
  'enemy:moan',
  'xp:pickup',
  'player:levelup',
  'player:swap',
  'player:shove',
  'power:gain',
  'power:last_rites',
  'power:hammerfall',
  'power:die_first',
  'power:faith',
  'power:fuel_lit',
  'relic:halo',
  'power:refill',
  'portal:cross',
  'title:cross',
  'title:charge',
  'title:exit',
  'poi:captured',
  'soul:rise',
  'soul:crate',
  'soul:obelisk',
  'slot:pull',
  'slot:win',
  'slot:jackpot',
  'slot:broke',
  'drop:fall',
  'drop:land',
  'gate:tear',
  'gate:tear_quiet',
  'wild:pop',
  'wild:bounce',
  'wild:retaliate',
  'wild:dash',
  'obelisk:awaken',
  'altar:start',
  'altar:lightning',
  'relic:pickup',
  'breach:open',
  'run:victory',
  'ui:click',
  'ui:pick',
];

export const ALL_AUDIO_LOOPS = [
  'loop:ambience',
  'loop:beacon_drone',
  'loop:wheel_hum',
  'loop:portal_hum',
  'loop:menu_music',
] as const;

/** Second sounds of an event, picked from its payload: magazine in, ground slam. */
export const ALL_EVENT_VARIANTS = ['player:reload_end', 'player:slam'] as const;

/** Handling sounds for the markers in gun animations. */
export const ALL_FOLEY = [
  'foley:mag_out', 'foley:mag_in', 'foley:bolt_back', 'foley:bolt_forward', 'foley:open', 'foley:close', 'foley:shell_in', 'foley:grab', 'foley:cloth',
] as const;

export const ALL_SHOT_LAYERS = [
  'shot:close',
  'shot:report',
] as const;

export const ALL_SOUND_IDS: string[] = [...ALL_AUDIO_EVENTS, ...ALL_EVENT_VARIANTS, ...ALL_FOLEY, ...ALL_SHOT_LAYERS, ...ALL_AUDIO_LOOPS];

function makeEventDefault(id: string): EventSoundConfig {
  const o = DEFAULT_OVERRIDES[id];
  return o ? { ...makeGroupDefault(id), ...o } : makeGroupDefault(id);
}

const FLAT = { pitchRand: 0, volRand: 0 };
const BIG_MOMENT: Partial<EventSoundConfig> = { ...FLAT, volume: 0.8, priority: 10, maxVoices: 2 };

/** Events that differ from the rest of their group. */
const DEFAULT_OVERRIDES: Record<string, Partial<EventSoundConfig>> = {
  // These come thick and fast in a crowd, so they stay short on voices and give way to the rest
  'enemy:hit': { volume: 0.6, cooldown: 0.05, priority: 4 },
  'enemy:kill': { volume: 0.75, minDist: 7, maxVoices: 6, cooldown: 0.05, priority: 5 },
  // Wheels appear 62-80 m away and must be heard from there
  'enemy:wheel_spawn': { volume: 1, minDist: 40, maxDist: 200, lowpassWithDist: 0.2, priority: 9, maxVoices: 3 },
  'enemy:kill_wheel': { volume: 1, minDist: 10, priority: 8 },
  'enemy:knockdown': { volume: 0.9, minDist: 10, priority: 7, maxVoices: 2 },
  'enemy:moan': { volume: 0.6, pitchRand: 0.18, minDist: 6, maxVoices: 3, priority: 3 },
  'xp:pickup': { ...FLAT, volume: 0.4, maxVoices: 6, cooldown: 0.03 },
  'player:levelup': BIG_MOMENT,
  'power:gain': BIG_MOMENT,
  'power:last_rites': { volume: 0.7, cooldown: 0.04, maxVoices: 4, priority: 8 },
  'power:hammerfall': { volume: 1, priority: 10, maxVoices: 2 },
  'power:die_first': { volume: 1, priority: 10, maxVoices: 3, spatial: true, minDist: 30, maxDist: 220 },
  'power:faith': { volume: 0.7, priority: 8, maxVoices: 3, cooldown: 0.05, spatial: true, minDist: 8, maxDist: 120 },
  'power:fuel_lit': { volume: 0.9, priority: 9, maxVoices: 2, spatial: true, minDist: 14, maxDist: 160 },
  'relic:halo': { volume: 1, priority: 10, maxVoices: 2 },
  'power:refill': { ...FLAT, volume: 0.9, priority: 9, maxVoices: 2 },
  'portal:cross': BIG_MOMENT,
  'title:cross': BIG_MOMENT,
  'title:charge': BIG_MOMENT,
  'title:exit': BIG_MOMENT,
  'poi:captured': BIG_MOMENT,
  // One per kill, so they stay short on voices as well
  'soul:rise': { volume: 0.4, pitchRand: 0.12, maxVoices: 4, cooldown: 0.05, priority: 4, spatial: true, minDist: 7, maxDist: 80 },
  'soul:crate': { volume: 0.7, pitchRand: 0.03, maxVoices: 5, cooldown: 0.04, priority: 6, spatial: true, minDist: 10, maxDist: 100 },
  'soul:obelisk': { volume: 0.7, pitchRand: 0.03, maxVoices: 4, cooldown: 0.06, priority: 6, spatial: true, minDist: 24, maxDist: 160 },
  'slot:pull': { volume: 0.7, pitchRand: 0.05, maxVoices: 2, cooldown: 0.05, priority: 6, spatial: true, minDist: 6, maxDist: 50 },
  'slot:win': { volume: 0.7, pitchRand: 0.02, maxVoices: 3, cooldown: 0.05, priority: 7, spatial: true, minDist: 8, maxDist: 60 },
  'slot:jackpot': { volume: 1, pitchRand: 0, maxVoices: 1, cooldown: 0.2, priority: 9, spatial: true, minDist: 14, maxDist: 120 },
  'slot:broke': { volume: 0.6, pitchRand: 0.04, maxVoices: 1, cooldown: 0.15, priority: 5, spatial: true, minDist: 6, maxDist: 40 },
  // Heard from far off: they say where the crates are
  'drop:fall': { volume: 0.6, pitchRand: 0.1, maxVoices: 4, cooldown: 0.05, priority: 6, spatial: true, minDist: 60, maxDist: 600, lowpassWithDist: 0.3 },
  'drop:land': { volume: 1, pitchRand: 0.1, maxVoices: 4, cooldown: 0.05, priority: 8, spatial: true, minDist: 60, maxDist: 700, lowpassWithDist: 0.4 },
  // Gates open 58-90 m away, often behind the player: the sound is the only warning
  'gate:tear': { volume: 0.9, pitchRand: 0.05, maxVoices: 2, cooldown: 0.05, priority: 9, bus: 'enemies', spatial: true, minDist: 36, maxDist: 220, lowpassWithDist: 0.2 },
  'gate:tear_quiet': { volume: 0.4, pitchRand: 0.08, maxVoices: 3, cooldown: 0.05, priority: 8, bus: 'enemies', spatial: true, minDist: 36, maxDist: 220, lowpassWithDist: 0.3 },
  // Many a second, so they stay short on voices
  'wild:pop': { volume: 0.55, pitchRand: 0.14, maxVoices: 5, cooldown: 0.03, priority: 6, spatial: true, minDist: 10, maxDist: 110 },
  'wild:bounce': { volume: 0.4, pitchRand: 0.12, maxVoices: 4, cooldown: 0.03, priority: 5, spatial: true, minDist: 10, maxDist: 100 },
  'wild:retaliate': { volume: 0.95, priority: 10, maxVoices: 1, cooldown: 0.2 },
  'wild:dash': { volume: 0.35, pitchRand: 0.05, priority: 5, maxVoices: 2, cooldown: 0.1 },
  'obelisk:awaken': { ...BIG_MOMENT, volume: 1 },
  'altar:start': BIG_MOMENT,
  'altar:lightning': { ...BIG_MOMENT, volume: 1 },
  'relic:pickup': BIG_MOMENT,
  'breach:open': { ...BIG_MOMENT, spatial: true, minDist: 40, maxDist: 400 },
  'run:victory': BIG_MOMENT,
  'ui:click': { ...FLAT, volume: 0.4, bus: 'ui' },
  'ui:pick': { ...FLAT, volume: 0.6, bus: 'ui' },
};

function makeGroupDefault(id: string): EventSoundConfig {
  if (id.startsWith('enemy:') || id === 'loop:wheel_hum') {
    return {
      volume: id === 'loop:wheel_hum' ? 0.45 : 0.85,
      pitchRand: 0.08,
      volRand: 0.08,
      bus: 'enemies',
      spatial: true,
      minDist: 4,
      maxDist: id === 'loop:wheel_hum' ? 65 : 140,
      falloff: 'inverse',
      lowpassWithDist: 0.7,
      maxVoices: id === 'loop:wheel_hum' ? 4 : 6,
      priority: id === 'enemy:sighting' || id === 'enemy:hunt_start' || id === 'enemy:windup' ? 9 : 6,
      cooldown: id === 'enemy:alarm_spread' ? 0.14 : 0.06,
    };
  }
  if (id === 'loop:ambience' || id === 'loop:beacon_drone') {
    return {
      volume: id === 'loop:ambience' ? 0.55 : 0.7,
      pitchRand: 0,
      volRand: 0,
      bus: 'ambience',
      spatial: id === 'loop:beacon_drone',
      minDist: id === 'loop:beacon_drone' ? 28 : 1,
      maxDist: id === 'loop:beacon_drone' ? 260 : 1000,
      falloff: 'exponential',
      lowpassWithDist: id === 'loop:beacon_drone' ? 0.55 : 0,
      maxVoices: 1,
      priority: 10,
      cooldown: 0,
    };
  }
  if (id === 'loop:menu_music') {
    // Plays on the main menu only, on the music bus (the player's Music volume)
    return {
      volume: 0.6,
      pitchRand: 0,
      volRand: 0,
      bus: 'music',
      spatial: false,
      minDist: 1,
      maxDist: 1000,
      falloff: 'inverse',
      lowpassWithDist: 0,
      maxVoices: 1,
      priority: 10,
      cooldown: 0,
    };
  }
  if (id === 'loop:portal_hum') {
    // Hums from the breach while the player is in the Reliquary, louder the closer they walk
    return {
      volume: 0.7,
      pitchRand: 0,
      volRand: 0,
      bus: 'ambience',
      spatial: true,
      minDist: 6,
      maxDist: 60,
      falloff: 'inverse',
      lowpassWithDist: 0,
      maxVoices: 1,
      priority: 10,
      cooldown: 0,
    };
  }
  if (id.startsWith('artillery:') || id.startsWith('airship:')) {
    return {
      volume: 0.8,
      pitchRand: 0.1,
      volRand: 0.12,
      bus: 'ambience',
      spatial: true,
      minDist: 30,
      maxDist: 650,
      falloff: 'inverse',
      lowpassWithDist: 0.85,
      maxVoices: 4,
      priority: 4,
      cooldown: 0.15,
    };
  }
  if (id === 'player:fire') {
    return {
      volume: 0.9,
      pitchRand: 0.05,
      volRand: 0.05,
      bus: 'sfx',
      spatial: false,
      minDist: 2,
      maxDist: 80,
      falloff: 'inverse',
      lowpassWithDist: 0,
      maxVoices: 6,
      priority: 10,
      cooldown: 0.03,
    };
  }
  if (id === 'shot:close' || id === 'shot:report') {
    return {
      volume: id === 'shot:close' ? 0.9 : 0.78,
      pitchRand: 0.04,
      volRand: 0.06,
      bus: 'sfx',
      spatial: id === 'shot:report',
      minDist: id === 'shot:report' ? 12 : 2,
      maxDist: id === 'shot:report' ? 420 : 95,
      falloff: 'inverse',
      lowpassWithDist: id === 'shot:report' ? 0.75 : 0.35,
      maxVoices: 6,
      priority: 9,
      cooldown: 0,
    };
  }
  if (id === 'world:atmosphere' || id === 'world:seed' || id === 'player:biome') {
    return {
      volume: 0.5,
      pitchRand: 0,
      volRand: 0,
      bus: id === 'world:atmosphere' ? 'music' : 'ui',
      spatial: false,
      minDist: 1,
      maxDist: 100,
      falloff: 'linear',
      lowpassWithDist: 0,
      maxVoices: 2,
      priority: 5,
      cooldown: 0.25,
    };
  }
  return {
    volume: 0.75,
    pitchRand: 0.06,
    volRand: 0.08,
    bus: 'sfx',
    spatial: id === 'player:impact',
    minDist: 2,
    maxDist: 90,
    falloff: 'inverse',
    lowpassWithDist: id === 'player:impact' ? 0.65 : 0.0,
    maxVoices: id === 'player:step' ? 3 : 5,
    priority: id === 'player:damage' || id === 'player:death' ? 10 : 5,
    cooldown: id === 'player:step' ? 0.08 : 0.04,
  };
}

export function createDefaultAudioConfig(): AudioSystemConfig {
  const events: Record<string, EventSoundConfig> = {};
  for (const id of ALL_SOUND_IDS) {
    events[id] = makeEventDefault(id);
  }
  return {
    panningModel: 'equalpower',
    weaponDuckAmount: 0.55,
    weaponDuckRelease: 0.6,
    wheelHumMaxVoices: 4,
    enclosureSensitivity: 1.0,
    tailMix: 0.65,
    tightReturn: 1.0,
    wideReturn: 1.0,
    closeDry: 1.0,
    reportDry: 1.0,
    closeReverbSend: 0.15,
    reportReverbSend: 0.95,
    reverbPreDelayMs: 18,
    reverbHpHz: 110,
    reverbLpHz: 9500,
    echoCount: 4,
    echoVolume: 0.55,
    echoFiltering: 0.9,
    maxEchoDist: 400,
    speedOfSound: 343,
    tailChokeMs: 60,
    shotSteadyMs: 20,
    buses: {
      master: { volume: 1.0, muted: false, solo: false },
      sfx: { volume: 0.9, muted: false, solo: false },
      enemies: { volume: 0.9, muted: false, solo: false },
      ambience: { volume: 0.7, muted: false, solo: false },
      music: { volume: 0.6, muted: false, solo: false },
      ui: { volume: 0.75, muted: false, solo: false },
    },
    events,
  };
}

export function mergeAudioConfig(base: AudioSystemConfig, saved: unknown): AudioSystemConfig {
  if (!saved || typeof saved !== 'object') return base;
  const s = saved as Partial<AudioSystemConfig>;
  const out: AudioSystemConfig = {
    panningModel: s.panningModel === 'HRTF' ? 'HRTF' : base.panningModel,
    weaponDuckAmount: typeof s.weaponDuckAmount === 'number' ? s.weaponDuckAmount : base.weaponDuckAmount,
    weaponDuckRelease: typeof s.weaponDuckRelease === 'number' ? s.weaponDuckRelease : base.weaponDuckRelease,
    wheelHumMaxVoices: typeof s.wheelHumMaxVoices === 'number' ? s.wheelHumMaxVoices : base.wheelHumMaxVoices,
    enclosureSensitivity: typeof s.enclosureSensitivity === 'number' ? s.enclosureSensitivity : base.enclosureSensitivity,
    tailMix: typeof s.tailMix === 'number' ? Math.max(0, Math.min(2.0, s.tailMix)) : base.tailMix,
    tightReturn: typeof s.tightReturn === 'number' ? Math.max(0, Math.min(2.0, s.tightReturn)) : base.tightReturn,
    wideReturn: typeof s.wideReturn === 'number' ? Math.max(0, Math.min(2.0, s.wideReturn)) : base.wideReturn,
    closeDry: typeof s.closeDry === 'number' ? Math.max(0, Math.min(2.0, s.closeDry)) : base.closeDry,
    reportDry: typeof s.reportDry === 'number' ? Math.max(0, Math.min(2.0, s.reportDry)) : base.reportDry,
    closeReverbSend: typeof s.closeReverbSend === 'number' ? s.closeReverbSend : base.closeReverbSend,
    reportReverbSend: typeof s.reportReverbSend === 'number' ? s.reportReverbSend : base.reportReverbSend,
    reverbPreDelayMs: typeof s.reverbPreDelayMs === 'number' ? Math.max(0, Math.min(80, s.reverbPreDelayMs)) : base.reverbPreDelayMs,
    reverbHpHz: typeof s.reverbHpHz === 'number' ? Math.max(20, Math.min(600, s.reverbHpHz)) : base.reverbHpHz,
    reverbLpHz: typeof s.reverbLpHz === 'number' ? Math.max(1000, Math.min(18000, s.reverbLpHz)) : base.reverbLpHz,
    echoCount: typeof s.echoCount === 'number' ? s.echoCount : base.echoCount,
    echoVolume: typeof s.echoVolume === 'number' ? s.echoVolume : base.echoVolume,
    echoFiltering: typeof s.echoFiltering === 'number' ? s.echoFiltering : base.echoFiltering,
    maxEchoDist: typeof s.maxEchoDist === 'number' ? s.maxEchoDist : base.maxEchoDist,
    speedOfSound: typeof s.speedOfSound === 'number' ? Math.max(300, Math.min(400, s.speedOfSound)) : base.speedOfSound,
    tailChokeMs: typeof s.tailChokeMs === 'number' ? Math.max(5, Math.min(400, s.tailChokeMs)) : base.tailChokeMs,
    shotSteadyMs: typeof s.shotSteadyMs === 'number' ? Math.max(0, Math.min(40, s.shotSteadyMs)) : base.shotSteadyMs,
    buses: { ...base.buses },
    events: { ...base.events },
  };
  if (s.buses) {
    for (const id of AUDIO_BUS_IDS) {
      if (s.buses[id]) out.buses[id] = { ...base.buses[id], ...s.buses[id] };
    }
  }
  if (s.events) {
    for (const id of ALL_SOUND_IDS) {
      if (s.events[id]) out.events[id] = { ...base.events[id], ...s.events[id] };
    }
  }
  return out;
}
