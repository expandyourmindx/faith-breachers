const VALID_APPLY = new Set(['live', 'regen', 'restart']);

export function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export function clampNumber(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Validates a single config leaf entry (an object with a "value" key).
 * Returns { ok: true, type, value } or { ok: false, reason }.
 */
export function validateEntry(entry, path) {
  if (!isPlainObject(entry)) {
    return { ok: false, reason: 'entry is not an object' };
  }

  if (typeof entry.description !== 'string' || entry.description.trim().length === 0) {
    return { ok: false, reason: 'missing or empty "description"' };
  }

  if (!VALID_APPLY.has(entry.apply)) {
    return { ok: false, reason: `invalid "apply" ("${entry.apply}"); expected "live", "regen", or "restart"` };
  }

  if ('options' in entry) {
    if (!Array.isArray(entry.options) || entry.options.length === 0) {
      return { ok: false, reason: '"options" must be a non-empty array' };
    }
    if (!entry.options.includes(entry.value)) {
      return { ok: false, reason: `value "${entry.value}" is not in "options"` };
    }
    return { ok: true, type: 'select', value: entry.value };
  }

  if (typeof entry.value === 'boolean') {
    return { ok: true, type: 'boolean', value: entry.value };
  }

  if (typeof entry.value === 'string' && /^#[0-9a-fA-F]{6}$/.test(entry.value)) {
    return { ok: true, type: 'color', value: entry.value.toLowerCase() };
  }

  if (typeof entry.value === 'string') {
    return { ok: true, type: 'string', value: entry.value };
  }

  if (typeof entry.value === 'number') {
    if (!Number.isFinite(entry.value)) {
      return { ok: false, reason: '"value" must be a finite number' };
    }
    if (typeof entry.min !== 'number' || !Number.isFinite(entry.min)) {
      return { ok: false, reason: 'missing or invalid "min"' };
    }
    if (typeof entry.max !== 'number' || !Number.isFinite(entry.max)) {
      return { ok: false, reason: 'missing or invalid "max"' };
    }
    if (typeof entry.step !== 'number' || !Number.isFinite(entry.step) || entry.step <= 0) {
      return { ok: false, reason: 'missing or invalid "step" (must be > 0)' };
    }
    if (entry.min > entry.max) {
      return { ok: false, reason: `"min" (${entry.min}) exceeds "max" (${entry.max})` };
    }
    const clamped = clampNumber(entry.value, entry.min, entry.max);
    if (clamped !== entry.value) {
      console.warn(`[config] Clamped "${path}" from ${entry.value} to ${clamped} ([${entry.min}, ${entry.max}])`);
    }
    return { ok: true, type: 'number', value: clamped };
  }

  return { ok: false, reason: `unsupported value type "${typeof entry.value}"` };
}
