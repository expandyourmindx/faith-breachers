import * as THREE from 'three';

export interface CircleCollider {
  kind: 'circle';
  x: number;
  z: number;
  radius: number;
  topY: number;
}

export interface OrientedBoxCollider {
  kind: 'box';
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cosY: number;
  sinY: number;
  topY: number;
}

export interface ColliderRayHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  collider: Collider;
}

export type Collider = CircleCollider | OrientedBoxCollider;

const CELL_SIZE = 8;
const CELL_STRIDE = 4096;
const CELL_MARGIN = 1.5;

/**
 * Lightweight, smooth-sliding collision solver for terrain props, trees,
 * megalithic rock spikes, the Obelisk bastion, Mega Statues, ruins, and bridges.
 *
 * Collisions are skipped when the player's altitude exceeds `topY`,
 * allowing Fly mode to glide freely above cover walls and canopies.
 */
export class CollisionWorld {
  private colliders: Collider[] = [];
  /** Colliders by map cell, for the crowd. Rebuilt on first use after any change. */
  private readonly cells = new Map<number, Collider[]>();
  private cellCount = -1;

  public clear(): void {
    this.colliders.length = 0;
    this.cellCount = -1;
  }

  public addCircle(x: number, z: number, radius: number, topY: number): void {
    if (radius <= 0.01) return;
    this.colliders.push({ kind: 'circle', x, z, radius, topY });
  }

  public addBox(cx: number, cz: number, width: number, depth: number, yaw: number, topY: number): void {
    this.colliders.push({
      kind: 'box',
      cx,
      cz,
      halfW: width * 0.5,
      halfD: depth * 0.5,
      cosY: Math.cos(yaw),
      sinY: Math.sin(yaw),
      topY,
    });
  }

  public get count(): number {
    return this.colliders.length;
  }

  private buildCells(): void {
    this.cells.clear();
    this.cellCount = this.colliders.length;
    for (const c of this.colliders) {
      const cx = c.kind === 'circle' ? c.x : c.cx;
      const cz = c.kind === 'circle' ? c.z : c.cz;
      const reach = (c.kind === 'circle' ? c.radius : Math.hypot(c.halfW, c.halfD)) + CELL_MARGIN;
      for (let gx = Math.floor((cx - reach) / CELL_SIZE); gx <= Math.floor((cx + reach) / CELL_SIZE); gx++) {
        for (let gz = Math.floor((cz - reach) / CELL_SIZE); gz <= Math.floor((cz + reach) / CELL_SIZE); gz++) {
          const key = gx * CELL_STRIDE + gz;
          const list = this.cells.get(key);
          if (list) list.push(c);
          else this.cells.set(key, [c]);
        }
      }
    }
  }

  /**
   * Cheap ground-level version of `resolve` for crowds, for bodies up to `CELL_MARGIN` in radius.
   * True if (x, z) touched something; `out` then holds the free position and the surface normal.
   */
  public pushOut(x: number, z: number, radius: number, y: number, out: { x: number; z: number; nx: number; nz: number }): boolean {
    if (this.cellCount !== this.colliders.length) this.buildCells();
    const list = this.cells.get(Math.floor(x / CELL_SIZE) * CELL_STRIDE + Math.floor(z / CELL_SIZE));
    if (!list) return false;
    let touched = false;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (y > c.topY) continue;
      let nx: number;
      let nz: number;
      let push: number;
      if (c.kind === 'circle') {
        nx = x - c.x;
        nz = z - c.z;
        const d = Math.hypot(nx, nz) || 1e-4;
        push = c.radius + radius - d;
        if (push <= 0) continue;
        nx /= d;
        nz /= d;
      } else {
        const rx = x - c.cx;
        const rz = z - c.cz;
        const lx = rx * c.cosY - rz * c.sinY;
        const lz = rx * c.sinY + rz * c.cosY;
        let ox = lx - Math.max(-c.halfW, Math.min(c.halfW, lx));
        let oz = lz - Math.max(-c.halfD, Math.min(c.halfD, lz));
        const d = Math.hypot(ox, oz);
        if (d >= radius) continue;
        if (d > 1e-4) {
          push = radius - d;
          ox /= d;
          oz /= d;
        } else {
          // Inside: out through the nearest side
          const px = c.halfW - Math.abs(lx);
          const pz = c.halfD - Math.abs(lz);
          push = Math.min(px, pz) + radius;
          ox = px < pz ? Math.sign(lx) || 1 : 0;
          oz = px < pz ? 0 : Math.sign(lz) || 1;
        }
        nx = ox * c.cosY + oz * c.sinY;
        nz = -ox * c.sinY + oz * c.cosY;
      }
      x += nx * push;
      z += nz * push;
      out.nx = nx;
      out.nz = nz;
      touched = true;
    }
    out.x = x;
    out.z = z;
    return touched;
  }

  /** True if no collider of any size comes within `radius` meters of (x, z). */
  public isAreaClear(x: number, z: number, radius: number): boolean {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.kind === 'circle') {
        if (Math.hypot(c.x - x, c.z - z) < c.radius + radius) return false;
      } else {
        const rx = x - c.cx;
        const rz = z - c.cz;
        const dx = Math.max(0, Math.abs(rx * c.cosY - rz * c.sinY) - c.halfW);
        const dz = Math.max(0, Math.abs(rx * c.sinY + rz * c.cosY) - c.halfD);
        if (Math.hypot(dx, dz) < radius) return false;
      }
    }
    return true;
  }

  /** Counts small circular colliders (trees/poles) within `radius` meters of (x, z). */
  public countSmallCirclesInRadius(x: number, z: number, radius: number, maxSmallRadius = 1.15): number {
    const rSq = radius * radius;
    let hits = 0;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.kind !== 'circle' || c.radius > maxSmallRadius) continue;
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz <= rSq) hits++;
    }
    return hits;
  }

  /**
   * Analytical 3D raycast against all static circle (cylinder) and oriented-box
   * colliders. Much faster than raycasting full render meshes.
   */
  public raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    minBigSize = 0
  ): ColliderRayHit | null {
    let bestT = maxDist;
    let bestCollider: Collider | null = null;
    let bestNx = 0;
    let bestNy = 1;
    let bestNz = 0;

    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;
    const a2D = dx * dx + dz * dz;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];

      if (c.kind === 'circle') {
        if (minBigSize > 0 && c.radius < minBigSize) continue;
        if (a2D < 1e-8) continue;
        const rx = ox - c.x;
        const rz = oz - c.z;
        const b = rx * dx + rz * dz;
        const disc = b * b - a2D * (rx * rx + rz * rz - c.radius * c.radius);
        if (disc < 0) continue;
        const sqrtDisc = Math.sqrt(disc);
        const t = (-b - sqrtDisc) / a2D;
        if (t < 0.05 || t >= bestT) continue;
        const hitY = oy + dy * t;
        if (hitY <= c.topY) {
          const hx = ox + dx * t;
          const hz = oz + dz * t;
          const invR = 1 / Math.max(c.radius, 1e-4);
          bestT = t;
          bestCollider = c;
          bestNx = (hx - c.x) * invR;
          bestNy = 0;
          bestNz = (hz - c.z) * invR;
        }
      } else {
        // Skip small prop boxes when filtering for big acoustic reflectors
        if (minBigSize > 0 && Math.max(c.halfW, c.halfD) < minBigSize) continue;
        // Transform ray into box local XZ space (inverse Y rotation)
        const rox = ox - c.cx;
        const roz = oz - c.cz;
        const lox = rox * c.cosY - roz * c.sinY;
        const loz = rox * c.sinY + roz * c.cosY;
        const ldx = dx * c.cosY - dz * c.sinY;
        const ldz = dx * c.sinY + dz * c.cosY;

        let tMin = 0.05;
        let tMax = bestT;
        let hitAxis = -1;
        let hitSign = 1;

        if (Math.abs(ldx) < 1e-6) {
          if (Math.abs(lox) > c.halfW) continue;
        } else {
          const tx1 = (-c.halfW - lox) / ldx;
          const tx2 = (c.halfW - lox) / ldx;
          const tNear = Math.min(tx1, tx2);
          const tFar = Math.max(tx1, tx2);
          if (tNear > tMin) {
            tMin = tNear;
            hitAxis = 0;
            hitSign = ldx > 0 ? -1 : 1;
          }
          tMax = Math.min(tMax, tFar);
          if (tMin > tMax) continue;
        }

        if (Math.abs(ldz) < 1e-6) {
          if (Math.abs(loz) > c.halfD) continue;
        } else {
          const tz1 = (-c.halfD - loz) / ldz;
          const tz2 = (c.halfD - loz) / ldz;
          const tNear = Math.min(tz1, tz2);
          const tFar = Math.max(tz1, tz2);
          if (tNear > tMin) {
            tMin = tNear;
            hitAxis = 2;
            hitSign = ldz > 0 ? -1 : 1;
          }
          tMax = Math.min(tMax, tFar);
          if (tMin > tMax) continue;
        }

        if (tMin >= bestT || hitAxis === -1) continue;
        const hitY = oy + dy * tMin;
        if (hitY <= c.topY) {
          bestT = tMin;
          bestCollider = c;
          const lnx = hitAxis === 0 ? hitSign : 0;
          const lnz = hitAxis === 2 ? hitSign : 0;
          bestNx = lnx * c.cosY + lnz * c.sinY;
          bestNy = 0;
          bestNz = -lnx * c.sinY + lnz * c.cosY;
        }
      }
    }

    if (!bestCollider) return null;
    return {
      distance: bestT,
      point: new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT),
      normal: new THREE.Vector3(bestNx, bestNy, bestNz).normalize(),
      collider: bestCollider,
    };
  }

  /**
   * Lightweight 3D occlusion check against large prop/structure colliders.
   * Skips small trunks (`radius < 0.9`) and colliders near `target` so the
   * target's own bastion never blocks its light above the tip.
   */
  public isSegmentOccluded(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    skipNearTargetDist = 28
  ): boolean {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const dz = target.z - origin.z;
    const segLenSq2D = dx * dx + dz * dz;
    if (segLenSq2D < 1e-4) return false;
    const skipSq = skipNearTargetDist * skipNearTargetDist;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (origin.y > c.topY && target.y > c.topY) continue;

      if (c.kind === 'circle') {
        if (c.radius < 0.9) continue;
        const tx = c.x - target.x;
        const tz = c.z - target.z;
        if (tx * tx + tz * tz < skipSq) continue;

        // Closest point on 2D segment [0, 1] to circle center
        const ox = c.x - origin.x;
        const oz = c.z - origin.z;
        const t = Math.max(0, Math.min(1, (ox * dx + oz * dz) / segLenSq2D));
        if (t < 0.01 || t > 0.98) continue;
        const cx = origin.x + dx * t;
        const cz = origin.z + dz * t;
        const distSq = (cx - c.x) * (cx - c.x) + (cz - c.z) * (cz - c.z);
        if (distSq < c.radius * c.radius) {
          const hitY = origin.y + dy * t;
          if (hitY <= c.topY) return true;
        }
      } else {
        const tx = c.cx - target.x;
        const tz = c.cz - target.z;
        if (tx * tx + tz * tz < skipSq) continue;

        // Transform segment into box local XZ space (inverse Y rotation)
        const rox = origin.x - c.cx;
        const roz = origin.z - c.cz;
        const lox = rox * c.cosY - roz * c.sinY;
        const loz = rox * c.sinY + roz * c.cosY;
        const ldx = dx * c.cosY - dz * c.sinY;
        const ldz = dx * c.sinY + dz * c.cosY;

        let tMin = 0.01;
        let tMax = 0.98;
        if (Math.abs(ldx) < 1e-6) {
          if (Math.abs(lox) > c.halfW) continue;
        } else {
          const tx1 = (-c.halfW - lox) / ldx;
          const tx2 = (c.halfW - lox) / ldx;
          tMin = Math.max(tMin, Math.min(tx1, tx2));
          tMax = Math.min(tMax, Math.max(tx1, tx2));
          if (tMin > tMax) continue;
        }
        if (Math.abs(ldz) < 1e-6) {
          if (Math.abs(loz) > c.halfD) continue;
        } else {
          const tz1 = (-c.halfD - loz) / ldz;
          const tz2 = (c.halfD - loz) / ldz;
          tMin = Math.max(tMin, Math.min(tz1, tz2));
          tMax = Math.min(tMax, Math.max(tz1, tz2));
          if (tMin > tMax) continue;
        }
        const hitY = origin.y + dy * tMin;
        if (hitY <= c.topY) return true;
      }
    }
    return false;
  }

  /** Push `pos` cleanly out of any overlapping solid collider (2 sliding passes), for bodies up to `CELL_MARGIN` in radius. */
  public resolve(pos: THREE.Vector3, playerRadius = 0.7): void {
    if (this.cellCount !== this.colliders.length) this.buildCells();
    for (let pass = 0; pass < 2; pass++) {
      const list = this.cells.get(Math.floor(pos.x / CELL_SIZE) * CELL_STRIDE + Math.floor(pos.z / CELL_SIZE));
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        // Allow flying freely over shorter props, walls, and trees
        if (pos.y > c.topY + 0.4) continue;

        if (c.kind === 'circle') {
          const dx = pos.x - c.x;
          const dz = pos.z - c.z;
          const minDist = c.radius + playerRadius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            if (distSq < 1e-6) {
              pos.x += minDist;
            } else {
              const dist = Math.sqrt(distSq);
              const push = (minDist - dist) / dist;
              pos.x += dx * push;
              pos.z += dz * push;
            }
          }
        } else {
          // Transform player point into box local space (inverse Y rotation)
          const rx = pos.x - c.cx;
          const rz = pos.z - c.cz;
          const lx = rx * c.cosY - rz * c.sinY;
          const lz = rx * c.sinY + rz * c.cosY;

          const ex = c.halfW + playerRadius;
          const ez = c.halfD + playerRadius;

          if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
            // Find closest point inside inner box to handle rounded corner sliding cleanly
            const clampedX = Math.max(-c.halfW, Math.min(c.halfW, lx));
            const clampedZ = Math.max(-c.halfD, Math.min(c.halfD, lz));
            const dx = lx - clampedX;
            const dz = lz - clampedZ;
            const dSq = dx * dx + dz * dz;

            let newLx = lx;
            let newLz = lz;

            if (dSq > 1e-6) {
              // Corner/edge zone: push out along radial normal
              const d = Math.sqrt(dSq);
              if (d < playerRadius) {
                const push = (playerRadius - d) / d;
                newLx += dx * push;
                newLz += dz * push;
              } else {
                continue;
              }
            } else {
              // Deep inside box: push out along shortest axis
              const penX = ex - Math.abs(lx);
              const penZ = ez - Math.abs(lz);
              if (penX < penZ) {
                newLx = lx >= 0 ? ex : -ex;
              } else {
                newLz = lz >= 0 ? ez : -ez;
              }
            }

            // Transform back to world space
            pos.x = c.cx + newLx * c.cosY + newLz * c.sinY;
            pos.z = c.cz - newLx * c.sinY + newLz * c.cosY;
          }
        }
      }
    }
  }
}
