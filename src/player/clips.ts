import * as THREE from 'three';
import { ARM_BONES, FINGER_IDS, FINGERS, GunPose, HandPose, setQuat, Side, Triple } from './armRig';

export type ClipId = 'fire' | 'reload' | 'melee' | 'equip';
export const CLIP_IDS: readonly ClipId[] = ['fire', 'reload', 'melee', 'equip'];
export type PartId = 'bolt' | 'hinge' | 'magazine' | 'trigger';
export const PART_IDS: readonly PartId[] = ['bolt', 'hinge', 'magazine', 'trigger'];

/**
 * How a key is reached. `flow` passes through the keys in one motion, `smooth` stops at each one, `snap` starts fast
 * and settles, `build` starts slow and hits, `hold` waits and jumps.
 */
export type Ease = 'flow' | 'smooth' | 'linear' | 'snap' | 'build' | 'hold';

/** `t` runs from 0 to 1. `at: null` is the gun's resting pose, and follows it when that changes. */
export interface Key<T> {
  t: number;
  ease?: Ease;
  at: T | null;
}
/** Away from the resting pose, so a clip survives moving the gun: meters, and a turn around the gun's middle. */
export interface GunKey {
  pos: Triple;
  rot: Triple;
}
export interface HandKey extends HandPose {
  bones: Record<string, Triple>;
}
/** 0 is at rest, 1 is all the way out. A `held` magazine moves with the left hand until the next key. */
export interface PartKey extends Key<number> {
  held?: boolean;
}
export interface SoundKey {
  t: number;
  id: string;
}
/** Every clip ends in the resting pose, and starts there too unless a track has a key at 0. */
export interface Clip {
  /** Seconds. A reload always lasts as long as the gun's reload, and a shot never longer than the time between shots. */
  length: number;
  gun?: Key<GunKey>[];
  R?: Key<HandKey>[];
  L?: Key<HandKey>[];
  parts?: Partial<Record<PartId, PartKey[]>>;
  sounds?: SoundKey[];
}

/** The joints a hand key holds: the palm, then every finger. */
export const HAND_BONES: Record<Side, readonly string[]> = {
  R: [ARM_BONES.R.palm, ...FINGER_IDS.flatMap((f) => FINGERS.R[f])],
  L: [ARM_BONES.L.palm, ...FINGER_IDS.flatMap((f) => FINGERS.L[f])],
};

// A pose is a flat list of numbers, so everything can be blended the same way.
// Gun: position 0-2, quaternion 3-6. Hand: the same, elbow 7, joints from 8.
const GUN = 7;
export const JOINTS_AT = 8;
const HAND = JOINTS_AT + 16 * 3;

/** Everything in the arms' space, in meters. */
export class PoseSample {
  public readonly gun = new Float64Array(GUN);
  public readonly R = new Float64Array(HAND);
  public readonly L = new Float64Array(HAND);
  /** Whether the hand is on the gun at this moment, not on its way there. */
  public readonly onGun: Record<Side, boolean> = { R: true, L: true };
  /** NaN: the clip leaves this part alone. */
  public readonly parts: Record<PartId, number> = { bolt: NaN, hinge: NaN, magazine: NaN, trigger: NaN };
  /** The magazine is in the hand: how far that took it, in the gun's space. */
  public held = false;
  public readonly heldPos = new THREE.Vector3();
  public readonly heldQuat = new THREE.Quaternion();

  public copy(o: PoseSample): void {
    this.gun.set(o.gun);
    this.R.set(o.R);
    this.L.set(o.L);
    this.onGun.R = o.onGun.R;
    this.onGun.L = o.onGun.L;
    for (const id of PART_IDS) this.parts[id] = o.parts[id];
    this.held = o.held;
    this.heldPos.copy(o.heldPos);
    this.heldQuat.copy(o.heldQuat);
  }

  /** Blends from `o` to this pose. `w` 1 is this pose. Moving parts are left out. */
  public blendFrom(o: PoseSample, w: number): void {
    mixPose(o.gun, this.gun, w);
    mixPose(o.R, this.R, w);
    mixPose(o.L, this.L, w);
  }
}

export interface RestPose {
  gun: GunPose;
  hands: Record<Side, HandPose>;
  bones: Record<string, Triple>;
}

interface Track {
  times: number[];
  eases: Ease[];
  values: Float64Array[];
}
interface HandTrack extends Track {
  onGun: boolean[];
}
interface PartTrack extends Track {
  /** For each key, the key where the hand took the part, or -1. */
  takenAt: number[];
  /** Where the hand was on the gun when it took the part. */
  grabs: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion } | null>;
}
export interface CompiledClip {
  length: number;
  gun: Track;
  R: HandTrack;
  L: HandTrack;
  parts: Partial<Record<PartId, PartTrack>>;
  sounds: SoundKey[];
}

const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

function mixPose(from: Float64Array, to: Float64Array, w: number): void {
  const sign = alignment(from, to);
  for (let i = 0; i < to.length; i++) {
    const a = i >= 3 && i < 7 ? from[i] * sign : from[i];
    to[i] = a + (to[i] - a) * w;
  }
  normalizeQuat(to);
}

/** -1 when the two quaternions describe the turn from opposite sides, which would blend the long way round. */
function alignment(a: Float64Array, b: Float64Array): number {
  return a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
}

function align(a: Float64Array, b: Float64Array): void {
  if (alignment(a, b) < 0) for (let i = 3; i < 7; i++) b[i] = -b[i];
}

function normalizeQuat(a: Float64Array): void {
  const l = Math.hypot(a[3], a[4], a[5], a[6]) || 1;
  for (let i = 3; i < 7; i++) a[i] /= l;
}

export function writeGun(out: Float64Array, pose: { pos: Triple; rot: Triple }): void {
  out.set(pose.pos, 0);
  setQuat(q, pose.rot).toArray(out as unknown as number[], 3);
}

/** A hand in its own space: on the gun (in meters) or in the arms' space. */
function writeHand(out: Float64Array, side: Side, hand: HandPose, bones: Record<string, Triple>, gunScale: number): void {
  writeGun(out, hand);
  if (hand.onGun) for (let i = 0; i < 3; i++) out[i] *= gunScale;
  out[7] = hand.elbow;
  HAND_BONES[side].forEach((name, i) => out.set(bones[name] ?? [0, 0, 0], JOINTS_AT + i * 3));
}

/** Moves a hand from the gun's space to the arms' space, or back. */
function changeSpace(hand: Float64Array, gun: Float64Array, toGun: boolean): void {
  q.fromArray(gun as unknown as number[], 3);
  v.fromArray(hand as unknown as number[]);
  q2.fromArray(hand as unknown as number[], 3);
  if (toGun) {
    q.invert();
    v.sub(v2.fromArray(gun as unknown as number[])).applyQuaternion(q);
  } else {
    v.applyQuaternion(q).add(v2.fromArray(gun as unknown as number[]));
  }
  q2.premultiply(q);
  v.toArray(hand as unknown as number[]);
  q2.toArray(hand as unknown as number[], 3);
}

export function writeRest(out: PoseSample, rest: RestPose): void {
  writeGun(out.gun, rest.gun);
  for (const side of ['R', 'L'] as const) {
    writeHand(out[side], side, rest.hands[side], rest.bones, rest.gun.scale);
    out.onGun[side] = rest.hands[side].onGun;
    if (out.onGun[side]) changeSpace(out[side], out.gun, false);
  }
  for (const id of PART_IDS) out.parts[id] = NaN;
  out.held = false;
}

/** Adds the resting pose at both ends, unless there is a key at the start. */
function build<T>(keys: Key<T>[] | undefined, write: (at: T | null) => Float64Array): Track {
  const track: Track = { times: [], eases: [], values: [] };
  const add = (t: number, ease: Ease, value: Float64Array): void => {
    const last = track.values[track.values.length - 1];
    if (last && value.length > 1) align(last, value);
    if (last && value.length === HAND) {
      // The elbow takes the short way round as well
      while (value[7] - last[7] > Math.PI) value[7] -= Math.PI * 2;
      while (value[7] - last[7] < -Math.PI) value[7] += Math.PI * 2;
    }
    track.times.push(t);
    track.eases.push(ease);
    track.values.push(value);
  };
  if (!keys?.length || keys[0].t > 0) add(0, 'flow', write(null));
  for (const k of keys ?? []) add(k.t, k.ease ?? 'flow', write(k.at));
  add(1, 'flow', write(null));
  return track;
}

export function compileClip(clip: Clip, rest: RestPose): CompiledClip {
  const restQ = setQuat(new THREE.Quaternion(), rest.gun.rot);
  const gun = build(clip.gun, (at) => {
    const out = new Float64Array(GUN);
    writeGun(out, rest.gun);
    if (at) {
      for (let i = 0; i < 3; i++) out[i] += at.pos[i];
      setQuat(q, at.rot).multiply(restQ).toArray(out as unknown as number[], 3);
    }
    return out;
  });
  const hand = (side: Side): HandTrack => {
    const keys = clip[side];
    const track = build(keys, (at) => {
      const out = new Float64Array(HAND);
      writeHand(out, side, at ?? rest.hands[side], at?.bones ?? rest.bones, rest.gun.scale);
      return out;
    });
    const home = rest.hands[side].onGun;
    const onGun = (keys ?? []).map((k) => k.at?.onGun ?? home);
    if (onGun.length < track.times.length - 1) onGun.unshift(home);
    onGun.push(home);
    return { ...track, onGun };
  };
  const out: CompiledClip = { length: clip.length, gun, R: hand('R'), L: hand('L'), parts: {}, sounds: clip.sounds ?? [] };
  for (const id of PART_IDS) {
    const keys = clip.parts?.[id];
    if (!keys?.length) continue;
    const track = build<number>(keys, (at) => new Float64Array([at ?? 0]));
    const lead = track.times.length - 1 - keys.length;
    const part: PartTrack = { ...track, takenAt: track.times.map(() => -1), grabs: track.times.map(() => null) };
    keys.forEach((k, i) => {
      if (!k.held) return;
      const at = i + lead;
      part.takenAt[at] = i > 0 && keys[i - 1].held ? part.takenAt[at - 1] : at;
      if (part.takenAt[at] !== at) return;
      sampleTrack(out.gun, k.t, compileGun);
      sampleHand(out.L, k.t, compileGun, compileHand);
      changeSpace(compileHand, compileGun, true);
      part.grabs[at] = {
        pos: new THREE.Vector3().fromArray(compileHand as unknown as number[]),
        quat: new THREE.Quaternion().fromArray(compileHand as unknown as number[], 3),
      };
    });
    out.parts[id] = part;
  }
  return out;
}
const compileGun = new Float64Array(GUN);
const compileHand = new Float64Array(HAND);

function segmentAt(track: Track, t: number): number {
  let i = 0;
  while (i < track.times.length - 2 && track.times[i + 1] <= t) i++;
  return i;
}

function easeWeight(ease: Ease, u: number): number {
  switch (ease) {
    case 'linear': return u;
    case 'snap': return 1 - (1 - u) ** 3;
    case 'build': return u ** 3;
    case 'hold': return u >= 1 ? 1 : 0;
    default: return u * u * (3 - 2 * u);
  }
}

/** The speed to pass a key at: none where the motion turns around, so it never swings past a key. */
function passingSpeed(before: number, after: number): number {
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

/** Between key `i` and the next. `before` and `after` are their neighbours, which only `flow` looks at. */
function interpolate(track: Track, i: number, t: number, before: Float64Array | null, a: Float64Array, b: Float64Array, after: Float64Array | null, out: Float64Array): void {
  const { times, eases } = track;
  const span = times[i + 1] - times[i];
  const u = span > 1e-6 ? THREE.MathUtils.clamp((t - times[i]) / span, 0, 1) : 1;
  const ease = eases[i + 1];
  if (ease !== 'flow') {
    const w = easeWeight(ease, u);
    for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * w;
    return;
  }
  const spanBefore = before && eases[i] === 'flow' ? times[i] - times[i - 1] : 0;
  const spanAfter = after && eases[i + 2] === 'flow' ? times[i + 2] - times[i + 1] : 0;
  const u2 = u * u;
  const u3 = u2 * u;
  for (let k = 0; k < out.length; k++) {
    const speed = (b[k] - a[k]) / Math.max(span, 1e-6);
    const m0 = spanBefore > 1e-6 ? passingSpeed((a[k] - before![k]) / spanBefore, speed) : 0;
    const m1 = spanAfter > 1e-6 ? passingSpeed(speed, (after![k] - b[k]) / spanAfter) : 0;
    out[k] = (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * span * m0 + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * span * m1;
  }
}

function sampleTrack(track: Track, t: number, out: Float64Array): number {
  const i = segmentAt(track, t);
  const { values } = track;
  interpolate(track, i, t, values[i - 1] ?? null, values[i], values[i + 1], values[i + 2] ?? null, out);
  if (out.length > 1) normalizeQuat(out);
  return i;
}

const near = [new Float64Array(HAND), new Float64Array(HAND), new Float64Array(HAND), new Float64Array(HAND)];

/** Writes the hand in the arms' space. Returns whether it is on the gun. */
function sampleHand(track: HandTrack, t: number, gun: Float64Array, out: Float64Array): boolean {
  const i = segmentAt(track, t);
  // On the gun at both ends: move with it. Otherwise the hand travels through the air
  const onGun = track.onGun[i] && track.onGun[i + 1];
  for (let k = 0; k < 4; k++) {
    const value = track.values[i - 1 + k];
    if (!value) continue;
    near[k].set(value);
    if (track.onGun[i - 1 + k] !== onGun) changeSpace(near[k], gun, onGun);
  }
  const hasBefore = i > 0;
  const hasAfter = i + 2 < track.values.length;
  if (hasBefore) align(near[1], near[0]);
  align(near[1], near[2]);
  if (hasAfter) align(near[2], near[3]);
  interpolate(track, i, t, hasBefore ? near[0] : null, near[1], near[2], hasAfter ? near[3] : null, out);
  normalizeQuat(out);
  if (onGun) changeSpace(out, gun, false);
  return onGun;
}

const one = new Float64Array(1);
/** The share of the way home, at its end, where a carried magazine lines up with the gun. */
const SEAT = 0.25;

export function sampleClip(clip: CompiledClip, t: number, out: PoseSample): void {
  sampleTrack(clip.gun, t, out.gun);
  out.onGun.R = sampleHand(clip.R, t, out.gun, out.R);
  out.onGun.L = sampleHand(clip.L, t, out.gun, out.L);
  out.held = false;
  for (const id of PART_IDS) {
    const track = clip.parts[id];
    if (!track) {
      out.parts[id] = NaN;
      continue;
    }
    const i = sampleTrack(track, t, one);
    out.parts[id] = one[0];
    const taken = track.takenAt[i];
    if (taken < 0) continue;
    // In the hand: it stays as far out as it was when taken, and the hand does the rest
    const grab = track.grabs[taken]!;
    near[0].set(out.L);
    changeSpace(near[0], out.gun, true);
    out.heldQuat.fromArray(near[0] as unknown as number[], 3).multiply(q.copy(grab.quat).invert());
    out.heldPos.fromArray(near[0] as unknown as number[]).sub(v.copy(grab.pos).applyQuaternion(out.heldQuat));
    out.held = true;
    const from = track.values[taken][0];
    const lastOfRun = track.takenAt[i + 1] !== taken;
    const u = (t - track.times[i]) / Math.max(1e-6, track.times[i + 1] - track.times[i]);
    const home = lastOfRun ? THREE.MathUtils.smoothstep(u, 1 - SEAT, 1) : 0;
    out.parts[id] = from + (track.values[i + 1][0] - from) * home;
    out.heldPos.multiplyScalar(1 - home);
    out.heldQuat.slerp(IDENTITY, home);
  }
}
