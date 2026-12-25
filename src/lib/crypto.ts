import { argon2id } from 'hash-wasm';
import type { PasswordGenOptions, VaultEnvelope, VaultPayload } from '../types';

export const ARGON2_DEFAULTS = {
  memory: 65536, // 64 MiB
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
  ivLength: 12,
} as const;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

/** Convert Uint8Array view into an exact ArrayBuffer to satisfy strict WebCrypto TS types. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function zeroBytes(bytes: Uint8Array | null | undefined): void {
  if (bytes) {
    bytes.fill(0);
  }
}

export async function deriveKey(
  password: string,
  salt: Uint8Array,
  params?: { memory?: number; iterations?: number; parallelism?: number }
): Promise<CryptoKey> {
  const memorySize = params?.memory ?? ARGON2_DEFAULTS.memory;
  const iterations = params?.iterations ?? ARGON2_DEFAULTS.iterations;
  const parallelism = params?.parallelism ?? ARGON2_DEFAULTS.parallelism;

  const rawKey = await argon2id({
    password,
    salt,
    parallelism,
    iterations,
    memorySize,
    hashLength: ARGON2_DEFAULTS.hashLength,
    outputType: 'binary',
  });

  try {
    return await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(rawKey),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } finally {
    zeroBytes(rawKey);
  }
}

export async function encryptVault(
  payload: VaultPayload,
  key: CryptoKey,
  salt: Uint8Array,
  kdfParams?: { memory: number; iterations: number; parallelism: number }
): Promise<VaultEnvelope> {
  const iv = randomBytes(ARGON2_DEFAULTS.ivLength);
  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(payload));

  try {
    const ciphertextBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(plaintext)
    );

    return {
      formatVersion: 1,
      kdf: {
        name: 'argon2id',
        memory: kdfParams?.memory ?? ARGON2_DEFAULTS.memory,
        iterations: kdfParams?.iterations ?? ARGON2_DEFAULTS.iterations,
        parallelism: kdfParams?.parallelism ?? ARGON2_DEFAULTS.parallelism,
        salt: bytesToBase64(salt),
      },
      cipher: {
        name: 'AES-GCM',
        iv: bytesToBase64(iv),
      },
      ciphertext: bytesToBase64(new Uint8Array(ciphertextBuf)),
    };
  } finally {
    zeroBytes(plaintext);
  }
}

export async function decryptVaultWithKey(
  envelope: VaultEnvelope,
  key: CryptoKey
): Promise<VaultPayload> {
  const iv = base64ToBytes(envelope.cipher.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  const plaintextBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext)
  );

  const plaintext = new Uint8Array(plaintextBuf);
  try {
    const json = new TextDecoder().decode(plaintext);
    const parsed = JSON.parse(json) as VaultPayload;
    if (!parsed || !Array.isArray(parsed.entries)) {
      throw new Error('Invalid vault payload structure.');
    }
    return parsed;
  } finally {
    zeroBytes(plaintext);
  }
}

export async function decryptVaultWithPassword(
  envelope: VaultEnvelope,
  password: string
): Promise<{ payload: VaultPayload; key: CryptoKey; salt: Uint8Array }> {
  if (!isValidVaultEnvelope(envelope)) {
    throw new Error('Unsupported or corrupted vault file format.');
  }

  const salt = base64ToBytes(envelope.kdf.salt);
  const key = await deriveKey(password, salt, {
    memory: envelope.kdf.memory,
    iterations: envelope.kdf.iterations,
    parallelism: envelope.kdf.parallelism,
  });

  const payload = await decryptVaultWithKey(envelope, key);
  return { payload, key, salt };
}

export function isValidVaultEnvelope(data: unknown): data is VaultEnvelope {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  if (obj.formatVersion !== 1) return false;
  if (!obj.kdf || typeof obj.kdf !== 'object') return false;
  const kdf = obj.kdf as Record<string, unknown>;
  if (
    kdf.name !== 'argon2id' ||
    typeof kdf.memory !== 'number' ||
    typeof kdf.iterations !== 'number' ||
    typeof kdf.parallelism !== 'number' ||
    typeof kdf.salt !== 'string'
  ) {
    return false;
  }
  if (!obj.cipher || typeof obj.cipher !== 'object') return false;
  const cipher = obj.cipher as Record<string, unknown>;
  if (cipher.name !== 'AES-GCM' || typeof cipher.iv !== 'string') return false;
  if (typeof obj.ciphertext !== 'string') return false;
  return true;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest));
}

export async function importSessionKey(rawKeyBytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKeyBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptSignalingMessage(
  plaintext: string,
  sessionKey: CryptoKey
): Promise<string> {
  const iv = randomBytes(12);
  const encoded = new TextEncoder().encode(plaintext);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sessionKey,
    toArrayBuffer(encoded)
  );
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ctBuf))}`;
}

export async function decryptSignalingMessage(
  blob: string,
  sessionKey: CryptoKey
): Promise<string> {
  const parts = blob.split('.');
  if (parts.length !== 2) throw new Error('Malformed encrypted signaling payload.');
  const iv = base64ToBytes(parts[0]);
  const ct = base64ToBytes(parts[1]);
  const ptBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sessionKey,
    toArrayBuffer(ct)
  );
  return new TextDecoder().decode(ptBuf);
}

export function generatePassword(options: PasswordGenOptions): string {
  const upper = options.excludeAmbiguous ? 'ABCDEFGHJKLMNPQRSTUVWXYZ' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower = options.excludeAmbiguous ? 'abcdefghijkmnopqrstuvwxyz' : 'abcdefghijklmnopqrstuvwxyz';
  const nums = options.excludeAmbiguous ? '23456789' : '0123456789';
  const syms = '!@#$%^&*()-_=+[]{};:,.?/';

  const pools: string[] = [];
  if (options.uppercase) pools.push(upper);
  if (options.lowercase) pools.push(lower);
  if (options.numbers) pools.push(nums);
  if (options.symbols) pools.push(syms);

  if (pools.length === 0) {
    pools.push(lower, nums);
  }

  const allChars = pools.join('');
  const length = Math.max(8, Math.min(128, options.length));

  // Unbiased rejection sampling using crypto.getRandomValues
  const pickChar = (alphabet: string): string => {
    const maxValid = Math.floor(0xffffffff / alphabet.length) * alphabet.length;
    const arr = new Uint32Array(1);
    let value: number;
    do {
      crypto.getRandomValues(arr);
      value = arr[0];
    } while (value >= maxValid);
    return alphabet[value % alphabet.length];
  };

  const result: string[] = [];
  // Guarantee at least one char from each selected pool
  for (const pool of pools) {
    if (result.length < length) {
      result.push(pickChar(pool));
    }
  }
  while (result.length < length) {
    result.push(pickChar(allChars));
  }

  // Fisher-Yates shuffle with CSPRNG
  for (let i = result.length - 1; i > 0; i--) {
    const maxValid = Math.floor(0xffffffff / (i + 1)) * (i + 1);
    const arr = new Uint32Array(1);
    let r: number;
    do {
      crypto.getRandomValues(arr);
      r = arr[0];
    } while (r >= maxValid);
    const j = r % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result.join('');
}

export function estimatePasswordStrength(password: string): {
  score: number; // 0-4
  label: string;
  color: string;
} {
  if (!password) return { score: 0, label: 'Empty', color: 'bg-slate-700' };
  let poolSize = 0;
  if (/[a-z]/.test(password)) poolSize += 26;
  if (/[A-Z]/.test(password)) poolSize += 26;
  if (/[0-9]/.test(password)) poolSize += 10;
  if (/[^a-zA-Z0-9]/.test(password)) poolSize += 32;

  const entropy = password.length * Math.log2(Math.max(poolSize, 1));
  if (entropy < 36) return { score: 1, label: 'Weak', color: 'bg-rose-500' };
  if (entropy < 56) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (entropy < 80) return { score: 3, label: 'Strong', color: 'bg-emerald-500' };
  return { score: 4, label: 'Very Strong', color: 'bg-cyan-400' };
}
