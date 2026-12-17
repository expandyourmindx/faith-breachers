const STORAGE_KEY = 'faithBreachers.configOverrides.v1';

export function loadAllOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    console.warn('[config] Failed to read localStorage overrides, resetting:', err);
    return {};
  }
}

export function saveAllOverrides(overrides) {
  try {
    const keys = Object.keys(overrides);
    if (keys.length === 0) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
    }
  } catch (err) {
    console.warn('[config] Failed to write localStorage overrides:', err);
  }
}
