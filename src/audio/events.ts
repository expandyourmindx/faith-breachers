import { AtmospherePresetId, BiomeId } from '../world/types';

export type SurfaceType = 'tundra' | 'burned' | 'spikes' | 'trenches' | 'path' | 'bridge' | 'water' | 'stone';
export type ImpactSurface = 'stone' | 'metal' | 'wood' | 'dirt' | 'water' | 'enemy';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface AudioEventMap {
  /** Fired when the atmosphere preset changes (ideal for swapping music/ambience beds). */
  'world:atmosphere': { preset: AtmospherePresetId; fogDensity: number };
  /** Fired when a new world seed is generated. */
  'world:seed': { seed: string };
  /** Fired when the player crosses into a different dominant biome. */
  'player:biome': { biome: BiomeId; position: Vec3Like };
  /** Fired whenever the player's mustard gas proximity changes meaningfully. */
  'player:gas': { intensity: number; inside: boolean };
  /** Fired periodically while walking on the ground (great for footsteps/surface foley). */
  'player:step': { surface: SurfaceType; position: Vec3Like; speed: number };
  /** Fired on jump or mid-air double-jump takeoff. */
  'player:jump': { airJump: boolean; position: Vec3Like };
  /** Fired on landing from a jump, fall, or ground slam. */
  'player:land': { impactSpeed: number; surface: SurfaceType; slam: boolean; position: Vec3Like };
  /** Fired when triggering a directional dash. */
  'player:dash': { chargesLeft: number; direction: Vec3Like; position: Vec3Like };
  /** Fired when entering or exiting a power slide. */
  'player:slide': { active: boolean; surface: SurfaceType; position: Vec3Like };
  /** Fired when the player fires a weapon. */
  'player:fire': { weapon: string; position: Vec3Like; direction: Vec3Like; interval?: number };
  /** Fired on every shot (including misses) with hitscan result data. */
  'player:shot': {
    weapon: string;
    origin: Vec3Like;
    direction: Vec3Like;
    hit: boolean;
    distance: number;
    surface?: ImpactSurface;
  };
  /** Fired when a shot hits a solid surface or entity. */
  'player:impact': {
    weapon: string;
    surface: ImpactSurface;
    position: Vec3Like;
    normal: Vec3Like;
    distance: number;
  };
  /** Fired at the start and end of a weapon reload. */
  'player:reload': { weapon: string; phase: 'start' | 'end'; position: Vec3Like };
  /** A sound marker in a gun's animation. `sound` is the sound to play, such as `foley:mag_out`. */
  'player:foley': { weapon: string; sound: string; position: Vec3Like };
  /** Fired when the player executes a melee bash/shove. */
  'player:melee': { position: Vec3Like };
  /** Fired when a zeppelin airship fires a distant shell. */
  'airship:fire': { position: Vec3Like; target: Vec3Like; distance: number };
  /** Fired when a zeppelin shell bursts in the distance. */
  'airship:impact': { position: Vec3Like; distance: number };
  /** Fired when a heavy artillery shell explodes behind the distant mountain ridge. */
  'artillery:flash': { position: Vec3Like; azimuth: number; intensity: number; distance: number };
  /** Fired periodically when a patrolling enemy group is rolling around a POI/Obelisk. */
  'enemy:patrol': { position: Vec3Like; count: number };
  /** Fired when an enemy first notices the player or reacts to a gunshot. */
  'enemy:sighting': { position: Vec3Like; cause: 'sight' | 'gunshot'; distance: number };
  /** Fired when the alarm wave freezes another wheel during outward propagation. */
  'enemy:alarm_spread': { position: Vec3Like; waveRadius: number; alarmedCount: number };
  /** Fired when the stare timer finishes and the horde begins hunting at once. */
  'enemy:hunt_start': { position: Vec3Like; count: number };
  /** Fired when a wheel appears, or comes back at a new spot after falling behind. */
  'enemy:wheel_spawn': { position: Vec3Like };
  /** Fired when a wheel starts winding up a ram, and when it lunges. */
  'enemy:windup': { position: Vec3Like };
  'enemy:lunge': { position: Vec3Like };
  /** Fired when a shot hurts an enemy without killing it. */
  'enemy:hit': { position: Vec3Like };
  /** Fired when a robed enemy, or a wheel, dies. */
  'enemy:kill': { position: Vec3Like };
  'enemy:kill_wheel': { position: Vec3Like };
  /** Fired once when a dying wheel knocks over the Hosts around it. */
  'enemy:knockdown': { position: Vec3Like };
  /** Fired now and then from a Host near the player. */
  'enemy:moan': { position: Vec3Like };
  /** Fired when a shard reaches the player. `pitch` rises during a run of pickups. */
  'xp:pickup': { value: number; pitch: number };
  'player:levelup': { level: number };
  /** Fired when the player takes a gun from a crate. */
  'player:swap': { weapon: string };
  /** Fired when a melee swing pushes someone back. */
  'player:shove': { position: Vec3Like };
  /** Powers. Those that only throw Hosts down use `enemy:knockdown`. */
  'power:gain': { id: string };
  'power:last_rites': { position: Vec3Like };
  'power:hammerfall': { position: Vec3Like; radius: number };
  'power:die_first': { position: Vec3Like };
  /** Fired for each Host that changes sides. */
  'power:faith': { position: Vec3Like };
  /** Fired when a trail of fuel catches fire. */
  'power:fuel_lit': { position: Vec3Like };
  /** Fired when the Severed Halo is thrown. */
  'relic:halo': { position: Vec3Like };
  /** An evolution gave back a magazine or a dash. */
  'power:refill': Record<string, never>;
  /** Moments of a run. See runSounds.ts. */
  'portal:cross': object;
  /** A text stands up in the world (titles.ts), one event each. */
  'title:cross': { position: Vec3Like };
  'title:charge': { position: Vec3Like };
  'title:exit': { position: Vec3Like };
  'poi:captured': object;
  /** Killed inside a crate's ring: the soul leaves the body. */
  'soul:rise': { position: Vec3Like };
  /** A soul goes into the crate. `pitch` rises as it fills. */
  'soul:crate': { position: Vec3Like; pitch: number };
  /** The same into the Obelisk, during the holdout. */
  'soul:obelisk': { position: Vec3Like; pitch: number };
  /** The stat machine: a lever goes down, a prize (`pitch` rises with its size), a power, and too little XP. */
  'slot:pull': { position: Vec3Like };
  'slot:win': { position: Vec3Like; pitch: number };
  'slot:jackpot': { position: Vec3Like };
  'slot:broke': { position: Vec3Like };
  /** The Order's crates and machines at the start of a run: one comes into sight, and hits the ground. */
  'drop:fall': { position: Vec3Like };
  'drop:land': { position: Vec3Like };
  'gate:tear': { position: Vec3Like };
  'gate:tear_quiet': { position: Vec3Like };
  /** Wild rolls. Slide-Reload uses `power:refill`. */
  'wild:pop': { position: Vec3Like };
  'wild:bounce': { position: Vec3Like };
  'wild:retaliate': { position: Vec3Like };
  'wild:dash': {};
  /** The light of the first captured POI reaches the Obelisk. */
  'obelisk:awaken': object;
  'altar:start': object;
  'altar:lightning': object;
  'relic:pickup': object;
  'breach:open': { position: Vec3Like };
  'run:victory': object;
  /** Fired on any menu button, and when an upgrade is picked. */
  'ui:click': object;
  'ui:pick': object;
  /** Fired when the player takes damage from an enemy. */
  'player:damage': { amount: number; health: number; maxHealth: number; position: Vec3Like };
  /** Fired when the player dies. */
  'player:death': { position: Vec3Like };
  /** Fired when the player begins sprinting (after holding dash). */
  'player:sprint_start': { position: Vec3Like; stamina: number };
  /** Fired when the player stops sprinting. */
  'player:sprint_stop': { position: Vec3Like; stamina: number; reason: 'release' | 'exhausted' | 'action' };
  /** Fired when stamina drops below the low threshold while sprinting. */
  'player:stamina_low': { stamina: number; maxStamina: number };
  /** Fired when stamina reaches zero and player becomes exhausted. */
  'player:stamina_exhausted': { position: Vec3Like };
  /** Fired when exhausted player refills stamina past recovery threshold. */
  'player:stamina_recovered': { stamina: number; maxStamina: number };
}

export type AudioEventName = keyof AudioEventMap;
export type AudioListener<K extends AudioEventName> = (payload: AudioEventMap[K]) => void;

/**
 * Typed event bus for hooking up custom music, ambience, and SFX.
 *
 * Example:
 *   import { audioBus } from './audio/events';
 *   audioBus.on('artillery:flash', ({ azimuth, intensity, distance }) => {
 *     // Trigger delayed low-passed distant boom with stereo pan from azimuth
 *   });
 *
 * Also accessible live in the browser console via `window.__FAITH_AUDIO__`.
 */
export class AudioEventBus {
  private listeners = new Map<string, Set<(payload: unknown) => void>>();

  public on<K extends AudioEventName>(event: K, listener: AudioListener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as (payload: unknown) => void);
    return () => {
      set?.delete(listener as (payload: unknown) => void);
    };
  }

  public off<K extends AudioEventName>(event: K, listener: AudioListener<K>): void {
    this.listeners.get(event)?.delete(listener as (payload: unknown) => void);
  }

  public emit<K extends AudioEventName>(event: K, payload: AudioEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      fn(payload);
    }
  }
}

export const audioBus = new AudioEventBus();

declare global {
  interface Window {
    __FAITH_AUDIO__?: AudioEventBus;
  }
}

if (typeof window !== 'undefined') {
  window.__FAITH_AUDIO__ = audioBus;
}
