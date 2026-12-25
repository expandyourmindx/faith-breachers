import * as THREE from 'three';
import type { AtmosphereConfig } from './atmosphereConfig';
import { lerp } from './noise';

/** The part of a mood that also falls on the Reliquary's walls: fill light, exposure and film look. */
export class SceneLook {
  public exposure = 1;
  public readonly ambient = new THREE.Color();
  public ambientIntensity = 0;
  public readonly hemiSky = new THREE.Color();
  public readonly hemiGround = new THREE.Color();
  public hemiIntensity = 0;
  public bloom = 0;
  public contrast = 0;
  public vignette = 0;
  public grain = 0;
  public chroma = 0;

  public set(cfg: AtmosphereConfig): void {
    this.exposure = cfg.exposure;
    this.ambient.set(cfg.ambientColor);
    this.ambientIntensity = cfg.ambientIntensity;
    this.hemiSky.set(cfg.hemiSky);
    this.hemiGround.set(cfg.hemiGround);
    this.hemiIntensity = cfg.hemiIntensity;
    this.bloom = cfg.bloomStrength;
    this.contrast = cfg.contrast;
    this.vignette = cfg.vignette;
    this.grain = cfg.grain;
    this.chroma = cfg.chromaticAberration;
  }

  /** Becomes `a` at 0 and `b` at 1. */
  public mix(a: SceneLook, b: SceneLook, t: number): void {
    this.exposure = lerp(a.exposure, b.exposure, t);
    this.ambient.lerpColors(a.ambient, b.ambient, t);
    this.ambientIntensity = lerp(a.ambientIntensity, b.ambientIntensity, t);
    this.hemiSky.lerpColors(a.hemiSky, b.hemiSky, t);
    this.hemiGround.lerpColors(a.hemiGround, b.hemiGround, t);
    this.hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    this.bloom = lerp(a.bloom, b.bloom, t);
    this.contrast = lerp(a.contrast, b.contrast, t);
    this.vignette = lerp(a.vignette, b.vignette, t);
    this.grain = lerp(a.grain, b.grain, t);
    this.chroma = lerp(a.chroma, b.chroma, t);
  }
}
