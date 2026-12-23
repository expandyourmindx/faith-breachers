import * as THREE from 'three';
import { ALL_FOLEY } from '../audio/config';
import { Side } from './armRig';
import { Clip, ClipId, CLIP_IDS, Ease, GunKey, HandKey, Key, PartId, PART_IDS, PartKey, SoundKey } from './clips';
import { ViewmodelSystem } from './viewmodel';

export type BodyTrack = 'gun' | Side;
type TrackId = BodyTrack | PartId | 'sounds';
type AnyKey = Key<unknown> | PartKey | SoundKey;

export interface TimelineHost {
  /** Runs a change that can be undone. */
  edit(change: () => void): void;
  refresh(): void;
  /** Puts the handles on this track's part. */
  selectTrack(track: BodyTrack): void;
  selectedTrack(): BodyTrack | null;
  /** How long the game gives this move, in seconds, and the gun's recoil. */
  game(weaponId: string, clip: ClipId): { seconds: number; kick: number };
  camera: THREE.Camera;
}

const CLIP_LABELS: Record<ClipId, string> = { fire: 'Fire', reload: 'Reload', melee: 'Melee', equip: 'Equip' };
const TRACK_LABELS: Record<TrackId, string> = {
  gun: 'Gun', R: 'Right hand', L: 'Left hand', bolt: 'Bolt', hinge: 'Barrels', magazine: 'Magazine', trigger: 'Trigger', sounds: 'Sounds',
};
const EASES: Array<[Ease, string]> = [
  ['flow', 'Flow through'], ['smooth', 'Slow in and out'], ['snap', 'Fast, then settle'], ['build', 'Slow, then hit'], ['linear', 'Even speed'], ['hold', 'Wait, then jump'],
];
const SOUNDS = [...ALL_FOLEY, 'player:reload', 'player:reload_end'];
const soundName = (id: string): string => id.replace(/^(foley|player):/, '').replace(/_/g, ' ');
/** The end is always the resting pose, so the last key sits just before it. */
const LAST = 0.99;
/** Keys closer than this are the same moment. */
const SAME = 0.004;
const SNAP_PX = 6;

/**
 * The timeline under Rig Studio. Put the playhead somewhere, pose, and that makes a key. All data lives in the gun's
 * `clips`, so undo and saving are the studio's own.
 */
export class RigTimeline {
  public readonly el: HTMLElement;
  public active = false;
  public playing = false;
  private clipId: ClipId = 'reload';
  private t = 0;
  private loop = true;
  private speed = 1;
  private selected = new Set<AnyKey>();
  private clipboard: Array<{ track: TrackId; key: AnyKey }> = [];
  private before: Record<BodyTrack, string> | null = null;
  private drag: { kind: 'head' } | { kind: 'keys'; x: number; starts: Map<AnyKey, number>; grabbed: number; moved: boolean } | null = null;
  private slidingPart: PartId | null = null;
  private lastFrame = 0;
  private shownModel = '';
  private note = '';

  constructor(private readonly vm: ViewmodelSystem, private readonly host: TimelineHost) {
    this.el = document.createElement('div');
    this.el.id = 'rig-timeline';
    this.el.addEventListener('pointerdown', this.onDown);
    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('change', this.onChange);
    this.el.addEventListener('input', this.onInput);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
  }

  private get clip(): Clip | undefined {
    return this.vm.restProfile.clips?.[this.clipId];
  }

  public setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.playing = false;
    this.selected.clear();
    this.el.classList.toggle('active', on);
    if (on) this.show();
    else this.vm.leaveClip();
  }

  /** Where the playhead is, for undo to come back to. */
  public getPlace(): { clip: ClipId; t: number } {
    return { clip: this.clipId, t: this.t };
  }

  /** After undo, or when another gun was picked. */
  public reset(place?: { clip: ClipId; t: number }): void {
    this.selected.clear();
    this.playing = false;
    if (place) {
      this.clipId = place.clip;
      this.t = place.t;
    }
    if (this.active) this.show();
  }

  public update(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.active) return;
    // The gun's model may still be loading when it is picked, and the rows depend on it
    const model = this.vm.weaponLoaded ? this.vm.activeWeaponId : '';
    if (model !== this.shownModel) {
      this.shownModel = model;
      this.show();
    }
    if (!this.playing) return;
    const from = this.t;
    let t = from + (dt * this.speed) / this.seconds();
    if (t >= 1) {
      this.soundsBetween(from, 1.001);
      if (this.loop) {
        t = 0;
        this.start();
      } else {
        t = 0;
        this.playing = false;
        this.render();
      }
    } else this.soundsBetween(from, t);
    this.t = t;
    this.vm.showClip(this.clipId, t);
    this.placeHead();
  }

  private start(): void {
    if (this.clipId === 'fire') this.vm.flash();
    this.soundsBetween(-1, 0.00001);
  }

  private soundsBetween(from: number, to: number): void {
    for (const s of this.clip?.sounds ?? []) if (s.t > from && s.t <= to) this.vm.playFoley(s.id, this.host.camera);
  }

  private seconds(): number {
    const game = this.host.game(this.vm.activeWeaponId, this.clipId).seconds;
    if (this.clipId === 'reload') return game;
    const own = this.clip?.length ?? game;
    return this.clipId === 'fire' ? Math.min(own, game) : own;
  }

  private show(): void {
    this.vm.showClip(this.clipId, this.t);
    this.host.refresh();
    this.render();
  }

  private seek(t: number): void {
    this.t = THREE.MathUtils.clamp(t, 0, 1);
    this.playing = false;
    this.note = '';
    this.vm.showClip(this.clipId, this.t);
    this.host.refresh();
    this.placeHead();
    this.refreshControls();
  }

  // --- Keys ---

  private ensureClip(): Clip {
    const rest = this.vm.restProfile;
    const clips = (rest.clips ??= {});
    return (clips[this.clipId] ??= { length: this.host.game(this.vm.activeWeaponId, this.clipId).seconds });
  }

  private keysOf(track: TrackId): AnyKey[] {
    const { clip } = this;
    if (!clip) return [];
    if (track === 'sounds') return clip.sounds ?? [];
    if (track === 'gun' || track === 'R' || track === 'L') return clip[track] ?? [];
    return clip.parts?.[track] ?? [];
  }

  private setKeys(track: TrackId, keys: AnyKey[]): void {
    const clip = this.ensureClip();
    keys.sort((a, b) => a.t - b.t);
    if (track === 'sounds') clip.sounds = keys as SoundKey[];
    else if (track === 'gun') clip.gun = keys as Key<GunKey>[];
    else if (track === 'R' || track === 'L') clip[track] = keys as Key<HandKey>[];
    else (clip.parts ??= {})[track] = keys as PartKey[];
  }

  private tracks(): TrackId[] {
    return ['gun', 'R', 'L', ...this.vm.getParts(), 'sounds'];
  }

  private allKeys(): AnyKey[] {
    return this.tracks().flatMap((id) => this.keysOf(id));
  }

  /** Puts a key at the playhead, in place of one already there. */
  private putKey(track: Exclude<TrackId, 'sounds'>, at: unknown, extra: Partial<PartKey> = {}): AnyKey {
    const keys = this.keysOf(track) as Key<unknown>[];
    const old = keys.find((k) => Math.abs(k.t - this.t) < SAME);
    if (old) {
      Object.assign(old, { at }, extra);
      return old;
    }
    const key = { t: this.t, at, ...extra } as Key<unknown>;
    this.setKeys(track, [...keys, key]);
    return key;
  }

  private readBody(track: BodyTrack): GunKey | HandKey | null {
    return track === 'gun' ? this.vm.readGunKey() : this.vm.readHandKey(track);
  }

  /** The studio calls these around every change to the pose. */
  public beforePose(): void {
    if (!this.active) return;
    this.playing = false;
    this.before = { gun: JSON.stringify(this.readBody('gun')), R: JSON.stringify(this.readBody('R')), L: JSON.stringify(this.readBody('L')) };
  }

  public afterPose(): void {
    const { before } = this;
    this.before = null;
    if (!this.active || !before) return;
    const changed = (['gun', 'R', 'L'] as const).map((track) => ({ track, at: this.readBody(track) })).filter((c) => JSON.stringify(c.at) !== before[c.track]);
    if (changed.length && this.t > LAST) {
      this.note = 'The end is always the resting pose. Move the playhead back a little to add a key.';
    } else if (changed.length) {
      this.note = '';
      this.selected.clear();
      for (const c of changed) this.selected.add(this.putKey(c.track, c.at));
    }
    this.vm.clipsChanged();
    this.vm.showClip(this.clipId, this.t);
    this.render();
  }

  private change(fn: () => void): void {
    this.host.edit(() => {
      this.before = null; // this is not a pose
      fn();
      this.vm.clipsChanged();
    });
    this.show();
  }

  private guardEnd(): boolean {
    if (this.t <= LAST) return false;
    this.note = 'The end is always the resting pose. Move the playhead back a little to add a key.';
    this.render();
    return true;
  }

  /** A key where the selected part is now, or at rest, so it stays put until then. */
  private keyHere(rest: boolean): void {
    if (this.guardEnd()) return;
    const track = this.host.selectedTrack() ?? 'gun';
    const at = rest ? null : this.readBody(track);
    this.change(() => {
      this.selected.clear();
      this.selected.add(this.putKey(track, at));
    });
  }

  private remove(): void {
    if (!this.selected.size) return;
    this.change(() => {
      for (const track of this.tracks()) this.setKeys(track, this.keysOf(track).filter((k) => !this.selected.has(k)));
      this.selected.clear();
    });
  }

  private copy(): void {
    this.clipboard = this.tracks().flatMap((track) => this.keysOf(track).filter((k) => this.selected.has(k)).map((key) => ({ track, key: structuredClone(key) })));
    this.refreshControls();
  }

  private paste(): void {
    if (!this.clipboard.length || this.guardEnd()) return;
    const first = Math.min(...this.clipboard.map((c) => c.key.t));
    const parts = this.vm.getParts();
    this.change(() => {
      this.selected.clear();
      for (const { track, key } of this.clipboard) {
        if (PART_IDS.includes(track as PartId) && !parts.includes(track as PartId)) continue;
        const k = structuredClone(key);
        k.t = Math.min(LAST, this.t + key.t - first);
        this.setKeys(track, [...this.keysOf(track).filter((o) => track === 'sounds' || Math.abs(o.t - k.t) >= SAME), k]);
        this.selected.add(k);
      }
    });
  }

  private jump(dir: 1 | -1): void {
    const times = [0, 1, ...this.allKeys().map((k) => k.t)].filter((t) => (dir > 0 ? t > this.t + 1e-4 : t < this.t - 1e-4));
    if (times.length) this.seek(dir > 0 ? Math.min(...times) : Math.max(...times));
  }

  private togglePlay(): void {
    this.playing = !this.playing && !!this.clip;
    if (this.playing) {
      if (this.t >= 0.999) this.t = 0;
      if (this.t === 0) this.start();
    } else this.seek(this.t);
    this.host.refresh();
    this.refreshControls();
  }

  /** Another gun's clip, moved over to where this gun's hands rest. */
  private copyFrom(weaponId: string): void {
    const from = this.vm.getProfile(weaponId);
    const source = from?.clips?.[this.clipId];
    if (!from || !source) return;
    const to = this.vm.restProfile;
    const clip = structuredClone(source);
    for (const side of ['R', 'L'] as const) {
      const a = from.hands[side];
      const b = to.hands[side];
      for (const key of clip[side] ?? []) {
        if (!key.at?.onGun || !a.onGun || !b.onGun) continue;
        key.at.pos = key.at.pos.map((n, i) => b.pos[i] + ((n - a.pos[i]) * from.gun.scale) / to.gun.scale) as typeof key.at.pos;
      }
    }
    this.change(() => {
      (to.clips ??= {})[this.clipId] = clip;
    });
  }

  // --- Mouse and keys ---

  private laneTime(x: number): number {
    const r = this.el.querySelector('.rt-ruler .rt-lane')!.getBoundingClientRect();
    return (x - r.left) / r.width;
  }

  private keyFrom(el: HTMLElement): AnyKey[] {
    const track = el.dataset.track!;
    if (track === 'all') {
      const t = Number(el.dataset.t);
      return this.allKeys().filter((k) => Math.abs(k.t - t) < 1e-4);
    }
    return [this.keysOf(track as TrackId)[Number(el.dataset.i)]];
  }

  private onDown = (e: PointerEvent): void => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('.rt-row');
    if (e.button !== 0 || !row || target.closest('input, label, select')) return;
    const track = row.dataset.track as BodyTrack | undefined;
    if (track === 'gun' || track === 'R' || track === 'L') this.host.selectTrack(track);
    if (!target.closest('.rt-lane')) return;
    e.preventDefault();
    const keyEl = target.closest<HTMLElement>('.rt-key');
    if (!keyEl) {
      this.selected.clear();
      this.drag = { kind: 'head' };
      this.seek(this.laneTime(e.clientX));
      this.render();
      return;
    }
    const keys = this.keyFrom(keyEl);
    if (e.shiftKey) {
      const all = keys.every((k) => this.selected.has(k));
      for (const k of keys) {
        if (all) this.selected.delete(k);
        else this.selected.add(k);
      }
    } else if (!keys.every((k) => this.selected.has(k))) {
      this.selected = new Set(keys);
    }
    this.seek(keys[0].t);
    this.drag = { kind: 'keys', x: e.clientX, starts: new Map([...this.selected].map((k) => [k, k.t])), grabbed: keys[0].t, moved: false };
    this.render();
  };

  private onMove = (e: PointerEvent): void => {
    const { drag } = this;
    if (!drag) return;
    if (drag.kind === 'head') {
      this.seek(this.snap(this.laneTime(e.clientX), new Set()));
      return;
    }
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x) < 4) return;
      drag.moved = true;
      this.host.edit(() => {
        this.before = null;
      });
    }
    let by = this.snap(drag.grabbed + this.laneTime(e.clientX) - this.laneTime(drag.x), new Set(drag.starts.keys())) - drag.grabbed;
    const starts = [...drag.starts.values()];
    by = THREE.MathUtils.clamp(by, -Math.min(...starts), LAST - Math.max(...starts));
    for (const [key, t] of drag.starts) key.t = t + by;
    for (const track of this.tracks()) if (this.keysOf(track).length) this.setKeys(track, this.keysOf(track));
    this.vm.clipsChanged();
    this.t = drag.grabbed + by;
    this.vm.showClip(this.clipId, this.t);
    this.render();
  };

  private onUp = (): void => {
    const { drag } = this;
    this.drag = null;
    if (drag?.kind !== 'keys' || !drag.moved) return;
    // A key dropped on another takes its place
    for (const track of this.tracks()) {
      if (track === 'sounds') continue;
      const keys = this.keysOf(track);
      const kept = keys.filter((k) => this.selected.has(k) || !keys.some((o) => this.selected.has(o) && Math.abs(o.t - k.t) < SAME));
      if (kept.length < keys.length) this.setKeys(track, kept);
    }
    this.vm.clipsChanged();
    this.show();
  };

  /** Pulls a time onto another key's when they are nearly in line. */
  private snap(t: number, moving: Set<AnyKey>): number {
    const width = this.el.querySelector('.rt-ruler .rt-lane')!.getBoundingClientRect().width;
    let best = t;
    let dist = SNAP_PX / width;
    for (const k of this.allKeys()) {
      if (moving.has(k) || Math.abs(k.t - t) >= dist) continue;
      dist = Math.abs(k.t - t);
      best = k.t;
    }
    return best;
  }

  private onClick = (e: MouseEvent): void => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    b.blur();
    const id = b.dataset.clip as ClipId | undefined;
    if (id) {
      this.clipId = id;
      this.reset({ clip: id, t: 0 });
      return;
    }
    const game = this.host.game(this.vm.activeWeaponId, this.clipId);
    switch (b.dataset.rt) {
      case 'play': this.togglePlay(); break;
      case 'key': this.keyHere(false); break;
      case 'rest': this.keyHere(true); break;
      case 'copy': this.copy(); break;
      case 'paste': this.paste(); break;
      case 'delete': this.remove(); break;
      case 'empty': this.change(() => this.ensureClip()); break;
      case 'bake': this.change(() => {
        const clip = this.vm.bakeClip(this.clipId, game.seconds, game.kick);
        (this.vm.restProfile.clips ??= {})[this.clipId] = clip;
      }); break;
      case 'discard': this.change(() => {
        delete this.vm.restProfile.clips![this.clipId];
        this.selected.clear();
        this.t = 0;
      }); break;
    }
  };

  private onChange = (e: Event): void => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const { rt, part, held } = el.dataset;
    const { value } = el;
    el.blur();
    if (rt === 'loop') this.loop = (el as HTMLInputElement).checked;
    else if (rt === 'speed') this.speed = Number(value);
    else if (rt === 'ease') this.change(() => {
      for (const k of this.selected) if ('at' in k) k.ease = value as Ease;
    });
    else if (rt === 'length') {
      const n = Number(value);
      if (n >= 0.05) this.change(() => {
        this.ensureClip().length = Math.min(5, n);
      });
    } else if (rt === 'sound' && value) {
      if (!this.guardEnd()) this.change(() => {
        const key: SoundKey = { t: this.t, id: value };
        this.setKeys('sounds', [...this.keysOf('sounds'), key]);
        this.selected = new Set([key]);
      });
      this.vm.playFoley(value, this.host.camera);
    } else if (rt === 'from' && value) this.copyFrom(value);
    else if (part) {
      this.slidingPart = null;
      this.show();
    } else if (held) {
      if (this.guardEnd()) return;
      const on = (el as HTMLInputElement).checked;
      this.change(() => {
        this.selected = new Set([this.putKey('magazine', this.partValue('magazine'), { held: on })]);
      });
    }
  };

  private onInput = (e: Event): void => {
    const el = e.target as HTMLInputElement;
    const part = el.dataset.part as PartId | undefined;
    if (!part) return;
    if (this.t > LAST) {
      this.guardEnd();
      return;
    }
    if (this.slidingPart !== part) {
      this.slidingPart = part;
      this.host.edit(() => {
        this.before = null;
      });
    }
    this.selected = new Set([this.putKey(part, el.valueAsNumber)]);
    this.vm.clipsChanged();
    this.vm.showClip(this.clipId, this.t);
    this.renderKeys();
  };

  private partValue(part: PartId): number {
    return this.vm.partAmount(part);
  }

  /** Returns whether the key was for the timeline. */
  public onKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyC') this.copy();
      else if (e.code === 'KeyV') this.paste();
      else if (e.code === 'KeyA') {
        this.selected = new Set(this.allKeys());
        this.render();
      } else return false;
      return true;
    }
    if (e.code === 'Space') this.togglePlay();
    else if (e.code === 'KeyK') this.keyHere(false);
    else if (e.code === 'KeyR') this.keyHere(true);
    else if (e.code === 'Delete' || e.code === 'Backspace') this.remove();
    else if (e.code === 'Comma') this.jump(-1);
    else if (e.code === 'Period') this.jump(1);
    else return false;
    return true;
  }

  // --- Drawing ---

  public render(): void {
    if (!this.active) return;
    const { clip } = this;
    const guns = this.vm.getWeaponIds().filter((id) => id !== this.vm.activeWeaponId && this.vm.getProfile(id)?.clips?.[this.clipId]);
    const from = guns.length ? `<select data-rt="from"><option value="">Copy from…</option>${guns.map((id) => `<option value="${id}">${id.replace(/_/g, ' ')}</option>`).join('')}</select>` : '';
    const own = this.vm.restProfile.clips;
    const tabs = CLIP_IDS.map((id) => `<button data-clip="${id}" class="${id === this.clipId ? 'on' : ''}">${CLIP_LABELS[id]}${own?.[id] ? ' •' : ''}</button>`).join('');
    if (!clip) {
      this.el.innerHTML = `<div class="rt-top"><div class="rt-tabs">${tabs}</div></div>
        <div class="rt-empty"><p>${CLIP_LABELS[this.clipId]} still uses the built-in move on this gun.</p>
        <button data-rt="bake" class="rs-main">Start from that move</button><button data-rt="empty">Start empty</button>${from}</div>`;
      return;
    }
    const seconds = this.seconds();
    const step = seconds > 2.4 ? 0.5 : seconds > 0.9 ? 0.2 : seconds > 0.4 ? 0.1 : 0.05;
    let ticks = '';
    for (let s = 0; s < seconds - step * 0.4; s += step) ticks += `<i style="left:${(s / seconds) * 100}%">${s.toFixed(step < 0.1 ? 2 : 1)}</i>`;
    const length = this.clipId === 'reload'
      ? `<span class="rt-dim" title="Reload upgrades play it faster">${seconds.toFixed(2)} s, the gun's reload</span>`
      : `<label>Length <input data-rt="length" type="number" min="0.05" max="5" step="0.01" value="${clip.length.toFixed(2)}"> s</label>`;
    const label = (id: TrackId): string => {
      if (!PART_IDS.includes(id as PartId)) return `<span>${TRACK_LABELS[id]}</span>`;
      const held = id === 'magazine' ? '<label title="It moves with the left hand from here until the next key"><input type="checkbox" data-held="1">In hand</label>' : '';
      return `<span>${TRACK_LABELS[id]}</span><input type="range" data-part="${id}" min="0" max="1" step="0.01">${held}`;
    };
    this.el.innerHTML = `
      <div class="rt-top">
        <div class="rt-tabs">${tabs}</div>
        <button data-rt="play" title="Space"></button>
        <label><input type="checkbox" data-rt="loop" ${this.loop ? 'checked' : ''}>Loop</label>
        <select data-rt="speed" title="Playback speed">${[1, 0.5, 0.25, 0.1].map((v) => `<option value="${v}" ${v === this.speed ? 'selected' : ''}>${v === 1 ? 'Full speed' : `${v}×`}</option>`).join('')}</select>
        <b class="rt-time"></b>${length}
        <span class="rt-gap"></span>
        <button data-rt="key" title="K: keeps the selected part as it is now, so it waits here">Key</button>
        <button data-rt="rest" title="R: the selected part is back at rest here">Rest key</button>
        <select data-rt="ease" title="How the selected key is reached">${EASES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select>
        <button data-rt="copy" title="Ctrl+C">Copy</button><button data-rt="paste" title="Ctrl+V: at the playhead">Paste</button><button data-rt="delete" title="Delete">Delete</button>
        <select data-rt="sound" title="At the playhead"><option value="">Add sound…</option>${SOUNDS.map((id) => `<option value="${id}">${soundName(id)}</option>`).join('')}</select>
        ${from}
        <button data-rt="discard" title="Goes back to the move the game had before. Can be undone">Use built-in</button>
      </div>
      <div class="rt-grid">
        <div class="rt-row rt-ruler"><div class="rt-label rt-dim">Everything</div><div class="rt-lane">${ticks}<div class="rt-keys" data-keys="all"></div></div></div>
        ${this.tracks().map((id) => `<div class="rt-row" data-track="${id}"><div class="rt-label">${label(id)}</div><div class="rt-lane"><div class="rt-keys" data-keys="${id}"></div></div></div>`).join('')}
        <div class="rt-headlane"><div class="rt-head"></div></div>
      </div>
      <p class="rt-note"></p>`;
    this.renderKeys();
  }

  private renderKeys(): void {
    const key = (track: string, t: number, i: number, on: boolean, cls = '', text = ''): string =>
      `<div class="rt-key ${on ? 'on' : ''} ${cls}" data-track="${track}" data-i="${i}" data-t="${t}" style="left:${t * 100}%">${text && `<em>${text}</em>`}</div>`;
    const all = [...new Set(this.allKeys().map((k) => Number(k.t.toFixed(4))))];
    const put = (id: string, html: string): void => {
      const el = this.el.querySelector(`[data-keys="${id}"]`);
      if (el) el.innerHTML = html;
    };
    put('all', all.map((t, i) => {
      const keys = this.allKeys().filter((k) => Math.abs(k.t - t) < 1e-4);
      return key('all', t, i, keys.length > 0 && keys.every((k) => this.selected.has(k)));
    }).join(''));
    for (const id of this.tracks()) {
      put(id, this.keysOf(id).map((k, i) => {
        const text = 'id' in k ? soundName(k.id) : 'held' in k && k.held ? 'in hand' : '';
        return key(id, k.t, i, this.selected.has(k), 'at' in k && k.at === null ? 'rest' : '', text);
      }).join(''));
    }
    this.placeHead();
    this.refreshControls();
  }

  private placeHead(): void {
    const head = this.el.querySelector<HTMLElement>('.rt-head');
    if (!head) return;
    head.style.left = `${this.t * 100}%`;
    const seconds = this.seconds();
    this.el.querySelector('.rt-time')!.textContent = `${(this.t * seconds).toFixed(2)} s`;
    for (const input of this.el.querySelectorAll<HTMLInputElement>('[data-part]')) {
      if (this.slidingPart !== input.dataset.part) input.value = String(this.partValue(input.dataset.part as PartId));
    }
    const held = this.el.querySelector<HTMLInputElement>('[data-held]');
    if (held) held.checked = this.vm.magazineHeld;
  }

  public refreshControls(): void {
    if (!this.active || !this.clip || !this.el.querySelector('.rt-ruler')) return;
    const q = <T extends HTMLElement>(id: string): T => this.el.querySelector<T>(`[data-rt="${id}"]`)!;
    q('play').textContent = this.playing ? 'Pause' : 'Play';
    const poses = [...this.selected].filter((k): k is Key<unknown> => 'at' in k);
    const ease = q<HTMLSelectElement>('ease');
    ease.disabled = poses.length === 0;
    ease.value = poses[0]?.ease ?? 'flow';
    q<HTMLButtonElement>('copy').disabled = q<HTMLButtonElement>('delete').disabled = this.selected.size === 0;
    q<HTMLButtonElement>('paste').disabled = this.clipboard.length === 0;
    const track = this.host.selectedTrack();
    this.el.querySelectorAll<HTMLElement>('.rt-row').forEach((r) => r.classList.toggle('on', track !== null && r.dataset.track === track));
    this.el.querySelector('.rt-note')!.textContent = this.note || 'Move the playhead, then pose: that makes a key. Drag keys to retime them, Shift-click to pick several. , and . jump between keys.';
  }
}
