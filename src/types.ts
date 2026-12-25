export interface HistoryEntry {
  username: string;
  password: string;
  notes: string;
  changedAt: number;
}

export interface Credential {
  id: string;
  site: string;
  url?: string;
  username: string;
  password: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  history: HistoryEntry[];
}

export interface VaultPayload {
  entries: Credential[];
  exportedAt?: number;
}

export interface KdfParams {
  name: 'argon2id';
  memory: number;
  iterations: number;
  parallelism: number;
  salt: string; // base64
}

export interface CipherParams {
  name: 'AES-GCM';
  iv: string; // base64
}

export interface VaultEnvelope {
  formatVersion: 1;
  kdf: KdfParams;
  cipher: CipherParams;
  ciphertext: string; // base64
}

export interface MergeSummary {
  added: number;
  updated: number;
  historyPreserved: number;
  deleted: number;
  unchanged: number;
  sourceLabel: string;
}

export interface TurnConfig {
  url: string; // e.g. turn:openrelay.metered.ca:80 or turns:relay.example.com:5349
  username?: string;
  credential?: string;
}

export interface AppSettings {
  autoLockMinutes: number; // default 3
  relays: string[];
  lastBackupAt: number | null;
  backupReminderDays: number; // default 14
  lastSyncAt: number | null;
  turn?: TurnConfig | null;
}

export const DEFAULT_RELAYS: string[] = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://relay.primal.net',
];

export const DEFAULT_SETTINGS: AppSettings = {
  autoLockMinutes: 3,
  relays: DEFAULT_RELAYS,
  lastBackupAt: null,
  backupReminderDays: 14,
  lastSyncAt: null,
};

export interface PairingData {
  v: 1;
  roomId: string;
  sessionKey: string; // base64 32-byte key
  relays: string[];
}

export type SyncStep =
  | 'idle'
  | 'waiting-scan'
  | 'connecting-relay'
  | 'handshaking'
  | 'transferring'
  | 'merging'
  | 'merged'
  | 'expired'
  | 'error';

export interface PasswordGenOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}
