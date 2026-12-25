/** Player-facing settings: applied live and persisted in localStorage. */
export type GameMode = 'player' | 'dev';
export type ResolutionPreset = 'low' | 'medium' | 'high';
export type ShadowPreset = 'off' | 'low' | 'high';
export type GrassPreset = 'low' | 'medium' | 'high';

export interface GameSettings {
  mode: GameMode;
  tutorials: boolean; // key hints when a move would help
  resolution: ResolutionPreset;
  shadows: ShadowPreset;
  postFx: boolean; // valley mist, bloom, god rays & cinematic grade
  interiorSun: boolean; // the Reliquary's sun as a real shadowed light; needs shadows on
  grass: GrassPreset;
  fov: number;
  masterVolume: number; // 0..1
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  mouseSensitivity: number; // multiplier over the base look speed
}

const STORAGE_KEY = 'fb-settings-v1';

export const FOV_RANGE = { min: 70, max: 105 } as const;
export const SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;
export const GRASS_FRACTION: Record<GrassPreset, number> = { low: 0.35, medium: 0.7, high: 1.0 };
export const SHADOW_MAP_SIZE: Record<Exclude<ShadowPreset, 'off'>, number> = { low: 1024, high: 2048 };

export const DEFAULT_SETTINGS: GameSettings = {
  mode: 'player',
  tutorials: true,
  // High-density displays start on Medium so the first run holds 60 FPS
  resolution: window.devicePixelRatio > 1.5 ? 'medium' : 'high',
  shadows: 'high',
  postFx: true,
  interiorSun: true,
  grass: 'high',
  fov: 72,
  masterVolume: 1,
  sfxVolume: 1,
  musicVolume: 1,
  mouseSensitivity: 1,
};

export function resolutionToPixelRatio(preset: ResolutionPreset): number {
  if (preset === 'low') return 0.75;
  if (preset === 'medium') return 1.0;
  return Math.min(window.devicePixelRatio, 2);
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return options.includes(v as T) ? (v as T) : fallback;
}

function sanitize(raw: Partial<Record<keyof GameSettings, unknown>>): GameSettings {
  const d = DEFAULT_SETTINGS;
  return {
    mode: oneOf(raw.mode, ['player', 'dev'] as const, d.mode),
    tutorials: typeof raw.tutorials === 'boolean' ? raw.tutorials : d.tutorials,
    resolution: oneOf(raw.resolution, ['low', 'medium', 'high'] as const, d.resolution),
    shadows: oneOf(raw.shadows, ['off', 'low', 'high'] as const, d.shadows),
    postFx: typeof raw.postFx === 'boolean' ? raw.postFx : d.postFx,
    interiorSun: typeof raw.interiorSun === 'boolean' ? raw.interiorSun : d.interiorSun,
    grass: oneOf(raw.grass, ['low', 'medium', 'high'] as const, d.grass),
    fov: num(raw.fov, FOV_RANGE.min, FOV_RANGE.max, d.fov),
    masterVolume: num(raw.masterVolume, 0, 1, d.masterVolume),
    sfxVolume: num(raw.sfxVolume, 0, 1, d.sfxVolume),
    musicVolume: num(raw.musicVolume, 0, 1, d.musicVolume),
    mouseSensitivity: num(raw.mouseSensitivity, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max, d.mouseSensitivity),
  };
}

export class SettingsStore {
  public readonly values: Readonly<GameSettings>;
  /** Called after every change with the keys that changed. */
  public onChange?: (values: Readonly<GameSettings>, changed: ReadonlyArray<keyof GameSettings>) => void;

  constructor() {
    let raw: Partial<GameSettings> = {};
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
      if (parsed && typeof parsed === 'object') raw = parsed;
    } catch {
      // Ignore invalid localStorage
    }
    this.values = sanitize(raw);
  }

  public set(patch: Partial<GameSettings>): void {
    const next = sanitize({ ...this.values, ...patch });
    const changed = (Object.keys(next) as Array<keyof GameSettings>).filter((k) => next[k] !== this.values[k]);
    if (changed.length === 0) return;
    Object.assign(this.values, next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // Ignore storage errors
    }
    this.onChange?.(this.values, changed);
  }
}
