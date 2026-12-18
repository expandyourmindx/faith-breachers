import { isPlainObject, clampNumber, validateEntry } from './schema.js';
import { loadAllOverrides, saveAllOverrides } from './overrides.js';
import { serializeSystemConfig } from './persist.js';

export const SYSTEMS = [
  'world',
  'atmosphere',
  'pacing',
  'enemies',
  'player',
  'weapons',
  'mission',
  'gas',
  'upgrades',
  'hub',
];

export const BIOME_PACKS = [
  'shattered_basalt_spires',
  'trench_badlands',
  'impact_caldera',
  'flooded_arc_mire',
];

class ConfigManager {
  constructor() {
    this._entries = new Map();
    this._rawSystems = new Map();
    this._trees = new Map();
    this._overrides = {};
    this._changeListeners = new Map();
    this._prefixListeners = [];
    this._applyListeners = { regen: new Set(), restart: new Set() };
    this._pendingApplies = new Set();
    this._stateListeners = new Set();
  }

  async load() {
    this._entries.clear();
    this._rawSystems.clear();
    this._trees.clear();
    this._pendingApplies.clear();
    this._overrides = loadAllOverrides();
    let overridesDirty = false;

    const sources = [
      ...SYSTEMS.map((system) => ({ system, url: `/config/${system}.json` })),
      ...BIOME_PACKS.map((id) => ({ system: `biomes.${id}`, url: `/config/biomes/${id}.json` })),
    ];

    await Promise.all(
      sources.map(async ({ system, url }) => {
        let raw;
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) {
            console.warn(`[config] Failed to load ${url}: HTTP ${res.status}`);
            return;
          }
          raw = await res.json();
        } catch (err) {
          console.warn(`[config] Failed to parse ${url}:`, err);
          return;
        }

        if (!isPlainObject(raw)) {
          console.warn(`[config] ${url} top-level value must be an object; skipping.`);
          return;
        }

        this._rawSystems.set(system, raw);
        const tree = this._parseNode(raw, system, system, () => {
          overridesDirty = true;
        });
        this._trees.set(system, tree);
      })
    );

    if (overridesDirty) {
      saveAllOverrides(this._overrides);
    }
  }

  _parseNode(node, path, system, onStaleOverride) {
    const group = {};
    for (const key of Object.keys(node)) {
      const child = node[key];
      const childPath = `${path}.${key}`;
      if (!isPlainObject(child)) {
        console.warn(`[config] Skipping "${childPath}": expected an object.`);
        continue;
      }

      if ('value' in child) {
        const check = validateEntry(child, childPath);
        if (!check.ok) {
          console.warn(`[config] Skipping "${childPath}": ${check.reason}.`);
          continue;
        }

        const entry = {
          path: childPath,
          system,
          key,
          type: check.type,
          fileValue: check.value,
          value: check.value,
          min: child.min,
          max: child.max,
          step: child.step,
          options: child.options,
          description: child.description,
          apply: child.apply,
        };

        const override = this._overrides[childPath];
        if (override !== undefined) {
          if (!isPlainObject(override) || override.base !== entry.fileValue) {
            console.info(
              `[config] Discarded stale override for "${childPath}" (file: ${JSON.stringify(entry.fileValue)}, override base: ${JSON.stringify(override?.base)})`
            );
            delete this._overrides[childPath];
            onStaleOverride();
          } else {
            const applied = this._coerceValue(entry, override.value);
            if (applied.ok) {
              entry.value = applied.value;
            } else {
              console.warn(`[config] Discarded invalid override for "${childPath}": ${applied.reason}`);
              delete this._overrides[childPath];
              onStaleOverride();
            }
          }
        }

        this._entries.set(childPath, entry);
        group[key] = entry;
      } else {
        group[key] = this._parseNode(child, childPath, system, onStaleOverride);
      }
    }
    return group;
  }

  _coerceValue(entry, val) {
    if (entry.type === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { ok: false, reason: 'expected finite number' };
      }
      return { ok: true, value: clampNumber(val, entry.min, entry.max) };
    }
    if (entry.type === 'boolean') {
      if (typeof val !== 'boolean') return { ok: false, reason: 'expected boolean' };
      return { ok: true, value: val };
    }
    if (entry.type === 'select') {
      if (!entry.options.includes(val)) return { ok: false, reason: 'value not in options' };
      return { ok: true, value: val };
    }
    if (entry.type === 'color') {
      if (typeof val !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(val)) {
        return { ok: false, reason: 'expected #rrggbb hex color' };
      }
      return { ok: true, value: val.toLowerCase() };
    }
    return { ok: false, reason: 'unknown type' };
  }

  get(path) {
    const entry = this._entries.get(path);
    if (!entry) {
      console.warn(`[config] Unknown config key "${path}".`);
      return undefined;
    }
    return entry.value;
  }

  set(path, newValue) {
    const entry = this._entries.get(path);
    if (!entry) {
      console.warn(`[config] Unknown config key "${path}".`);
      return;
    }

    const coerced = this._coerceValue(entry, newValue);
    if (!coerced.ok) {
      console.warn(`[config] Rejected value for "${path}": ${coerced.reason}`);
      return;
    }

    const prev = entry.value;
    entry.value = coerced.value;

    if (entry.value === entry.fileValue) {
      delete this._overrides[path];
    } else {
      this._overrides[path] = { value: entry.value, base: entry.fileValue };
    }
    saveAllOverrides(this._overrides);

    if (entry.value !== prev) {
      if (entry.apply === 'live') {
        this._emitChange(path, entry.value);
      } else {
        this._pendingApplies.add(entry.apply);
      }
    }
    this._emitState();
  }

  isModified(path) {
    const entry = this._entries.get(path);
    return entry ? entry.value !== entry.fileValue : false;
  }

  resetSystem(system) {
    for (const entry of this._entries.values()) {
      if (entry.system !== system) continue;
      const changed = entry.value !== entry.fileValue;
      entry.value = entry.fileValue;
      delete this._overrides[entry.path];
      if (changed && entry.apply === 'live') {
        this._emitChange(entry.path, entry.value);
      } else if (changed) {
        this._pendingApplies.add(entry.apply);
      }
    }
    saveAllOverrides(this._overrides);
    this._emitState();
  }

  serializeSystem(system) {
    const raw = this._rawSystems.get(system);
    if (!raw) return '{}\n';
    return serializeSystemConfig(raw, system, (path) => this._entries.get(path)?.value);
  }

  markSystemSaved(system) {
    for (const entry of this._entries.values()) {
      if (entry.system !== system) continue;
      entry.fileValue = entry.value;
      delete this._overrides[entry.path];
    }
    saveAllOverrides(this._overrides);
    this._emitState();
  }

  getTrees() {
    return this._trees;
  }

  getPendingApplies() {
    return new Set(this._pendingApplies);
  }

  triggerApply(kind) {
    if (kind !== 'regen' && kind !== 'restart') return;
    this._pendingApplies.delete(kind);
    for (const cb of this._applyListeners[kind]) {
      cb();
    }
    this._emitState();
  }

  onChange(path, callback) {
    if (!this._changeListeners.has(path)) {
      this._changeListeners.set(path, new Set());
    }
    this._changeListeners.get(path).add(callback);
    return () => this._changeListeners.get(path)?.delete(callback);
  }

  onPrefixChange(prefix, callback) {
    const rec = { prefix, callback };
    this._prefixListeners.push(rec);
    return () => {
      const idx = this._prefixListeners.indexOf(rec);
      if (idx !== -1) this._prefixListeners.splice(idx, 1);
    };
  }

  onApply(kind, callback) {
    if (!this._applyListeners[kind]) {
      console.warn(`[config] Unknown apply kind "${kind}".`);
      return () => {};
    }
    this._applyListeners[kind].add(callback);
    return () => this._applyListeners[kind].delete(callback);
  }

  onStateChange(callback) {
    this._stateListeners.add(callback);
    return () => this._stateListeners.delete(callback);
  }

  _emitChange(path, value) {
    const listeners = this._changeListeners.get(path);
    if (listeners) {
      for (const cb of listeners) cb(value);
    }
    for (const rec of this._prefixListeners) {
      if (path.startsWith(rec.prefix)) rec.callback(path, value);
    }
  }

  _emitState() {
    for (const cb of this._stateListeners) {
      cb();
    }
  }
}

export const config = new ConfigManager();
