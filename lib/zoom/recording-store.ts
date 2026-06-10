export type RecordingStatus =
  | 'starting' | 'recording' | 'completed' | 'failed' | 'transferred';

export interface RecordingRecord {
  sessionName: string;
  status: RecordingStatus;
  startedAt: number;
  completedAt?: number;
  durationSec?: number;
  fileSize?: number;
  zoomDownloadUrl?: string;
  storageKey?: string; // minio 転送後のキー
  error?: string;
}

const bySession = new Map<string, RecordingRecord>();

export function recordStart(
  init: Omit<RecordingRecord, 'startedAt'> & { startedAt?: number },
): RecordingRecord {
  const rec: RecordingRecord = { ...init, startedAt: init.startedAt ?? Date.now() };
  bySession.set(rec.sessionName, rec);
  return rec;
}

export function recordUpdate(
  sessionName: string,
  patch: Partial<RecordingRecord>,
): RecordingRecord | null {
  const cur = bySession.get(sessionName);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  bySession.set(sessionName, next);
  return next;
}

export function getBySession(sessionName: string): RecordingRecord | null {
  return bySession.get(sessionName) ?? null;
}

export function clearStore(): void {
  bySession.clear();
}
