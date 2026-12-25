import * as THREE from 'three';
import { PoiKit, Random, V } from './poiKit';

type P = [number, number, number];

/** Where the joints of a starved body are, in meters for a man of 1.8 m. Left out, a limb is missing or buried. */
interface Pose {
  head: P;
  chest: P;
  pelvis: P;
  elbows: [P, P];
  hands: [P, P];
  knees?: [P, P];
  feet?: [P, P];
}

/** Hangs from its neck at the origin. */
const HANGED: Pose = {
  head: [0.07, 0.05, 0.1],
  chest: [0, -0.32, 0],
  pelvis: [0.02, -0.82, 0.02],
  elbows: [[-0.29, -0.55, 0.02], [0.28, -0.56, -0.03]],
  hands: [[-0.27, -0.88, 0.08], [0.3, -0.9, 0.05]],
  knees: [[-0.12, -1.28, 0.06], [0.11, -1.26, 0.1]],
  feet: [[-0.1, -1.72, -0.02], [0.13, -1.68, -0.04]],
};

/** On hands and knees, dragging itself along +z. */
const CRAWLING: Pose = {
  head: [0.03, 0.46, 0.72],
  chest: [0, 0.47, 0.28],
  pelvis: [0, 0.5, -0.24],
  elbows: [[-0.36, 0.3, 0.5], [0.33, 0.26, 0.62]],
  hands: [[-0.34, 0.02, 0.78], [0.3, 0.03, 1.12]],
  knees: [[-0.2, 0.08, -0.14], [0.19, 0.08, -0.42]],
  feet: [[-0.2, 0.06, -0.72], [0.22, 0.05, -0.98]],
};

/** Grown into something from the waist down, one arm stretched out along +z and up. */
const TRAPPED: Pose = {
  head: [0.05, 0.66, 0.42],
  chest: [0, 0.42, 0.2],
  pelvis: [0, -0.05, 0],
  elbows: [[-0.38, 0.38, 0.45], [0.3, 0.72, 0.5]],
  hands: [[-0.4, 0.1, 0.75], [0.36, 1.08, 0.72]],
};

/** Slumped over a pike that runs up through the origin, limbs hanging. */
const IMPALED: Pose = {
  head: [0.06, 0.02, 0.42],
  chest: [0, 0.02, 0.1],
  pelvis: [0, -0.5, -0.06],
  elbows: [[-0.3, -0.26, 0.28], [0.31, -0.22, 0.24]],
  hands: [[-0.28, -0.62, 0.36], [0.35, -0.58, 0.3]],
  knees: [[-0.13, -0.92, 0.08], [0.14, -0.96, -0.02]],
  feet: [[-0.1, -1.36, -0.1], [0.17, -1.42, -0.14]],
};

export const POSES = { hanged: HANGED, crawling: CRAWLING, trapped: TRAPPED, impaled: IMPALED };

/** Charred, never pale: anything bone-white out there has to be a Host. */
const FLESH = ['#4a3f39', '#3c332f', '#54473f', '#332b28'];
const RAGS = ['#231f1d', '#2c2522', '#1d1918', '#352b26'];

const v = (p: P): THREE.Vector3 => V(p[0], p[1], p[2]);

/** A torn strip of cloth from the line a-b, hanging `length` meters. */
export function rag(kit: PoiKit, tint: string, a: THREE.Vector3, b: THREE.Vector3, length: number, random: Random, blow = 0.12): void {
  const strips = 4;
  const across = b.clone().sub(a);
  const out = V(-across.z, 0, across.x).normalize();
  const at = (i: number, t: number, drop: number): THREE.Vector3 =>
    a.clone().addScaledVector(across, i / strips).addScaledVector(out, Math.sin(i * 1.9 + t * 3) * blow * t).add(V(0, -drop, 0));
  const drops = Array.from({ length: strips + 1 }, () => length * (0.55 + random() * 0.5));
  for (let i = 0; i < strips; i++) {
    const mid = length * 0.5;
    kit.quad('cloth', tint, at(i, 0, 0), at(i, 0.5, mid), at(i + 1, 0.5, mid), at(i + 1, 0, 0));
    // Each strip ends in a point of its own
    kit.tri('cloth', tint, at(i, 0.5, mid), at(i + 0.4, 1, Math.max(mid * 1.15, drops[i])), at(i + 1, 0.5, mid));
  }
}

/** One of the dead: skin over bones, in the rags of a robe. `cloak` hangs a longer cloth from the shoulders. */
export function deadFigure(kit: PoiKit, pose: Pose, random: Random, cloak = false): void {
  const flesh = FLESH[Math.floor(random() * FLESH.length)];
  const cloth = RAGS[Math.floor(random() * RAGS.length)];
  const loose = (p: P): THREE.Vector3 => v(p).add(V((random() - 0.5) * 0.09, (random() - 0.5) * 0.07, (random() - 0.5) * 0.09));
  const limb = (points: THREE.Vector3[], radii: number[]): void => kit.tube('cloth', flesh, points, radii, 5);

  const chest = v(pose.chest);
  const pelvis = v(pose.pelvis);
  const spine = chest.clone().sub(pelvis).normalize();
  const across = V(1, 0, 0);
  const waist = chest.clone().lerp(pelvis, 0.62);
  const collar = chest.clone().addScaledVector(spine, 0.2);
  kit.tube('cloth', flesh, [collar, chest, waist, pelvis, pelvis.clone().addScaledVector(spine, -0.1)], [0.1, 0.165, 0.095, 0.13, 0.07], 7);
  // Ribs
  for (let i = 0; i < 4; i++) {
    const c = chest.clone().addScaledVector(spine, 0.09 - i * 0.075);
    const front = across.clone().cross(spine);
    const pts = [-1, -0.5, 0, 0.5, 1].map((k) => c.clone().addScaledVector(across, Math.sin(k * 1.9) * 0.16).addScaledVector(front, Math.cos(k * 1.9) * 0.155));
    kit.tube('cloth', flesh, pts, pts.map(() => 0.018), 3);
  }

  const head = loose(pose.head);
  limb([collar, head], [0.05, 0.045]);
  kit.at({ x: head.x, y: head.y + 0.06, z: head.z, rx: 0.5 + random() * 0.4, rz: (random() - 0.5) * 0.7 }, () => {
    const skull = new THREE.IcosahedronGeometry(0.12, 1);
    skull.scale(0.86, 1.08, 1);
    kit.geo('cloth', flesh, skull);
    kit.box('cloth', flesh, 0, -0.11, 0.05, 0.11, 0.09, 0.11);
    for (const s of [-1, 1]) kit.box('cloth', '#0c0909', s * 0.043, 0, 0.098, 0.05, 0.05, 0.04);
  });

  for (const k of [0, 1] as const) {
    const s = k === 0 ? -1 : 1;
    const shoulder = collar.clone().addScaledVector(across, s * 0.19).addScaledVector(spine, -0.05);
    const elbow = loose(pose.elbows[k]);
    const hand = loose(pose.hands[k]);
    limb([collar, shoulder, elbow, hand], [0.06, 0.058, 0.036, 0.026]);
    const reach = hand.clone().sub(elbow).normalize();
    for (let f = -1; f <= 1; f++) {
      const tip = hand.clone().addScaledVector(reach, 0.15).add(V(f * 0.05, -0.03, 0));
      limb([hand, tip], [0.018, 0.008]);
    }
    if (!pose.knees || !pose.feet) continue;
    const hip = pelvis.clone().addScaledVector(across, s * 0.1);
    const knee = loose(pose.knees[k]);
    const foot = loose(pose.feet[k]);
    limb([hip, hip.clone().lerp(knee, 0.5), knee, foot], [0.08, 0.062, 0.05, 0.03]);
    limb([foot, foot.clone().add(V(0, -0.09, 0.1))], [0.034, 0.02]);
  }

  // What is left of the robe
  const hipL = pelvis.clone().add(V(-0.17, 0.08, 0.1));
  const hipR = pelvis.clone().add(V(0.17, 0.08, 0.1));
  rag(kit, cloth, hipL, hipR, 0.55, random);
  rag(kit, cloth, hipR.clone().add(V(0, 0, -0.2)), hipL.clone().add(V(0, 0, -0.2)), 0.7, random);
  if (!cloak) return;
  const back = collar.clone().add(V(0, 0.02, -0.12));
  rag(kit, cloth, back.clone().add(V(0.27, 0, 0.05)), back.clone().add(V(-0.27, 0, 0.05)), 1.5, random, 0.22);
  rag(kit, cloth, collar.clone().add(V(-0.25, 0, 0.06)), back.clone().add(V(-0.24, 0, 0)), 1.2, random, 0.2);
  rag(kit, cloth, back.clone().add(V(0.24, 0, 0)), collar.clone().add(V(0.25, 0, 0.06)), 1.2, random, 0.2);
}
