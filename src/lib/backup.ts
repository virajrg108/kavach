import { isValidVaultEnvelope } from './crypto';
import type { VaultEnvelope } from '../types';

export function buildVaultFile(envelope: VaultEnvelope): File {
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `kavach-backup-${dateStr}.vault.json`;
  const json = JSON.stringify(envelope, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  return new File([blob], filename, { type: 'application/json' });
}

export function downloadVaultFile(envelope: VaultEnvelope): string {
  const file = buildVaultFile(envelope);
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return file.name;
}

export function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    const dummy = new File(['{}'], 'test.vault.json', { type: 'application/json' });
    return navigator.canShare({ files: [dummy] });
  } catch {
    return false;
  }
}

export async function shareVaultFile(envelope: VaultEnvelope): Promise<boolean> {
  if (!canShareFiles()) return false;
  const file = buildVaultFile(envelope);
  await navigator.share({
    title: 'Kavach Encrypted Vault Backup',
    text: 'Zero-knowledge AES-256-GCM encrypted vault backup (.vault.json).',
    files: [file],
  });
  return true;
}

export async function parseVaultFile(file: File): Promise<VaultEnvelope> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }
  if (!isValidVaultEnvelope(parsed)) {
    throw new Error('Invalid or unsupported .vault.json format (expected formatVersion: 1, argon2id, AES-GCM).');
  }
  return parsed;
}
