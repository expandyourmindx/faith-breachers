import * as THREE from 'three';
import { GameplayConfig } from '../game/gameConfig';
import { WorldSampler } from './biomes';
import { CollisionWorld } from './collision';
import { createColumnMaterial, createRingMaterial, createRingMesh, drapeRing } from './objectiveShaders';
import { PORTAL_FIELD_FRAGMENT, PORTAL_FIELD_VERTEX } from './reliquary';
import { GAS_START_RADIUS, WorldParams } from './types';

const PORTAL_WIDTH = 3.6;
const PORTAL_HEIGHT = 8.5;
const BEACON_HEIGHT = 420;
/** Meters between the ring around the exit and the gas at the edge of the map. */
const EDGE_MARGIN = 6;
/** Meters to keep off the breach the player came through, and off the POIs. */
const BREACH_MARGIN = 90;
const POI_MARGIN = 12;
const DARE_LIFT = 0.3;

/** Relaxed step by step only when stricter terrain rules reject every candidate. */
const SEARCH_PASSES = [
  { clearanceMult: 1.0, maxSlopeRise: 1.4, maxDig: 0.12, wallGap: 14, stretch: 1 },
  { clearanceMult: 0.65, maxSlopeRise: 2.8, maxDig: 0.4, wallGap: 7, stretch: 1.1 },
  { clearanceMult: 0.4, maxSlopeRise: 6.0, maxDig: 1.0, wallGap: 4, stretch: 1.3 },
] as const;
const ATTEMPTS_PER_PASS = 900;

/**
 * Picks a random dry, open, reasonably flat spot between `exitRunMin` and `exitRunMax` from the altar. `walk` says how
 * far a place is on foot, and is Infinity where nobody gets to.
 */
export function findExitBreachSpot(
  sampler: WorldSampler,
  params: WorldParams,
  collisions: CollisionWorld,
  cfg: GameplayConfig,
  walk: (x: number, z: number) => number
): { x: number; z: number } {
  const ob = sampler.layout?.obeliskPos ?? { x: 0, z: 0 };
  const minD = Math.min(cfg.exitRunMin, cfg.exitRunMax);
  const maxD = Math.max(cfg.exitRunMin, cfg.exitRunMax);
  const maxR = GAS_START_RADIUS - EDGE_MARGIN - cfg.holdRadius;
  const breach = sampler.breach;
  const pois = [
    sampler.megaStatues, sampler.radarArray, sampler.battleLine, sampler.crashedAirship,
    sampler.bombedTemple, sampler.hangingTree, sampler.trainDepot, sampler.graves,
  ];
  const minDrySurface = params.waterLevel + 0.4;

  for (const pass of SEARCH_PASSES) {
    for (let i = 0; i < ATTEMPTS_PER_PASS; i++) {
      const a = Math.random() * Math.PI * 2;
      // sqrt keeps the pick uniform over the map
      const d = Math.sqrt(Math.random()) * maxR;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const far = walk(x, z);
      if (far < minD / pass.stretch || far > maxD * pass.stretch) continue;
      if (breach && Math.hypot(x - breach.x, z - breach.z) < BREACH_MARGIN) continue;
      if (pois.some((p) => p?.isInside(x, z, POI_MARGIN))) continue;
      if (!collisions.isAreaClear(x, z, cfg.exitBreachClearance * pass.clearanceMult)) continue;
      if (sampler.layout && sampler.layout.getBridgeDeckHeight(x, z) !== null) continue;
      const s = sampler.sample(x, z, params);
      if (s.height < minDrySurface || s.riverFactor > 0.2 || s.wallDistance < cfg.exitBreachRadius + pass.wallGap) continue;
      if (Math.max(s.trenchFactor, s.craterFactor) > pass.maxDig) continue;
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) {
        const h = sampler.sample(
          x + Math.cos((k * Math.PI) / 4) * cfg.exitBreachRadius,
          z + Math.sin((k * Math.PI) / 4) * cfg.exitBreachRadius,
          params
        ).height;
        ok = h > params.waterLevel && Math.abs(h - s.height) <= pass.maxSlopeRise;
      }
      if (ok) return { x, z };
    }
  }

  // Last resort: the farthest dry, open point there is a way to, up to the distance asked for
  let best = { x: ob.x, z: ob.z };
  let bestFar = -1;
  for (let i = 0; i < 1500; i++) {
    const d = Math.sqrt((i + 0.5) / 1500) * maxR;
    const x = Math.cos(i * 2.39996) * d;
    const z = Math.sin(i * 2.39996) * d;
    const far = walk(x, z);
    if (far > maxD || far <= bestFar || !collisions.isAreaClear(x, z, 2)) continue;
    if (pois.some((p) => p?.isInside(x, z, 0))) continue;
    const s = sampler.sample(x, z, params);
    if (s.height < minDrySurface || s.wallDistance < cfg.exitBreachRadius) continue;
    bestFar = far;
    best = { x, z };
  }
  return best;
}

/** One-way extraction portal with a cyan sky beacon. Built once, repositioned per run. */
export class ExitBreach {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();

  private readonly fieldMat: THREE.ShaderMaterial;
  private readonly ringMat = createRingMaterial('#5fdcff', 4.5);
  private readonly ring: THREE.Mesh;
  /** Around where holding out counts. Fills up as the relic gets better. */
  private readonly dareMat = createRingMaterial('#5fdcff', 25);
  private readonly dare: THREE.Mesh;
  private readonly portal = new THREE.Group();
  private readonly beaconMats: Array<{ mat: THREE.ShaderMaterial }> = [];
  private readonly up = new THREE.Vector3();
  private readonly discNormal = new THREE.Vector3(0, 0, 1);

  constructor() {
    this.group.name = 'ExitBreach';
    this.group.visible = false;

    this.fieldMat = new THREE.ShaderMaterial({
      vertexShader: PORTAL_FIELD_VERTEX,
      fragmentShader: PORTAL_FIELD_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const field = new THREE.Mesh(new THREE.PlaneGeometry(PORTAL_WIDTH, PORTAL_HEIGHT), this.fieldMat);
    field.position.y = PORTAL_HEIGHT * 0.5;
    field.renderOrder = 25;
    this.portal.add(field);

    const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.8, 2.1), fog: false });
    const vert = new THREE.BoxGeometry(0.16, PORTAL_HEIGHT + 0.6, 0.16);
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(vert, rimMat);
      rim.position.set(side * PORTAL_WIDTH * 0.5, PORTAL_HEIGHT * 0.5 - 0.3, 0);
      this.portal.add(rim);
      // Two leaning lintels meet in a pointed gothic arch, echoing the reliquary doorway
      const lean = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.16), rimMat);
      lean.position.set(side * PORTAL_WIDTH * 0.25, PORTAL_HEIGHT + 0.93, 0);
      lean.rotation.z = side * Math.atan2(PORTAL_WIDTH * 0.5, 1.86);
      this.portal.add(lean);
    }
    this.group.add(this.portal);

    this.ring = createRingMesh(this.ringMat);
    this.group.add(this.ring);
    this.dare = createRingMesh(this.dareMat);
    this.group.add(this.dare);

    for (const [radius, opacity, edgePow] of [[1.3, 0.95, 1.4], [7, 0.34, 2.2]] as const) {
      const mat = createColumnMaterial('#4fd4ff', opacity, { bottomFade: 0.05, topFade: 0.8, edgePow });
      const col = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, BEACON_HEIGHT, 20, 1, true), mat);
      col.position.y = BEACON_HEIGHT * 0.5;
      col.renderOrder = 24;
      this.beaconMats.push({ mat });
      this.group.add(col);
    }
  }

  public spawn(x: number, z: number, faceX: number, faceZ: number, dareRadius: number, getY: (x: number, z: number) => number): void {
    const y = getY(x, z);
    this.position.set(x, y, z);
    this.group.position.copy(this.position);
    this.portal.rotation.y = Math.atan2(faceX - x, faceZ - z);
    // Tilt the ground ring onto the local slope so it never dives under the terrain
    const e = 3;
    this.up.set(getY(x - e, z) - getY(x + e, z), e * 2, getY(x, z - e) - getY(x, z + e)).normalize();
    this.ring.quaternion.setFromUnitVectors(this.discNormal, this.up);
    this.ring.position.copy(this.up).multiplyScalar(0.35);
    drapeRing(this.dare, x, y, z, 0, dareRadius, (px, pz) => getY(px, pz) + DARE_LIFT);
    this.dareMat.uniforms.uRadius.value = dareRadius;
    this.group.visible = true;
  }

  /** `held`: how far the dare has come, 0-1. */
  public update(elapsed: number, radius: number, progress: number, held: number): void {
    if (!this.group.visible) return;
    this.fieldMat.uniforms.uTime.value = elapsed;
    this.fieldMat.uniforms.uOpacity.value = 1 + progress * 0.6;
    this.ringMat.uniforms.uTime.value = elapsed;
    this.ringMat.uniforms.uRadius.value = radius;
    this.ringMat.uniforms.uProgress.value = progress;
    this.dareMat.uniforms.uTime.value = elapsed;
    this.dareMat.uniforms.uProgress.value = held;
    for (const { mat } of this.beaconMats) mat.uniforms.uTime.value = elapsed;
  }
}
