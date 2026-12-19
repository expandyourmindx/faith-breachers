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

export type Collider = CircleCollider | OrientedBoxCollider;

/**
 * Lightweight, smooth-sliding collision solver for terrain props, trees,
 * megalithic rock spikes, the Obelisk bastion, Mega Statues, ruins, and bridges.
 *
 * Collisions are skipped when the player's altitude exceeds `topY`,
 * allowing Fly mode to glide freely above cover walls and canopies.
 */
export class CollisionWorld {
  private colliders: Collider[] = [];

  public clear(): void {
    this.colliders.length = 0;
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

  /** Push `pos` cleanly out of any overlapping solid collider (2 sliding passes). */
  public resolve(pos: THREE.Vector3, playerRadius = 0.7): void {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.colliders.length; i++) {
        const c = this.colliders[i];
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
