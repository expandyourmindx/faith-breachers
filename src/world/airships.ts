import * as THREE from 'three';
import { audioBus } from '../audio/events';

interface ActiveShot {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  duration: number;
  isImpact: boolean;
}

interface AirshipInstance {
  group: THREE.Group;
  muzzleFlash: THREE.Mesh;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  altitude: number;
  bobPhase: number;
  fireTimer: number;
  scale: number;
  length: number;
}

export function buildZeppelinGroup(
  hullMat: THREE.Material,
  ribMat: THREE.Material,
  finMat: THREE.Material,
  lightMat: THREE.Material
): { group: THREE.Group; muzzleFlash: THREE.Mesh } {
  const group = new THREE.Group();

  // Main rigid dirigible hull (pointing along +Z)
  const hullGeo = new THREE.SphereGeometry(1, 20, 12);
  hullGeo.scale(1.0, 0.92, 4.6);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  group.add(hull);

  // Structural metal ribs along the envelope
  const ribOffsets = [-3.0, -1.8, -0.6, 0.6, 1.8, 3.0];
  for (const z of ribOffsets) {
    const t = z / 4.6;
    const r = Math.sqrt(Math.max(0.05, 1 - t * t));
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.01, 0.035, 6, 20),
      ribMat
    );
    rib.scale.set(1.0, 0.92, 1.0);
    rib.position.z = z;
    group.add(rib);
  }

  // Cruciform rear tail fins
  const hFin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.9), finMat);
  hFin.position.set(0, 0, -3.55);
  group.add(hFin);

  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 1.9), finMat);
  vFin.position.set(0, 0, -3.55);
  group.add(vFin);

  // Underslung armored gondola / control car
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 2.3), ribMat);
  gondola.position.set(0, -1.18, 0.7);
  group.add(gondola);

  // Struts connecting gondola to hull
  for (const sz of [-0.2, 1.6]) {
    for (const sx of [-0.22, 0.22]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.06), finMat);
      strut.position.set(sx, -0.95, sz);
      group.add(strut);
    }
  }

  // Side engine nacelles
  for (const side of [-1.05, 1.05]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 6), ribMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(side, -0.58, -0.8);
    group.add(nacelle);
  }

  // Faint running / bridge lights (tiny, purely atmospheric)
  const navPositions: [number, number, number][] = [
    [0, -1.12, 1.9],
    [-1.12, 0, 0.2],
    [1.12, 0, 0.2],
    [0, 0, -4.65],
  ];
  for (const [lx, ly, lz] of navPositions) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), lightMat);
    lamp.position.set(lx, ly, lz);
    group.add(lamp);
  }

  // Brief muzzle flash sphere beneath the gondola
  const flashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffbe66'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const muzzleFlash = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), flashMat);
  muzzleFlash.position.set(0, -1.42, 0.9);
  group.add(muzzleFlash);

  return { group, muzzleFlash };
}

export class AirshipSystem {
  private scene: THREE.Scene;
  private ships: AirshipInstance[] = [];
  private shots: ActiveShot[] = [];
  private tracerGeo: THREE.BufferGeometry;
  private tracerMat: THREE.MeshBasicMaterial;
  private impactGeo: THREE.BufferGeometry;
  private impactMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const hullMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1f1e22'),
      roughness: 0.78,
      metalness: 0.28,
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#141316'),
      roughness: 0.65,
      metalness: 0.5,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#19171a'),
      roughness: 0.85,
      metalness: 0.25,
    });
    const lightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff9d47'),
    });

    this.tracerGeo = new THREE.CylinderGeometry(0.28, 0.08, 9.0, 6);
    this.tracerGeo.rotateX(Math.PI / 2);
    this.tracerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffb85c'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.impactGeo = new THREE.SphereGeometry(1, 10, 8);
    this.impactMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff7033'),
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // 3 large, imposing zeppelins patrolling slowly at different radii and altitudes
    const configs = [
      { radius: 460, angle: 0.6, speed: 0.011, alt: 122, scale: 14.5, fireDelay: 4.5 },
      { radius: 590, angle: 2.75, speed: -0.0085, alt: 162, scale: 17.5, fireDelay: 9.5 },
      { radius: 720, angle: 4.85, speed: 0.0065, alt: 198, scale: 20.0, fireDelay: 13.0 },
    ];

    for (const cfg of configs) {
      const { group, muzzleFlash } = buildZeppelinGroup(hullMat, ribMat, finMat, lightMat);
      group.scale.setScalar(cfg.scale);
      scene.add(group);

      this.ships.push({
        group,
        muzzleFlash,
        orbitRadius: cfg.radius,
        orbitAngle: cfg.angle,
        orbitSpeed: cfg.speed,
        altitude: cfg.alt,
        bobPhase: cfg.angle * 2.1,
        fireTimer: cfg.fireDelay,
        scale: cfg.scale,
        length: 9.2 * cfg.scale,
      });
    }
  }

  private spawnShot(ship: AirshipInstance, cameraPos: THREE.Vector3): void {
    // Muzzle flash
    const flashMat = ship.muzzleFlash.material as THREE.MeshBasicMaterial;
    flashMat.opacity = 1.0;

    // World origin under the gondola
    const origin = new THREE.Vector3(0, -1.42, 0.9);
    ship.group.localToWorld(origin);

    // Pick a nondescript distant point outward away from the playable center
    const outAngle = ship.orbitAngle + (Math.random() - 0.5) * 0.9;
    const targetDist = ship.orbitRadius + 110 + Math.random() * 140;
    const end = new THREE.Vector3(
      Math.cos(outAngle) * targetDist,
      -2 + Math.random() * 10,
      Math.sin(outAngle) * targetDist
    );

    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
    mesh.position.copy(origin);
    mesh.lookAt(end);
    this.scene.add(mesh);

    this.shots.push({
      mesh,
      start: origin,
      end,
      age: 0,
      duration: 1.6 + Math.random() * 0.8,
      isImpact: false,
    });

    audioBus.emit('airship:fire', {
      position: { x: origin.x, y: origin.y, z: origin.z },
      target: { x: end.x, y: end.y, z: end.z },
      distance: origin.distanceTo(cameraPos),
    });
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3): void {
    for (const ship of this.ships) {
      ship.orbitAngle += ship.orbitSpeed * dt;

      const x = Math.cos(ship.orbitAngle) * ship.orbitRadius;
      const z = Math.sin(ship.orbitAngle) * ship.orbitRadius;
      const y = ship.altitude + Math.sin(elapsed * 0.35 + ship.bobPhase) * 2.2;
      ship.group.position.set(x, y, z);

      // Orient tangent to the orbit path
      const aheadAngle = ship.orbitAngle + (ship.orbitSpeed >= 0 ? 0.05 : -0.05);
      const tx = Math.cos(aheadAngle) * ship.orbitRadius;
      const tz = Math.sin(aheadAngle) * ship.orbitRadius;
      ship.group.lookAt(tx, y, tz);
      // Gentle buoyant roll
      ship.group.rotateZ(Math.sin(elapsed * 0.25 + ship.bobPhase) * 0.035);

      // Decay muzzle flash
      const flashMat = ship.muzzleFlash.material as THREE.MeshBasicMaterial;
      if (flashMat.opacity > 0.01) {
        flashMat.opacity = Math.max(0, flashMat.opacity - dt * 5.5);
      }

      // Very occasionally fire off into the distance
      ship.fireTimer -= dt;
      if (ship.fireTimer <= 0) {
        this.spawnShot(ship, cameraPos);
        ship.fireTimer = 9.0 + Math.random() * 11.0;
      }
    }

    // Update active tracers and distant impact flashes
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const shot = this.shots[i];
      shot.age += dt;
      const t = shot.age / shot.duration;

      if (!shot.isImpact) {
        if (t >= 1.0) {
          // Turn into a brief distant impact burst
          this.scene.remove(shot.mesh);
          (shot.mesh.material as THREE.Material).dispose();

          const burst = new THREE.Mesh(this.impactGeo, this.impactMat.clone());
          burst.position.copy(shot.end);
          burst.scale.setScalar(2.0);
          this.scene.add(burst);

          shot.mesh = burst;
          shot.age = 0;
          shot.duration = 0.75;
          shot.isImpact = true;

          audioBus.emit('airship:impact', {
            position: { x: shot.end.x, y: shot.end.y, z: shot.end.z },
            distance: shot.end.distanceTo(cameraPos),
          });
        } else {
          // Shallow arcing projectile
          shot.mesh.position.lerpVectors(shot.start, shot.end, t);
          shot.mesh.position.y += Math.sin(t * Math.PI) * 14.0;
          const nextT = Math.min(1, t + 0.05);
          const nextPos = new THREE.Vector3().lerpVectors(shot.start, shot.end, nextT);
          nextPos.y += Math.sin(nextT * Math.PI) * 14.0;
          shot.mesh.lookAt(nextPos);
        }
      } else {
        if (t >= 1.0) {
          this.scene.remove(shot.mesh);
          (shot.mesh.material as THREE.Material).dispose();
          this.shots.splice(i, 1);
        } else {
          shot.mesh.scale.setScalar(2.0 + t * 14.0);
          (shot.mesh.material as THREE.MeshBasicMaterial).opacity = (1.0 - t) * 0.75;
        }
      }
    }
  }
}
