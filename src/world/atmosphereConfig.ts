import { AtmospherePresetId } from './types';

export type MistQualityId = 'off' | 'low' | 'high';

export interface AtmosphereConfig {
  // Sky & Fog
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  beaconColor: string;
  fogDensity: number;
  exposure: number;
  sunEnabled: boolean;
  eclipse: boolean;

  // Lighting & Shadows
  ambientColor: string;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  beaconLightColor: string;
  beaconLightIntensity: number;
  beaconElevation: number;
  sunLightColor: string;
  sunLightIntensity: number;

  // Water, Mist & Mountains
  waterColor: string;
  beamReflectionStrength: number;
  mistEnabled: boolean;
  mistQuality: MistQualityId;
  mistOpacity: number;
  mistScatter: number;
  mistSize: number;
  mistHeight: number;
  mistWindSpeed: number;
  mistFadeStart: number;
  mistFadeEnd: number;
  mountainRimStrength: number;
  /** 0 leaves the mountains dark, 1 loses them in the fog. */
  mountainHaze: number;
  /** The disc of light around the top of the beam. */
  skyFlare: number;
  terrainScatterStrength: number;
  obeliskHaze: number;

  // Post-Processing
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  godRayStrength: number;
  contrast: number;
  vignette: number;
  grain: number;
  chromaticAberration: number;

  // Gun / Viewmodel multipliers & camera kick
  gunBeaconMult: number;
  gunFillMult: number;
  gunReflectionMult: number;
  recoilStrength: number;
  recoilRecovery: number;
}

export type SavedAtmosphereData = Partial<Record<AtmospherePresetId, Partial<AtmosphereConfig>>>;

/** What players see a mood called. */
export const MOOD_NAMES: Record<AtmospherePresetId, string> = {
  crimson: 'Crimson Miasma',
  lastLight: 'Last Light',
  paleAsh: 'Pale Ash',
};
export const MOOD_IDS = Object.keys(MOOD_NAMES) as AtmospherePresetId[];

/** A random mood, never the same twice in a row. */
export function rollMood(last: AtmospherePresetId | null): AtmospherePresetId {
  const open = MOOD_IDS.filter((id) => id !== last);
  return open[Math.floor(Math.random() * open.length)];
}

/** Exposure, film look, mist and gun light of the tuned Crimson Miasma. New moods start from these and change the colors. */
const TUNED_SCALE = {
  exposure: 0.62,
  sunEnabled: false,
  eclipse: false,
  sunLightIntensity: 0,

  beamReflectionStrength: 1,
  mistEnabled: true,
  mistQuality: 'high',
  mistSize: 2.5,
  mistHeight: 1.6,
  mistWindSpeed: 0.85,
  mistFadeStart: 90,
  mistFadeEnd: 40,
  terrainScatterStrength: 0.15,
  obeliskHaze: 0.25,

  bloomStrength: 0.22,
  bloomRadius: 0.28,
  bloomThreshold: 0.82,
  contrast: 0.64,
  grain: 0.076,
  chromaticAberration: 0.006,

  gunBeaconMult: 2.15,
  gunFillMult: 1.7,
  gunReflectionMult: 0.25,
  recoilStrength: 1,
  recoilRecovery: 16,
} satisfies Partial<AtmosphereConfig>;

export const DEFAULT_ATMOSPHERE_CONFIGS: Record<AtmospherePresetId, AtmosphereConfig> = {
  crimson: {
    skyTop: '#080203',
    skyHorizon: '#330908',
    fogColor: '#1c0808',
    beaconColor: '#ff6a30',
    fogDensity: 0.0088,
    exposure: 1.05,
    sunEnabled: false,
    eclipse: false,

    ambientColor: '#1c1a26',
    ambientIntensity: 0.12,
    hemiSky: '#3d1a1c',
    hemiGround: '#0a090d',
    hemiIntensity: 0.16,
    beaconLightColor: '#ff9652',
    beaconLightIntensity: 2.85,
    beaconElevation: 68,
    sunLightColor: '#ff9a76',
    sunLightIntensity: 0.0,

    waterColor: '#120404',
    beamReflectionStrength: 1.0,
    mistEnabled: true,
    mistQuality: 'high',
    mistOpacity: 1.0,
    mistScatter: 1.0,
    mistSize: 1.0,
    mistHeight: 1.0,
    mistWindSpeed: 1.0,
    mistFadeStart: 90,
    mistFadeEnd: 40,
    mountainRimStrength: 0.58,
    mountainHaze: 0,
    skyFlare: 0.22,
    terrainScatterStrength: 1.0,
    obeliskHaze: 0.25,

    bloomStrength: 0.48,
    bloomRadius: 0.56,
    bloomThreshold: 0.82,
    godRayStrength: 0.72,
    contrast: 0.22,
    vignette: 0.38,
    grain: 0.028,
    chromaticAberration: 0.0045,

    gunBeaconMult: 1.0,
    gunFillMult: 1.0,
    gunReflectionMult: 1.0,
    recoilStrength: 1.0,
    recoilRecovery: 16.0,
  },
  // Night with a burning horizon: blue-black overhead, golden smoke, long shadows
  lastLight: {
    ...TUNED_SCALE,
    skyTop: '#03060f',
    skyHorizon: '#a8691f',
    fogColor: '#5e4528',
    beaconColor: '#bd8130',
    fogDensity: 0.0145,

    ambientColor: '#dcdcec',
    ambientIntensity: 2.1,
    hemiSky: '#2c2f40',
    hemiGround: '#000000',
    hemiIntensity: 1.5,
    beaconLightColor: '#ffc06a',
    beaconLightIntensity: 3.8,
    beaconElevation: 30,
    sunLightColor: '#ffbc70',

    waterColor: '#0c0f1a',
    mistOpacity: 1.9,
    mistScatter: 2.2,
    mountainRimStrength: 0.9,
    mountainHaze: 0,
    skyFlare: 0,
    godRayStrength: 1.6,
    vignette: 0.48,
  },
  // A dead, sunless day: everything grey and flat, black shapes in it, and one warm light
  paleAsh: {
    ...TUNED_SCALE,
    skyTop: '#3f484a',
    skyHorizon: '#a3aba2',
    fogColor: '#87908a',
    beaconColor: '#6e6a62',
    fogDensity: 0.0145,

    ambientColor: '#e4eeea',
    ambientIntensity: 3.1,
    hemiSky: '#5f6a68',
    hemiGround: '#0c0e0e',
    hemiIntensity: 1.8,
    beaconLightColor: '#ffd9b8',
    beaconLightIntensity: 1.3,
    beaconElevation: 66,
    sunLightColor: '#dce4ec',

    waterColor: '#1c2224',
    mistOpacity: 1.7,
    mistScatter: 0.8,
    mountainRimStrength: 0.15,
    mountainHaze: 0.82,
    skyFlare: 0,
    godRayStrength: 0.7,
    contrast: 0.5,
    vignette: 0.42,
  },
};

export function mergeAtmosphereConfig(
  presetId: AtmospherePresetId,
  override?: Partial<AtmosphereConfig>
): AtmosphereConfig {
  return {
    ...DEFAULT_ATMOSPHERE_CONFIGS[presetId],
    ...(override ?? {}),
  };
}
