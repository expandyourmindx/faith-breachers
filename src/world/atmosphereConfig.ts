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
  beacon: {
    skyTop: '#05060a',
    skyHorizon: '#2c140a',
    fogColor: '#170b07',
    beaconColor: '#ff8a42',
    fogDensity: 0.0084,
    exposure: 1.05,
    sunEnabled: false,
    eclipse: false,

    ambientColor: '#181a24',
    ambientIntensity: 0.11,
    hemiSky: '#382319',
    hemiGround: '#08080c',
    hemiIntensity: 0.16,
    beaconLightColor: '#ffab66',
    beaconLightIntensity: 2.9,
    beaconElevation: 68,
    sunLightColor: '#ffbc70',
    sunLightIntensity: 0.0,

    waterColor: '#0e0a08',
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
  overcast: {
    skyTop: '#090b0f',
    skyHorizon: '#2a2f36',
    fogColor: '#1a1e24',
    beaconColor: '#ff9658',
    fogDensity: 0.0086,
    exposure: 1.05,
    sunEnabled: false,
    eclipse: false,

    ambientColor: '#1c2029',
    ambientIntensity: 0.14,
    hemiSky: '#3a424d',
    hemiGround: '#0a0b0e',
    hemiIntensity: 0.18,
    beaconLightColor: '#ffab74',
    beaconLightIntensity: 2.7,
    beaconElevation: 68,
    sunLightColor: '#dce4ec',
    sunLightIntensity: 0.0,

    waterColor: '#0b0f14',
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
    terrainScatterStrength: 1.0,
    obeliskHaze: 0.25,

    bloomStrength: 0.46,
    bloomRadius: 0.54,
    bloomThreshold: 0.84,
    godRayStrength: 0.65,
    contrast: 0.22,
    vignette: 0.36,
    grain: 0.026,
    chromaticAberration: 0.004,

    gunBeaconMult: 1.0,
    gunFillMult: 1.0,
    gunReflectionMult: 1.0,
    recoilStrength: 1.0,
    recoilRecovery: 16.0,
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
