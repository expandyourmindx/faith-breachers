import * as THREE from 'three';

export type Triple = [number, number, number];
export type Side = 'R' | 'L';
export const SIDES: readonly Side[] = ['R', 'L'];

/** Where the gun sits in the arms' space. Rotations here are YXZ radians. */
export interface GunPose {
  pos: Triple;
  rot: Triple;
  scale: number;
}

/** Where a wrist is, and how the elbow hangs. */
export interface HandPose {
  /** Holding the gun: `pos` and `rot` are on the gun, in its own units. Otherwise they are in the arms' space. */
  onGun: boolean;
  pos: Triple;
  rot: Triple;
  /** Swing of the elbow around the line from shoulder to wrist. */
  elbow: number;
}

export const ARM_BONES: Record<Side, { arm: string; elbow: string; wrist: string; palm: string }> = {
  R: { arm: 'R_arm_024', elbow: 'R_elbow_025', wrist: 'R_wrist_026', palm: 'R_palm_039' },
  L: { arm: 'L_arm_01', elbow: 'L_elbow_02', wrist: 'L_wrist_03', palm: 'L_palm_015' },
};

/** Joints from knuckle to tip. A finger curls by turning them towards negative X, on both hands. */
export const FINGERS: Record<Side, Record<FingerId, readonly string[]>> = {
  R: {
    thumb: ['R_thumb1_027', 'R_thumb2_028', 'R_thumb3_029'],
    index: ['R_point1_031', 'R_point2_032', 'R_point3_033'],
    middle: ['R_middle1_035', 'R_middle2_036', 'R_middle3_037'],
    ring: ['R_ring1_040', 'R_ring2_041', 'R_ring3_042'],
    pinky: ['R_pink1_044', 'R_pink2_045', 'R_pink3_046'],
  },
  L: {
    thumb: ['L_thumb1_04', 'L_thumb2_05', 'L_thumb3_06'],
    index: ['L_point1_08', 'L_point2_09', 'L_point3_010'],
    middle: ['L_middle1_012', 'L_middle2_013', 'L_middle3_00'],
    ring: ['L_ring1_016', 'L_ring2_017', 'L_ring3_018'],
    pinky: ['L_pink1_020', 'L_pink2_021', 'L_pink3_022'],
  },
};
export type FingerId = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export const FINGER_IDS: readonly FingerId[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Every bone in this rig points along its own -Z. */
const BONE_DIR = new THREE.Vector3(0, 0, -1);
/** The elbow angle counts from this direction: down and back, which no useful pose reaches along. */
const ELBOW_ZERO = new THREE.Vector3(0, -1, -1).normalize();

const euler = new THREE.Euler();
const n = new THREE.Vector3();
const u = new THREE.Vector3();
const v = new THREE.Vector3();
const pole = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const dir = new THREE.Vector3();
const want = new THREE.Vector3();
const swing = new THREE.Quaternion();
const armQ = new THREE.Quaternion();
const elbowQ = new THREE.Quaternion();
const localQ = new THREE.Quaternion();
const relQ = new THREE.Quaternion();
const invQ = new THREE.Quaternion();

export function setQuat(out: THREE.Quaternion, rot: Triple): THREE.Quaternion {
  return out.setFromEuler(euler.set(rot[0], rot[1], rot[2], 'YXZ'));
}

export function toTriple(q: THREE.Quaternion): Triple {
  euler.setFromQuaternion(q, 'YXZ');
  return [euler.x, euler.y, euler.z];
}

/** The two directions the elbow angle turns between, square to the line `along`. */
function elbowPlane(along: THREE.Vector3): void {
  u.copy(ELBOW_ZERO).addScaledVector(along, -ELBOW_ZERO.dot(along)).normalize();
  v.crossVectors(along, u);
}

/** One arm: puts the wrist where it is asked to be. All positions are in the space of the arms model's holder. */
export class ArmSolver {
  /** How far the shoulder had to move to reach, in that space. 0 when the arm is long enough. */
  public stretch = 0;
  public readonly elbowPos = new THREE.Vector3();
  public readonly shoulderPos = new THREE.Vector3();
  private readonly parentInv = new THREE.Matrix4();
  private readonly parentQ = new THREE.Quaternion();
  private readonly parentInvQ = new THREE.Quaternion();
  private readonly restShoulder = new THREE.Vector3();
  private readonly upper: number;
  private readonly lower: number;

  constructor(
    private readonly arm: THREE.Object3D,
    private readonly elbow: THREE.Object3D,
    private readonly wrist: THREE.Object3D,
    /** The pose the solver bends from: it keeps the arm's twist. */
    private readonly base: (bone: THREE.Object3D, out: THREE.Quaternion) => THREE.Quaternion,
    holder: THREE.Object3D
  ) {
    const m = new THREE.Matrix4();
    for (let o = arm.parent; o && o !== holder; o = o.parent) {
      o.updateMatrix();
      m.premultiply(o.matrix);
    }
    this.parentInv.copy(m).invert();
    const s = new THREE.Vector3();
    m.decompose(new THREE.Vector3(), this.parentQ, s);
    this.parentInvQ.copy(this.parentQ).invert();
    this.restShoulder.copy(arm.position).applyMatrix4(m);
    this.upper = elbow.position.length() * s.x;
    this.lower = wrist.position.length() * s.x;
  }

  public solve(wristPos: THREE.Vector3, wristQ: THREE.Quaternion, elbowAngle: number): void {
    const a = this.upper;
    const b = this.lower;
    shoulder.copy(this.restShoulder);
    n.subVectors(wristPos, shoulder);
    let d = Math.max(1e-5, n.length());
    n.divideScalar(d);
    const reach = THREE.MathUtils.clamp(d, Math.abs(a - b) + 0.02, (a + b) * 0.9995);
    this.stretch = Math.abs(d - reach);
    shoulder.addScaledVector(n, d - reach);
    d = reach;

    const along = (a * a - b * b + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    elbowPlane(n);
    pole.copy(u).multiplyScalar(Math.cos(elbowAngle)).addScaledVector(v, Math.sin(elbowAngle));
    this.elbowPos.copy(shoulder).addScaledVector(n, along).addScaledVector(pole, out);
    this.shoulderPos.copy(shoulder);

    // Upper arm
    armQ.copy(this.parentQ).multiply(this.base(this.arm, localQ));
    want.subVectors(this.elbowPos, shoulder).normalize();
    armQ.premultiply(swing.setFromUnitVectors(dir.copy(BONE_DIR).applyQuaternion(armQ), want));
    this.arm.position.copy(shoulder).applyMatrix4(this.parentInv);
    this.arm.quaternion.copy(this.parentInvQ).multiply(armQ);

    // Forearm. It takes half of the wrist's roll, as a real one does
    elbowQ.copy(armQ).multiply(this.base(this.elbow, localQ));
    want.subVectors(wristPos, this.elbowPos).normalize();
    elbowQ.premultiply(swing.setFromUnitVectors(dir.copy(BONE_DIR).applyQuaternion(elbowQ), want));
    relQ.copy(elbowQ).invert().multiply(wristQ).multiply(this.base(this.wrist, localQ).invert());
    let roll = 2 * Math.atan2(relQ.z, relQ.w);
    if (roll > Math.PI) roll -= Math.PI * 2;
    else if (roll < -Math.PI) roll += Math.PI * 2;
    elbowQ.multiply(relQ.set(0, 0, Math.sin(roll / 4), Math.cos(roll / 4)));
    this.elbow.quaternion.copy(invQ.copy(armQ).invert()).multiply(elbowQ);
    this.wrist.quaternion.copy(invQ.copy(elbowQ).invert()).multiply(wristQ);
  }

  /** The wrist after something turned the arm bones by hand. */
  public readWrist(pos: THREE.Vector3, q: THREE.Quaternion): void {
    armQ.copy(this.parentQ).multiply(this.arm.quaternion);
    elbowQ.copy(armQ).multiply(this.elbow.quaternion);
    pos.copy(this.arm.position).applyMatrix4(invMatrix.copy(this.parentInv).invert());
    pos.addScaledVector(dir.copy(BONE_DIR).applyQuaternion(armQ), this.upper);
    pos.addScaledVector(dir.copy(BONE_DIR).applyQuaternion(elbowQ), this.lower);
    q.copy(elbowQ).multiply(this.wrist.quaternion);
  }

  /** The angle that points the elbow as close to `point` as it can get. */
  public elbowAngleTowards(point: THREE.Vector3, wristPos: THREE.Vector3): number {
    n.subVectors(wristPos, this.shoulderPos).normalize();
    elbowPlane(n);
    dir.subVectors(point, this.shoulderPos);
    return Math.atan2(dir.dot(v), dir.dot(u));
  }
}
const invMatrix = new THREE.Matrix4();
