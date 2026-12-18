import { isPlainObject } from './schema.js';

const IDB_NAME = 'faithBreachers.fs';
const IDB_STORE = 'handles';
const ROOT_KEY = 'projectRoot';

function cloneWithUpdatedValues(node, prefix, getValue) {
  if (!isPlainObject(node)) return node;
  if ('value' in node) {
    const updated = { ...node };
    const current = getValue(prefix);
    if (current !== undefined) {
      updated.value = current;
    }
    return updated;
  }
  const copy = {};
  for (const key of Object.keys(node)) {
    const nextPath = prefix ? `${prefix}.${key}` : key;
    copy[key] = cloneWithUpdatedValues(node[key], nextPath, getValue);
  }
  return copy;
}

/**
 * Serializes a system config preserving original key order, 2-space indent,
 * LF line endings, and a trailing newline. Only "value" fields change.
 */
export function serializeSystemConfig(rawSystemObj, systemName, getValue) {
  const updated = cloneWithUpdatedValues(rawSystemObj, systemName, getValue);
  return JSON.stringify(updated, null, 2).replace(/\r\n/g, '\n') + '\n';
}

export function exportSystemJson(systemName, jsonText) {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${systemName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function isSaveToProjectSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function openHandleDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadStoredRootHandle() {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(ROOT_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function storeRootHandle(handle) {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const req = tx.objectStore(IDB_STORE).put(handle, ROOT_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function ensureWritePermission(handle) {
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return (await handle.requestPermission(opts)) === 'granted';
}

async function getProjectRootHandle() {
  let handle = await loadStoredRootHandle().catch(() => null);
  if (handle) {
    try {
      if (await ensureWritePermission(handle)) {
        return handle;
      }
    } catch {
      handle = null;
    }
  }
  handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await storeRootHandle(handle);
  return handle;
}

export async function saveSystemToProject(systemName, jsonText) {
  if (!isSaveToProjectSupported()) {
    throw new Error('File System Access API is not supported in this browser.');
  }
  const root = await getProjectRootHandle();
  let configDir;
  try {
    configDir = await root.getDirectoryHandle('config', { create: false });
  } catch {
    throw new Error('Selected folder does not contain a "config" directory. Please pick the project root.');
  }
  let targetDir = configDir;
  let fileName = `${systemName}.json`;
  if (systemName.startsWith('biomes.')) {
    targetDir = await configDir.getDirectoryHandle('biomes', { create: true });
    fileName = `${systemName.slice('biomes.'.length)}.json`;
  }
  const fileHandle = await targetDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(jsonText);
  await writable.close();
}

export function serializePropsManifest(rawManifest) {
  return JSON.stringify(rawManifest, null, 2).replace(/\r\n/g, '\n') + '\n';
}

export async function savePropsManifestToProject(jsonText) {
  return savePropsFileToProject('props.json', jsonText);
}

export async function saveVignettesManifestToProject(jsonText) {
  return savePropsFileToProject('vignettes.json', jsonText);
}

async function savePropsFileToProject(fileName, jsonText) {
  if (!isSaveToProjectSupported()) {
    throw new Error('File System Access API is not supported in this browser.');
  }
  const root = await getProjectRootHandle();
  let propsDir;
  try {
    propsDir = await root.getDirectoryHandle('props', { create: false });
  } catch {
    throw new Error('Selected folder does not contain a "props" directory. Please pick the project root.');
  }
  const fileHandle = await propsDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(jsonText);
  await writable.close();
}
