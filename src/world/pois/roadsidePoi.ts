import { smoothstep } from '../noise';
import { Vec2 } from '../obeliskPath';
import { PoiSlot } from './poiAllocator';

/** A POI off the road, facing it, with a worn trail leading up to its front (+z in its own space). */
export abstract class RoadsidePoi {
  public readonly center: Vec2;
  public readonly roadLink: Vec2;
  public readonly forward: Vec2;
  public readonly yaw: number;
  public readonly groundY: number;
  /** Meters around the center that stay free of anything else. */
  public abstract readonly clearRadius: number;
  /** Meters before the center where the trail ends. */
  protected abstract readonly trailEnd: number;

  constructor(slot: PoiSlot) {
    this.center = slot.center;
    this.roadLink = slot.roadLink;
    this.groundY = slot.groundY;
    const dx = this.roadLink.x - this.center.x;
    const dz = this.roadLink.z - this.center.z;
    const len = Math.hypot(dx, dz) || 1;
    this.forward = { x: dx / len, z: dz / len };
    this.yaw = Math.atan2(this.forward.x, this.forward.z);
  }

  public isInside(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) <= this.clearRadius + margin;
  }

  /** 0-1, how much of the trail lies at (x, z). */
  public getSpurPathFactor(x: number, z: number): number {
    const { center, roadLink, forward } = this;
    const len = Math.hypot(center.x - roadLink.x, center.z - roadLink.z) || 1;
    // Meters from the center towards the road
    const out = (x - center.x) * forward.x + (z - center.z) * forward.z;
    if (out > len + 2 || out < this.trailEnd) return 0;
    const along = Math.min(len, out);
    return 1 - smoothstep(2.4, 5, Math.hypot(x - center.x - forward.x * along, z - center.z - forward.z * along));
  }
}
