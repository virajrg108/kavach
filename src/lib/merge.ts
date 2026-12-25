import type { Credential, HistoryEntry, MergeSummary } from '../types';

function historyKey(h: HistoryEntry): string {
  return `${h.changedAt}\u0000${h.username}\u0000${h.password}\u0000${h.notes ?? ''}`;
}

export function deduplicateAndSortHistory(entries: HistoryEntry[]): HistoryEntry[] {
  const map = new Map<string, HistoryEntry>();
  for (const h of entries) {
    const normalized: HistoryEntry = {
      username: h.username ?? '',
      password: h.password ?? '',
      notes: h.notes ?? '',
      changedAt: h.changedAt ?? 0,
    };
    const key = historyKey(normalized);
    if (!map.has(key)) {
      map.set(key, normalized);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.changedAt - a.changedAt);
}

function fieldsDiffer(a: Credential, b: Credential): boolean {
  return (
    (a.username ?? '') !== (b.username ?? '') ||
    (a.password ?? '') !== (b.password ?? '') ||
    (a.notes ?? '') !== (b.notes ?? '')
  );
}

function activityTimestamp(entry: Credential): number {
  return Math.max(entry.updatedAt ?? 0, entry.deletedAt ?? 0);
}

export function normalizeCredential(raw: Credential): Credential {
  return {
    id: raw.id,
    site: raw.site ?? '',
    url: raw.url ?? '',
    username: raw.username ?? '',
    password: raw.password ?? '',
    notes: raw.notes ?? '',
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
    deletedAt: raw.deletedAt ?? null,
    history: Array.isArray(raw.history) ? deduplicateAndSortHistory(raw.history) : [],
  };
}

/**
 * Deterministic Lossless Merge Algorithm.
 * Used identically by WebRTC P2P Sync and .vault.json File Import.
 */
export function mergeVaults(
  localEntries: Credential[],
  remoteEntries: Credential[],
  sourceLabel: string
): { merged: Credential[]; summary: MergeSummary } {
  const localMap = new Map<string, Credential>();
  const remoteMap = new Map<string, Credential>();

  for (const e of localEntries) {
    localMap.set(e.id, normalizeCredential(e));
  }
  for (const e of remoteEntries) {
    remoteMap.set(e.id, normalizeCredential(e));
  }

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const merged: Credential[] = [];

  let added = 0;
  let updated = 0;
  let historyPreserved = 0;
  let deleted = 0;
  let unchanged = 0;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);

    if (local && !remote) {
      merged.push(local);
      unchanged++;
      continue;
    }

    if (!local && remote) {
      merged.push(remote);
      if (remote.deletedAt !== null) {
        deleted++;
      } else {
        added++;
      }
      continue;
    }

    // Both exist
    const l = local!;
    const r = remote!;
    const localTs = activityTimestamp(l);
    const remoteTs = activityTimestamp(r);

    const localIsNewer = localTs > remoteTs || (localTs === remoteTs && l.updatedAt >= r.updatedAt);
    const newer = localIsNewer ? l : r;
    const older = localIsNewer ? r : l;

    const combinedHistory: HistoryEntry[] = [...(newer.history ?? []), ...(older.history ?? [])];
    const baseHistoryCount = deduplicateAndSortHistory(l.history ?? []).length;

    let pushedOlderSnapshot = false;
    if (fieldsDiffer(newer, older)) {
      combinedHistory.push({
        username: older.username,
        password: older.password,
        notes: older.notes ?? '',
        changedAt: older.updatedAt,
      });
      pushedOlderSnapshot = true;
    }

    const dedupedHistory = deduplicateAndSortHistory(combinedHistory);
    if (pushedOlderSnapshot || dedupedHistory.length > baseHistoryCount) {
      const extraSnapshots = Math.max(
        pushedOlderSnapshot ? 1 : 0,
        dedupedHistory.length - baseHistoryCount
      );
      historyPreserved += extraSnapshots;
    }

    const result: Credential = {
      ...newer,
      createdAt: Math.min(l.createdAt, r.createdAt),
      history: dedupedHistory,
    };

    merged.push(result);

    if (!localIsNewer) {
      if (r.deletedAt !== null && l.deletedAt === null) {
        deleted++;
      } else {
        updated++;
      }
    } else if (pushedOlderSnapshot || dedupedHistory.length > baseHistoryCount) {
      // Local stayed active, but remote contributed history snapshot(s)
    } else {
      unchanged++;
    }
  }

  return {
    merged,
    summary: {
      added,
      updated,
      historyPreserved,
      deleted,
      unchanged,
      sourceLabel,
    },
  };
}

/**
 * Helper to apply an edit to an existing credential, pushing the previous
 * username/password/notes into history[] if any of them changed.
 */
export function applyCredentialEdit(
  existing: Credential,
  updates: { site: string; url?: string; username: string; password: string; notes?: string }
): Credential {
  const prevNotes = existing.notes ?? '';
  const nextNotes = updates.notes ?? '';
  const changed =
    existing.username !== updates.username ||
    existing.password !== updates.password ||
    prevNotes !== nextNotes;

  const history = changed
    ? deduplicateAndSortHistory([
        {
          username: existing.username,
          password: existing.password,
          notes: prevNotes,
          changedAt: existing.updatedAt,
        },
        ...(existing.history ?? []),
      ])
    : existing.history ?? [];

  return {
    ...existing,
    site: updates.site.trim(),
    url: (updates.url ?? '').trim(),
    username: updates.username,
    password: updates.password,
    notes: nextNotes,
    updatedAt: Date.now(),
    history,
  };
}
