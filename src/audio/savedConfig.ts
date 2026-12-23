import savedAudio from './savedAudio.json';
import type { AudioSystemConfig } from './config';

/** Holds a save only when it could not be written to the project, plus the file it was made on top of. */
const UNSAVED_KEY = 'fb-audio-unsaved-v1';
const fileText = JSON.stringify(savedAudio);

/**
 * `savedAudio.json` is what counts, so volumes tuned on another PC arrive with a git pull.
 * The browser's copy is used only while that file is still the one it was made on top of.
 */
export function loadSavedAudio(): unknown {
  try {
    const raw = localStorage.getItem(UNSAVED_KEY);
    if (raw) {
      const kept = JSON.parse(raw) as { file?: string; config?: unknown };
      if (kept.file === fileText && kept.config) return kept.config;
      localStorage.removeItem(UNSAVED_KEY);
    }
  } catch { /* Unreadable or blocked storage: use the file */ }
  return savedAudio;
}

/** Returns true when the project file was written, false when only this browser has the values. */
export async function saveAudio(config: AudioSystemConfig): Promise<boolean> {
  // Kept first: writing the file reloads the page, and a failed write must lose nothing
  try {
    localStorage.setItem(UNSAVED_KEY, JSON.stringify({ file: fileText, config }));
  } catch { /* ignore */ }
  try {
    const res = await fetch('/__audio-save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    if (!res.ok) return false;
    localStorage.removeItem(UNSAVED_KEY);
    return true;
  } catch {
    return false;
  }
}
