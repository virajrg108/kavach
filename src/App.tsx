import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import {
  ARGON2_DEFAULTS,
  decryptVaultWithKey,
  decryptVaultWithPassword,
  deriveKey,
  encryptVault,
  randomBytes,
  zeroBytes,
} from './lib/crypto';
import {
  loadSettings,
  loadVaultEnvelope,
  requestPersistentStorage,
  saveSettings,
  saveVaultEnvelope,
} from './lib/db';
import { applyCredentialEdit, mergeVaults } from './lib/merge';
import { UnlockScreen } from './components/UnlockScreen';
import { VaultView } from './components/VaultView';
import { CredentialModal } from './components/CredentialModal';
import { CredentialDetail } from './components/CredentialDetail';
import { SyncModal } from './components/SyncModal';
import { MergeSummaryModal } from './components/MergeSummaryModal';
import { DecryptPromptModal } from './components/DecryptPromptModal';
import { SettingsModal } from './components/SettingsModal';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Credential,
  type MergeSummary,
  type VaultEnvelope,
} from './types';

const CLIPBOARD_CLEAR_MS = 25_000;
const HIDDEN_LOCK_MS = 30_000;

interface PendingRemoteDecrypt {
  envelope: VaultEnvelope;
  sourceLabel: string;
  resolve: () => void;
  reject: (err: Error) => void;
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [hasVault, setHasVault] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState(true);
  const [storageSupported, setStorageSupported] = useState(true);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  // Strict in-memory only decrypted state — wiped on lock
  const [entries, setEntries] = useState<Credential[]>([]);
  const keyRef = useRef<CryptoKey | null>(null);
  const saltRef = useRef<Uint8Array | null>(null);
  const masterPasswordRef = useRef<string | null>(null);
  const kdfParamsRef = useRef<{ memory: number; iterations: number; parallelism: number }>({
    memory: ARGON2_DEFAULTS.memory,
    iterations: ARGON2_DEFAULTS.iterations,
    parallelism: ARGON2_DEFAULTS.parallelism,
  });
  const latestEnvelopeRef = useRef<VaultEnvelope | null>(null);
  const entriesRef = useRef<Credential[]>([]);
  entriesRef.current = entries;

  // UI modals & toasts
  const [editingEntry, setEditingEntry] = useState<Credential | null | undefined>(undefined); // undefined = closed, null = add new
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mergeSummary, setMergeSummary] = useState<MergeSummary | null>(null);
  const [pendingDecrypt, setPendingDecrypt] = useState<PendingRemoteDecrypt | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const clipboardTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const hiddenAtRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, durationMs = 2600) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), durationMs);
  }, []);

  // Boot: check IndexedDB vault, settings, and persistent storage
  useEffect(() => {
    let active = true;
    (async () => {
      const [persistRes, env, savedSettings] = await Promise.all([
        requestPersistentStorage(),
        loadVaultEnvelope().catch(() => null),
        loadSettings().catch(() => DEFAULT_SETTINGS),
      ]);
      if (!active) return;
      setStorageSupported(persistRes.supported);
      setStoragePersisted(persistRes.persisted);
      setHasVault(Boolean(env));
      latestEnvelopeRef.current = env;
      setSettings(savedSettings);
      setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Lock vault & wipe sensitive data from memory
  const lockVault = useCallback(() => {
    keyRef.current = null;
    masterPasswordRef.current = null;
    if (saltRef.current) {
      zeroBytes(saltRef.current);
      saltRef.current = null;
    }
    setEntries([]);
    entriesRef.current = [];
    setSelectedId(null);
    setEditingEntry(undefined);
    setSyncOpen(false);
    setSettingsOpen(false);
    setPendingDecrypt((prev) => {
      prev?.reject(new Error('Vault locked.'));
      return null;
    });
    setUnlocked(false);
  }, []);

  // Inactivity & background-hidden auto-lock
  useEffect(() => {
    if (!unlocked) return;

    lastActivityRef.current = Date.now();
    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, markActivity, { passive: true }));

    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else {
        if (hiddenAtRef.current && Date.now() - hiddenAtRef.current >= HIDDEN_LOCK_MS) {
          lockVault();
          showToast('Vault locked after returning from background.');
        }
        hiddenAtRef.current = null;
        lastActivityRef.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const interval = window.setInterval(() => {
      const limitMs = Math.max(1, settings.autoLockMinutes) * 60_000;
      if (Date.now() - lastActivityRef.current >= limitMs) {
        lockVault();
        showToast('Vault auto-locked due to inactivity.');
      } else if (document.hidden && hiddenAtRef.current && Date.now() - hiddenAtRef.current >= HIDDEN_LOCK_MS) {
        lockVault();
      }
    }, 5000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActivity));
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [unlocked, settings.autoLockMinutes, lockVault, showToast]);

  // Persist entries encrypted with fresh random 12-byte IV on every save
  const persistEntries = useCallback(async (nextEntries: Credential[]): Promise<VaultEnvelope> => {
    if (!keyRef.current || !saltRef.current) {
      throw new Error('Vault is locked.');
    }
    const envelope = await encryptVault(
      { entries: nextEntries, exportedAt: Date.now() },
      keyRef.current,
      saltRef.current,
      kdfParamsRef.current
    );
    await saveVaultEnvelope(envelope);
    latestEnvelopeRef.current = envelope;
    setHasVault(true);
    setEntries(nextEntries);
    entriesRef.current = nextEntries;
    return envelope;
  }, []);

  const getCurrentEnvelope = useCallback(async (): Promise<VaultEnvelope> => {
    if (keyRef.current && saltRef.current) {
      const env = await encryptVault(
        { entries: entriesRef.current, exportedAt: Date.now() },
        keyRef.current,
        saltRef.current,
        kdfParamsRef.current
      );
      latestEnvelopeRef.current = env;
      return env;
    }
    if (latestEnvelopeRef.current) return latestEnvelopeRef.current;
    throw new Error('No vault available.');
  }, []);

  // Setup new vault
  const handleSetup = async (password: string) => {
    const salt = randomBytes(ARGON2_DEFAULTS.saltLength);
    const params = {
      memory: ARGON2_DEFAULTS.memory,
      iterations: ARGON2_DEFAULTS.iterations,
      parallelism: ARGON2_DEFAULTS.parallelism,
    };
    const key = await deriveKey(password, salt, params);
    const envelope = await encryptVault({ entries: [], exportedAt: Date.now() }, key, salt, params);
    await saveVaultEnvelope(envelope);
    keyRef.current = key;
    saltRef.current = salt;
    masterPasswordRef.current = password;
    kdfParamsRef.current = params;
    latestEnvelopeRef.current = envelope;
    setEntries([]);
    entriesRef.current = [];
    setHasVault(true);
    setUnlocked(true);
  };

  // Unlock existing vault
  const handleUnlock = async (password: string) => {
    const env = await loadVaultEnvelope();
    if (!env) {
      setHasVault(false);
      throw new Error('No vault found in IndexedDB.');
    }
    const { payload, key, salt } = await decryptVaultWithPassword(env, password);
    keyRef.current = key;
    saltRef.current = salt;
    masterPasswordRef.current = password;
    kdfParamsRef.current = {
      memory: env.kdf.memory,
      iterations: env.kdf.iterations,
      parallelism: env.kdf.parallelism,
    };
    latestEnvelopeRef.current = env;
    setEntries(payload.entries);
    entriesRef.current = payload.entries;
    setUnlocked(true);
  };

  // Import initial backup on setup screen
  const handleImportInitial = async (envelope: VaultEnvelope, password: string) => {
    const { payload, key, salt } = await decryptVaultWithPassword(envelope, password);
    await saveVaultEnvelope(envelope);
    keyRef.current = key;
    saltRef.current = salt;
    masterPasswordRef.current = password;
    kdfParamsRef.current = {
      memory: envelope.kdf.memory,
      iterations: envelope.kdf.iterations,
      parallelism: envelope.kdf.parallelism,
    };
    latestEnvelopeRef.current = envelope;
    setEntries(payload.entries);
    entriesRef.current = payload.entries;
    setHasVault(true);
    setUnlocked(true);
    showToast(`Restored ${payload.entries.filter((e) => e.deletedAt === null).length} entries.`);
  };

  // Copy with 25-second auto-clear
  const handleCopy = useCallback(
    async (value: string, label: string) => {
      try {
        await navigator.clipboard.writeText(value);
        showToast(`${label} copied — clipboard clears in 25s`, 3000);
        if (clipboardTimerRef.current !== null) {
          window.clearTimeout(clipboardTimerRef.current);
        }
        clipboardTimerRef.current = window.setTimeout(async () => {
          try {
            const current = await navigator.clipboard.readText().catch(() => value);
            if (current === value) {
              await navigator.clipboard.writeText('');
            }
          } catch {
            await navigator.clipboard.writeText('').catch(() => undefined);
          }
          showToast('Clipboard cleared for security.', 2200);
        }, CLIPBOARD_CLEAR_MS);
      } catch {
        showToast(`Could not copy ${label.toLowerCase()}.`);
      }
    },
    [showToast]
  );

  // Add / Edit credential
  const handleSaveCredential = async (data: {
    site: string;
    url: string;
    username: string;
    password: string;
    notes: string;
  }) => {
    if (editingEntry) {
      const updated = applyCredentialEdit(editingEntry, data);
      const next = entriesRef.current.map((e) => (e.id === updated.id ? updated : e));
      await persistEntries(next);
      showToast('Credential updated & history saved.');
    } else {
      const now = Date.now();
      const created: Credential = {
        id: crypto.randomUUID(),
        site: data.site,
        url: data.url,
        username: data.username,
        password: data.password,
        notes: data.notes,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        history: [],
      };
      await persistEntries([created, ...entriesRef.current]);
      showToast('Credential encrypted & saved.');
    }
  };

  // Soft-delete (tombstone)
  const handleSoftDelete = async (id: string) => {
    const now = Date.now();
    const next = entriesRef.current.map((e) =>
      e.id === id ? { ...e, deletedAt: now, updatedAt: now } : e
    );
    await persistEntries(next);
    showToast('Credential deleted (tombstone preserved for sync).');
  };

  // Handle incoming encrypted vault from WebRTC P2P or .vault.json import
  const handleRemoteVault = useCallback(
    async (remoteEnvelope: VaultEnvelope, sourceLabel: string) => {
      if (!keyRef.current || !saltRef.current) {
        throw new Error('Vault is locked.');
      }

      const runMerge = async (remoteEntries: Credential[]) => {
        const { merged, summary } = mergeVaults(entriesRef.current, remoteEntries, sourceLabel);
        await persistEntries(merged);
        setMergeSummary(summary);
      };

      // Try decrypting with current active key first (instant when salts match)
      try {
        const payload = await decryptVaultWithKey(remoteEnvelope, keyRef.current);
        await runMerge(payload.entries);
        return;
      } catch {
        // Salt or password differs
      }

      // If both devices share the same master password but were created with
      // different random Argon2id salts, decrypt silently using the in-memory password
      if (masterPasswordRef.current) {
        try {
          const { payload } = await decryptVaultWithPassword(
            remoteEnvelope,
            masterPasswordRef.current
          );
          await runMerge(payload.entries);
          return;
        } catch {
          // Genuinely different master password — prompt the user below
        }
      }

      await new Promise<void>((resolve, reject) => {
        setPendingDecrypt({
          envelope: remoteEnvelope,
          sourceLabel,
          resolve,
          reject,
        });
      });
    },
    [persistEntries]
  );

  const handlePendingDecryptSubmit = async (password: string) => {
    if (!pendingDecrypt) return;
    const { payload } = await decryptVaultWithPassword(pendingDecrypt.envelope, password);
    const { merged, summary } = mergeVaults(
      entriesRef.current,
      payload.entries,
      pendingDecrypt.sourceLabel
    );
    await persistEntries(merged);
    setMergeSummary(summary);
    const done = pendingDecrypt.resolve;
    setPendingDecrypt(null);
    done();
  };

  // Settings & Master password change
  const handleUpdateSettings = async (next: AppSettings) => {
    await saveSettings(next);
    setSettings(next);
  };

  const handleChangeMasterPassword = async (newPassword: string) => {
    const newSalt = randomBytes(ARGON2_DEFAULTS.saltLength);
    const params = {
      memory: ARGON2_DEFAULTS.memory,
      iterations: ARGON2_DEFAULTS.iterations,
      parallelism: ARGON2_DEFAULTS.parallelism,
    };
    const newKey = await deriveKey(newPassword, newSalt, params);
    const envelope = await encryptVault(
      { entries: entriesRef.current, exportedAt: Date.now() },
      newKey,
      newSalt,
      params
    );
    await saveVaultEnvelope(envelope);
    if (saltRef.current) zeroBytes(saltRef.current);
    keyRef.current = newKey;
    saltRef.current = newSalt;
    masterPasswordRef.current = newPassword;
    kdfParamsRef.current = params;
    latestEnvelopeRef.current = envelope;
  };

  const handleBackupDone = async () => {
    const next = { ...settings, lastBackupAt: Date.now() };
    await saveSettings(next);
    setSettings(next);
  };

  const handleSyncDone = async () => {
    const next = { ...settings, lastSyncAt: Date.now() };
    await saveSettings(next);
    setSettings(next);
  };

  const selectedEntry = selectedId
    ? entries.find((e) => e.id === selectedId && e.deletedAt === null) ?? null
    : null;

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
        <span className="text-sm">Initializing encrypted storage...</span>
      </div>
    );
  }

  return (
    <>
      {!unlocked ? (
        <UnlockScreen
          mode={hasVault ? 'unlock' : 'setup'}
          storagePersisted={storagePersisted}
          storageSupported={storageSupported}
          onSetup={handleSetup}
          onUnlock={handleUnlock}
          onImportInitial={handleImportInitial}
        />
      ) : (
        <VaultView
          entries={entries}
          settings={settings}
          storagePersisted={storagePersisted}
          onAdd={() => setEditingEntry(null)}
          onSelect={(entry) => setSelectedId(entry.id)}
          onCopy={(v, l) => void handleCopy(v, l)}
          onOpenSync={() => setSyncOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onLock={lockVault}
        />
      )}

      {selectedEntry && (
        <CredentialDetail
          credential={selectedEntry}
          onCopy={(v, l) => void handleCopy(v, l)}
          onEdit={() => {
            setEditingEntry(selectedEntry);
          }}
          onDelete={() => handleSoftDelete(selectedEntry.id)}
          onClose={() => setSelectedId(null)}
        />
      )}

      {editingEntry !== undefined && (
        <CredentialModal
          initial={editingEntry}
          onSave={handleSaveCredential}
          onClose={() => setEditingEntry(undefined)}
        />
      )}

      {syncOpen && (
        <SyncModal
          relays={settings.relays}
          turn={settings.turn}
          getCurrentEnvelope={getCurrentEnvelope}
          onRemoteVault={handleRemoteVault}
          onBackupDone={() => void handleBackupDone()}
          onSyncDone={() => void handleSyncDone()}
          onClose={() => setSyncOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onChangeMasterPassword={handleChangeMasterPassword}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {pendingDecrypt && (
        <DecryptPromptModal
          sourceLabel={pendingDecrypt.sourceLabel}
          onSubmit={handlePendingDecryptSubmit}
          onCancel={() => {
            pendingDecrypt.reject(new Error('Decryption cancelled by user.'));
            setPendingDecrypt(null);
          }}
        />
      )}

      {mergeSummary && (
        <MergeSummaryModal
          summary={mergeSummary}
          onClose={() => setMergeSummary(null)}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-slate-900/95 backdrop-blur px-4 py-2 text-xs font-medium text-emerald-200 shadow-2xl">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}
    </>
  );
}

export default App;
