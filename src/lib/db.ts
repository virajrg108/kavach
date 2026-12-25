import { DEFAULT_SETTINGS, type AppSettings, type VaultEnvelope } from '../types';

const DB_NAME = 'kavach_vault_db';
const DB_VERSION = 1;
const VAULT_STORE = 'vault';
const SETTINGS_STORE = 'settings';
const VAULT_KEY = 'primary_vault';
const SETTINGS_KEY = 'app_settings';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(VAULT_STORE)) {
        db.createObjectStore(VAULT_STORE);
      }
      if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
        db.createObjectStore(SETTINGS_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function loadVaultEnvelope(): Promise<VaultEnvelope | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readonly');
    const store = tx.objectStore(VAULT_STORE);
    const req = store.get(VAULT_KEY);
    req.onsuccess = () => {
      resolve((req.result as VaultEnvelope | undefined) ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read vault from IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
}

export async function saveVaultEnvelope(envelope: VaultEnvelope): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    const store = tx.objectStore(VAULT_STORE);
    const req = store.put(envelope, VAULT_KEY);
    req.onerror = () => reject(req.error ?? new Error('Failed to save vault to IndexedDB.'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    };
  });
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction(SETTINGS_STORE, 'readonly');
    const store = tx.objectStore(SETTINGS_STORE);
    const req = store.get(SETTINGS_KEY);
    req.onsuccess = () => {
      const saved = req.result as Partial<AppSettings> | undefined;
      resolve({
        ...DEFAULT_SETTINGS,
        ...saved,
        relays:
          saved?.relays && saved.relays.length > 0
            ? saved.relays
            : DEFAULT_SETTINGS.relays,
      });
    };
    req.onerror = () => resolve({ ...DEFAULT_SETTINGS });
    tx.oncomplete = () => db.close();
  });
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SETTINGS_STORE, 'readwrite');
    const store = tx.objectStore(SETTINGS_STORE);
    const req = store.put(settings, SETTINGS_KEY);
    req.onerror = () => reject(req.error ?? new Error('Failed to save settings.'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
  });
}

export async function requestPersistentStorage(): Promise<{
  supported: boolean;
  persisted: boolean;
}> {
  if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
    return { supported: false, persisted: false };
  }
  try {
    const already = await navigator.storage.persisted();
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: granted };
  } catch {
    return { supported: true, persisted: false };
  }
}
